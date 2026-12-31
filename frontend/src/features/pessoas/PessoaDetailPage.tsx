import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Archive, ArrowLeft, ArrowRightLeft, Building2, Check, Pencil, Trash2 } from 'lucide-react';
import { Link, useLocation, useNavigate, useParams } from 'react-router-dom';
import { ConfirmDeleteModal } from '../../components/ui/ConfirmDeleteModal';
import { UserAvatar } from '../../components/ui/UserAvatar';
import { useAuth } from '../../contexts/AuthContext';
import {
  ESCOLARIDADE_LABELS,
  ESTADO_CIVIL_LABELS,
  formatEnumLabel,
  GENERO_PESSOA_LABELS,
  normalizeUf,
  STATUS_PESSOA_LABELS,
} from '../../lib/enum-labels';
import { formatDateOnlyPtBr } from '../../lib/formatDate';
import { getLedCelulaIds, isAdminRole } from '../../lib/rbac';
import { AprovarPendenteModal } from './AprovarPendenteModal';
import { getPessoa, hardDeletePessoa, updateStatusPessoa } from './pessoasApi';
import { TransferirCelulaModal } from './TransferirCelulaModal';
import { TransferirIgrejaModal } from './TransferirIgrejaModal';

export function PessoaDetailPage() {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const location = useLocation();
  const qc = useQueryClient();
  const { contextoAtivo, usuario, celulasLideradas } = useAuth();
  const [confirmStatusOpen, setConfirmStatusOpen] = useState(false);
  const [confirmDeleteOpen, setConfirmDeleteOpen] = useState(false);
  const [transferCelulaOpen, setTransferCelulaOpen] = useState(false);
  const [transferIgrejaOpen, setTransferIgrejaOpen] = useState(false);
  const [reviewOpen, setReviewOpen] = useState(false);

  const papel = contextoAtivo?.papel_codigo ?? 'MEMBRO';
  const isAdmin = isAdminRole(papel);
  const canHardDelete = isAdmin;
  const ledIds = getLedCelulaIds(celulasLideradas, contextoAtivo?.celula_id);

  const { data, isLoading } = useQuery({
    queryKey: ['pessoas', 'detail', id],
    queryFn: () => getPessoa(id!),
    enabled: Boolean(id),
  });

  const statusMut = useMutation({
    mutationFn: (nextStatus: 'ATIVO' | 'INATIVO') => updateStatusPessoa(id!, nextStatus),
    onSuccess: () => {
      setConfirmStatusOpen(false);
      void qc.invalidateQueries({ queryKey: ['pessoas'] });
    },
  });

  const hardDeleteMut = useMutation({
    mutationFn: () => hardDeletePessoa(id!),
    onSuccess: () => {
      setConfirmDeleteOpen(false);
      void qc.invalidateQueries({ queryKey: ['pessoas'] });
      navigate('/pessoas');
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
  const isSelf = Boolean(usuario?.pessoa_id) && usuario?.pessoa_id === p.id;
  const targetPerfil = p.perfilAcesso ?? p.perfil_acesso ?? null;
  const targetIsAdmin = targetPerfil === 'ADMIN_GLOBAL' || targetPerfil === 'ADMIN_LOCAL';
  const targetCelulaIds = p.celula_ids ?? p.celulas_lideradas_ids ?? [];
  const belongsToLedCelula = targetCelulaIds.some((cid) => ledIds.has(cid));
  const canLiderManageTarget =
    papel === 'LIDER_CELULA' && !targetIsAdmin && ledIds.size > 0 && belongsToLedCelula;
  const canEdit = isAdmin || isSelf || canLiderManageTarget;
  const canTransferCelula = isAdmin || canLiderManageTarget;
  const backFromState = (location.state as { from?: string } | null)?.from;
  const backPath =
    papel === 'MEMBRO'
      ? backFromState && backFromState.startsWith('/') && !backFromState.startsWith('/pessoas')
        ? backFromState
        : '/'
      : backFromState && backFromState.startsWith('/')
      ? backFromState
      : '/pessoas';

  return (
    <div className="space-y-4 pb-16">
      <nav aria-label="Breadcrumb" className="text-xs text-slate-500 flex items-center gap-1.5">
        <Link to={papel === 'MEMBRO' ? '/' : '/pessoas'} className="hover:text-primary font-medium">
          {papel === 'MEMBRO' ? 'Início' : 'Pessoas'}
        </Link>
        <span>/</span>
        <span className="text-slate-700 font-medium">Detalhes</span>
      </nav>
      <div className="rounded-2xl bg-white p-5 border border-slate-200 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3.5">
          <UserAvatar nome={p.nome_completo} fotoUrl={p.foto_url} size="lg" />
          <div>
            <h2 className="text-lg font-semibold text-slate-900">{p.nome_completo}</h2>
            <p className="text-xs text-slate-500">
              {p.igreja_nome ?? 'Igreja'} • Status: <span className="font-semibold">{formatEnumLabel(STATUS_PESSOA_LABELS, p.status)}</span>
            </p>
          </div>
        </div>
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => navigate(backPath)}
            className="min-h-[44px] inline-flex items-center gap-1.5 rounded-xl border border-slate-300 px-3.5 text-sm font-medium text-slate-700"
          >
            <ArrowLeft className="h-4 w-4" /> Voltar
          </button>
          {isAdmin && p.status === 'PENDENTE_REVISAO' && (
            <button
              type="button"
              onClick={() => setReviewOpen(true)}
              className="min-h-[44px] inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-4 text-sm font-medium text-white"
            >
              <Check className="h-4 w-4" /> Aprovar / Mesclar
            </button>
          )}
          {canEdit && (
            <Link
              to={`/pessoas/${p.id}/editar`}
              state={{ from: `${location.pathname}${location.search}` }}
              className="min-h-[44px] inline-flex items-center gap-1.5 rounded-xl bg-primary px-4 text-sm font-medium text-white"
            >
              <Pencil className="h-4 w-4" /> Editar
            </Link>
          )}
          {canTransferCelula && p.igreja_id && (
            <button
              type="button"
              onClick={() => setTransferCelulaOpen(true)}
              className="min-h-[44px] inline-flex items-center gap-1.5 rounded-xl border border-slate-300 px-3.5 text-sm font-medium text-slate-700"
            >
              <ArrowRightLeft className="h-4 w-4" /> Transferir de Grupo
            </button>
          )}
          {isAdmin && p.igreja_id && (
            <button
              type="button"
              onClick={() => setTransferIgrejaOpen(true)}
              className="min-h-[44px] inline-flex items-center gap-1.5 rounded-xl border border-slate-300 px-3.5 text-sm font-medium text-slate-700"
            >
              <Building2 className="h-4 w-4" /> Transferir de Igreja
            </button>
          )}
          {canHardDelete && (
            <button
              type="button"
              onClick={() => setConfirmStatusOpen(true)}
              className="min-h-[44px] inline-flex items-center gap-1.5 rounded-xl border border-amber-200 px-3.5 text-sm font-medium text-amber-800"
            >
              <Archive className="h-4 w-4" /> {isInativo ? 'Reativar' : 'Desativar'}
            </button>
          )}
          {canHardDelete && !isSelf && (
            <button
              type="button"
              onClick={() => setConfirmDeleteOpen(true)}
              className="min-h-[44px] inline-flex items-center gap-1.5 rounded-xl border border-red-200 px-3.5 text-sm font-medium text-red-700"
            >
              <Trash2 className="h-4 w-4" /> Excluir Definitivamente
            </button>
          )}
        </div>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        <div className="rounded-2xl bg-white p-5 border border-slate-200 space-y-2 text-sm">
          <h3 className="font-semibold text-slate-900">Dados Pessoais & Contato</h3>
          {p.codigo && <p><strong>Código:</strong> #{p.codigo}</p>}
          <p><strong>Nome social:</strong> {p.nome_social ?? '—'}</p>
          <p><strong>Documento 1 / CPF:</strong> {p.cpf ?? '—'}</p>
          <p><strong>Documento 2:</strong> {p.documento_2 ?? '—'}</p>
          <p><strong>E-mail:</strong> {p.email ?? '—'}</p>
          <p><strong>Telefone:</strong> {p.telefone ?? '—'}</p>
          <p>
            <strong>Data de nascimento:</strong>{' '}
            {p.data_nascimento ? formatDateOnlyPtBr(p.data_nascimento) : '—'}
          </p>
          <p>
            <strong>Data de conversão:</strong>{' '}
            {p.data_conversao ? formatDateOnlyPtBr(p.data_conversao) : '—'}
          </p>
          <p><strong>Gênero:</strong> {formatEnumLabel(GENERO_PESSOA_LABELS, p.genero)}</p>
          <p><strong>Estado civil:</strong> {formatEnumLabel(ESTADO_CIVIL_LABELS, p.estado_civil)}</p>
          {p.estado_civil === 'CASADO' && (
            <>
              <p><strong>Cônjuge:</strong> {p.nome_conjuge ?? '—'}</p>
              <p>
                <strong>Cônjuge convertido:</strong>{' '}
                {p.conjuge_convertido === true
                  ? 'Sim'
                  : p.conjuge_convertido === false
                  ? 'Não'
                  : 'Não informado'}
              </p>
            </>
          )}
          <p>
            <strong>Batizado(a):</strong>{' '}
            {p.batizado === true ? 'Sim' : p.batizado === false ? 'Não' : 'Não informado'}
          </p>
          {p.batizado === true && (
            <>
              <p>
                <strong>Data do batismo:</strong>{' '}
                {p.data_batismo ? formatDateOnlyPtBr(p.data_batismo) : '—'}
              </p>
              <p><strong>Local do batismo:</strong> {p.local_batismo ?? '—'}</p>
            </>
          )}
          <p><strong>Escolaridade:</strong> {formatEnumLabel(ESCOLARIDADE_LABELS, p.escolaridade)}</p>
          {(p.categorias ?? []).length > 0 && (
            <div className="pt-1 flex flex-wrap gap-1.5">
              {(p.categorias ?? []).map((cat) => (
                <span
                  key={cat.id}
                  className="rounded-full bg-primary/10 text-primary px-2.5 py-0.5 text-xs font-medium"
                >
                  {cat.nome}
                </span>
              ))}
            </div>
          )}
          {(p.cargos ?? []).length > 0 && (
            <div className="pt-2 space-y-1">
              <p className="text-xs font-semibold text-slate-600">Cargos Ministeriais</p>
              <div className="flex flex-wrap gap-1.5">
                {(p.cargos ?? []).map((cargo) => (
                  <span
                    key={cargo.id}
                    className="rounded-full bg-slate-100 text-slate-800 px-2.5 py-0.5 text-xs font-medium"
                  >
                    {cargo.nome}
                  </span>
                ))}
              </div>
            </div>
          )}
        </div>

        <div className="rounded-2xl bg-white p-5 border border-slate-200 space-y-2 text-sm">
          <h3 className="font-semibold text-slate-900">Endereço & Observações</h3>
          <p>
            <strong>Endereço:</strong>{' '}
            {p.endereco_logradouro
              ? `${p.endereco_logradouro}, ${p.endereco_numero ?? 's/n'} - ${p.endereco_bairro ?? ''}`
              : '—'}
          </p>
          <p><strong>Cidade/UF:</strong> {p.endereco_cidade ?? '—'} / {normalizeUf(p.endereco_estado) || '—'}</p>
          <p><strong>Anotações:</strong> {p.anotacoes_publicas ?? '—'}</p>
          {(p.campos_adicionais ?? []).length > 0 && (
            <div className="pt-2 border-t border-slate-100 space-y-1">
              <h4 className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                Campos Adicionais
              </h4>
              {(p.campos_adicionais ?? []).map((campo) => {
                const displayVal =
                  campo.valor_texto ??
                  campo.valor_data ??
                  (Array.isArray(campo.valor_json)
                    ? campo.valor_json.join(', ')
                    : campo.valor_json != null
                    ? String(campo.valor_json)
                    : campo.arquivo_url ?? '—');
                return (
                  <p key={campo.campo_id}>
                    <strong>{campo.rotulo ?? 'Campo'}:</strong> {displayVal}
                  </p>
                );
              })}
            </div>
          )}
          {(p.transferencias ?? []).length > 0 && (
            <div className="pt-2 border-t border-slate-100 space-y-1">
              <h4 className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                Histórico de Transferências
              </h4>
              {(p.transferencias ?? []).map((t) => (
                <p key={t.id} className="text-xs text-slate-600">
                  {t.igreja_origem_nome} → {t.igreja_destino_nome} ({t.motivo})
                </p>
              ))}
            </div>
          )}
        </div>
      </div>

      <ConfirmDeleteModal
        open={confirmStatusOpen}
        title={isInativo ? 'Reativar pessoa' : 'Desativar pessoa'}
        description={`Deseja realmente ${isInativo ? 'reativar' : 'desativar'} "${p.nome_completo}"? O histórico será mantido.`}
        confirmLabel={isInativo ? 'Reativar' : 'Desativar'}
        isLoading={statusMut.isPending}
        onCancel={() => setConfirmStatusOpen(false)}
        onConfirm={() => statusMut.mutate(isInativo ? 'ATIVO' : 'INATIVO')}
      />

      <ConfirmDeleteModal
        open={confirmDeleteOpen}
        title="Excluir pessoa definitivamente"
        description={`Esta ação é irreversível: remove "${p.nome_completo}" e seu usuário do banco de dados, liberando CPF e e-mail para novo cadastro.`}
        confirmLabel="Excluir Definitivamente"
        requireConfirmationText="EXCLUIR"
        isLoading={hardDeleteMut.isPending}
        onCancel={() => setConfirmDeleteOpen(false)}
        onConfirm={() => hardDeleteMut.mutate()}
      />

      {p.igreja_id && (
        <TransferirCelulaModal
          open={transferCelulaOpen}
          pessoaId={p.id}
          pessoaNome={p.nome_completo}
          igrejaId={p.igreja_id}
          onClose={() => setTransferCelulaOpen(false)}
        />
      )}

      {isAdmin && p.igreja_id && (
        <TransferirIgrejaModal
          open={transferIgrejaOpen}
          pessoaId={p.id}
          pessoaNome={p.nome_completo}
          igrejaAtualId={p.igreja_id}
          onClose={() => setTransferIgrejaOpen(false)}
          onTransferred={() => {
            if (papel === 'ADMIN_LOCAL') {
              navigate('/pessoas');
            } else {
              void qc.invalidateQueries({ queryKey: ['pessoas', 'detail', p.id] });
            }
          }}
        />
      )}

      {isAdmin && (
        <AprovarPendenteModal
          open={reviewOpen}
          pessoa={p}
          onClose={() => setReviewOpen(false)}
          onApproved={() => {
            void qc.invalidateQueries({ queryKey: ['pessoas', 'detail', p.id] });
          }}
        />
      )}
    </div>
  );
}
