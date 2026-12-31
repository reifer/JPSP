import { useCallback, useEffect, useRef, useState } from 'react';
import Cropper, { Area } from 'react-easy-crop';
import { X } from 'lucide-react';
import { convertHeicToJpeg, isHeicFile } from '../../lib/heic-converter';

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

export const AVATAR_MAX_DIMENSION = 1024;
export const AVATAR_MAX_TARGET_BYTES = Math.floor(2.5 * 1024 * 1024);
export const MAX_SAFE_CANVAS_PIXELS = 16_000_000;

export async function cropAndCompressImage(
  imageSrc: string,
  pixelCrop: Area,
  categoria: 'avatars' | 'logos' | 'grupos',
  originalFile: File,
  preloadedImage?: HTMLImageElement | null
): Promise<File> {
  const image = preloadedImage ?? (await loadImage(imageSrc));
  const initialMaxDimension = categoria === 'grupos' ? 1600 : AVATAR_MAX_DIMENSION;
  const targetMaxBytes =
    categoria === 'grupos' ? Math.floor(4.5 * 1024 * 1024) : AVATAR_MAX_TARGET_BYTES;
  const targetLabel = categoria === 'grupos' ? '4,5 MB' : '2,5 MB';

  const safeCropWidth = Math.max(1, pixelCrop.width);
  const safeCropHeight = Math.max(1, pixelCrop.height);
  const areaScaleCap = Math.min(
    1,
    Math.sqrt(MAX_SAFE_CANVAS_PIXELS / (safeCropWidth * safeCropHeight))
  );
  const baseScale = Math.min(
    areaScaleCap,
    initialMaxDimension / Math.max(safeCropWidth, safeCropHeight)
  );
  const scaleFactors = [1, 0.75, 0.55];
  const qualities = [0.88, 0.78, 0.68, 0.56, 0.45];

  // No iOS Safari, canvas.toBlob(..., 'image/webp') faz fallback silencioso para PNG.
  // Para avatars, sempre exportamos JPEG real para garantir compatibilidade e magic bytes válidos.
  const candidateMimes: ReadonlyArray<'image/webp' | 'image/jpeg'> =
    categoria === 'avatars' ? ['image/jpeg'] : ['image/webp', 'image/jpeg'];

  for (const factor of scaleFactors) {
    const scale = baseScale * factor;
    const targetWidth = Math.max(1, Math.round(pixelCrop.width * scale));
    const targetHeight = Math.max(1, Math.round(pixelCrop.height * scale));

    const canvas = document.createElement('canvas');
    canvas.width = targetWidth;
    canvas.height = targetHeight;

    const ctx = canvas.getContext('2d');
    if (!ctx) {
      throw new Error('Contexto 2D indisponível para recorte.');
    }

    // Preserva transparência de logos PNG quando dentro do limite seguro
    if (factor === 1 && categoria === 'logos' && originalFile.type === 'image/png') {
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
      const pngBlob = await canvasToBlob(canvas, 'image/png');
      if (pngBlob && pngBlob.type === 'image/png' && pngBlob.size <= targetMaxBytes) {
        return new File([pngBlob], 'logo.png', { type: 'image/png' });
      }
    }

    for (const mime of candidateMimes) {
      ctx.clearRect(0, 0, targetWidth, targetHeight);
      if (mime === 'image/jpeg') {
        ctx.fillStyle = '#FFFFFF';
        ctx.fillRect(0, 0, targetWidth, targetHeight);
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

      for (const q of qualities) {
        const blob = await canvasToBlob(canvas, mime, q);
        if (!blob) continue;

        const mimeMatches =
          mime === 'image/jpeg'
            ? blob.type === 'image/jpeg' || blob.type === ''
            : blob.type === mime;

        if (!mimeMatches) continue;
        if (blob.size <= targetMaxBytes) {
          const ext = mime === 'image/webp' ? 'webp' : 'jpg';
          return new File([blob], `imagem.${ext}`, { type: mime });
        }
      }
    }
  }

  throw new Error(
    `A imagem recortada excede o limite permitido (${targetLabel}). Escolha uma foto menor ou ajuste o recorte.`
  );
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
  const [preparedFile, setPreparedFile] = useState<File | null>(null);
  const [converting, setConverting] = useState(false);
  const [crop, setCrop] = useState({ x: 0, y: 0 });
  const [zoom, setZoom] = useState(1);
  const [croppedAreaPixels, setCroppedAreaPixels] = useState<Area | null>(null);
  const [processing, setProcessing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const loadedImageRef = useRef<HTMLImageElement | null>(null);

  useEffect(() => {
    if (!file) {
      setImageSrc(null);
      setPreparedFile(null);
      loadedImageRef.current = null;
      setConverting(false);
      setError(null);
      return;
    }

    let cancelled = false;
    let objectUrl: string | null = null;

    async function prepare() {
      setImageSrc(null);
      setPreparedFile(null);
      loadedImageRef.current = null;
      setCroppedAreaPixels(null);
      setCrop({ x: 0, y: 0 });
      setZoom(1);
      setError(null);

      let readyFile = file!;
      if (isHeicFile(readyFile)) {
        setConverting(true);
        try {
          readyFile = await convertHeicToJpeg(readyFile);
        } catch {
          if (!cancelled) {
            setError(
              'Não foi possível converter a imagem HEIC/HEIF. Tente selecionar uma foto em JPEG, PNG ou WebP.'
            );
            setConverting(false);
          }
          return;
        } finally {
          if (!cancelled) {
            setConverting(false);
          }
        }
      }

      if (cancelled) return;

      objectUrl = URL.createObjectURL(readyFile);
      setPreparedFile(readyFile);
      setImageSrc(objectUrl);

      void loadImage(objectUrl)
        .then((img) => {
          if (!cancelled) {
            loadedImageRef.current = img;
          }
        })
        .catch(() => {
          if (cancelled) return;
          if (objectUrl) {
            URL.revokeObjectURL(objectUrl);
            objectUrl = null;
          }
          loadedImageRef.current = null;
          setImageSrc(null);
          setPreparedFile(null);
          setError(
            'Falha ao carregar a imagem para recorte. Tente selecionar outro arquivo em JPEG, PNG ou WebP.'
          );
        });
    }

    void prepare();

    return () => {
      cancelled = true;
      if (objectUrl) {
        URL.revokeObjectURL(objectUrl);
      }
    };
  }, [file]);

  const onCropComplete = useCallback((_croppedArea: Area, croppedPixels: Area) => {
    setCroppedAreaPixels(croppedPixels);
  }, []);

  if (!file) return null;

  const maxMb = categoria === 'grupos' ? 5 : 3;

  async function handleConfirm() {
    if (!imageSrc || !croppedAreaPixels || !file) return;
    setProcessing(true);
    setError(null);
    try {
      const croppedFile = await cropAndCompressImage(
        imageSrc,
        croppedAreaPixels,
        categoria,
        preparedFile ?? file,
        loadedImageRef.current
      );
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

        <div className="relative w-full h-60 sm:h-72 rounded-xl overflow-hidden bg-slate-900 flex items-center justify-center">
          {converting ? (
            <p className="text-sm font-medium text-white">Convertendo imagem...</p>
          ) : imageSrc ? (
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
          ) : (
            <p className="px-4 text-center text-xs text-slate-300">
              Não foi possível exibir a pré-visualização da imagem.
            </p>
          )}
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
            disabled={processing || converting || !imageSrc}
            onChange={(e) => setZoom(Number(e.target.value))}
            className="w-full accent-primary disabled:opacity-50"
          />
        </div>

        {error && (
          <p
            role="alert"
            className="text-xs text-red-700 bg-red-50 border border-red-200 rounded-xl px-3 py-2"
          >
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
            disabled={processing || converting || !imageSrc || !croppedAreaPixels}
            className="min-h-[44px] rounded-xl bg-primary px-4 text-sm font-medium text-white hover:opacity-95 disabled:opacity-60"
          >
            {processing ? 'Processando...' : 'Aplicar recorte'}
          </button>
        </div>
      </div>
    </div>
  );
}
