import { Errors } from '../common/errors';
import { MAX_PRODUCT_IMAGE_BYTES } from '../products/products.service';
import { smallAvatar } from './avatar-image';
import { CONTENT_TYPES, newKey, sniffImage } from './storage-keys';
import { type StorageService } from './storage.service';

/**
 * Stores a logo and returns its key: a JPEG, PNG or WebP up to 5 MB checked by its content, kept as
 * a 256 px square copy (the original when it cannot be read), shown in a round cutout. Used for an
 * organization's own logo and for its Manual suppliers' logos. A stored logo never changes and is
 * never deleted, so several rows may point at the same one.
 */
export async function storeLogo(
  storage: StorageService,
  organizationId: string,
  file: Express.Multer.File | undefined,
): Promise<string> {
  if (!file) throw Errors.validation({ file: ['Attach a picture.'] });
  if (file.size > MAX_PRODUCT_IMAGE_BYTES)
    throw Errors.validation({ file: ['Use a picture of at most 5 MB.'] });
  const ext = sniffImage(file.buffer);
  if (!ext) throw Errors.validation({ file: ['Use a JPEG, PNG or WebP picture.'] });
  const small = await smallAvatar(file.buffer);
  const key = newKey(organizationId, 'logo', small ? 'webp' : ext);
  await storage.put(key, small ?? file.buffer, CONTENT_TYPES[small ? 'webp' : ext]);
  return key;
}
