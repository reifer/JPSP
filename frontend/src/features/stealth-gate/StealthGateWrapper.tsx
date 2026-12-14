import { ReactNode } from 'react';
import { Navigate, useLocation } from 'react-router-dom';
import { useAuth } from '../../contexts/AuthContext';
import { isStealthGateEnabled } from './stealthGateConfig';
import { StealthGatePage } from './StealthGatePage';

export function StealthGateWrapper({ children }: { children: ReactNode }) {
  const { isAuthenticated, isLoading, mustChangePassword } = useAuth();
  const location = useLocation();

  if (!isStealthGateEnabled()) {
    return <>{children}</>;
  }

  if (isLoading) {
    return <div className="min-h-screen bg-white" aria-busy="true" />;
  }

  if (!isAuthenticated) {
    return <StealthGatePage />;
  }

  if (mustChangePassword && location.pathname !== '/alterar-senha-obrigatoria') {
    return <Navigate to="/alterar-senha-obrigatoria" replace />;
  }

  if (location.pathname === '/login' || location.pathname === '/esqueci-minha-senha') {
    return <Navigate to="/" replace />;
  }

  return <>{children}</>;
}
