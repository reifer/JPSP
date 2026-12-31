import { lazy, Suspense } from 'react';
import { Navigate, Route, Routes, useLocation, useParams } from 'react-router-dom';
import { AppShell } from './components/layout/AppShell';
import { PwaUpdatePrompt } from './components/pwa/PwaUpdatePrompt';
import { AuthProvider, useAuth } from './contexts/AuthContext';
import { TenantThemeProvider } from './contexts/TenantThemeContext';
import { getLedCelulaIds, hasFinanceiroAccess } from './lib/rbac';
import { DesignacaoTipo, PapelCodigo } from './types/auth';
import { ForceChangePasswordPage } from './features/auth/ForceChangePasswordPage';
import { ForgotPasswordPage } from './features/auth/ForgotPasswordPage';
import { LoginPage } from './features/auth/LoginPage';
import { PrimeiroAcessoPage } from './features/auth/PrimeiroAcessoPage';
import { ResetPasswordPage } from './features/auth/ResetPasswordPage';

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

export function PublicOnlyRoute({ children }: { children: JSX.Element }) {
  const { isAuthenticated, isLoading, mustChangePassword } = useAuth();
  if (isLoading) {
    return (
      <div className="min-h-screen flex items-center justify-center text-sm text-slate-600">
        Carregando sessão...
      </div>
    );
  }
  if (isAuthenticated) {
    return <Navigate to={mustChangePassword ? '/alterar-senha-obrigatoria' : '/'} replace />;
  }
  return children;
}

export interface RoleRouteProps {
  allowedRoles: PapelCodigo[];
  allowedDesignacoes?: DesignacaoTipo[];
  allowSelfPessoaParam?: boolean;
  requireLedCelulaParamForLider?: boolean;
  redirectTo?: string;
  children: JSX.Element;
}

export function RoleRoute({
  allowedRoles,
  allowedDesignacoes,
  allowSelfPessoaParam = false,
  requireLedCelulaParamForLider = false,
  redirectTo = '/',
  children,
}: RoleRouteProps) {
  const { contextoAtivo, usuario, celulasLideradas } = useAuth();
  const params = useParams();
  const papel = contextoAtivo?.papel_codigo ?? 'MEMBRO';
  const designacoes = contextoAtivo?.designacoes ?? [];

  if (
    allowSelfPessoaParam &&
    Boolean(params.id) &&
    Boolean(usuario?.pessoa_id) &&
    params.id === usuario?.pessoa_id
  ) {
    return children;
  }

  const hasRole = allowedRoles.includes(papel);
  const hasDesignacao = Boolean(allowedDesignacoes?.some((d) => designacoes.includes(d)));
  if (!hasRole && !hasDesignacao) {
    return <Navigate to={redirectTo} replace />;
  }

  if (requireLedCelulaParamForLider && papel === 'LIDER_CELULA' && params.id) {
    const ledIds = getLedCelulaIds(celulasLideradas, contextoAtivo?.celula_id);
    if (!ledIds.has(params.id)) {
      return <Navigate to="/celulas" replace />;
    }
  }

  return children;
}

