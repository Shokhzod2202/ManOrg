import { File, Paths } from 'expo-file-system';
import * as Sharing from 'expo-sharing';

/** A finished file from a web page (an invoice PDF): the phone's share sheet saves or sends it. */
export async function shareFile(name: string, mime: string, base64: string): Promise<void> {
  const safe = name.replace(/[^\p{L}\p{N}._ -]/gu, '_').slice(-80) || 'file';
  const file = new File(Paths.cache, safe);
  if (file.exists) file.delete();
  file.create();
  await file.write(base64, { encoding: 'base64' });
  await Sharing.shareAsync(file.uri, mime ? { mimeType: mime } : {});
}
