import { useEffect, useState } from 'react';
import { LogOut } from 'lucide-react';
import { Link, Outlet, useLocation } from 'react-router-dom';
import { useAuth } from '../../contexts/AuthContext';
import { useTenantTheme } from '../../contexts/TenantThemeContext';
import { resolveAssetUrl } from '../../lib/api-client';
import { UserAvatar } from '../ui/UserAvatar';
import { BiometriaButton } from './BiometriaButton';
import { BottomNav } from './BottomNav';
import { NotificationBell } from './NotificationBell';
import { OfflineSyncBanner } from './OfflineSyncBanner';
import { Sidebar } from './Sidebar';
import { TenantSwitcher } from './TenantSwitcher';

export function AppShell() {
  const { usuario, logout, contextoAtivo } = useAuth();
  const location = useLocation();
  const outletContextKey = `${contextoAtivo?.modo ?? 'DEFAULT'}:${contextoAtivo?.igreja_id ?? 'NONE'}:${contextoAtivo?.papel_codigo ?? 'NONE'}:${contextoAtivo?.celula_id ?? 'NONE'}`;
  const { headerTitle, headerSubtitle, headerLogoUrl, headerFallbackText } = useTenantTheme();
  const [logoError, setLogoError] = useState(false);

  useEffect(() => {
    setLogoError(false);
  }, [headerLogoUrl]);

  const resolvedLogo = resolveAssetUrl(headerLogoUrl);

  return (
    <div className="min-h-screen flex flex-col bg-slate-50">
      <OfflineSyncBanner />

      <header className="sticky top-0 z-20 border-b border-slate-200 bg-white px-3 sm:px-4 py-2 sm:py-2.5 flex flex-wrap items-center justify-between gap-x-2 gap-y-2">
        <div className="flex items-center gap-2.5 sm:gap-3 min-w-0 flex-1 basis-[11rem]">
          {resolvedLogo && !logoError ? (
            <img
              src={resolvedLogo}
              alt={headerTitle}
              onError={() => setLogoError(true)}
              className="h-9 w-9 rounded-xl object-contain bg-white border border-slate-200 p-0.5 shrink-0"
            />
          ) : (
            <div className="h-9 w-9 rounded-xl bg-primary text-white flex items-center justify-center font-bold text-xs shrink-0">
              {headerFallbackText}
            </div>
          )}
          <div className="min-w-0">
            <h1 className="text-sm sm:text-base font-semibold text-slate-900 truncate">
              {headerTitle}
            </h1>
            <p className="text-xs text-slate-500 truncate">{headerSubtitle}</p>
          </div>
        </div>

        <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
          <TenantSwitcher />
          <NotificationBell />
          <BiometriaButton />
          {usuario && (
            <Link
              to={`/pessoas/${usuario.pessoa_id}/editar`}
              state={{ from: `${location.pathname}${location.search}` }}
              aria-label="Editar meu perfil"
              title="Meu perfil"
              className="min-h-[44px] min-w-[44px] inline-flex items-center justify-center rounded-full focus:outline-none focus:ring-2 focus:ring-primary"
            >
              <UserAvatar
                nome={usuario.nome_completo}
                fotoUrl={usuario.foto_url ?? usuario.fotoUrl}
                size="sm"
              />
            </Link>
          )}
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
        <main className="flex-1 p-4 sm:p-6 pb-[calc(5.5rem+env(safe-area-inset-bottom))] md:pb-6 overflow-x-hidden">
          <Outlet key={outletContextKey} />
        </main>
      </div>

      <BottomNav />
    </div>
  );
}
