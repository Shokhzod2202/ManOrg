/**
 * Saves a file. On a phone the share sheet offers "Save to Files" (a home-screen app on iPhone
 * cannot download); elsewhere the browser downloads it. The Haydar Systems app gets the file itself
 * and opens the phone's share sheet (decided 2026-12-29).
 */
export async function saveFile(file: File) {
  if (window.__HAYDAR_APP__) return handToApp(file);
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

/** A web page inside an app can neither share nor download, so the app does it. */
async function handToApp(file: File) {
  const bytes = new Uint8Array(await file.arrayBuffer());
  let text = '';
  for (let i = 0; i < bytes.length; i += 0x8000)
    text += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  const app = (window as { ReactNativeWebView?: { postMessage: (m: string) => void } })
    .ReactNativeWebView;
  app?.postMessage(
    JSON.stringify({ type: 'file', name: file.name, mime: file.type, base64: btoa(text) }),
  );
}
