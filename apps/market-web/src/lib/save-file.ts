/**
 * Saves a file. On a phone the share sheet offers "Save to Files" (a home-screen app on iPhone
 * cannot download); elsewhere the browser downloads it.
 */
export async function saveFile(file: File) {
  const touch = window.matchMedia('(pointer: coarse)').matches;
  if (touch && navigator.canShare?.({ files: [file] })) {
    try {
      // Decided 2026-12-15 (owner): share the file alone. With a title or text beside it, the
      // iPhone share sheet's "Copy" copies that text (the file name) instead of the PDF.
      await navigator.share({ files: [file] });
      return;
    } catch (e) {
      if (e instanceof DOMException && e.name === 'AbortError') return;
      // Not allowed here (no tap to share from): fall back to a plain download.
    }
  }
  const url = URL.createObjectURL(file);
  const a = document.createElement('a');
  a.href = url;
  a.download = file.name;
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}
