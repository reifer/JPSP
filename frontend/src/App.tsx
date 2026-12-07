import { Navigate, Route, Routes, useLocation } from 'react-router-dom';
import { AppShell } from './components/layout/AppShell';
import { AuthProvider, useAuth } from './contexts/AuthContext';
import { TenantThemeProvider } from './contexts/TenantThemeContext';
import { ForceChangePasswordPage } from './features/auth/ForceChangePasswordPage';
import { ForgotPasswordPage } from './features/auth/ForgotPasswordPage';
import { LoginPage } from './features/auth/LoginPage';
import { IgrejasAdminPage } from './features/core/IgrejasAdminPage';
import { AniversariantesPage } from './features/pessoas/AniversariantesPage';
import { AutocadastroPublicoPage } from './features/pessoas/AutocadastroPublicoPage';
import { PessoaFormPage } from './features/pessoas/PessoaFormPage';
import { PessoaHistoricoPage } from './features/pessoas/PessoaHistoricoPage';
import { PessoaRelatoriosPage } from './features/pessoas/PessoaRelatoriosPage';
import { PessoaTaxonomiasPage } from './features/pessoas/PessoaTaxonomiasPage';
import { PessoasLayout } from './features/pessoas/PessoasLayout';
import { PessoasListPage } from './features/pessoas/PessoasListPage';
import { CelulaCategoriasPage } from './features/grupos/CelulaCategoriasPage';
import { CelulaDetailPage } from './features/grupos/CelulaDetailPage';
import { CelulaFormPage } from './features/grupos/CelulaFormPage';
import { CelulaRelatoriosPage } from './features/grupos/CelulaRelatoriosPage';
import { CelulasLayout } from './features/grupos/CelulasLayout';
import { CelulasListPage } from './features/grupos/CelulasListPage';
import { AgendaLayout } from './features/agenda/AgendaLayout';
import { CalendarioPage } from './features/agenda/CalendarioPage';
import { EventoDetailPage } from './features/agenda/EventoDetailPage';
import { EventosHubPage } from './features/agenda/EventosHubPage';
import { MuraisPage } from './features/agenda/MuraisPage';
import { AcompanhamentosPage } from './features/ensino/AcompanhamentosPage';
import { EnsinoLayout } from './features/ensino/EnsinoLayout';
import { EscolasPage } from './features/ensino/EscolasPage';
import { EstudosPage } from './features/ensino/EstudosPage';
import { TurmaDetailPage } from './features/ensino/TurmaDetailPage';
import { TurmasPage } from './features/ensino/TurmasPage';
import {
  CategoriasPage,
  CentrosCustosPage,
  ContasPage,
  ContatosPage,
} from './features/financeiro/CadastrosFinanceirosPages';
import { FinanceiroHistoricoPage } from './features/financeiro/FinanceiroHistoricoPage';
import { FinanceiroLayout } from './features/financeiro/FinanceiroLayout';
import { FinanceiroOverviewPage } from './features/financeiro/FinanceiroOverviewPage';
import { FinanceiroRelatoriosPage } from './features/financeiro/FinanceiroRelatoriosPage';
import { MeusComprovantesPage } from './features/financeiro/MeusComprovantesPage';
import { OrcamentosPage } from './features/financeiro/OrcamentosPage';
import { TransacoesPage } from './features/financeiro/TransacoesPage';
import { DashboardCelulaPage } from './features/dashboard/DashboardCelulaPage';
import { DashboardRouterPage } from './features/dashboard/DashboardRouterPage';

function ProtectedRoute({ children }: { children: JSX.Element }) {
  const { isAuthenticated, isLoading, mustChangePassword } = useAuth();
  const location = useLocation();
  if (isLoading) {
    return (
      <div className="min-h-screen flex items-center justify-center text-sm text-slate-600">
        Carregando sessão...
      </div>
    );
  }
  if (!isAuthenticated) {
    return <Navigate to="/login" replace />;
  }
  if (mustChangePassword && location.pathname !== '/alterar-senha-obrigatoria') {
    return <Navigate to="/alterar-senha-obrigatoria" replace />;
  }
  return children;
}

