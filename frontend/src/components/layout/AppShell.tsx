import { LogOut } from 'lucide-react';
import { Outlet } from 'react-router-dom';
import { useAuth } from '../../contexts/AuthContext';
import { useTenantTheme } from '../../contexts/TenantThemeContext';
import { BottomNav } from './BottomNav';
import { NotificationBell } from './NotificationBell';
import { OfflineSyncBanner } from './OfflineSyncBanner';
import { Sidebar } from './Sidebar';
import { TenantSwitcher } from './TenantSwitcher';

export function AppShell() {
  const { usuario, logout } = useAuth();
  const { nomeJuventude } = useTenantTheme();

  return (
    <div className="min-h-screen flex flex-col bg-slate-50">
      <OfflineSyncBanner />

      <header className="sticky top-0 z-20 border-b border-slate-200 bg-white px-4 py-2.5 flex items-center justify-between gap-3">
        <div className="flex items-center gap-3 min-w-0">
          <div className="h-9 w-9 rounded-xl bg-primary text-white flex items-center justify-center font-bold text-sm shrink-0">
            PSP
          </div>
          <div className="min-w-0">
            <h1 className="text-sm sm:text-base font-semibold text-slate-900 truncate">
              {nomeJuventude}
            </h1>
            <p className="text-xs text-slate-500 truncate">{usuario?.nome_completo}</p>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <TenantSwitcher />
          <NotificationBell />
          <button
            type="button"
            onClick={() => void logout()}
            aria-label="Sair"
            className="min-h-[44px] min-w-[44px] inline-flex items-center justify-center rounded-xl border border-slate-200 text-slate-600 hover:bg-slate-100"
          >
            <LogOut className="h-4 w-4" />
          </button>
        </div>
      </header>

      <div className="flex-1 flex min-h-0">
        <Sidebar />
        <main className="flex-1 p-4 sm:p-6 overflow-x-hidden">
          <Outlet />
        </main>
      </div>

      <BottomNav />
    </div>
  );
}
