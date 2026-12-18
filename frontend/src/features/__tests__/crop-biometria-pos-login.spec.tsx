import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { BiometriaButton } from '../../components/layout/BiometriaButton';
import { ImageCropModal } from '../../components/ui/ImageCropModal';

const mocks = vi.hoisted(() => ({
  setBiometriaHabilitadaState: vi.fn(),
  apiFetch: vi.fn(),
  criarCredencialWebAuthn: vi.fn(),
  saveBiometriaLocal: vi.fn(),
  getBiometriaLocal: vi.fn(),
}));

vi.mock('../../contexts/AuthContext', () => ({
  useAuth: () => ({
    usuario: {
      id: 'u-1',
      pessoa_id: 'p-1',
      nome_completo: 'Usuário Teste',
      email_login: 'usuario@lighthouse.org',
      foto_url: null,
      precisa_trocar_senha: false,
      biometria_habilitada: false,
      is_global_admin: false,
    },
    setBiometriaHabilitadaState: mocks.setBiometriaHabilitadaState,
  }),
}));

vi.mock('../../lib/api-client', () => ({
  apiFetch: mocks.apiFetch,
}));

vi.mock('../../lib/webauthn', () => ({
  clearBiometriaLocal: vi.fn(),
  criarCredencialWebAuthn: mocks.criarCredencialWebAuthn,
  formatWebAuthnError: (e: unknown) => (e instanceof Error ? e.message : 'Erro'),
  getBiometriaLocal: mocks.getBiometriaLocal,
  isModoBiometriaDevFrontend: () => false,
  isWebAuthnSuportado: () => true,
  saveBiometriaLocal: mocks.saveBiometriaLocal,
}));

vi.mock('react-easy-crop', () => ({
  default: () => <div data-testid="mock-cropper" />,
}));

describe('ImageCropModal e BiometriaButton pós-login', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    sessionStorage.clear();
    mocks.getBiometriaLocal.mockReturnValue(null);
    if (!URL.createObjectURL) {
      Object.defineProperty(URL, 'createObjectURL', {
        writable: true,
        value: vi.fn(() => 'blob:mock-url'),
      });
    } else {
      vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:mock-url');
    }
    if (!URL.revokeObjectURL) {
      Object.defineProperty(URL, 'revokeObjectURL', {
        writable: true,
        value: vi.fn(),
      });
    } else {
      vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => {});
    }
  });

  afterEach(() => {
    cleanup();
  });

  it('BiometriaButton abre prompt pós-login automaticamente e registra biometria ao confirmar', async () => {
    sessionStorage.setItem('jpsp_prompt_biometria_pos_login', '1');
    mocks.apiFetch
      .mockResolvedValueOnce({ desafio_id: 'des-1', challenge: 'abc' })
      .mockResolvedValueOnce({ ok: true });
    mocks.criarCredencialWebAuthn.mockResolvedValue({
      credencial_id: 'cred-123',
      clientDataJSON: 'cdj',
      attestationObject: 'ao',
    });

    render(<BiometriaButton />);

    expect(
      await screen.findByText(/Deseja habilitar a biometria neste dispositivo/i)
    ).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'Habilitar Biometria' }));

    await waitFor(() => {
      expect(mocks.setBiometriaHabilitadaState).toHaveBeenCalledWith(true);
      expect(mocks.saveBiometriaLocal).toHaveBeenCalledWith({
        email: 'usuario@lighthouse.org',
        credencial_id: 'cred-123',
        modo_dev: undefined,
      });
    });
  });

  it('ImageCropModal renderiza controles de recorte e dispara onCancel ao cancelar', () => {
    const onCancel = vi.fn();
    const onConfirm = vi.fn();
    const file = new File(['abc'], 'foto.png', { type: 'image/png' });

    render(
      <ImageCropModal
        file={file}
        aspect={1}
        categoria="avatars"
        title="Recortar foto"
        onCancel={onCancel}
        onConfirm={onConfirm}
      />
    );

    expect(screen.getByRole('dialog', { name: 'Recortar foto' })).toBeTruthy();
    expect(screen.getByTestId('mock-cropper')).toBeTruthy();
    expect(screen.getByText(/máx\. 3 MB/i)).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'Cancelar' }));
    expect(onCancel).toHaveBeenCalledTimes(1);
  });
});
