<#
  prune-backups.ps1 - backup retention for C:\Users\BAKERY\Servers\backups (approved by Shokhzod 2026-12-04).
  Keeps:
    - every file from today (never touches the current day's deploy)
    - the newest 10 manorg-<stamp> sets (.dump + files .tgz) from before today, plus their prod.env.bak-<stamp>
    - the newest set of each ISO week for the last 4 weeks
    - the newest 2 manorg-images-*.tar, the newest 3 manorg-*.bundle
  A prod.env.bak is only deleted when a kept prod.env.bak has identical content (never the only copy).
  Touches only those name patterns inside -BackupDir. Never touches Docker images, volumes or tags.
  Writes the delete list to prune-backups.log before deleting. -DryRun lists only.
#>
param(
  [string]$BackupDir = 'C:\Users\BAKERY\Servers\backups',
  [int]$KeepSets = 10, [int]$KeepWeeks = 4, [int]$KeepTars = 2, [int]$KeepBundles = 3,
  [switch]$DryRun
)
$ErrorActionPreference = 'Stop'
$dir = (Resolve-Path $BackupDir).Path
$log = Join-Path $dir 'prune-backups.log'
function Log($m) { $line = "{0:yyyy-MM-dd HH:mm:ss} {1}" -f (Get-Date), $m; Add-Content -Path $log -Value $line; Write-Output $line }
$today = (Get-Date).Date
$all = Get-ChildItem -LiteralPath $dir -File
$isToday = { param($f) $f.LastWriteTime.Date -eq $today }
$keep = [Collections.Generic.HashSet[string]]::new([StringComparer]::OrdinalIgnoreCase)
$cands = @()

# --- DB + files sets
$setFiles = $all | Where-Object { $_.Name -match '^manorg-(files-)?(\d{8}-\d{4})\.(dump|tgz)$' }
$stamps = $setFiles | ForEach-Object { [regex]::Match($_.Name, '\d{8}-\d{4}').Value } | Sort-Object -Unique -Descending
$stampDate = { param($s) [datetime]::ParseExact($s, 'yyyyMMdd-HHmm', $null) }
$keepStamps = [Collections.Generic.HashSet[string]]::new()
foreach ($s in $stamps) { if ((& $stampDate $s).Date -eq $today) { [void]$keepStamps.Add($s) } }
$stamps | Where-Object { -not $keepStamps.Contains($_) } | Select-Object -First $KeepSets | ForEach-Object { [void]$keepStamps.Add($_) }
$weekCut = $today.AddDays(-7 * $KeepWeeks)
$seenWeeks = @{}
foreach ($s in $stamps) {
  $d = & $stampDate $s
  if ($d -lt $weekCut) { continue }
  $dow = ((([int]$d.DayOfWeek) + 6) % 7); $thu = $d.Date.AddDays(3 - $dow)
  $wk = '{0}-W{1:00}' -f $thu.Year, ([math]::Floor(($thu.DayOfYear - 1) / 7) + 1)
  if (-not $seenWeeks.ContainsKey($wk)) { $seenWeeks[$wk] = $s; [void]$keepStamps.Add($s) }
}
foreach ($f in $setFiles) {
  $s = [regex]::Match($f.Name, '\d{8}-\d{4}').Value
  if ($keepStamps.Contains($s) -or (& $isToday $f)) { [void]$keep.Add($f.Name) } else { $cands += $f }
}

# --- prod.env.bak: keep matching kept stamps and today's; others only if a kept one has identical content
$envs = $all | Where-Object { $_.Name -like 'prod.env.bak*' }
$keptEnvHashes = [Collections.Generic.HashSet[string]]::new()
$envPending = @()
foreach ($f in ($envs | Sort-Object LastWriteTime, Name -Descending)) {
  $s = if ($f.Name -match '^prod\.env\.bak-(\d{8}-\d{4})$') { $Matches[1] } else { $null }
  if (($s -and $keepStamps.Contains($s)) -or (& $isToday $f)) { [void]$keep.Add($f.Name); [void]$keptEnvHashes.Add((Get-FileHash -LiteralPath $f.FullName).Hash) }
  else { $envPending += $f }
}
foreach ($f in $envPending) {
  $h = (Get-FileHash -LiteralPath $f.FullName).Hash
  if ($keptEnvHashes.Contains($h)) { $cands += $f } else { [void]$keep.Add($f.Name); [void]$keptEnvHashes.Add($h) }
}

# --- image tars and bundles: newest N by write time, plus today's
foreach ($spec in @(@('^manorg-images-[0-9a-f]+\.tar$', $KeepTars), @('^manorg-[0-9a-f]{7,}\.bundle$', $KeepBundles))) {
  $g = $all | Where-Object { $_.Name -match $spec[0] } | Sort-Object LastWriteTime -Descending
  $i = 0
  foreach ($f in $g) { if ($i -lt $spec[1] -or (& $isToday $f)) { [void]$keep.Add($f.Name) } else { $cands += $f }; $i++ }
}

$del = $cands | Where-Object { -not $keep.Contains($_.Name) } | Sort-Object Name -Unique
$gb = ($del | Measure-Object Length -Sum).Sum / 1GB
Log ("run dry=$([bool]$DryRun) keep=$($keep.Count) delete=$($del.Count) free={0:N2} GB" -f $gb)
Log ("kept sets: " + (($keepStamps | Sort-Object) -join ', '))
foreach ($f in $del) { Log ("DELETE {0} {1}" -f $f.Name, $f.Length) }
if ($DryRun) { return }
foreach ($f in $del) {
  if ((Split-Path $f.FullName -Parent) -ne $dir) { throw "refusing path outside backups: $($f.FullName)" }
  Remove-Item -LiteralPath $f.FullName -Force
}
Log ("done, freed {0:N2} GB" -f $gb)