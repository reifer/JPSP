import { NavLink, Navigate, Outlet, useLocation } from 'react-router-dom';
import { useAuth } from '../../contexts/AuthContext';

export function FinanceiroLayout() {
  const { contextoAtivo } = useAuth();
  const location = useLocation();
  const papel = contextoAtivo?.papel_codigo ?? 'MEMBRO';
  const designacoes = contextoAtivo?.designacoes ?? [];

  if (papel !== 'ADMIN_LOCAL' && !designacoes.includes('FINANCEIRO')) {
    return (
      <div className="rounded-2xl bg-white p-6 border border-slate-200 shadow-sm">
        <h2 className="text-lg font-semibold text-slate-900">Acesso Restrito</h2>
        <p className="text-sm text-slate-600 mt-1">
          Seu papel atual não possui permissão para acessar o módulo Financeiro.
        </p>
      </div>
    );
  }

  if (papel === 'MEMBRO' && !location.pathname.includes('/meus-comprovantes')) {
    return <Navigate to="/financeiro/meus-comprovantes" replace />;
  }

  const tabs =
    papel === 'MEMBRO'
      ? [{ to: '/financeiro/meus-comprovantes', label: 'Meus Comprovantes', end: false }]
      : [
          { to: '/financeiro', label: 'Visão Geral', end: true },
          { to: '/financeiro/transacoes', label: 'Transações', end: false },
          { to: '/financeiro/orcamentos', label: 'Orçamentos', end: false },
          { to: '/financeiro/contas', label: 'Contas', end: false },
          { to: '/financeiro/categorias', label: 'Categorias', end: false },
          { to: '/financeiro/centros-custos', label: 'Centros de Custos', end: false },
          { to: '/financeiro/contatos', label: 'Contatos', end: false },
          { to: '/financeiro/relatorios', label: 'Relatórios', end: false },
          { to: '/financeiro/historico', label: 'Histórico', end: false },
        ];

  return (
    <div className="space-y-4">
      <div className="flex gap-2 overflow-x-auto pb-1">
        {tabs.map((tab) => (
          <NavLink
            key={tab.to}
            to={tab.to}
            end={tab.end}
            className={({ isActive }) =>
              `min-h-[44px] shrink-0 inline-flex items-center rounded-xl px-4 py-2 text-sm font-medium transition ${
                isActive
                  ? 'bg-primary text-white shadow-sm'
                  : 'bg-white border border-slate-200 text-slate-700 hover:bg-slate-100'
              }`
            }
          >
            {tab.label}
          </NavLink>
        ))}
      </div>
      <Outlet />
    </div>
  );
}
