import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, waitFor, cleanup } from '@testing-library/react';
import { ImageCropModal } from '../../components/ui/ImageCropModal';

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
});
