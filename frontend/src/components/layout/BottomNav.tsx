import { useState } from 'react';
import { NavLink } from 'react-router-dom';
import {
  BookOpen,
  Building2,
  Calendar,
  DollarSign,
  Home,
  Menu,
  Network,
  Receipt,
  ShieldCheck,
  Users,
} from 'lucide-react';
import { useAuth } from '../../contexts/AuthContext';
import { hasFinanceiroAccess } from '../../lib/rbac';
import { DrawerDialog } from '../ui/DrawerDialog';

export function BottomNav() {
  const { contextoAtivo } = useAuth();
  const [moreOpen, setMoreOpen] = useState(false);
  const papel = contextoAtivo?.papel_codigo ?? 'MEMBRO';
  const designacoes = contextoAtivo?.designacoes ?? [];
  const hasFinanceiro = hasFinanceiroAccess(papel, designacoes);
  const canAccessPessoas = papel !== 'MEMBRO';
  const isAdminGlobal = papel === 'ADMIN_GLOBAL';
  const isAdminLocal = papel === 'ADMIN_LOCAL';

  const fourthPrimaryItem = hasFinanceiro
    ? { to: '/financeiro', label: 'Caixa', icon: DollarSign }
    : isAdminGlobal
    ? { to: '/igrejas', label: 'Igrejas', icon: Building2 }
    : canAccessPessoas
    ? { to: '/pessoas', label: 'Pessoas', icon: Users }
    : { to: '/ensino', label: 'Ensino', icon: BookOpen };

  const primaryItems = [
    { to: '/', label: 'Início', icon: Home },
    { to: '/celulas', label: 'Grupos', icon: Network },
    { to: '/agenda', label: 'Agenda', icon: Calendar },
    fourthPrimaryItem,
  ];

  return (
    <>
      <DrawerDialog
        open={moreOpen}
        onClose={() => setMoreOpen(false)}
        title="Mais Módulos"
        placement="bottom"
        bottomOffsetClass="bottom-[calc(4rem+env(safe-area-inset-bottom))]"
        closeLabel="Fechar Mais Módulos"
        headerClassName="pb-2"
        panelClassName="space-y-2"
      >
        <div className="grid grid-cols-2 gap-2">
          {canAccessPessoas && (
            <NavLink
              to="/pessoas"
              onClick={() => setMoreOpen(false)}
              className="min-h-[44px] flex items-center gap-2 rounded-xl border border-slate-200 px-3 py-2 text-sm font-medium text-slate-700"
            >
              <Users className="h-4 w-4" aria-hidden="true" /> Pessoas
            </NavLink>
          )}
          <NavLink
            to="/ensino"
            onClick={() => setMoreOpen(false)}
            className="min-h-[44px] flex items-center gap-2 rounded-xl border border-slate-200 px-3 py-2 text-sm font-medium text-slate-700"
          >
            <BookOpen className="h-4 w-4" aria-hidden="true" /> Ensino
          </NavLink>
          <NavLink
            to="/meus-comprovantes"
            onClick={() => setMoreOpen(false)}
            className="min-h-[44px] flex items-center gap-2 rounded-xl border border-slate-200 px-3 py-2 text-sm font-medium text-slate-700"
          >
            <Receipt className="h-4 w-4" aria-hidden="true" /> Meus Comprovantes
          </NavLink>
          {hasFinanceiro && (
            <NavLink
              to="/financeiro"
              onClick={() => setMoreOpen(false)}
              className="min-h-[44px] flex items-center gap-2 rounded-xl border border-slate-200 px-3 py-2 text-sm font-medium text-slate-700"
            >
              <DollarSign className="h-4 w-4" aria-hidden="true" /> Financeiro
            </NavLink>
          )}
          {isAdminLocal && (
            <NavLink
              to="/designacoes"
              onClick={() => setMoreOpen(false)}
              className="min-h-[44px] flex items-center gap-2 rounded-xl border border-slate-200 px-3 py-2 text-sm font-medium text-slate-700"
            >
              <ShieldCheck className="h-4 w-4" aria-hidden="true" /> Designações
            </NavLink>
          )}
          {isAdminGlobal && (
            <NavLink
              to="/igrejas"
              onClick={() => setMoreOpen(false)}
              className="min-h-[44px] flex items-center gap-2 rounded-xl border border-slate-200 px-3 py-2 text-sm font-medium text-slate-700"
            >
              <Building2 className="h-4 w-4" aria-hidden="true" /> Igrejas
            </NavLink>
          )}
        </div>
      </DrawerDialog>

      <nav
        aria-label="Navegação inferior"
        className="md:hidden fixed bottom-0 inset-x-0 z-40 border-t border-slate-200 bg-white px-2 pt-1 pb-[max(0.25rem,env(safe-area-inset-bottom))]"
      >
        <div className="grid grid-cols-5 gap-1">
          {primaryItems.map((item) => {
            const Icon = item.icon;
            return (
              <NavLink
                key={item.to}
                to={item.to}
                end={item.to === '/'}
                className={({ isActive }) =>
                  `min-h-[44px] min-w-[44px] flex flex-col items-center justify-center rounded-xl text-[11px] font-medium ${
                    isActive ? 'text-primary bg-slate-100' : 'text-slate-600'
                  }`
                }
              >
                <Icon className="h-5 w-5" />
                <span>{item.label}</span>
              </NavLink>
            );
          })}
          <button
            type="button"
            aria-expanded={moreOpen}
            aria-haspopup="dialog"
            onClick={() => setMoreOpen((prev) => !prev)}
            className="min-h-[44px] min-w-[44px] flex flex-col items-center justify-center rounded-xl text-[11px] font-medium text-slate-600"
          >
            <Menu className="h-5 w-5" aria-hidden="true" />
            <span>Mais</span>
          </button>
        </div>
      </nav>
    </>
  );
}
