import { File, Paths } from 'expo-file-system';
import * as Sharing from 'expo-sharing';

/**
 * A finished file (an invoice PDF): the phone's share sheet saves or sends it. A web page hands it
 * over as base64 text, the API as bytes.
 */
export async function shareFile(
  name: string,
  mime: string,
  data: string | Uint8Array,
): Promise<void> {
  const safe = name.replace(/[^\p{L}\p{N}._ -]/gu, '_').slice(-80) || 'file';
  const file = new File(Paths.cache, safe);
  if (file.exists) file.delete();
  file.create();
  if (typeof data === 'string') await file.write(data, { encoding: 'base64' });
  else await file.write(data);
  await Sharing.shareAsync(file.uri, mime ? { mimeType: mime } : {});
}
