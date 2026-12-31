import { useState } from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Badge } from '../../components/ui/Badge';
import { Button } from '../../components/ui/Button';
import { ConfirmDeleteModal } from '../../components/ui/ConfirmDeleteModal';
import { DrawerDialog } from '../../components/ui/DrawerDialog';
import { FormField } from '../../components/ui/FormField';
import { ModalDialog } from '../../components/ui/ModalDialog';
import { TabPanel, Tabs } from '../../components/ui/Tabs';
import { BottomNav } from '../../components/layout/BottomNav';
import { LoginPage } from '../auth/LoginPage';
import { ForgotPasswordPage } from '../auth/ForgotPasswordPage';
import { TransferirCelulaModal } from '../pessoas/TransferirCelulaModal';
import { TransacoesPage } from '../financeiro/TransacoesPage';

const mocks = vi.hoisted(() => ({
  login: vi.fn(),
  apiFetch: vi.fn(),
  listCelulas: vi.fn(),
  transferirCelula: vi.fn(),
  listTransacoes: vi.fn(),
  listContas: vi.fn(),
  listCategorias: vi.fn(),
  contextoAtivo: {
    modo: 'LOCAL' as 'PRESBITERIO' | 'LOCAL',
    igreja_id: 'ig-1',
    igreja_slug: 'vila-nova',
    nome_igreja: 'IPR Vila Nova',
    nome_juventude: 'GAAJ',
    cor_primaria: '#1E3A8A',
    papel_codigo: 'ADMIN_LOCAL',
    designacoes: ['FINANCEIRO'] as string[],
    celula_id: null as string | null,
  },
}));

vi.mock('../../contexts/AuthContext', () => ({
  useAuth: () => ({
    usuario: {
      id: 'u-1',
      pessoa_id: 'p-1',
      nome_completo: 'Usuario Teste',
      email: 'teste@gaaj.org',
      foto_url: null,
      papel_codigo: 'ADMIN_LOCAL',
    },
    contextoAtivo: mocks.contextoAtivo,
    login: mocks.login,
    selecionarContexto: vi.fn(),
    logout: vi.fn(),
  }),
}));

vi.mock('../../lib/api-client', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../lib/api-client')>();
  return {
    ...actual,
    apiFetch: mocks.apiFetch,
  };
});

vi.mock('../grupos/celulasApi', () => ({
  listCelulas: mocks.listCelulas,
}));

vi.mock('../pessoas/pessoasApi', () => ({
  transferirCelula: mocks.transferirCelula,
}));

vi.mock('../financeiro/financeiroApi', async () => {
  const actual = await vi.importActual<typeof import('../financeiro/financeiroApi')>('../financeiro/financeiroApi');
  return {
    ...actual,
    financeiroApi: {
      ...actual.financeiroApi,
      listTransacoes: mocks.listTransacoes,
      listContas: mocks.listContas,
      listCategorias: mocks.listCategorias,
    },
  };
});

function renderWithQuery(ui: React.ReactElement) {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter>{ui}</MemoryRouter>
    </QueryClientProvider>
  );
}

