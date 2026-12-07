import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowRightLeft, CalendarCheck, MapPin, Pencil, Plus, Trash2 } from 'lucide-react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { ConfirmDeleteModal } from '../../components/ui/ConfirmDeleteModal';
import { UserAvatar } from '../../components/ui/UserAvatar';
import { useAuth } from '../../contexts/AuthContext';
import { listPessoas } from '../pessoas/pessoasApi';
import { TransferirCelulaModal } from '../pessoas/TransferirCelulaModal';
import { CelulaChamadaDrawer } from './CelulaChamadaDrawer';
import {
  addMembroCelula,
  archiveCelula,
  CelulaMembroItem,
  getCelulaDetail,
  listReunioes,
  updateMembroCelula,
} from './celulasApi';

export function CelulaDetailPage() {
  const { id } = useParams();
  const navigate = useNavigate();
  const qc = useQueryClient();
  const { contextoAtivo } = useAuth();
  const [tab, setTab] = useState<'geral' | 'membros' | 'reunioes' | 'mapa'>('geral');
  const [chamadaOpen, setChamadaOpen] = useState(false);
  const [archiveOpen, setArchiveOpen] = useState(false);
  const [removeTarget, setRemoveTarget] = useState<CelulaMembroItem | null>(null);
  const [transferTarget, setTransferTarget] = useState<CelulaMembroItem | null>(null);
  const [pessoaQuery, setPessoaQuery] = useState('');
  const [pessoaId, setPessoaId] = useState('');
  const [funcao, setFuncao] = useState('MEMBRO');

  const canEdit =
    contextoAtivo?.papel_codigo === 'ADMIN_GLOBAL' ||
    contextoAtivo?.papel_codigo === 'ADMIN_LOCAL' ||
    contextoAtivo?.papel_codigo === 'LIDER_CELULA';
  const canArchive =
    contextoAtivo?.papel_codigo === 'ADMIN_GLOBAL' ||
    contextoAtivo?.papel_codigo === 'ADMIN_LOCAL';

  const { data: detailData } = useQuery({
    queryKey: ['celulas', 'detail', id],
    queryFn: () => getCelulaDetail(id!),
    enabled: Boolean(id),
  });

  const { data: reunioesData } = useQuery({
    queryKey: ['celulas', 'reunioes', id],
    queryFn: () => listReunioes(id!),
    enabled: Boolean(id) && tab === 'reunioes',
  });

  const { data: pessoasData } = useQuery({
    queryKey: ['pessoas', 'celula-add', pessoaQuery],
    queryFn: () => listPessoas({ q: pessoaQuery, status: 'ATIVO', perPage: 20 }),
    enabled: tab === 'membros' && pessoaQuery.length >= 2,
  });

  const archiveMut = useMutation({
    mutationFn: () => archiveCelula(id!),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['celulas'] });
      navigate('/celulas');
    },
  });

  const addMembroMut = useMutation({
    mutationFn: () => addMembroCelula(id!, { pessoa_id: pessoaId, funcao }),
    onSuccess: () => {
      setPessoaId('');
      setPessoaQuery('');
      void qc.invalidateQueries({ queryKey: ['celulas', 'detail', id] });
    },
  });

  const removeMembroMut = useMutation({
    mutationFn: (membroId: string) => updateMembroCelula(id!, membroId, { ativo: false }),
    onSuccess: () => {
      setRemoveTarget(null);
      void qc.invalidateQueries({ queryKey: ['celulas', 'detail', id] });
    },
  });

  const celula = detailData?.data;
  if (!celula) {
    return <p className="text-sm text-slate-500 py-8 text-center">Carregando célula...</p>;
  }

  return (
    <div className="space-y-4 pb-20">
      <div className="rounded-2xl bg-white p-5 border border-slate-200 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-semibold text-slate-900">{celula.nome}</h2>
          <p className="text-xs text-slate-500">
            {celula.dia_semana} • {celula.perfil_genero} • {celula.status}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => setChamadaOpen(true)}
            className="min-h-[44px] inline-flex items-center gap-2 rounded-xl bg-primary px-4 text-sm font-medium text-white"
          >
            <CalendarCheck className="h-4 w-4" /> Lançar Frequência
          </button>
          {canEdit && (
            <Link
              to={`/celulas/${celula.id}/editar`}
              className="min-h-[44px] inline-flex items-center gap-1.5 rounded-xl border border-slate-300 px-3.5 text-sm font-medium text-slate-700"
            >
              <Pencil className="h-4 w-4" /> Editar
            </Link>
          )}
          {canArchive && (
            <button
              type="button"
              onClick={() => setArchiveOpen(true)}
              className="min-h-[44px] inline-flex items-center gap-1.5 rounded-xl border border-red-200 px-3.5 text-sm font-medium text-red-700"
            >
              <Trash2 className="h-4 w-4" /> Arquivar
            </button>
          )}
        </div>
      </div>

      <div className="flex gap-2 overflow-x-auto">
        {[
          { key: 'geral', label: '1. Visão Geral' },
          { key: 'membros', label: '2. Participantes' },
          { key: 'reunioes', label: '3. Reuniões' },
          { key: 'mapa', label: '4. Mapa' },
        ].map((t) => (
          <button
            key={t.key}
            type="button"
            onClick={() => setTab(t.key as typeof tab)}
            className={`min-h-[44px] px-3.5 rounded-xl text-sm font-medium shrink-0 ${
              tab === t.key ? 'bg-slate-900 text-white' : 'bg-white border border-slate-200 text-slate-700'
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>

      {tab === 'geral' && (
        <div className="rounded-2xl bg-white p-5 border border-slate-200 text-sm space-y-2">
          <p><strong>Endereço:</strong> {celula.endereco ?? 'Não informado'}, {celula.bairro ?? ''}</p>
          <p><strong>Cidade:</strong> {celula.cidade ?? 'São Paulo'}</p>
          <p><strong>Células Filhas:</strong> {celula.celulas_filhas.length}</p>
        </div>
      )}

      {tab === 'membros' && (
        <div className="space-y-4">
          {canEdit && (
            <div className="rounded-2xl bg-white p-4 border border-slate-200 flex flex-wrap gap-2 items-end">
              <div className="flex-1 min-w-[200px]">
                <label className="block text-xs font-medium text-slate-600 mb-1">Buscar pessoa</label>
                <input
                  value={pessoaQuery}
                  onChange={(e) => setPessoaQuery(e.target.value)}
                  placeholder="Digite 2+ letras..."
                  className="w-full min-h-[44px] rounded-xl border border-slate-300 px-3 text-sm"
                />
              </div>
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
              <select
                value={funcao}
                onChange={(e) => setFuncao(e.target.value)}
                className="min-h-[44px] rounded-xl border border-slate-300 px-3 text-sm"
              >
                <option value="MEMBRO">Membro</option>
                <option value="LIDER">Líder</option>
                <option value="CO_LIDER">Co-líder</option>
                <option value="ANFITRIAO">Anfitrião</option>
              </select>
              <button
                type="button"
                disabled={!pessoaId || addMembroMut.isPending}
                onClick={() => addMembroMut.mutate()}
                className="min-h-[44px] inline-flex items-center gap-1.5 rounded-xl bg-primary px-4 text-sm font-medium text-white disabled:opacity-50"
              >
                <Plus className="h-4 w-4" /> Adicionar
              </button>
            </div>
          )}

          <div className="rounded-2xl bg-white border border-slate-200 divide-y divide-slate-100">
            {celula.membros.map((m) => (
              <div key={m.id} className="p-4 flex items-center justify-between gap-2">
                <div className="flex items-center gap-3 min-w-0">
                  <UserAvatar nome={m.nome_completo} fotoUrl={m.foto_url} size="sm" />
                  <div className="min-w-0">
                    <p className="font-medium text-slate-900 truncate">{m.nome_completo}</p>
                    <p className="text-xs text-slate-500">{m.telefone ?? 'Sem telefone'}</p>
                  </div>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <span className="rounded-full bg-slate-100 px-2.5 py-0.5 text-xs font-medium text-slate-700">
                    {m.funcao}
                  </span>
                  {canEdit && (
                    <button
                      type="button"
                      onClick={() => setTransferTarget(m)}
                      className="min-h-[44px] min-w-[44px] inline-flex items-center justify-center rounded-xl border border-slate-300 text-slate-700"
                      aria-label={`Transferir ${m.nome_completo} de célula`}
                      title="Transferir de Célula"
                    >
                      <ArrowRightLeft className="h-4 w-4" />
                    </button>
                  )}
                  {canArchive && (
                    <button
                      type="button"
                      onClick={() => setRemoveTarget(m)}
                      className="min-h-[44px] min-w-[44px] inline-flex items-center justify-center rounded-xl border border-red-200 text-red-700"
                      aria-label={`Remover ${m.nome_completo}`}
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  )}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {tab === 'reunioes' && (
        <div className="rounded-2xl bg-white border border-slate-200 divide-y divide-slate-100">
          {(reunioesData?.data ?? []).map((r) => (
            <div key={r.id} className="p-4 flex items-center justify-between">
              <div>
                <p className="font-medium text-slate-900">{r.tema || 'Reunião Semanal'}</p>
                <p className="text-xs text-slate-500">{new Date(r.data_reuniao).toLocaleDateString('pt-BR')}</p>
              </div>
              <span className="text-xs font-medium text-slate-700">
                {r.total_presentes}/{r.total_chamados} presentes • {r.qtd_visitantes} visitantes
              </span>
            </div>
          ))}
        </div>
      )}

      {tab === 'mapa' && (
        <div className="rounded-2xl bg-white p-6 border border-slate-200 text-center space-y-2">
          <MapPin className="h-8 w-8 text-primary mx-auto" />
          <p className="text-sm text-slate-700">
            {celula.latitude && celula.longitude
              ? `Coordenadas: ${celula.latitude}, ${celula.longitude}`
              : 'Coordenadas ainda não geocodificadas para esta célula.'}
          </p>
        </div>
      )}

      {chamadaOpen && (
        <CelulaChamadaDrawer
          celulaId={celula.id}
          membros={celula.membros}
          onClose={() => setChamadaOpen(false)}
        />
      )}

      <ConfirmDeleteModal
        open={archiveOpen}
        title="Arquivar célula"
        description={`Deseja realmente arquivar a célula "${celula.nome}"?`}
        confirmLabel="Arquivar"
        isLoading={archiveMut.isPending}
        onCancel={() => setArchiveOpen(false)}
        onConfirm={() => archiveMut.mutate()}
      />

      <ConfirmDeleteModal
        open={Boolean(removeTarget)}
        title="Remover participante"
        description={`Remover "${removeTarget?.nome_completo ?? ''}" desta célula?`}
        confirmLabel="Remover"
        isLoading={removeMembroMut.isPending}
        onCancel={() => setRemoveTarget(null)}
        onConfirm={() => removeTarget && removeMembroMut.mutate(removeTarget.id)}
      />

      {transferTarget && (
        <TransferirCelulaModal
          open={Boolean(transferTarget)}
          pessoaId={transferTarget.pessoa_id}
          pessoaNome={transferTarget.nome_completo}
          igrejaId={celula.igreja_id}
          celulaAtualId={celula.id}
          onClose={() => setTransferTarget(null)}
        />
      )}
    </div>
  );
}