function DashboardHome() {
  const { contextoAtivo } = useAuth();
  return (
    <div className="rounded-2xl bg-white p-6 border border-slate-200 shadow-sm space-y-2">
      <h2 className="text-lg font-semibold text-slate-900">
        {contextoAtivo?.modo === 'PRESBITERIO'
          ? 'Visão Presbitério (13 Igrejas)'
          : contextoAtivo?.nome_juventude ?? 'Painel Local'}
      </h2>
      <p className="text-sm text-slate-600">
        Papel ativo: <span className="font-medium">{contextoAtivo?.papel_codigo}</span>
      </p>
    </div>
  );
}

function ModulePlaceholder({ title }: { title: string }) {
  return (
    <div className="rounded-2xl bg-white p-6 border border-slate-200 shadow-sm">
      <h2 className="text-lg font-semibold text-slate-900">{title}</h2>
      <p className="text-sm text-slate-600 mt-1">Módulo em construção nas próximas fases.</p>
    </div>
  );
}

export default function App() {
  return (
    <AuthProvider>
      <TenantThemeProvider>
        <Routes>
          <Route path="/login" element={<LoginPage />} />
          <Route path="/esqueci-minha-senha" element={<ForgotPasswordPage />} />
          <Route
            path="/alterar-senha-obrigatoria"
            element={
              <ProtectedRoute>
                <ForceChangePasswordPage />
              </ProtectedRoute>
            }
          />
          <Route path="/cadastro/:slug" element={<AutocadastroPublicoPage />} />
          <Route
            path="/"
            element={
              <ProtectedRoute>
                <AppShell />
              </ProtectedRoute>
            }
          >
            <Route index element={<DashboardRouterPage />} />
            <Route path="dashboard/celula/:id" element={<DashboardCelulaPage />} />
            <Route path="pessoas" element={<PessoasLayout />}>
              <Route index element={<PessoasListPage />} />
              <Route path="novo" element={<PessoaFormPage />} />
              <Route path=":id/editar" element={<PessoaFormPage />} />
              <Route path="aniversariantes" element={<AniversariantesPage />} />
              <Route path="taxonomias" element={<PessoaTaxonomiasPage />} />
              <Route path="relatorios" element={<PessoaRelatoriosPage />} />
              <Route path="historico" element={<PessoaHistoricoPage />} />
              <Route path="igrejas" element={<IgrejasAdminPage />} />
          </Route>
            <Route path="celulas" element={<CelulasLayout />}>
              <Route index element={<CelulasListPage />} />
              <Route path="nova" element={<CelulaFormPage />} />
              <Route path=":id" element={<CelulaDetailPage />} />
              <Route path="categorias" element={<CelulaCategoriasPage />} />
              <Route path="relatorios" element={<CelulaRelatoriosPage />} />
              <Route path="igrejas" element={<IgrejasAdminPage />} />
          </Route>
            <Route path="agenda" element={<AgendaLayout />}>
              <Route index element={<CalendarioPage />} />
              <Route path="eventos" element={<EventosHubPage />} />
              <Route path="eventos/:id" element={<EventoDetailPage />} />
              <Route path="murais" element={<MuraisPage />} />
              <Route path="igrejas" element={<IgrejasAdminPage />} />
          </Route>
            <Route path="ensino" element={<EnsinoLayout />}>
              <Route index element={<EstudosPage />} />
              <Route path="escolas" element={<EscolasPage />} />
              <Route path="turmas" element={<TurmasPage />} />
              <Route path="turmas/:id" element={<TurmaDetailPage />} />
              <Route path="acompanhamentos" element={<AcompanhamentosPage />} />
              <Route path="igrejas" element={<IgrejasAdminPage />} />
          </Route>
            <Route path="financeiro" element={<FinanceiroLayout />}>
              <Route index element={<FinanceiroOverviewPage />} />
              <Route path="transacoes" element={<TransacoesPage />} />
              <Route path="orcamentos" element={<OrcamentosPage />} />
              <Route path="contas" element={<ContasPage />} />
              <Route path="categorias" element={<CategoriasPage />} />
              <Route path="centros-custos" element={<CentrosCustosPage />} />
              <Route path="contatos" element={<ContatosPage />} />
              <Route path="relatorios" element={<FinanceiroRelatoriosPage />} />
              <Route path="historico" element={<FinanceiroHistoricoPage />} />
              <Route path="meus-comprovantes" element={<MeusComprovantesPage />} />
              <Route path="igrejas" element={<IgrejasAdminPage />} />
          </Route>
            <Route path="igrejas" element={<IgrejasAdminPage />} />
          </Route>
        </Routes>
      </TenantThemeProvider>
    </AuthProvider>
  );
}
