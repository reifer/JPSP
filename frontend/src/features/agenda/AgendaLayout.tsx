import { NavLink, Outlet } from 'react-router-dom';

export function AgendaLayout() {
  const tabs = [
    { to: '/agenda', label: 'Calendário', end: true },
    { to: '/agenda/eventos', label: 'Eventos', end: false },
    { to: '/agenda/murais', label: 'Mural de Avisos', end: false },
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
