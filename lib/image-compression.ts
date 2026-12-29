const DEFAULT_MAX_COMPRESSED_BYTES = 750 * 1024;
const MAX_COMPRESSED_DIMENSION = 1600;

/**
 * Compresses image files client-side (JPEG, PNG, WebP, etc.) so mobile camera photos
 * upload reliably below reverse-proxy 1 MB body limits. Non-images (e.g. PDFs) and
 * browser-undecodable formats (e.g. HEIC on desktop browsers) are returned unchanged.
 */
export async function compressImageForUpload(
  file: File,
  maxBytes: number = DEFAULT_MAX_COMPRESSED_BYTES
): Promise<File> {
  if (typeof window === 'undefined' || !file?.type?.startsWith('image/')) {
    return file;
  }

  let bitmap: ImageBitmap;
  try {
    bitmap = await createImageBitmap(file);
  } catch {
    return file;
  }

  const canvas = document.createElement('canvas');
  const context = canvas.getContext('2d');
  if (!context) {
    bitmap.close();
    return file;
  }

  const toBlob = (quality: number) =>
    new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/jpeg', quality));

  let maxDimension = Math.min(MAX_COMPRESSED_DIMENSION, Math.max(bitmap.width, bitmap.height));
  let blob: Blob | null = null;

  try {
    while (maxDimension >= 320) {
      const scale = Math.min(1, maxDimension / Math.max(bitmap.width, bitmap.height));
      const width = Math.max(1, Math.round(bitmap.width * scale));
      const height = Math.max(1, Math.round(bitmap.height * scale));

      canvas.width = width;
      canvas.height = height;
      context.clearRect(0, 0, width, height);
      context.drawImage(bitmap, 0, 0, width, height);

      let quality = 0.82;
      blob = await toBlob(quality);

      while (blob && blob.size > maxBytes && quality > 0.34) {
        quality -= 0.08;
        blob = await toBlob(quality);
      }

      if (blob && blob.size <= maxBytes) break;
      maxDimension -= 250;
    }
  } finally {
    bitmap.close();
  }

  if (!blob || blob.size > maxBytes || (file.type === 'image/jpeg' && blob.size >= file.size)) {
    return file;
  }

  const cleanName = file.name.replace(/\.[^.]+$/, '') || 'upload';
  return new File([blob], `${cleanName}.jpg`, { type: 'image/jpeg', lastModified: Date.now() });
}
