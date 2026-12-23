import { NavLink, Outlet } from 'react-router-dom';
import { useAuth } from '../../contexts/AuthContext';

export function PessoasLayout() {
  const { contextoAtivo } = useAuth();
  const papel = contextoAtivo?.papel_codigo ?? 'MEMBRO';
  const isAdmin = papel === 'ADMIN_GLOBAL' || papel === 'ADMIN_LOCAL';

  if (papel === 'MEMBRO') {
    return (
      <div className="space-y-4">
        <Outlet />
      </div>
    );
  }

  const tabs = [
    { to: '/pessoas', label: 'Cadastro Geral', end: true },
    { to: '/pessoas/aniversariantes', label: 'Aniversariantes', end: false },
    ...(isAdmin
      ? [
          { to: '/pessoas/taxonomias', label: 'Taxonomias', end: false },
          { to: '/pessoas/relatorios', label: 'Relatórios (10)', end: false },
          { to: '/pessoas/historico', label: 'Histórico', end: false },
        ]
      : []),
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
