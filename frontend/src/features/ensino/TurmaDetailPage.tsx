import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { UserPlus } from 'lucide-react';
import { useParams } from 'react-router-dom';
import { listPessoas } from '../pessoas/pessoasApi';
import { createMatricula, getTurma, listMatriculas } from './ensinoApi';

export function TurmaDetailPage() {
  const { id } = useParams();
  const qc = useQueryClient();
  const [q, setQ] = useState('');
  const [pessoaId, setPessoaId] = useState('');

  const { data: turmaData } = useQuery({
    queryKey: ['ensino', 'turma', id],
    queryFn: () => getTurma(id!),
    enabled: Boolean(id),
  });

  const { data: matData } = useQuery({
    queryKey: ['ensino', 'matriculas', id],
    queryFn: () => listMatriculas(id!),
    enabled: Boolean(id),
  });

  const { data: pessoasData } = useQuery({
    queryKey: ['pessoas', 'turma-search', q],
    queryFn: () => listPessoas({ q, status: 'ATIVO', perPage: 25 }),
    enabled: q.length >= 2,
  });

  const matMut = useMutation({
    mutationFn: () => createMatricula(id!, { pessoa_id: pessoaId, papel: 'ALUNO' }),
    onSuccess: () => {
      setPessoaId('');
      setQ('');
      void qc.invalidateQueries({ queryKey: ['ensino', 'matriculas', id] });
    },
  });

  const turma = turmaData?.data;
  if (!turma) return <p className="text-sm text-slate-500 py-8 text-center">Carregando turma...</p>;

  return (
    <div className="space-y-4">
      <div className="rounded-2xl bg-white p-5 border border-slate-200">
        <h2 className="text-lg font-semibold text-slate-900">{turma.nome}</h2>
        <p className="text-xs text-slate-500">{turma.escola_nome} • {turma.status}</p>
      </div>

      <div className="rounded-2xl bg-white p-4 border border-slate-200 space-y-2">
        <p className="text-sm font-medium text-slate-800">Matricular Jovem da Igreja</p>
        <div className="flex flex-wrap gap-2">
          <input
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="Buscar jovem (2+ letras)..."
            className="flex-1 min-h-[44px] rounded-xl border border-slate-300 px-3 text-sm"
          />
          {(pessoasData?.data ?? []).length > 0 && (
            <select
              value={pessoaId}
              onChange={(e) => setPessoaId(e.target.value)}
              className="min-h-[44px] rounded-xl border border-slate-300 px-3 text-sm"
            >
              <option value="">Selecione...</option>
              {(pessoasData?.data ?? []).map((p) => (
                <option key={p.id} value={p.id}>{p.nome_completo}</option>
              ))}
            </select>
          )}
          <button
            type="button"
            disabled={!pessoaId}
            onClick={() => matMut.mutate()}
            className="min-h-[44px] inline-flex items-center gap-1.5 rounded-xl bg-primary px-4 text-sm font-medium text-white"
          >
            <UserPlus className="h-4 w-4" /> Matricular
          </button>
        </div>
      </div>

      <div className="rounded-2xl bg-white border border-slate-200 divide-y divide-slate-100">
        {(matData?.data ?? []).map((m) => (
          <div key={m.pessoa_id} className="p-4 flex items-center justify-between text-sm">
            <div>
              <p className="font-medium text-slate-900">{m.nome_completo}</p>
              <p className="text-xs text-slate-500">{m.igreja_nome} • {m.papel}</p>
            </div>
            <span className="rounded-full bg-slate-100 px-2.5 py-0.5 text-xs font-medium text-slate-700">
              {m.status_matricula}
            </span>
          </div>
        ))}
      </div>
    </div>
  );
}
