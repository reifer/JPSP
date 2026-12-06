import { useQuery } from '@tanstack/react-query';
import { Globe, Users } from 'lucide-react';
import { Link } from 'react-router-dom';
import { listTurmas } from './ensinoApi';

export function TurmasPage() {
  const { data } = useQuery({ queryKey: ['ensino', 'turmas'], queryFn: listTurmas });

  return (
    <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
      {(data?.data ?? []).map((t) => (
        <Link
          key={t.id}
          to={`/ensino/turmas/${t.id}`}
          className="rounded-2xl bg-white p-4 border border-slate-200 hover:border-primary space-y-2"
        >
          <div className="flex items-start justify-between gap-2">
            <div>
              <h3 className="font-semibold text-slate-900">{t.nome}</h3>
              <p className="text-xs text-slate-500">{t.escola_nome}</p>
            </div>
            {t.escopo === 'PRESBITERIO' && (
              <span className="inline-flex items-center gap-1 rounded-full bg-indigo-50 text-indigo-700 px-2.5 py-0.5 text-xs font-medium">
                <Globe className="h-3 w-3" /> Presbitério
              </span>
            )}
          </div>
          <div className="flex items-center justify-between text-xs text-slate-600 pt-2 border-t border-slate-100">
            <span className="inline-flex items-center gap-1">
              <Users className="h-4 w-4" /> {t.total_matriculas} matriculados
            </span>
            <span className="font-medium">{t.status}</span>
          </div>
        </Link>
      ))}
    </div>
  );
}
