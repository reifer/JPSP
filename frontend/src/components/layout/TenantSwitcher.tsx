import { useQuery } from '@tanstack/react-query';
import { Building2 } from 'lucide-react';
import { useAuth } from '../../contexts/AuthContext';
import { apiFetch } from '../../lib/api-client';
import { IgrejaResumo } from '../../types/auth';

function formatPapelLabel(papel: string): string {
  switch (papel) {
    case 'LIDER_CELULA':
      return 'LÍDER';
    case 'ADMIN_GLOBAL':
      return 'ADMIN GLOBAL';
    case 'ADMIN_LOCAL':
      return 'ADMIN LOCAL';
    case 'MEMBRO':
      return 'MEMBRO';
    default:
      return papel;
  }
}

export function TenantSwitcher() {
  const { usuario, contextoAtivo, contextosDisponiveis, switchContext } = useAuth();

  const { data: igrejasData } = useQuery({
    queryKey: ['core', 'igrejas'],
    queryFn: () => apiFetch<{ data: IgrejaResumo[] }>('/igrejas?ativo=true'),
    enabled: Boolean(usuario?.is_global_admin),
  });

  if (!contextoAtivo) return null;

  if (usuario?.is_global_admin) {
    const igrejas = igrejasData?.data ?? [];
    const currentValue =
      contextoAtivo.modo === 'PRESBITERIO' ? 'PRESBITERIO' : (contextoAtivo.igreja_id ?? '');

    return (
      <div className="flex items-center gap-2">
        <Building2 className="h-4 w-4 text-slate-500 hidden sm:block" />
        <select
          aria-label="Selecionar contexto"
          value={currentValue}
          onChange={(e) => {
            const val = e.target.value;
            if (val === 'PRESBITERIO') {
              void switchContext({ modo: 'PRESBITERIO' });
            } else {
              void switchContext({ modo: 'LOCAL', igreja_id: val });
            }
          }}
          className="min-h-[44px] max-w-[9rem] sm:max-w-[14rem] md:max-w-xs truncate rounded-xl border border-slate-300 bg-white px-2.5 sm:px-3 py-2 text-xs sm:text-sm font-medium text-slate-800 shadow-sm focus:outline-none focus:ring-2 focus:ring-primary"
        >
          <option value="PRESBITERIO">Visão Presbitério</option>
          {igrejas.map((ig) => (
            <option key={ig.id} value={ig.id}>
              {ig.nome_juventude}
            </option>
          ))}
        </select>
      </div>
    );
  }

  const buildLocalContextValue = (ctx: {
    igreja_id?: string | null;
    papel_codigo: string;
    celula_id?: string | null;
  }) => `${ctx.igreja_id ?? ''}:${ctx.papel_codigo}:${ctx.celula_id ?? ''}`;

  return (
    <div className="flex items-center gap-2">
      <select
        aria-label="Contexto ativo"
        value={buildLocalContextValue(contextoAtivo)}
        onChange={(e) => {
          const [igrejaId = '', papelCodigo = '', rawCelulaId = ''] = e.target.value.split(':');
          if (igrejaId) {
            void switchContext({
              modo: 'LOCAL',
              igreja_id: igrejaId,
              papel_codigo: papelCodigo,
              celula_id: rawCelulaId || null,
            });
          }
        }}
        className="min-h-[44px] max-w-[9rem] sm:max-w-[14rem] md:max-w-xs truncate rounded-xl border border-slate-300 bg-white px-2.5 sm:px-3 py-2 text-xs sm:text-sm font-medium text-slate-800 shadow-sm"
      >
        {contextosDisponiveis.map((ctx) => (
          <option
            key={`${ctx.igreja_id ?? 'presb'}-${ctx.papel_codigo}-${ctx.celula_id ?? 'all'}`}
            value={buildLocalContextValue(ctx)}
          >
            {ctx.nome_juventude ?? 'Presbitério'}
            {ctx.celula_nome ? ` — ${ctx.celula_nome}` : ''} ({formatPapelLabel(ctx.papel_codigo)})
          </option>
        ))}
      </select>
    </div>
  );
}