function FinanceiroRoute({ children }: { children: JSX.Element }) {
  const { contextoAtivo } = useAuth();
  if (!hasFinanceiroAccess(contextoAtivo?.papel_codigo, contextoAtivo?.designacoes)) {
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
          <Route
            path="/login"
            element={
              <PublicOnlyRoute>
                <LoginPage />
              </PublicOnlyRoute>
            }
          />
          <Route
            path="/esqueci-minha-senha"
            element={
              <PublicOnlyRoute>
                <ForgotPasswordPage />
              </PublicOnlyRoute>
            }
          />
          <Route
            path="/primeiro-acesso"
            element={
              <PublicOnlyRoute>
                <PrimeiroAcessoPage />
              </PublicOnlyRoute>
            }
          />
          <Route
            path="/redefinir-senha"
            element={
              <PublicOnlyRoute>
                <ResetPasswordPage />
              </PublicOnlyRoute>
            }
          />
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
              <Route
                index
                element={
                  <RoleRoute allowedRoles={['ADMIN_GLOBAL', 'ADMIN_LOCAL', 'LIDER_CELULA']}>
                    <PessoasListPage />
                  </RoleRoute>
                }
              />
              <Route
                path="novo"
                element={
                  <RoleRoute allowedRoles={['ADMIN_GLOBAL', 'ADMIN_LOCAL', 'LIDER_CELULA']}>
                    <PessoaFormPage />
                  </RoleRoute>
                }
              />
              <Route
                path=":id"
                element={
                  <RoleRoute
                    allowedRoles={['ADMIN_GLOBAL', 'ADMIN_LOCAL', 'LIDER_CELULA']}
                    allowSelfPessoaParam
                  >
                    <PessoaDetailPage />
                  </RoleRoute>
                }
              />
              <Route
                path=":id/editar"
                element={
                  <RoleRoute
                    allowedRoles={['ADMIN_GLOBAL', 'ADMIN_LOCAL', 'LIDER_CELULA']}
                    allowSelfPessoaParam
                  >
                    <PessoaFormPage />
                  </RoleRoute>
                }
              />
              <Route
                path="aniversariantes"
                element={
                  <RoleRoute allowedRoles={['ADMIN_GLOBAL', 'ADMIN_LOCAL', 'LIDER_CELULA']}>
                    <AniversariantesPage />
                  </RoleRoute>
                }
              />
              <Route
                path="taxonomias"
                element={
                  <RoleRoute allowedRoles={['ADMIN_GLOBAL', 'ADMIN_LOCAL']}>
                    <PessoaTaxonomiasPage />
                  </RoleRoute>
                }
              />
              <Route
                path="relatorios"
                element={
                  <RoleRoute allowedRoles={['ADMIN_GLOBAL', 'ADMIN_LOCAL']}>
                    <PessoaRelatoriosPage />
                  </RoleRoute>
                }
              />
              <Route
                path="historico"
                element={
                  <RoleRoute allowedRoles={['ADMIN_GLOBAL', 'ADMIN_LOCAL']}>
                    <PessoaHistoricoPage />
                  </RoleRoute>
                }
              />
            </Route>
            <Route path="celulas" element={<CelulasLayout />}>
              <Route index element={<CelulasListPage />} />
              <Route
                path="nova"
                element={
                  <RoleRoute allowedRoles={['ADMIN_GLOBAL', 'ADMIN_LOCAL']}>
                    <CelulaFormPage />
                  </RoleRoute>
                }
              />
              <Route path=":id" element={<CelulaDetailPage />} />
              <Route
                path=":id/editar"
                element={
                  <RoleRoute
                    allowedRoles={['ADMIN_GLOBAL', 'ADMIN_LOCAL', 'LIDER_CELULA']}
                    requireLedCelulaParamForLider
                  >
                    <CelulaFormPage />
                  </RoleRoute>
                }
              />
              <Route
                path="categorias"
                element={
                  <RoleRoute allowedRoles={['ADMIN_GLOBAL', 'ADMIN_LOCAL']}>
                    <CelulaCategoriasPage />
                  </RoleRoute>
                }
              />
              <Route
                path="relatorios"
                element={
                  <RoleRoute allowedRoles={['ADMIN_GLOBAL', 'ADMIN_LOCAL']}>
                    <CelulaRelatoriosPage />
                  </RoleRoute>
                }
              />
            </Route>
            <Route path="agenda" element={<AgendaLayout />}>
              <Route index element={<CalendarioPage />} />
              <Route path="eventos" element={<EventosHubPage />} />
              <Route path="eventos/:id" element={<EventoDetailPage />} />
              <Route path="murais" element={<MuraisPage />} />
            </Route>
            <Route path="ensino" element={<EnsinoLayout />}>
              <Route index element={<EstudosPage />} />
              <Route path="escolas" element={<EscolasPage />} />
              <Route path="turmas" element={<TurmasPage />} />
              <Route path="turmas/:id" element={<TurmaDetailPage />} />
              <Route path="acompanhamentos" element={<AcompanhamentosPage />} />
            </Route>
            <Route path="meus-comprovantes" element={<MeusComprovantesPage />} />
            <Route path="financeiro/meus-comprovantes" element={<MeusComprovantesPage />} />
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
            </Route>
            <Route
              path="igrejas"
              element={
                <RoleRoute allowedRoles={['ADMIN_GLOBAL']}>
                  <IgrejasAdminPage />
                </RoleRoute>
              }
            />
            <Route
              path="designacoes"
              element={
                <RoleRoute allowedRoles={['ADMIN_LOCAL']}>
                  <DesignacoesPage />
                </RoleRoute>
              }
            />
          </Route>
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
        </Suspense>
        <PwaUpdatePrompt />
      </TenantThemeProvider>
    </AuthProvider>
  );
}
