import { Directory, File, Paths } from 'expo-file-system';

/** Task photos that wait for a signal, in the app's own folder: other apps cannot see them. */
const folder = () => new Directory(Paths.document, 'waiting');

/** Keeps a photo just taken, and gives back its place. */
export async function keepPhoto(uri: string, name: string): Promise<string> {
  const dir = folder();
  if (!dir.exists) dir.create({ intermediates: true });
  const to = new File(dir, `${name}.jpg`);
  await new File(uri).copy(to);
  return to.uri;
}
export async function photoPart(uri: string): Promise<Blob> {
  // React Native reads the file itself when a form part looks like this.
  return { uri, name: 'task.jpg', type: 'image/jpeg' } as unknown as Blob;
}
export async function dropPhoto(uri: string): Promise<void> {
  try {
    const f = new File(uri);
    if (f.exists) f.delete();
  } catch {
    // Already gone.
  }
}
export async function dropPhotos(): Promise<void> {
  try {
    const dir = folder();
    if (dir.exists) dir.delete();
  } catch {
    // Nothing kept.
  }
}
