import { NavLink } from 'react-router-dom';
import {
  BookOpen,
  Building2,
  Calendar,
  DollarSign,
  Home,
  Network,
  Users,
} from 'lucide-react';
import { useAuth } from '../../contexts/AuthContext';

const NAV_ITEMS = [
  { to: '/', label: 'Início', icon: Home, roles: ['ADMIN_GLOBAL', 'DIRETORIA_PRESBITERIO', 'ADMIN_LOCAL', 'TESOUREIRO_LOCAL', 'LIDER_CELULA', 'PROFESSOR_ENSINO', 'MEMBRO'] },
  { to: '/pessoas', label: 'Pessoas', icon: Users, roles: ['ADMIN_GLOBAL', 'DIRETORIA_PRESBITERIO', 'ADMIN_LOCAL', 'TESOUREIRO_LOCAL', 'LIDER_CELULA'] },
  { to: '/celulas', label: 'Células', icon: Network, roles: ['ADMIN_GLOBAL', 'DIRETORIA_PRESBITERIO', 'ADMIN_LOCAL', 'LIDER_CELULA', 'MEMBRO'] },
  { to: '/agenda', label: 'Agenda', icon: Calendar, roles: ['ADMIN_GLOBAL', 'DIRETORIA_PRESBITERIO', 'ADMIN_LOCAL', 'TESOUREIRO_LOCAL', 'LIDER_CELULA', 'MEMBRO'] },
  { to: '/ensino', label: 'Ensino', icon: BookOpen, roles: ['ADMIN_GLOBAL', 'DIRETORIA_PRESBITERIO', 'ADMIN_LOCAL', 'LIDER_CELULA', 'PROFESSOR_ENSINO', 'MEMBRO'] },
  { to: '/financeiro', label: 'Financeiro', icon: DollarSign, roles: ['ADMIN_GLOBAL', 'DIRETORIA_PRESBITERIO', 'ADMIN_LOCAL', 'TESOUREIRO_LOCAL', 'MEMBRO'] },
  { to: '/igrejas', label: 'Igrejas', icon: Building2, roles: ['ADMIN_GLOBAL'] },
];

export function Sidebar() {
  const { contextoAtivo } = useAuth();
  const papel = contextoAtivo?.papel_codigo ?? 'MEMBRO';

  const visibleItems = NAV_ITEMS.filter((item) => item.roles.includes(papel));

  return (
    <aside className="hidden md:flex md:w-64 md:flex-col border-r border-slate-200 bg-white p-4 gap-1">
      {visibleItems.map((item) => {
        const Icon = item.icon;
        return (
          <NavLink
            key={item.to}
            to={item.to}
            end={item.to === '/'}
            className={({ isActive }) =>
              `min-h-[44px] flex items-center gap-3 rounded-xl px-3 py-2.5 text-sm font-medium transition ${
                isActive
                  ? 'bg-primary text-white shadow-sm'
                  : 'text-slate-700 hover:bg-slate-100'
              }`
            }
          >
            <Icon className="h-5 w-5 shrink-0" />
            <span>{item.label}</span>
          </NavLink>
        );
      })}
    </aside>
  );
}
