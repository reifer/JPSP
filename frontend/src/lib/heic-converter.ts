const HEIC_MIMES = new Set([
  'image/heic',
  'image/heif',
  'image/heic-sequence',
  'image/heif-sequence',
]);

export function isHeicFile(file: File): boolean {
  const type = (file.type || '').toLowerCase();
  if (HEIC_MIMES.has(type)) return true;
  return /\.(heic|heif)$/i.test(file.name || '');
}

export async function convertHeicToJpeg(file: File): Promise<File> {
  const mod = await import('heic2any');
  const heic2any = mod.default ?? mod;
  const result = await heic2any({
    blob: file,
    toType: 'image/jpeg',
    quality: 0.9,
  });

  const blob = Array.isArray(result) ? result[0] : result;
  if (!(blob instanceof Blob)) {
    throw new Error('Falha ao converter imagem HEIC/HEIF.');
  }

  const nextName = file.name.replace(/\.(heic|heif)$/i, '.jpg') || 'imagem.jpg';
  return new File([blob], nextName, { type: 'image/jpeg' });
}
