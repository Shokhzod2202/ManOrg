# Daily backup of the production database and uploaded files.
# Run by the Windows Scheduled Task "ManOrg Daily Backup" (03:00). Safe to run by hand.
# Writes manorg-<stamp>.dump (pg_dump custom format, compressed) and manorg-files-<stamp>.tgz,
# checks the dump can be read, and deletes backups older than -KeepDays.
# Copies stay on this PC: copy the folder to another disk or a cloud drive as well.
param(
  [string]$BackupDir = 'C:\Users\BAKERY\Servers\backups',
  [int]$KeepDays = 30,
  [string]$DbContainer = 'shohona_prod-db-1',
  [string]$FilesVolume = 'shohona_prod_files'
)
$ErrorActionPreference = 'Stop'

$docker = (Get-Command docker -ErrorAction SilentlyContinue).Source
if (-not $docker) {
  $docker = Join-Path $env:LOCALAPPDATA 'Programs\DockerDesktop\resources\bin\docker.exe'
}
New-Item -ItemType Directory -Force -Path $BackupDir | Out-Null
$log = Join-Path $BackupDir 'backup.log'
function Write-Log([string]$Text) {
  $line = '{0} {1}' -f (Get-Date -Format 'yyyy-MM-dd HH:mm:ss'), $Text
  Add-Content -Path $log -Value $line
  Write-Host $line
}

try {
  $stamp = Get-Date -Format 'yyyyMMdd-HHmm'
  $dump = Join-Path $BackupDir "manorg-$stamp.dump"
  $tmp = "/tmp/manorg-$stamp.dump"

  & $docker exec $DbContainer pg_dump -U postgres -d manorg -Fc -Z 6 -f $tmp
  if ($LASTEXITCODE -ne 0) { throw "pg_dump exited $LASTEXITCODE" }
  & $docker cp "${DbContainer}:$tmp" $dump
  if ($LASTEXITCODE -ne 0) { throw "docker cp exited $LASTEXITCODE" }
  & $docker exec $DbContainer pg_restore --list $tmp | Out-Null
  if ($LASTEXITCODE -ne 0) { throw "the dump does not read back (pg_restore exited $LASTEXITCODE)" }
  & $docker exec $DbContainer rm -f $tmp | Out-Null
  $size = (Get-Item $dump).Length
  if ($size -lt 1024) { throw "the dump is only $size bytes" }
  Write-Log "database ok: $dump ($size bytes)"

  $files = "manorg-files-$stamp.tgz"
  & $docker run --rm -v "${FilesVolume}:/f:ro" -v "${BackupDir}:/out" postgres:16-alpine `
    tar czf "/out/$files" -C /f .
  if ($LASTEXITCODE -ne 0) { throw "files backup exited $LASTEXITCODE" }
  Write-Log ("files ok: {0} ({1} bytes)" -f $files, (Get-Item (Join-Path $BackupDir $files)).Length)

  $cutoff = (Get-Date).AddDays(-$KeepDays)
  Get-ChildItem -Path $BackupDir -File |
    Where-Object { $_.Name -match '^manorg-(files-)?\d{8}-\d{4}\.(dump|tgz)$' -and $_.LastWriteTime -lt $cutoff } |
    ForEach-Object { Remove-Item $_.FullName; Write-Log "removed old $($_.Name)" }
  exit 0
} catch {
  Write-Log "BACKUP FAILED: $($_.Exception.Message)"
  exit 1
}