describe('PR-12 [P2] — Acessibilidade Sistêmica WCAG 2.1 A/AA & Primitivas de UI', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    document.body.style.overflow = '';
  });

  afterEach(() => {
    cleanup();
    document.body.style.overflow = '';
  });

  it('ModalDialog implementa role="dialog", aria-modal, aria-labelledby, scroll lock, focus trap (Tab/Shift+Tab), Escape e devolução de foco', async () => {
    const user = userEvent.setup();

    function Harness() {
      const [open, setOpen] = useState(false);
      const [nestedOpen, setNestedOpen] = useState(false);
      return (
        <div>
          <Button type="button" onClick={() => setOpen(true)}>
            Abrir modal
          </Button>
          <ModalDialog
            open={open}
            onClose={() => setOpen(false)}
            title="Detalhes do Membro"
            description="Revise os dados antes de confirmar."
            footer={
              <>
                <Button type="button" variant="secondary" onClick={() => setOpen(false)}>
                  Cancelar
                </Button>
                <Button type="button" variant="primary" onClick={() => setNestedOpen(true)}>
                  Abrir secundário
                </Button>
              </>
            }
          >
            <input aria-label="Campo interno" type="text" />
          </ModalDialog>
          <ModalDialog
            open={nestedOpen}
            onClose={() => setNestedOpen(false)}
            title="Confirmar ação"
          >
            <Button type="button" onClick={() => setNestedOpen(false)}>
              Confirmar
            </Button>
          </ModalDialog>
        </div>
      );
    }

    render(<Harness />);
    const trigger = screen.getByRole('button', { name: 'Abrir modal' });
    trigger.focus();
    expect(document.activeElement).toBe(trigger);

    await user.click(trigger);

    const dialog = screen.getByRole('dialog', { name: 'Detalhes do Membro' });
    expect(dialog.getAttribute('aria-modal')).toBe('true');
    const labelledBy = dialog.getAttribute('aria-labelledby');
    expect(labelledBy).toBeTruthy();
    expect(document.getElementById(labelledBy!)?.textContent).toBe('Detalhes do Membro');
    expect(document.body.style.overflow).toBe('hidden');

    // Focus trap: Tab e Shift+Tab ciclam dentro do diálogo
    const input = screen.getByLabelText('Campo interno');
    const cancelar = screen.getByRole('button', { name: 'Cancelar' });
    const abrirSecundario = screen.getByRole('button', { name: 'Abrir secundário' });

    expect(document.activeElement).toBe(input);
    await user.tab();
    expect(document.activeElement).toBe(cancelar);
    await user.tab();
    expect(document.activeElement).toBe(abrirSecundario);
    await user.tab();
    expect(document.activeElement).toBe(input);
    await user.tab({ shift: true });
    expect(document.activeElement).toBe(abrirSecundario);

    // Diálogo aninhado preserva scroll lock até ambos fecharem
    await user.click(abrirSecundario);
    const nestedDialog = screen.getByRole('dialog', { name: 'Confirmar ação' });
    expect(nestedDialog).toBeTruthy();
    expect(document.body.style.overflow).toBe('hidden');

    await user.keyboard('{Escape}');
    expect(screen.queryByRole('dialog', { name: 'Confirmar ação' })).toBeNull();
    expect(document.body.style.overflow).toBe('hidden');

    // Escape no primeiro modal fecha e devolve o foco ao botão disparador
    await user.keyboard('{Escape}');
    expect(screen.queryByRole('dialog', { name: 'Detalhes do Membro' })).toBeNull();
    expect(document.body.style.overflow).toBe('');
    expect(document.activeElement).toBe(trigger);
  });

  it('ConfirmDeleteModal e DrawerDialog respeitam role="dialog", aria-modal e fechamento por Escape', async () => {
    const user = userEvent.setup();
    const onConfirm = vi.fn();

    function Harness() {
      const [delOpen, setDelOpen] = useState(false);
      const [drawerOpen, setDrawerOpen] = useState(false);
      return (
        <div>
          <Button type="button" onClick={() => setDelOpen(true)}>
            Excluir item
          </Button>
          <Button
            type="button"
            aria-expanded={drawerOpen}
            aria-haspopup="dialog"
            onClick={() => setDrawerOpen(true)}
          >
            Abrir gaveta
          </Button>
          <ConfirmDeleteModal
            open={delOpen}
            title="Excluir registro"
            description="Esta ação remove o registro."
            onConfirm={onConfirm}
            onCancel={() => setDelOpen(false)}
          />
          <DrawerDialog
            open={drawerOpen}
            onClose={() => setDrawerOpen(false)}
            title="Filtros rápidos"
            placement="right"
          >
            <Button type="button" onClick={() => setDrawerOpen(false)}>
              Aplicar
            </Button>
          </DrawerDialog>
        </div>
      );
    }

    render(<Harness />);

    const delTrigger = screen.getByRole('button', { name: 'Excluir item' });
    await user.click(delTrigger);
    expect(screen.getByRole('dialog', { name: 'Excluir registro' }).getAttribute('aria-modal')).toBe('true');
    await user.keyboard('{Escape}');
    expect(screen.queryByRole('dialog', { name: 'Excluir registro' })).toBeNull();
    expect(document.activeElement).toBe(delTrigger);

    const drawerTrigger = screen.getByRole('button', { name: 'Abrir gaveta' });
    expect(drawerTrigger.getAttribute('aria-expanded')).toBe('false');
    await user.click(drawerTrigger);
    expect(drawerTrigger.getAttribute('aria-expanded')).toBe('true');
    expect(screen.getByRole('dialog', { name: 'Filtros rápidos' }).getAttribute('aria-modal')).toBe('true');
    await user.keyboard('{Escape}');
    expect(screen.queryByRole('dialog', { name: 'Filtros rápidos' })).toBeNull();
    expect(drawerTrigger.getAttribute('aria-expanded')).toBe('false');
    expect(document.activeElement).toBe(drawerTrigger);
  });

  it('BottomNav abre DrawerDialog com aria-expanded e fecha com Escape', async () => {
    const user = userEvent.setup();
    renderWithQuery(<BottomNav />);

    const maisBtn = screen.getByRole('button', { name: /Mais/i });
    expect(maisBtn.getAttribute('aria-expanded')).toBe('false');
    await user.click(maisBtn);
    expect(maisBtn.getAttribute('aria-expanded')).toBe('true');
    expect(screen.getByRole('dialog', { name: 'Mais Módulos' })).toBeTruthy();

    await user.keyboard('{Escape}');
    expect(screen.queryByRole('dialog', { name: 'Mais Módulos' })).toBeNull();
    expect(maisBtn.getAttribute('aria-expanded')).toBe('false');
  });

  it('Tabs (tablist e filter), FormField, Button e Badge expõem semântica ARIA e tokens consistentes', async () => {
    const user = userEvent.setup();

    function Harness() {
      const [tab, setTab] = useState('geral');
      const [filter, setFilter] = useState('todos');
      return (
        <div>
          <Tabs
            idPrefix="perfil"
            ariaLabel="Seções do perfil"
            activeKey={tab}
            onChange={setTab}
            items={[
              { key: 'geral', label: 'Geral' },
              { key: 'notas', label: 'Notas' },
              { key: 'historico', label: 'Histórico' },
            ]}
          />
          <TabPanel id="perfil-panel-geral" tabId="perfil-tab-geral" active={tab === 'geral'}>
            Conteúdo Geral
          </TabPanel>
          <TabPanel id="perfil-panel-notas" tabId="perfil-tab-notas" active={tab === 'notas'}>
            Conteúdo Notas
          </TabPanel>
          <TabPanel id="perfil-panel-historico" tabId="perfil-tab-historico" active={tab === 'historico'}>
            Conteúdo Histórico
          </TabPanel>

          <Tabs
            variant="filter"
            ariaLabel="Filtros de status"
            activeKey={filter}
            onChange={setFilter}
            items={[
              { key: 'todos', label: 'Todos' },
              { key: 'ativos', label: 'Ativos' },
            ]}
          />

          <FormField id="campo-email" label="E-mail" error="E-mail inválido">
            <input type="email" />
          </FormField>

          <Badge variant="primary">ATIVO</Badge>
          <Button type="button">Salvar</Button>
        </div>
      );
    }

    render(<Harness />);

    const tabGeral = screen.getByRole('tab', { name: 'Geral' });
    const tabNotas = screen.getByRole('tab', { name: 'Notas' });
    const tabHistorico = screen.getByRole('tab', { name: 'Histórico' });
    expect(tabGeral.getAttribute('aria-selected')).toBe('true');

    tabGeral.focus();
    await user.keyboard('{ArrowRight}');
    expect(document.activeElement).toBe(tabNotas);
    expect(tabNotas.getAttribute('aria-selected')).toBe('true');
    expect(screen.getByText('Conteúdo Notas')).toBeTruthy();

    await user.keyboard('{End}');
    expect(document.activeElement).toBe(tabHistorico);
    expect(tabHistorico.getAttribute('aria-selected')).toBe('true');

    await user.keyboard('{Home}');
    expect(document.activeElement).toBe(tabGeral);

    const filterAtivos = screen.getByRole('button', { name: 'Ativos' });
    expect(filterAtivos.getAttribute('aria-pressed')).toBe('false');
    await user.click(filterAtivos);
    expect(filterAtivos.getAttribute('aria-pressed')).toBe('true');

    const emailInput = screen.getByLabelText('E-mail');
    expect(emailInput.getAttribute('aria-invalid')).toBe('true');
    const errorEl = screen.getByRole('alert');
    expect(errorEl.textContent).toBe('E-mail inválido');
    expect(emailInput.getAttribute('aria-describedby')).toBe(errorEl.id);

    const badge = screen.getByText('ATIVO');
    expect(badge.className).toContain('bg-primary/10');
    expect(badge.className).toContain('text-primary');

    const btn = screen.getByRole('button', { name: 'Salvar' });
    expect(btn.className).toContain('min-h-[44px]');
  });

  it('Erros em LoginPage, ForgotPasswordPage e TransferirCelulaModal usam role="alert"', async () => {
    mocks.login.mockRejectedValueOnce(new Error('Credenciais inválidas'));
    renderWithQuery(<LoginPage />);

    fireEvent.change(screen.getByLabelText(/E-mail/i), { target: { value: 'a@b.com' } });
    fireEvent.change(screen.getByLabelText(/^Senha$/i), { target: { value: '123456' } });
    fireEvent.click(screen.getByRole('button', { name: /Entrar/i }));

    await waitFor(() => {
      const alert = screen.getByRole('alert');
      expect(alert.textContent).toContain('Credenciais inválidas');
    });

    cleanup();

    mocks.apiFetch.mockRejectedValueOnce(new Error('Falha no envio'));
    renderWithQuery(<ForgotPasswordPage />);
    fireEvent.change(screen.getByLabelText(/E-mail/i), { target: { value: 'a@b.com' } });
    fireEvent.click(screen.getByRole('button', { name: /Enviar link/i }));

    await waitFor(() => {
      const alert = screen.getByRole('alert');
      expect(alert.textContent).toContain('Falha no envio');
    });

    cleanup();

    mocks.listCelulas.mockResolvedValueOnce({ data: [{ id: 'c-2', nome: 'Célula Sul' }] });
    mocks.transferirCelula.mockRejectedValueOnce(new Error('Falha ao transferir'));
    renderWithQuery(
      <TransferirCelulaModal
        open={true}
        pessoaId="p-1"
        pessoaNome="Maria"
        igrejaId="ig-1"
        celulaAtualId="c-1"
        onClose={vi.fn()}
        onSuccess={vi.fn()}
      />
    );
    await waitFor(() => {
      expect(screen.getByRole('dialog', { name: 'Transferir de Grupo' })).toBeTruthy();
    });
    const select = await screen.findByLabelText(/Grupo de destino/i);
    fireEvent.change(select, { target: { value: 'c-2' } });
    fireEvent.click(screen.getByRole('button', { name: /Confirmar transferência/i }));
    await waitFor(() => {
      const alert = screen.getByRole('alert');
      expect(alert.textContent).toContain('Falha ao transferir');
    });
  });

  it('Card mobile em TransacoesPage usa <button type="button" aria-expanded> operável por teclado', async () => {
    mocks.listTransacoes.mockResolvedValueOnce({
      data: [
        {
          id: 'tx-1',
          tipo: 'DESPESA',
          descricao: 'Energia Elétrica',
          valor: 150,
          data_vencimento: '2026-12-20',
          status: 'PENDENTE',
          conta_id: 'c-1',
          conta_nome: 'Caixa',
          categoria_id: 'cat-1',
          categoria_nome: 'Utilidades',
        },
      ],
      total: 1,
      page: 1,
      per_page: 50,
    });
    mocks.listContas.mockResolvedValueOnce([{ id: 'c-1', nome: 'Caixa', saldo_atual: 100 }]);
    mocks.listCategorias.mockResolvedValueOnce([{ id: 'cat-1', nome: 'Utilidades', tipo: 'DESPESA' }]);

    renderWithQuery(<TransacoesPage />);

    const cardBtn = await screen.findByRole('button', { name: /Energia Elétrica/i });
    expect(cardBtn.tagName).toBe('BUTTON');
    expect(cardBtn.getAttribute('aria-expanded')).toBe('false');

    fireEvent.click(cardBtn);
    expect(cardBtn.getAttribute('aria-expanded')).toBe('true');
    expect(cardBtn.getAttribute('aria-controls')).toBe('tx-mobile-panel-tx-1');
  });
});
