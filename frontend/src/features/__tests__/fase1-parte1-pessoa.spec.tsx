import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { PessoaFormPage } from '../pessoas/PessoaFormPage';

const mocks = vi.hoisted(() => ({
  auth: {
    contextoAtivo: {
      modo: 'LOCAL',
      papel_codigo: 'ADMIN_LOCAL',
      papel_nome: 'Admin Local',
      presbiterio_id: null,
      igreja_id: 'igreja-a',
      igreja_slug: 'igreja-a',
      nome_juventude: 'Juventude Local A',
      logo_url: null,
      cor_primaria: '#1E3A8A',
      celula_id: null,
      celula_nome: null,
    },
  },
  apiFetch: vi.fn().mockResolvedValue({ data: [] }),
}));

vi.mock('../../contexts/AuthContext', () => ({
  useAuth: () => mocks.auth,
}));

vi.mock('../../lib/api-client', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../lib/api-client')>();
  return {
    ...actual,
    apiFetch: (...args: unknown[]) => mocks.apiFetch(...args),
  };
});

afterEach(() => {
  cleanup();
});

describe('Fase 1 — Parte 1: PessoaFormPage campos condicionais, privacidade e LGPD', () => {
  it('exibe e oculta campos de cônjuge e batismo dinamicamente, além de aviso de privacidade e LGPD', () => {
    const client = new QueryClient();
    render(
      <QueryClientProvider client={client}>
        <MemoryRouter>
          <PessoaFormPage />
        </MemoryRouter>
      </QueryClientProvider>
    );

    // Inicialmente SOLTEIRO e Batizado = Não informado -> campos condicionais ocultos
    expect(screen.queryByPlaceholderText('Nome completo do cônjuge')).toBeNull();
    expect(screen.queryByLabelText('Data do batismo')).toBeNull();

    // Selecionar CASADO -> exibe campos de cônjuge
    fireEvent.change(screen.getByLabelText('Estado Civil'), { target: { value: 'CASADO' } });
    expect(screen.getByPlaceholderText('Nome completo do cônjuge')).toBeTruthy();
    expect(screen.getByLabelText('Cônjuge é convertido?')).toBeTruthy();

    // Voltar para SOLTEIRO -> oculta campos de cônjuge
    fireEvent.change(screen.getByLabelText('Estado Civil'), { target: { value: 'SOLTEIRO' } });
    expect(screen.queryByPlaceholderText('Nome completo do cônjuge')).toBeNull();

    // Selecionar Batizado = Sim -> exibe campos de batismo
    fireEvent.change(screen.getByLabelText('Batizado(a)?'), { target: { value: 'true' } });
    expect(screen.getByLabelText('Data do batismo')).toBeTruthy();
    expect(screen.getByLabelText('Local / Igreja do batismo')).toBeTruthy();

    // Aviso de privacidade nas anotações e aceite LGPD visível
    expect(
      screen.getByText(/estas anotações podem ser visualizadas pela própria pessoa no portal/i)
    ).toBeTruthy();
    expect(
      screen.getByText(/aceite de consentimento LGPD\/GDPR/i)
    ).toBeTruthy();
  });
});
