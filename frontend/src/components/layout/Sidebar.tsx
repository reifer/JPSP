import { NavLink } from 'react-router-dom';
import {
  BookOpen,
  Building2,
  Calendar,
  DollarSign,
  Home,
  Network,
  Receipt,
  ShieldCheck,
  Users,
} from 'lucide-react';
import { useAuth } from '../../contexts/AuthContext';

export function Sidebar() {
  const { contextoAtivo } = useAuth();
  const papel = contextoAtivo?.papel_codigo ?? 'MEMBRO';
  const designacoes = contextoAtivo?.designacoes ?? [];
  const hasFinanceiro = papel === 'ADMIN_LOCAL' || designacoes.includes('FINANCEIRO');

  const navItems = [
    { to: '/', label: 'Início', icon: Home, visible: true },
    { to: '/pessoas', label: 'Pessoas', icon: Users, visible: papel !== 'MEMBRO' },
    { to: '/celulas', label: 'Grupos', icon: Network, visible: true },
    { to: '/agenda', label: 'Agenda', icon: Calendar, visible: true },
    { to: '/ensino', label: 'Ensino', icon: BookOpen, visible: true },
    { to: '/meus-comprovantes', label: 'Meus Comprovantes', icon: Receipt, visible: true },
    { to: '/financeiro', label: 'Financeiro', icon: DollarSign, visible: hasFinanceiro },
    { to: '/designacoes', label: 'Designações', icon: ShieldCheck, visible: papel === 'ADMIN_LOCAL' },
    { to: '/igrejas', label: 'Igrejas', icon: Building2, visible: papel === 'ADMIN_GLOBAL' },
  ];

  const visibleItems = navItems.filter((item) => item.visible);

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
