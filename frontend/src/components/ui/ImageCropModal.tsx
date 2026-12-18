import { useCallback, useEffect, useState } from 'react';
import Cropper, { Area } from 'react-easy-crop';
import { X } from 'lucide-react';

interface ImageCropModalProps {
  file: File | null;
  aspect: number;
  cropShape?: 'rect' | 'round';
  categoria: 'avatars' | 'logos' | 'grupos';
  title?: string;
  onCancel: () => void;
  onConfirm: (croppedFile: File) => void;
}

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('Falha ao carregar a imagem para recorte.'));
    img.src = src;
  });
}

function canvasToBlob(
  canvas: HTMLCanvasElement,
  mimeType: string,
  quality?: number
): Promise<Blob | null> {
  return new Promise((resolve) => {
    canvas.toBlob((blob) => resolve(blob), mimeType, quality);
  });
}

async function cropAndCompressImage(
  imageSrc: string,
  pixelCrop: Area,
  categoria: 'avatars' | 'logos' | 'grupos',
  originalFile: File
): Promise<File> {
  const image = await loadImage(imageSrc);
  const maxDimension = categoria === 'grupos' ? 1600 : 800;
  const maxBytes = (categoria === 'grupos' ? 5 : 3) * 1024 * 1024;

  const scale = Math.min(1, maxDimension / Math.max(pixelCrop.width, pixelCrop.height, 1));
  const targetWidth = Math.max(1, Math.round(pixelCrop.width * scale));
  const targetHeight = Math.max(1, Math.round(pixelCrop.height * scale));

  const canvas = document.createElement('canvas');
  canvas.width = targetWidth;
  canvas.height = targetHeight;

  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('Contexto 2D indisponível para recorte.');
  }

  ctx.drawImage(
    image,
    pixelCrop.x,
    pixelCrop.y,
    pixelCrop.width,
    pixelCrop.height,
    0,
    0,
    targetWidth,
    targetHeight
  );

  // Preserva transparência de logos PNG quando dentro do limite de 3 MB
  if (categoria === 'logos' && originalFile.type === 'image/png') {
    const pngBlob = await canvasToBlob(canvas, 'image/png');
    if (pngBlob && pngBlob.size <= maxBytes) {
      return new File([pngBlob], 'logo.png', { type: 'image/png' });
    }
  }

  const qualities = [0.85, 0.72, 0.58];
  for (const mime of ['image/webp', 'image/jpeg'] as const) {
    for (const q of qualities) {
      const blob = await canvasToBlob(canvas, mime, q);
      if (blob && blob.size <= maxBytes) {
        const ext = mime === 'image/webp' ? 'webp' : 'jpg';
        return new File([blob], `imagem.${ext}`, { type: mime });
      }
    }
  }

  const fallbackBlob = await canvasToBlob(canvas, 'image/jpeg', 0.5);
  if (!fallbackBlob) {
    throw new Error('Não foi possível exportar a imagem recortada.');
  }
  return new File([fallbackBlob], 'imagem.jpg', { type: 'image/jpeg' });
}

export function ImageCropModal({
  file,
  aspect,
  cropShape = 'rect',
  categoria,
  title = 'Ajustar e recortar imagem',
  onCancel,
  onConfirm,
}: ImageCropModalProps) {
  const [imageSrc, setImageSrc] = useState<string | null>(null);
  const [crop, setCrop] = useState({ x: 0, y: 0 });
  const [zoom, setZoom] = useState(1);
  const [croppedAreaPixels, setCroppedAreaPixels] = useState<Area | null>(null);
  const [processing, setProcessing] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!file) {
      setImageSrc(null);
      return;
    }
    const url = URL.createObjectURL(file);
    setImageSrc(url);
    setCrop({ x: 0, y: 0 });
    setZoom(1);
    setError(null);
    return () => {
      URL.revokeObjectURL(url);
    };
  }, [file]);

  const onCropComplete = useCallback((_croppedArea: Area, croppedPixels: Area) => {
    setCroppedAreaPixels(croppedPixels);
  }, []);

  if (!file || !imageSrc) return null;

  const maxMb = categoria === 'grupos' ? 5 : 3;

  async function handleConfirm() {
    if (!imageSrc || !croppedAreaPixels || !file) return;
    setProcessing(true);
    setError(null);
    try {
      const croppedFile = await cropAndCompressImage(imageSrc, croppedAreaPixels, categoria, file);
      onConfirm(croppedFile);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erro ao recortar imagem.');
    } finally {
      setProcessing(false);
    }
  }

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={title}
      className="fixed inset-0 z-50 bg-slate-900/60 flex items-center justify-center p-4"
    >
      <div className="w-full max-w-lg max-h-[90vh] overflow-y-auto rounded-2xl bg-white p-5 shadow-xl border border-slate-200 space-y-4">
        <div className="flex items-center justify-between">
          <div>
            <h3 className="text-base font-semibold text-slate-900">{title}</h3>
            <p className="text-xs text-slate-500">
              Arraste e ajuste o zoom. A imagem será otimizada (máx. {maxMb} MB).
            </p>
          </div>
          <button
            type="button"
            onClick={onCancel}
            aria-label="Fechar recorte"
            className="min-h-[44px] min-w-[44px] inline-flex items-center justify-center rounded-xl text-slate-500 hover:bg-slate-100"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="relative w-full h-60 sm:h-72 rounded-xl overflow-hidden bg-slate-900">
          <Cropper
            image={imageSrc}
            crop={crop}
            zoom={zoom}
            aspect={aspect}
            cropShape={cropShape}
            onCropChange={setCrop}
            onZoomChange={setZoom}
            onCropComplete={onCropComplete}
          />
        </div>

        <div className="space-y-1">
          <label htmlFor="crop-zoom" className="block text-xs font-medium text-slate-700">
            Zoom ({zoom.toFixed(2)}x)
          </label>
          <input
            id="crop-zoom"
            type="range"
            min={1}
            max={3}
            step={0.05}
            value={zoom}
            onChange={(e) => setZoom(Number(e.target.value))}
            className="w-full accent-primary"
          />
        </div>

        {error && (
          <p className="text-xs text-red-700 bg-red-50 border border-red-200 rounded-xl px-3 py-2">
            {error}
          </p>
        )}

        <div className="flex justify-end gap-2">
          <button
            type="button"
            onClick={onCancel}
            disabled={processing}
            className="min-h-[44px] rounded-xl border border-slate-300 px-4 text-sm font-medium text-slate-700 hover:bg-slate-50"
          >
            Cancelar
          </button>
          <button
            type="button"
            onClick={() => void handleConfirm()}
            disabled={processing}
            className="min-h-[44px] rounded-xl bg-primary px-4 text-sm font-medium text-white hover:opacity-95 disabled:opacity-60"
          >
            {processing ? 'Processando...' : 'Aplicar recorte'}
          </button>
        </div>
      </div>
    </div>
  );
}
