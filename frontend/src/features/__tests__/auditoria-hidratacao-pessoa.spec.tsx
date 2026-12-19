import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, waitFor, cleanup } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { PessoaFormPage } from '../pessoas/PessoaFormPage';

const mockGetPessoa = vi.fn();
const mockUpdatePessoa = vi.fn();

vi.mock('../../contexts/AuthContext', () => ({
  useAuth: () => ({
    usuario: {
      id: 'admin-1',
      pessoa_id: 'pessoa-admin',
      email_login: 'admin@gaaj.local',
      nome_completo: 'Admin Local',
    },
    contextoAtivo: {
      modo: 'LOCAL',
      igreja_id: 'ig-1',
      papel_codigo: 'ADMIN_LOCAL',
      nome_igreja: 'Igreja Local',
    },
    refreshSession: vi.fn(),
  }),
}));

vi.mock('../pessoas/pessoasApi', () => ({
  getPessoa: (...args: unknown[]) => mockGetPessoa(...args),
  updatePessoa: (...args: unknown[]) => mockUpdatePessoa(...args),
  createPessoa: vi.fn(),
  listCategorias: vi.fn().mockResolvedValue({
    data: [{ id: 'cat-1', nome: 'Líder', escopo: 'PRESBITERIO' }],
  }),
}));

vi.mock('../../lib/api-client', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../lib/api-client')>();
  return {
    ...actual,
    apiFetch: vi.fn().mockResolvedValue({
      data: [{ id: 'cel-1', nome: 'Amplie I' }],
    }),
  };
});

vi.mock('../../components/ui/ImageCropModal', () => ({
  ImageCropModal: () => null,
}));

function renderEditPage(pessoaId: string) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={qc}>
      <MemoryRouter initialEntries={[`/pessoas/${pessoaId}/editar`]}>
        <Routes>
          <Route path="/pessoas/:id/editar" element={<PessoaFormPage />} />
          <Route path="/pessoas" element={<div>Lista Pessoas</div>} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>
  );
}

