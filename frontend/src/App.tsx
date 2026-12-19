import { lazy, Suspense } from 'react';
import { Navigate, Route, Routes, useLocation } from 'react-router-dom';
import { AppShell } from './components/layout/AppShell';
import { PwaUpdatePrompt } from './components/pwa/PwaUpdatePrompt';
import { AuthProvider, useAuth } from './contexts/AuthContext';
import { TenantThemeProvider } from './contexts/TenantThemeContext';
import { ForceChangePasswordPage } from './features/auth/ForceChangePasswordPage';
import { ForgotPasswordPage } from './features/auth/ForgotPasswordPage';
import { LoginPage } from './features/auth/LoginPage';
import { PrimeiroAcessoPage } from './features/auth/PrimeiroAcessoPage';

const IgrejasAdminPage = lazy(() =>
  import('./features/core/IgrejasAdminPage').then((m) => ({ default: m.IgrejasAdminPage }))
);
const DesignacoesPage = lazy(() =>
  import('./features/core/DesignacoesPage').then((m) => ({ default: m.DesignacoesPage }))
);
const AniversariantesPage = lazy(() =>
  import('./features/pessoas/AniversariantesPage').then((m) => ({ default: m.AniversariantesPage }))
);
const AutocadastroPublicoPage = lazy(() =>
  import('./features/pessoas/AutocadastroPublicoPage').then((m) => ({
    default: m.AutocadastroPublicoPage,
  }))
);
const PessoaDetailPage = lazy(() =>
  import('./features/pessoas/PessoaDetailPage').then((m) => ({ default: m.PessoaDetailPage }))
);
const PessoaFormPage = lazy(() =>
  import('./features/pessoas/PessoaFormPage').then((m) => ({ default: m.PessoaFormPage }))
);
const PessoaHistoricoPage = lazy(() =>
  import('./features/pessoas/PessoaHistoricoPage').then((m) => ({ default: m.PessoaHistoricoPage }))
);
const PessoaRelatoriosPage = lazy(() =>
  import('./features/pessoas/PessoaRelatoriosPage').then((m) => ({ default: m.PessoaRelatoriosPage }))
);
const PessoaTaxonomiasPage = lazy(() =>
  import('./features/pessoas/PessoaTaxonomiasPage').then((m) => ({ default: m.PessoaTaxonomiasPage }))
);
const PessoasLayout = lazy(() =>
  import('./features/pessoas/PessoasLayout').then((m) => ({ default: m.PessoasLayout }))
);
const PessoasListPage = lazy(() =>
  import('./features/pessoas/PessoasListPage').then((m) => ({ default: m.PessoasListPage }))
);
const CelulaCategoriasPage = lazy(() =>
  import('./features/grupos/CelulaCategoriasPage').then((m) => ({
    default: m.CelulaCategoriasPage,
  }))
);
const CelulaDetailPage = lazy(() =>
  import('./features/grupos/CelulaDetailPage').then((m) => ({ default: m.CelulaDetailPage }))
);
const CelulaFormPage = lazy(() =>
  import('./features/grupos/CelulaFormPage').then((m) => ({ default: m.CelulaFormPage }))
);
const CelulaRelatoriosPage = lazy(() =>
  import('./features/grupos/CelulaRelatoriosPage').then((m) => ({
    default: m.CelulaRelatoriosPage,
  }))
);
const CelulasLayout = lazy(() =>
  import('./features/grupos/CelulasLayout').then((m) => ({ default: m.CelulasLayout }))
);
const CelulasListPage = lazy(() =>
  import('./features/grupos/CelulasListPage').then((m) => ({ default: m.CelulasListPage }))
);
const AgendaLayout = lazy(() =>
  import('./features/agenda/AgendaLayout').then((m) => ({ default: m.AgendaLayout }))
);
const CalendarioPage = lazy(() =>
  import('./features/agenda/CalendarioPage').then((m) => ({ default: m.CalendarioPage }))
);
const EventoDetailPage = lazy(() =>
  import('./features/agenda/EventoDetailPage').then((m) => ({ default: m.EventoDetailPage }))
);
const EventosHubPage = lazy(() =>
  import('./features/agenda/EventosHubPage').then((m) => ({ default: m.EventosHubPage }))
);
const MuraisPage = lazy(() =>
  import('./features/agenda/MuraisPage').then((m) => ({ default: m.MuraisPage }))
);
const AcompanhamentosPage = lazy(() =>
  import('./features/ensino/AcompanhamentosPage').then((m) => ({
    default: m.AcompanhamentosPage,
  }))
);
const EnsinoLayout = lazy(() =>
  import('./features/ensino/EnsinoLayout').then((m) => ({ default: m.EnsinoLayout }))
);
const EscolasPage = lazy(() =>
  import('./features/ensino/EscolasPage').then((m) => ({ default: m.EscolasPage }))
);
const EstudosPage = lazy(() =>
  import('./features/ensino/EstudosPage').then((m) => ({ default: m.EstudosPage }))
);
const TurmaDetailPage = lazy(() =>
  import('./features/ensino/TurmaDetailPage').then((m) => ({ default: m.TurmaDetailPage }))
);
const TurmasPage = lazy(() =>
  import('./features/ensino/TurmasPage').then((m) => ({ default: m.TurmasPage }))
);
const CategoriasPage = lazy(() =>
  import('./features/financeiro/CadastrosFinanceirosPages').then((m) => ({
    default: m.CategoriasPage,
  }))
);
const CentrosCustosPage = lazy(() =>
  import('./features/financeiro/CadastrosFinanceirosPages').then((m) => ({
    default: m.CentrosCustosPage,
  }))
);
const ContasPage = lazy(() =>
  import('./features/financeiro/CadastrosFinanceirosPages').then((m) => ({
    default: m.ContasPage,
  }))
);
const ContatosPage = lazy(() =>
  import('./features/financeiro/CadastrosFinanceirosPages').then((m) => ({
    default: m.ContatosPage,
  }))
);
const FinanceiroHistoricoPage = lazy(() =>
  import('./features/financeiro/FinanceiroHistoricoPage').then((m) => ({
    default: m.FinanceiroHistoricoPage,
  }))
);
const FinanceiroLayout = lazy(() =>
  import('./features/financeiro/FinanceiroLayout').then((m) => ({ default: m.FinanceiroLayout }))
);
const FinanceiroOverviewPage = lazy(() =>
  import('./features/financeiro/FinanceiroOverviewPage').then((m) => ({
    default: m.FinanceiroOverviewPage,
  }))
);
const FinanceiroRelatoriosPage = lazy(() =>
  import('./features/financeiro/FinanceiroRelatoriosPage').then((m) => ({
    default: m.FinanceiroRelatoriosPage,
  }))
);
const MeusComprovantesPage = lazy(() =>
  import('./features/financeiro/MeusComprovantesPage').then((m) => ({
    default: m.MeusComprovantesPage,
  }))
);
const OrcamentosPage = lazy(() =>
  import('./features/financeiro/OrcamentosPage').then((m) => ({ default: m.OrcamentosPage }))
);
const TransacoesPage = lazy(() =>
  import('./features/financeiro/TransacoesPage').then((m) => ({ default: m.TransacoesPage }))
);
const DashboardCelulaPage = lazy(() =>
  import('./features/dashboard/DashboardCelulaPage').then((m) => ({
    default: m.DashboardCelulaPage,
  }))
);
const DashboardRouterPage = lazy(() =>
  import('./features/dashboard/DashboardRouterPage').then((m) => ({
    default: m.DashboardRouterPage,
  }))
);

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

