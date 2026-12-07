import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Archive, ArrowLeft, Pencil } from 'lucide-react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { ConfirmDeleteModal } from '../../components/ui/ConfirmDeleteModal';
import { arquivarPessoa, getPessoa } from './pessoasApi';

export function PessoaDetailPage() {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const qc = useQueryClient();
  const [confirmOpen, setConfirmOpen] = useState(false);

  const { data, isLoading } = useQuery({
    queryKey: ['pessoas', 'detail', id],
    queryFn: () => getPessoa(id!),
    enabled: Boolean(id),
  });

  const archiveMut = useMutation({
    mutationFn: (arquivar: boolean) => arquivarPessoa(id!, arquivar),
    onSuccess: () => {
      setConfirmOpen(false);
      void qc.invalidateQueries({ queryKey: ['pessoas'] });
    },
  });

  if (isLoading) {
    return <p className="text-sm text-slate-500 py-8 text-center">Carregando pessoa...</p>;
  }

  const p = data?.data;
  if (!p) {
    return <p className="text-sm text-slate-500 py-8 text-center">Pessoa não encontrada.</p>;
  }

  const isInativo = p.status === 'INATIVO';

  return (
    <div className="space-y-4 pb-16">
      <div className="rounded-2xl bg-white p-5 border border-slate-200 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-semibold text-slate-900">{p.nome_completo}</h2>
          <p className="text-xs text-slate-500">
            {p.igreja_nome ?? 'Igreja'} • Status: <span className="font-semibold">{p.status}</span>
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => navigate('/pessoas')}
            className="min-h-[44px] inline-flex items-center gap-1.5 rounded-xl border border-slate-300 px-3.5 text-sm font-medium text-slate-700"
          >
            <ArrowLeft className="h-4 w-4" /> Voltar
          </button>
          <Link
            to={`/pessoas/${p.id}/editar`}
            className="min-h-[44px] inline-flex items-center gap-1.5 rounded-xl bg-primary px-4 text-sm font-medium text-white"
          >
            <Pencil className="h-4 w-4" /> Editar
          </Link>
          <button
            type="button"
            onClick={() => setConfirmOpen(true)}
            className="min-h-[44px] inline-flex items-center gap-1.5 rounded-xl border border-red-200 px-3.5 text-sm font-medium text-red-700"
          >
            <Archive className="h-4 w-4" /> {isInativo ? 'Reativar' : 'Arquivar'}
          </button>
        </div>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        <div className="rounded-2xl bg-white p-5 border border-slate-200 space-y-2 text-sm">
          <h3 className="font-semibold text-slate-900">Dados Pessoais & Contato</h3>
          <p><strong>Nome social:</strong> {p.nome_social ?? '—'}</p>
          <p><strong>E-mail:</strong> {p.email ?? '—'}</p>
          <p><strong>Telefone:</strong> {p.telefone ?? '—'}</p>
          <p><strong>Gênero:</strong> {p.genero}</p>
          <p><strong>Estado civil:</strong> {p.estado_civil}</p>
          <p><strong>Escolaridade:</strong> {p.escolaridade}</p>
        </div>

        <div className="rounded-2xl bg-white p-5 border border-slate-200 space-y-2 text-sm">
          <h3 className="font-semibold text-slate-900">Endereço & Observações</h3>
          <p>
            <strong>Endereço:</strong>{' '}
            {p.endereco_logradouro
              ? `${p.endereco_logradouro}, ${p.endereco_numero ?? 's/n'} - ${p.endereco_bairro ?? ''}`
              : '—'}
          </p>
          <p><strong>Cidade/UF:</strong> {p.endereco_cidade ?? '—'} / {p.endereco_estado ?? '—'}</p>
          <p><strong>Anotações:</strong> {p.anotacoes_publicas ?? '—'}</p>
        </div>
      </div>

      <ConfirmDeleteModal
        open={confirmOpen}
        title={isInativo ? 'Reativar pessoa' : 'Arquivar pessoa'}
        description={`Deseja realmente ${isInativo ? 'reativar' : 'arquivar'} "${p.nome_completo}"?`}
        confirmLabel={isInativo ? 'Reativar' : 'Arquivar'}
        isLoading={archiveMut.isPending}
        onCancel={() => setConfirmOpen(false)}
        onConfirm={() => archiveMut.mutate(!isInativo)}
      />
    </div>
  );
}
