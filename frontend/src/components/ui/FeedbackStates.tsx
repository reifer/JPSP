import { AlertCircle, Inbox, Loader2, RefreshCw } from 'lucide-react';
import { ReactNode } from 'react';

export function LoadingState({
  label = 'Carregando...',
  compact = false,
}: {
  label?: string;
  compact?: boolean;
}) {
  return (
    <div
      role="status"
      aria-live="polite"
      className={`flex flex-col items-center justify-center gap-2 text-slate-500 ${
        compact ? 'py-6' : 'py-10'
      }`}
    >
      <Loader2 className="h-5 w-5 animate-spin text-primary" aria-hidden="true" />
      <p className="text-sm">{label}</p>
    </div>
  );
}

export function EmptyState({
  title,
  description,
  action,
  compact = false,
}: {
  title: string;
  description?: string;
  action?: ReactNode;
  compact?: boolean;
}) {
  return (
    <div
      className={`flex flex-col items-center justify-center text-center gap-2 rounded-2xl border border-slate-200 bg-white ${
        compact ? 'p-5' : 'p-8'
      }`}
    >
      <Inbox className="h-6 w-6 text-slate-400" aria-hidden="true" />
      <p className="text-sm font-semibold text-slate-800">{title}</p>
      {description && <p className="text-xs text-slate-500 max-w-md">{description}</p>}
      {action && <div className="pt-1">{action}</div>}
    </div>
  );
}

export function ErrorState({
  title = 'Não foi possível carregar os dados.',
  message,
  error,
  onRetry,
  compact = false,
}: {
  title?: string;
  message?: string;
  error?: unknown;
  onRetry?: () => void;
  compact?: boolean;
}) {
  const detail =
    message ??
    (error instanceof Error && error.message.trim()
      ? error.message
      : 'Verifique sua conexão e tente novamente.');

  return (
    <div
      role="alert"
      className={`flex flex-col items-center justify-center text-center gap-3 rounded-2xl border border-red-200 bg-red-50 text-red-800 ${
        compact ? 'p-4' : 'p-6'
      }`}
    >
      <div className="flex flex-col items-center gap-1">
        <AlertCircle className="h-6 w-6 text-red-600" aria-hidden="true" />
        <p className="text-sm font-semibold text-red-900">{title}</p>
        <p className="text-xs text-red-700 max-w-md">{detail}</p>
      </div>
      {onRetry && (
        <button
          type="button"
          onClick={onRetry}
          className="min-h-[44px] inline-flex items-center gap-2 rounded-xl border border-red-300 bg-white px-4 text-sm font-medium text-red-800 hover:bg-red-100"
        >
          <RefreshCw className="h-4 w-4" aria-hidden="true" />
          Tentar novamente
        </button>
      )}
    </div>
  );
}