describe('PessoaFormPage - auditoria de hidratação e preservação de vínculos', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockUpdatePessoa.mockResolvedValue({ data: { id: 'p-1' } });
  });

  afterEach(() => {
    cleanup();
  });

  it('alterar apenas e-mail/telefone preserva vínculos sem enviar arrays/perfil não tocados', async () => {
    mockGetPessoa.mockResolvedValue({
      data: {
        id: 'p-1',
        igreja_id: 'ig-1',
        nome_completo: 'Líder Teste',
        email: 'antigo@gaaj.local',
        telefone: '11911112222',
        genero: 'MASCULINO',
        estado_civil: 'SOLTEIRO',
        possuiUsuario: true,
        usuarioEmail: 'antigo@gaaj.local',
        perfilAcesso: 'LIDER_CELULA',
        categoria_ids: ['cat-1'],
        celulas_lideradas_ids: ['cel-1'],
        anotacoes_publicas: 'Nota pública',
        anotacoes_privadas: 'Nota privada',
      },
    });

    renderEditPage('p-1');

    const emailInput = (await screen.findByDisplayValue('antigo@gaaj.local')) as HTMLInputElement;
    expect(
      screen.getByText('Alterar este e-mail também atualiza o e-mail de login do usuário.')
    ).toBeTruthy();
    fireEvent.change(emailInput, { target: { value: 'novo@gaaj.local' } });

    const saveBtn = screen.getByRole('button', { name: 'Salvar' });
    fireEvent.click(saveBtn);

    await waitFor(() => expect(mockUpdatePessoa).toHaveBeenCalledTimes(1));

    const [, payload] = mockUpdatePessoa.mock.calls[0] as [string, Record<string, unknown>];
    expect(payload.email).toBe('novo@gaaj.local');
    expect(payload).not.toHaveProperty('categoria_ids');
    expect(payload).not.toHaveProperty('celulas_lideradas_ids');
    expect(payload).not.toHaveProperty('perfilAcesso');
  });

  it('líder legado sem grupo: permite salvar telefone simples e bloqueia apenas ao alterar perfil/liderança sem grupo', async () => {
    mockGetPessoa.mockResolvedValue({
      data: {
        id: 'p-legado',
        igreja_id: 'ig-1',
        nome_completo: 'Líder Legado',
        email: 'legado@gaaj.local',
        telefone: '11933334444',
        genero: 'NAO_INFORMADO',
        estado_civil: 'SOLTEIRO',
        possuiUsuario: true,
        usuarioEmail: 'legado@gaaj.local',
        perfilAcesso: 'LIDER_CELULA',
        categoria_ids: [],
        celulas_lideradas_ids: [],
      },
    });

    renderEditPage('p-legado');

    const telInput = (await screen.findByDisplayValue('11933334444')) as HTMLInputElement;
    fireEvent.change(telInput, { target: { value: '11955556666' } });

    fireEvent.click(screen.getByRole('button', { name: 'Salvar' }));
    await waitFor(() => expect(mockUpdatePessoa).toHaveBeenCalledTimes(1));

    cleanup();
    vi.clearAllMocks();

    mockGetPessoa.mockResolvedValue({
      data: {
        id: 'p-membro',
        igreja_id: 'ig-1',
        nome_completo: 'Membro Promovido',
        email: 'membro@gaaj.local',
        genero: 'NAO_INFORMADO',
        estado_civil: 'SOLTEIRO',
        possuiUsuario: true,
        usuarioEmail: 'membro@gaaj.local',
        perfilAcesso: 'MEMBRO',
        categoria_ids: [],
        celulas_lideradas_ids: [],
      },
    });

    renderEditPage('p-membro');
    const selectPerfil = (await screen.findByLabelText(/Perfil de Acesso \(promoção \/ papel\)/i)) as HTMLSelectElement;
    fireEvent.change(selectPerfil, { target: { value: 'LIDER_CELULA' } });
    fireEvent.click(screen.getByRole('button', { name: 'Salvar' }));

    const alerts = await screen.findAllByRole('alert');
    expect(alerts.some((a) => a.textContent?.includes('Selecione ao menos um grupo'))).toBe(true);
    expect(mockUpdatePessoa).not.toHaveBeenCalled();
  });

  it('permite habilitar acesso posterior em membro sem e-mail inicial enviando email + criarAcesso + perfilAcesso', async () => {
    mockGetPessoa.mockResolvedValue({
      data: {
        id: 'p-sem-acesso',
        igreja_id: 'ig-1',
        nome_completo: 'Membro Sem Acesso',
        email: null,
        genero: 'NAO_INFORMADO',
        estado_civil: 'SOLTEIRO',
        possuiUsuario: false,
        categoria_ids: [],
        celulas_lideradas_ids: [],
      },
    });

    renderEditPage('p-sem-acesso');

    await screen.findByDisplayValue('Membro Sem Acesso');

    const checkbox = await screen.findByRole('checkbox', {
      name: /Conceder acesso ao sistema/i,
    });
    fireEvent.click(checkbox);

    expect(
      await screen.findByText('Preencha o campo E-mail acima para habilitar o acesso.')
    ).toBeTruthy();

    const emailInput = document.querySelector('input[type="email"]') as HTMLInputElement;
    fireEvent.change(emailInput, { target: { value: 'acesso.depois@gaaj.local' } });
    fireEvent.click(screen.getByRole('button', { name: 'Salvar' }));

    await waitFor(() => expect(mockUpdatePessoa).toHaveBeenCalledTimes(1));
    const [, payload] = mockUpdatePessoa.mock.calls[0] as [string, Record<string, unknown>];
    expect(payload.email).toBe('acesso.depois@gaaj.local');
    expect(payload.criarAcesso).toBe(true);
    expect(payload.perfilAcesso).toBe('MEMBRO');
  });
});
