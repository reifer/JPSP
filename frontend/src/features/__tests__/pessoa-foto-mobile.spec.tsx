import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, waitFor, cleanup } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { PessoaFormPage } from '../pessoas/PessoaFormPage';

const mockRefreshSession = vi.fn().mockResolvedValue(undefined);
const mockGetPessoa = vi.fn();
const mockUpdatePessoa = vi.fn();
const mockUploadImagem = vi.fn();

vi.mock('../../contexts/AuthContext', () => ({
  useAuth: () => ({
    usuario: {
      id: 'user-1',
      pessoa_id: 'pessoa-1',
      email_login: 'lider@gaaj.local',
      nome_completo: 'Líder Teste',
      foto_url: '/uploads/avatars/antiga.webp',
    },
    contextoAtivo: {
      modo: 'LOCAL',
      igreja_id: 'ig-1',
      papel_codigo: 'LIDER_CELULA',
      nome_igreja: 'Igreja Local',
    },
    refreshSession: mockRefreshSession,
  }),
}));

vi.mock('../pessoas/pessoasApi', () => ({
  getPessoa: (...args: unknown[]) => mockGetPessoa(...args),
  updatePessoa: (...args: unknown[]) => mockUpdatePessoa(...args),
  createPessoa: vi.fn(),
  listCategorias: vi.fn().mockResolvedValue({ data: [] }),
}));

vi.mock('../../lib/api-client', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../lib/api-client')>();
  return {
    ...actual,
    apiFetch: vi.fn().mockResolvedValue({ data: [] }),
    uploadImagem: (...args: unknown[]) => mockUploadImagem(...args),
  };
});

vi.mock('../../components/ui/ImageCropModal', () => ({
  ImageCropModal: ({
    file,
    onConfirm,
    onCancel,
  }: {
    file: File | null;
    onConfirm: (f: File) => void;
    onCancel: () => void;
  }) =>
    file ? (
      <div data-testid="crop-modal">
        <button type="button" onClick={() => onConfirm(file)}>
          Confirmar recorte
        </button>
        <button type="button" onClick={onCancel}>
          Cancelar recorte
        </button>
      </div>
    ) : null,
}));

function renderPage(initialEntry: string) {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });

  return {
    queryClient,
    ...render(
      <QueryClientProvider client={queryClient}>
        <MemoryRouter initialEntries={[initialEntry]}>
          <Routes>
            <Route path="/pessoas/:id/editar" element={<PessoaFormPage />} />
            <Route path="/pessoas/nova" element={<PessoaFormPage />} />
            <Route path="/pessoas" element={<div>Lista Pessoas</div>} />
          </Routes>
        </MemoryRouter>
      </QueryClientProvider>
    ),
  };
}

describe('PessoaFormPage - foto mobile e persistência imediata', () => {
  afterEach(() => {
    cleanup();
  });

  beforeEach(() => {
    vi.clearAllMocks();
    mockGetPessoa.mockResolvedValue({
      data: {
        id: 'pessoa-1',
        igreja_id: 'ig-1',
        foto_url: '/uploads/avatars/antiga.webp',
        nome_completo: 'Líder Teste',
        genero: 'MASCULINO',
        estado_civil: 'SOLTEIRO',
        categoria_ids: [],
        celulas_lideradas_ids: [],
      },
    });
    mockUploadImagem.mockResolvedValue({
      data: { url: '/uploads/avatars/nova.webp' },
    });
    mockUpdatePessoa.mockResolvedValue({
      data: { id: 'pessoa-1', foto_url: '/uploads/avatars/nova.webp' },
    });
  });

  it('persiste foto imediatamente na autoedição e não reverte em refetch posterior', async () => {
    const { queryClient } = renderPage('/pessoas/pessoa-1/editar');

    await waitFor(() => {
      const img = screen.getByRole('img', { name: 'Líder Teste' });
      expect(img.getAttribute('src')).toContain('/uploads/avatars/antiga.webp');
    });

    const input = document.querySelector('input[type="file"][accept="image/*"]') as HTMLInputElement;
    const file = new File(['fake'], 'avatar.webp', { type: 'image/webp' });
    fireEvent.change(input, { target: { files: [file] } });

    const confirmBtn = await screen.findByRole('button', { name: 'Confirmar recorte' });
    fireEvent.click(confirmBtn);

    await waitFor(() => {
      expect(mockUploadImagem).toHaveBeenCalledWith(file, 'avatars');
      expect(mockUpdatePessoa).toHaveBeenCalledWith('pessoa-1', {
        foto_url: '/uploads/avatars/nova.webp',
      });
      expect(mockRefreshSession).toHaveBeenCalledTimes(1);
    });

    expect(screen.getByText('Foto atualizada com sucesso.')).toBeTruthy();
    expect(screen.getByRole('img', { name: 'Líder Teste' }).getAttribute('src')).toContain(
      '/uploads/avatars/nova.webp'
    );

    // Simula refetch retornando foto antiga (ex.: retorno da câmera/galeria no mobile)
    await queryClient.invalidateQueries({ queryKey: ['pessoas', 'detail', 'pessoa-1'] });
    await waitFor(() => expect(mockGetPessoa.mock.calls.length).toBeGreaterThanOrEqual(2));

    expect(screen.getByRole('img', { name: 'Líder Teste' }).getAttribute('src')).toContain(
      '/uploads/avatars/nova.webp'
    );
  });

  it('na criação (!isEdit) apenas carrega no estado local sem chamar updatePessoa', async () => {
    renderPage('/pessoas/nova');

    const input = document.querySelector('input[type="file"][accept="image/*"]') as HTMLInputElement;
    const file = new File(['fake'], 'avatar.webp', { type: 'image/webp' });
    fireEvent.change(input, { target: { files: [file] } });

    const confirmBtn = await screen.findByRole('button', { name: 'Confirmar recorte' });
    fireEvent.click(confirmBtn);

    await waitFor(() => {
      expect(mockUploadImagem).toHaveBeenCalledWith(file, 'avatars');
    });

    expect(mockUpdatePessoa).not.toHaveBeenCalled();
    expect(
      screen.getByText('Foto carregada. Clique em Salvar para concluir o cadastro.')
    ).toBeTruthy();
  });
});
