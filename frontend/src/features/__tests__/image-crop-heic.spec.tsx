import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, waitFor, cleanup } from '@testing-library/react';
import {
  AVATAR_MAX_TARGET_BYTES,
  cropAndCompressImage,
  ImageCropModal,
} from '../../components/ui/ImageCropModal';
import { normalizeImageDataUrl } from '../../lib/api-client';

const mockConvertHeicToJpeg = vi.fn();

vi.mock('../../lib/heic-converter', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../lib/heic-converter')>();
  return {
    ...actual,
    convertHeicToJpeg: (...args: unknown[]) => mockConvertHeicToJpeg(...args),
  };
});

vi.mock('react-easy-crop', () => ({
  default: ({ image }: { image: string }) => <div data-testid="mock-cropper" data-src={image} />,
}));

describe('ImageCropModal - suporte HEIC/HEIF e erros visíveis', () => {
  const originalImage = globalThis.Image;
  const originalCreateObjectURL = URL.createObjectURL;
  const originalRevokeObjectURL = URL.revokeObjectURL;

  beforeEach(() => {
    vi.clearAllMocks();
    URL.createObjectURL = vi.fn(() => 'blob:mock-url');
    URL.revokeObjectURL = vi.fn();

    globalThis.Image = class MockImage {
      onload: (() => void) | null = null;
      onerror: (() => void) | null = null;
      set src(_val: string) {
        setTimeout(() => this.onload?.(), 0);
      }
    } as unknown as typeof Image;
  });

  afterEach(() => {
    cleanup();
    globalThis.Image = originalImage;
    URL.createObjectURL = originalCreateObjectURL;
    URL.revokeObjectURL = originalRevokeObjectURL;
  });

  it('converte arquivo .heic sob demanda exibindo "Convertendo imagem..." antes do crop', async () => {
    let resolveConversion!: (f: File) => void;
    mockConvertHeicToJpeg.mockReturnValue(
      new Promise<File>((resolve) => {
        resolveConversion = resolve;
      })
    );

    const heicFile = new File(['heic-bytes'], 'foto-icloud.heic', { type: 'image/heic' });

    render(
      <ImageCropModal
        file={heicFile}
        aspect={1}
        categoria="avatars"
        onCancel={vi.fn()}
        onConfirm={vi.fn()}
      />
    );

    expect(screen.getByText('Convertendo imagem...')).toBeTruthy();

    resolveConversion(new File(['jpg-bytes'], 'foto-icloud.jpg', { type: 'image/jpeg' }));

    await waitFor(() => {
      expect(mockConvertHeicToJpeg).toHaveBeenCalledWith(heicFile);
      expect(screen.getByTestId('mock-cropper')).toBeTruthy();
    });
  });

  it('exibe mensagem clara quando a conversão HEIC falha', async () => {
    mockConvertHeicToJpeg.mockRejectedValue(new Error('Decode error'));

    const heicFile = new File(['bad'], 'corrompida.heic', { type: 'image/heic' });

    render(
      <ImageCropModal
        file={heicFile}
        aspect={1}
        categoria="avatars"
        onCancel={vi.fn()}
        onConfirm={vi.fn()}
      />
    );

    const alert = await screen.findByRole('alert');
    expect(alert.textContent).toContain('JPEG, PNG ou WebP');
    const confirmBtn = screen.getByRole('button', { name: 'Aplicar recorte' }) as HTMLButtonElement;
    expect(confirmBtn.disabled).toBe(true);
  });

  it('exibe erro amigável quando o carregamento da imagem falha (onerror)', async () => {
    globalThis.Image = class FailingImage {
      onload: (() => void) | null = null;
      onerror: (() => void) | null = null;
      set src(_val: string) {
        setTimeout(() => this.onerror?.(), 0);
      }
    } as unknown as typeof Image;

    const jpgFile = new File(['bad-jpg'], 'quebrada.jpg', { type: 'image/jpeg' });

    render(
      <ImageCropModal
        file={jpgFile}
        aspect={1}
        categoria="avatars"
        onCancel={vi.fn()}
        onConfirm={vi.fn()}
      />
    );

    const alert = await screen.findByRole('alert');
    expect(alert.textContent).toContain('Falha ao carregar a imagem para recorte');
    expect(screen.getByRole('button', { name: 'Cancelar' })).toBeTruthy();
  });

  it('cropAndCompressImage sempre gera JPEG válido para avatars (sem fallback falso de WebP)', async () => {
    const requestedMimes: string[] = [];
    const origGetContext = HTMLCanvasElement.prototype.getContext;
    const origToBlob = HTMLCanvasElement.prototype.toBlob;

    HTMLCanvasElement.prototype.getContext = vi.fn(() => ({
      clearRect: vi.fn(),
      fillRect: vi.fn(),
      drawImage: vi.fn(),
      fillStyle: '#FFFFFF',
    })) as unknown as typeof HTMLCanvasElement.prototype.getContext;

    HTMLCanvasElement.prototype.toBlob = vi.fn((cb: BlobCallback, mime?: string) => {
      requestedMimes.push(mime ?? '');
      if (mime === 'image/webp') {
        // Simula comportamento do iOS Safari que retorna PNG quando WebP é pedido
        cb(new Blob(['fake-png'], { type: 'image/png' }));
        return;
      }
      cb(new Blob(['fake-jpg'], { type: 'image/jpeg' }));
    });

    try {
      const result = await cropAndCompressImage(
        'blob:mock',
        { x: 0, y: 0, width: 2000, height: 2000 },
        'avatars',
        new File(['src'], 'foto.heic', { type: 'image/heic' })
      );

      expect(result.type).toBe('image/jpeg');
      expect(result.name).toBe('imagem.jpg');
      expect(requestedMimes).not.toContain('image/webp');
    } finally {
      HTMLCanvasElement.prototype.getContext = origGetContext;
      HTMLCanvasElement.prototype.toBlob = origToBlob;
    }
  });

  it('cropAndCompressImage reduz qualidade/escala até <= 2.5 MB e falha com erro claro se exceder', async () => {
    const origGetContext = HTMLCanvasElement.prototype.getContext;
    const origToBlob = HTMLCanvasElement.prototype.toBlob;

    HTMLCanvasElement.prototype.getContext = vi.fn(() => ({
      clearRect: vi.fn(),
      fillRect: vi.fn(),
      drawImage: vi.fn(),
      fillStyle: '#FFFFFF',
    })) as unknown as typeof HTMLCanvasElement.prototype.getContext;

    let attempts = 0;
    HTMLCanvasElement.prototype.toBlob = vi.fn((cb: BlobCallback) => {
      attempts += 1;
      const size = attempts < 4 ? AVATAR_MAX_TARGET_BYTES + 100_000 : 200_000;
      cb(new Blob([new Uint8Array(size)], { type: 'image/jpeg' }));
    });

    try {
      const okFile = await cropAndCompressImage(
        'blob:mock',
        { x: 0, y: 0, width: 2000, height: 2000 },
        'avatars',
        new File(['src'], 'foto.jpg', { type: 'image/jpeg' })
      );
      expect(okFile.size).toBeLessThanOrEqual(AVATAR_MAX_TARGET_BYTES);
      expect(attempts).toBe(4);

      // Todas as tentativas excedendo 2.5 MB
      HTMLCanvasElement.prototype.toBlob = vi.fn((cb: BlobCallback) => {
        cb(new Blob([new Uint8Array(AVATAR_MAX_TARGET_BYTES + 50_000)], { type: 'image/jpeg' }));
      });
      await expect(
        cropAndCompressImage(
          'blob:mock',
          { x: 0, y: 0, width: 2000, height: 2000 },
          'avatars',
          new File(['src'], 'gigante.jpg', { type: 'image/jpeg' })
        )
      ).rejects.toThrow('2,5 MB');
    } finally {
      HTMLCanvasElement.prototype.getContext = origGetContext;
      HTMLCanvasElement.prototype.toBlob = origToBlob;
    }
  });

  it('normalizeImageDataUrl remove charset e quebras de linha atendendo regex estrita do backend', () => {
    const raw = 'data:image/jpeg;charset=utf-8;base64,/9j/4AAQ\nSkZJRg==  ';
    const normalized = normalizeImageDataUrl(raw, 'image/jpeg');
    expect(normalized).toBe('data:image/jpeg;base64,/9j/4AAQSkZJRg==');
    expect(/^data:(image\/(?:jpeg|png|webp|svg\+xml));base64,([A-Za-z0-9+/=]+)$/.test(normalized)).toBe(
      true
    );
  });
});
