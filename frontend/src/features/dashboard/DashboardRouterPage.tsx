import { useAuth } from '../../contexts/AuthContext';
import { DashboardCelulaPage } from './DashboardCelulaPage';
import { DashboardIgrejaPage } from './DashboardIgrejaPage';
import { DashboardPresbiterioPage } from './DashboardPresbiterioPage';

export function DashboardRouterPage() {
  const { contextoAtivo } = useAuth();
  const papel = contextoAtivo?.papel_codigo ?? 'MEMBRO';

  if (contextoAtivo?.modo === 'PRESBITERIO') {
    return <DashboardPresbiterioPage />;
  }

  if (papel === 'LIDER_CELULA') {
    return <DashboardCelulaPage />;
  }

  const designacoes = contextoAtivo?.designacoes ?? [];
  const hasFinanceiro = papel === 'ADMIN_LOCAL' || designacoes.includes('FINANCEIRO');

  if (papel === 'ADMIN_GLOBAL' || hasFinanceiro) {
    return <DashboardIgrejaPage />;
  }

  return (
    <div className="rounded-2xl bg-white p-6 border border-slate-200 shadow-sm space-y-2">
      <h2 className="text-lg font-semibold text-slate-900">
        {contextoAtivo?.nome_juventude ?? 'Lighthouse Sistema de Gestão Ministerial'}
      </h2>
      <p className="text-sm text-slate-600">
        Bem-vindo! Utilize o menu para acessar sua Célula, Agenda, Ensino e Comprovantes.
      </p>
    </div>
  );
}
