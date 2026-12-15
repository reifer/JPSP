import { ShieldCheck } from 'lucide-react';
import { useAuth } from '../../contexts/AuthContext';
import { DesignacoesPanel } from './DesignacoesPanel';

export function DesignacoesPage() {
  const { contextoAtivo } = useAuth();
  const igrejaId = contextoAtivo?.igreja_id ?? '';
  const isAdminLocal = contextoAtivo?.papel_codigo === 'ADMIN_LOCAL';

  if (!isAdminLocal || !igrejaId) {
    return (
      <div className="rounded-2xl bg-white p-6 border border-slate-200 text-sm text-slate-600">
        Apenas o Administrador Local da igreja pode gerenciar designações.
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <div className="rounded-2xl bg-white p-5 border border-slate-200 space-y-1">
        <div className="flex items-center gap-2">
          <ShieldCheck className="h-5 w-5 text-primary" />
          <h2 className="text-lg font-semibold text-slate-900">Designações da Igreja</h2>
        </div>
        <p className="text-xs text-slate-500">
          Escolha entre os membros ativos da sua igreja quem terá acesso ao módulo Financeiro ou à publicação de Estudos.
        </p>
      </div>

      <div className="rounded-2xl bg-white p-5 border border-slate-200">
        <DesignacoesPanel igrejaId={igrejaId} canManage />
      </div>
    </div>
  );
}