function FinanceiroRoute({ children }: { children: JSX.Element }) {
  const { contextoAtivo } = useAuth();
  const papel = contextoAtivo?.papel_codigo;
  const designacoes = contextoAtivo?.designacoes ?? [];
  if (papel !== 'ADMIN_LOCAL' && !designacoes.includes('FINANCEIRO')) {
    return <Navigate to="/" replace />;
  }
  return children;
}

function RouteFallback() {
  return (
    <div className="min-h-[40vh] flex items-center justify-center text-sm text-slate-500">
      Carregando módulo...
    </div>
  );
}

export default function App() {
  return (
    <AuthProvider>
      <TenantThemeProvider>
        <Suspense fallback={<RouteFallback />}>
          <Routes>
          <Route path="/login" element={<LoginPage />} />
          <Route path="/esqueci-minha-senha" element={<ForgotPasswordPage />} />
          <Route path="/primeiro-acesso" element={<PrimeiroAcessoPage />} />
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
              <Route path=":id" element={<PessoaDetailPage />} />
              <Route path=":id/editar" element={<PessoaFormPage />} />
              <Route path="aniversariantes" element={<AniversariantesPage />} />
              <Route path="taxonomias" element={<PessoaTaxonomiasPage />} />
              <Route path="relatorios" element={<PessoaRelatoriosPage />} />
              <Route path="historico" element={<PessoaHistoricoPage />} />
              <Route path="igrejas" element={<IgrejasAdminPage />} />
            <Route path="designacoes" element={<DesignacoesPage />} />
          </Route>
            <Route path="celulas" element={<CelulasLayout />}>
              <Route index element={<CelulasListPage />} />
              <Route path="nova" element={<CelulaFormPage />} />
              <Route path=":id" element={<CelulaDetailPage />} />
              <Route path=":id/editar" element={<CelulaFormPage />} />
              <Route path="categorias" element={<CelulaCategoriasPage />} />
              <Route path="relatorios" element={<CelulaRelatoriosPage />} />
              <Route path="igrejas" element={<IgrejasAdminPage />} />
            <Route path="designacoes" element={<DesignacoesPage />} />
          </Route>
            <Route path="agenda" element={<AgendaLayout />}>
              <Route index element={<CalendarioPage />} />
              <Route path="eventos" element={<EventosHubPage />} />
              <Route path="eventos/:id" element={<EventoDetailPage />} />
              <Route path="murais" element={<MuraisPage />} />
              <Route path="igrejas" element={<IgrejasAdminPage />} />
            <Route path="designacoes" element={<DesignacoesPage />} />
          </Route>
            <Route path="ensino" element={<EnsinoLayout />}>
              <Route index element={<EstudosPage />} />
              <Route path="escolas" element={<EscolasPage />} />
              <Route path="turmas" element={<TurmasPage />} />
              <Route path="turmas/:id" element={<TurmaDetailPage />} />
              <Route path="acompanhamentos" element={<AcompanhamentosPage />} />
              <Route path="igrejas" element={<IgrejasAdminPage />} />
            <Route path="designacoes" element={<DesignacoesPage />} />
          </Route>
            <Route
              path="financeiro"
              element={
                <FinanceiroRoute>
                  <FinanceiroLayout />
                </FinanceiroRoute>
              }
            >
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
            <Route path="designacoes" element={<DesignacoesPage />} />
          </Route>
            <Route path="igrejas" element={<IgrejasAdminPage />} />
            <Route path="designacoes" element={<DesignacoesPage />} />
          </Route>
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
        </Suspense>
        <PwaUpdatePrompt />
      </TenantThemeProvider>
    </AuthProvider>
  );
}
