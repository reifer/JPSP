import { useEffect, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  ArrowLeft,
  ArrowRightLeft,
  BarChart3,
  GitBranch,
  MapPin,
  Pencil,
  Plus,
  Save,
  Search,
  Trash2,
  Users,
} from 'lucide-react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import {
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { Button } from '../../components/ui/Button';
import { ConfirmDeleteModal } from '../../components/ui/ConfirmDeleteModal';
import { formatDateOnlyPtBr } from '../../lib/formatDate';
import { GroupCoverImage } from '../../components/ui/GroupCoverImage';
import { UserAvatar } from '../../components/ui/UserAvatar';
import { useAuth } from '../../contexts/AuthContext';
import { resolveAssetUrl } from '../../lib/api-client';
import { formatEnumLabel, STATUS_CELULA_LABELS } from '../../lib/enum-labels';
import { getLedCelulaIds } from '../../lib/rbac';
import { listPessoas } from '../pessoas/pessoasApi';
import { TransferirCelulaModal } from '../pessoas/TransferirCelulaModal';
import { CelulaChamadaDrawer } from './CelulaChamadaDrawer';
import {
  addMembroCelula,
  archiveCelula,
  CelulaItem,
  CelulaMembroItem,
  CelulaReuniaoItem,
  getCelulaDetail,
  getMetricasReunioes,
  listReunioes,
  updateCelula,
  updateMembroCelula,
} from './celulasApi';

const DIA_LABELS: Record<string, string> = {
  DOMINGO: 'Domingo',
  SEGUNDA: 'Segunda',
  TERCA: 'Terça',
  QUARTA: 'Quarta',
  QUINTA: 'Quinta',
  SEXTA: 'Sexta',
  SABADO: 'Sábado',
};

const PERFIL_LABELS: Record<string, string> = {
  MASCULINO: 'Masculino',
  FEMININO: 'Feminino',
  AMBOS: 'Ambos',
};

const TURNO_LABELS: Record<string, string> = {
  MANHA: 'Manhã',
  TARDE: 'Tarde',
  NOITE: 'Noite',
  NAO_DEFINIDO: 'Não definido',
};

const FUNCAO_LABELS: Record<string, string> = {
  LIDER: 'Líder',
  CO_LIDER: 'Co-líder',
  ANFITRIAO: 'Anfitrião',
  MEMBRO: 'Membro',
  VISITANTE: 'Visitante',
};

export function formatEnderecoCelula(celula: Partial<CelulaItem>): string {
  const rua = [celula.endereco?.trim(), celula.numero?.trim()].filter(Boolean).join(', ');
  const cidadeEstado = [celula.cidade?.trim(), celula.estado?.trim()].filter(Boolean).join(' - ');
  const partes = [rua, celula.bairro?.trim(), cidadeEstado].filter(Boolean);
  return partes.length > 0 ? partes.join(' • ') : 'Não informado';
}

export function CelulaDetailPage() {
  const { id } = useParams();
  const navigate = useNavigate();
  const qc = useQueryClient();
  const { contextoAtivo, celulasLideradas } = useAuth();

  const [chamadaOpen, setChamadaOpen] = useState(false);
  const [editingReuniao, setEditingReuniao] = useState<CelulaReuniaoItem | null>(null);
  const [metricasInicio, setMetricasInicio] = useState('');
  const [metricasFim, setMetricasFim] = useState('');
  const [archiveOpen, setArchiveOpen] = useState(false);
  const [removeTarget, setRemoveTarget] = useState<CelulaMembroItem | null>(null);
  const [transferTarget, setTransferTarget] = useState<CelulaMembroItem | null>(null);

  const [membroFiltro, setMembroFiltro] = useState('');
  const [addOpen, setAddOpen] = useState(false);
  const [pessoaQuery, setPessoaQuery] = useState('');
  const [pessoaId, setPessoaId] = useState('');
  const [funcao, setFuncao] = useState('MEMBRO');
  const [membroError, setMembroError] = useState('');

  const [anotacoes, setAnotacoes] = useState('');
  const [anotacoesSaved, setAnotacoesSaved] = useState(false);

  const isAdmin =
    contextoAtivo?.papel_codigo === 'ADMIN_GLOBAL' ||
    contextoAtivo?.papel_codigo === 'ADMIN_LOCAL';
  const ledIds = getLedCelulaIds(celulasLideradas, contextoAtivo?.celula_id);
  const canEdit =
    isAdmin ||
    (contextoAtivo?.papel_codigo === 'LIDER_CELULA' && Boolean(id) && ledIds.has(id!));
  const canArchive = isAdmin;

  const { data: detailData } = useQuery({
    queryKey: ['celulas', 'detail', id],
    queryFn: () => getCelulaDetail(id!),
    enabled: Boolean(id),
  });

  const celula = detailData?.data;

  useEffect(() => {
    if (celula) {
      setAnotacoes(celula.anotacoes ?? '');
    }
  }, [celula?.id, celula?.anotacoes]);

  const { data: reunioesData } = useQuery({
    queryKey: ['celulas', 'reunioes', id],
    queryFn: () => listReunioes(id!),
    enabled: Boolean(id),
  });

  const { data: metricasData } = useQuery({
    queryKey: ['celulas', 'reunioes', 'metricas', id, metricasInicio, metricasFim],
    queryFn: () =>
      getMetricasReunioes(id!, {
        data_inicio: metricasInicio || undefined,
        data_fim: metricasFim || undefined,
      }),
    enabled: Boolean(id),
  });

  const { data: pessoasData } = useQuery({
    queryKey: ['pessoas', 'celula-add', celula?.igreja_id, pessoaQuery],
    queryFn: () =>
      listPessoas({
        q: pessoaQuery,
        status: 'ATIVO',
        igrejaId: celula?.igreja_id,
        perPage: 20,
      }),
    enabled: addOpen && Boolean(celula?.igreja_id) && pessoaQuery.trim().length >= 2,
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
      setMembroError('');
      setAddOpen(false);
      void qc.invalidateQueries({ queryKey: ['celulas', 'detail', id] });
    },
    onError: (err: Error) => {
      setMembroError(err.message || 'Não foi possível vincular o participante.');
    },
  });

  const removeMembroMut = useMutation({
    mutationFn: (membroId: string) => updateMembroCelula(id!, membroId, { ativo: false }),
    onSuccess: () => {
      setRemoveTarget(null);
      void qc.invalidateQueries({ queryKey: ['celulas', 'detail', id] });
    },
  });

  const saveAnotacoesMut = useMutation({
    mutationFn: () => updateCelula(id!, { anotacoes }),
    onSuccess: () => {
      setAnotacoesSaved(true);
      void qc.invalidateQueries({ queryKey: ['celulas', 'detail', id] });
      setTimeout(() => setAnotacoesSaved(false), 3000);
    },
  });

  if (!celula) {
    return <p className="text-sm text-slate-500 py-8 text-center">Carregando grupo...</p>;
  }

  const avatarResolved = resolveAssetUrl(celula.avatar_url);
  const lideres =
    celula.lideres ??
    celula.membros.filter((m) => m.funcao === 'LIDER' || m.funcao === 'CO_LIDER');
  const membrosFiltrados = celula.membros.filter((m) => {
    if (!membroFiltro.trim()) return true;
    const term = membroFiltro.trim().toLowerCase();
    return (
      m.nome_completo.toLowerCase().includes(term) ||
      (m.telefone ?? '').toLowerCase().includes(term)
    );
  });
  const enderecoFormatado = formatEnderecoCelula(celula);

  return (
    <div className="space-y-5 pb-20">
      <nav aria-label="Breadcrumb" className="text-xs text-slate-500 flex items-center gap-1.5">
        <Link to="/celulas" className="hover:text-primary font-medium">
          Grupos
        </Link>
        <span>/</span>
        <span className="text-slate-700 font-medium">Detalhes</span>
      </nav>
      {/* Cabeçalho de ações */}
      <div className="rounded-2xl bg-white p-5 border border-slate-200 flex flex-wrap items-center justify-between gap-3">
        <div>
          <div className="flex items-center gap-2">
            <h2 className="text-lg font-semibold text-slate-900">{celula.nome}</h2>
            {celula.codigo !== undefined && (
              <span className="text-xs text-slate-400">#{celula.codigo}</span>
            )}
          </div>
          <p className="text-xs text-slate-500">
            {DIA_LABELS[celula.dia_semana] ?? celula.dia_semana} •{' '}
            {PERFIL_LABELS[celula.perfil_genero] ?? celula.perfil_genero} •{' '}
            {formatEnumLabel(STATUS_CELULA_LABELS, celula.status)}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Link
            to="/celulas"
            className="min-h-[44px] inline-flex items-center gap-1.5 rounded-xl border border-slate-300 px-3.5 text-sm font-medium text-slate-700"
          >
            <ArrowLeft className="h-4 w-4" /> Voltar
          </Link>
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

      {/* Bloco Superior em 3 Colunas */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4 items-start">
        {/* Coluna 1: Identidade & Liderança */}
        <section className="rounded-2xl bg-white border border-slate-200 overflow-hidden shadow-sm">
          <div className="relative">
            <GroupCoverImage
              nome={celula.nome}
              capaUrl={celula.capa_url}
              className="rounded-none border-0 border-b border-slate-200"
            />
            {avatarResolved && (
              <img
                src={avatarResolved}
                alt={`Avatar de ${celula.nome}`}
                className="absolute -bottom-5 left-4 h-12 w-12 rounded-full object-cover border-2 border-white shadow bg-white"
              />
            )}
          </div>
          <div className={`p-4 space-y-4 ${avatarResolved ? 'pt-7' : ''}`}>
            {celula.descricao && (
              <p className="text-sm text-slate-600">{celula.descricao}</p>
            )}
            <div className="space-y-2.5">
              <h3 className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                Liderança
              </h3>
              {lideres.length === 0 ? (
                <p className="text-sm text-slate-500">Nenhum líder vinculado.</p>
              ) : (
                <div className="space-y-2">
                  {lideres.map((lider) => (
                    <div
                      key={lider.id ?? lider.pessoa_id}
                      className="flex items-center justify-between gap-2 rounded-xl border border-slate-100 bg-slate-50/70 p-2.5"
                    >
                      <div className="flex items-center gap-2.5 min-w-0">
                        <UserAvatar
                          nome={lider.nome_completo}
                          fotoUrl={lider.foto_url}
                          size="sm"
                        />
                        <span className="text-sm font-medium text-slate-900 truncate">
                          {lider.nome_completo}
                        </span>
                      </div>
                      <span className="rounded-full bg-primary/10 px-2.5 py-0.5 text-xs font-medium text-primary shrink-0">
                        {FUNCAO_LABELS[lider.funcao ?? 'LIDER'] ?? 'Líder'}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </section>

        {/* Coluna 2: Pessoas (Membros) */}
        <section className="rounded-2xl bg-white border border-slate-200 p-4 shadow-sm space-y-3">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Users className="h-4 w-4 text-primary" />
              <h3 className="text-sm font-semibold text-slate-900">Pessoas</h3>
              <span className="rounded-full bg-slate-100 px-2 py-0.5 text-xs font-semibold text-slate-700">
                {celula.membros.length}
              </span>
            </div>
            {canEdit && (
              <button
                type="button"
                aria-expanded={addOpen}
                onClick={() => {
                  setAddOpen((v) => !v);
                  setMembroError('');
                }}
                className="min-h-[44px] inline-flex items-center gap-1.5 rounded-xl bg-primary px-3 text-xs font-medium text-white"
              >
                <Plus className="h-4 w-4" aria-hidden="true" /> Adicionar
              </button>
            )}
          </div>

          {addOpen && canEdit && (
            <div className="rounded-xl border border-slate-200 bg-slate-50 p-3 space-y-2.5">
              <label htmlFor="celula-add-pessoa-busca" className="sr-only">
                Buscar pessoa para vincular ao grupo
              </label>
              <input
                id="celula-add-pessoa-busca"
                value={pessoaQuery}
                onChange={(e) => setPessoaQuery(e.target.value)}
                placeholder="Buscar pessoa (2+ letras)..."
                className="w-full min-h-[44px] rounded-xl border border-slate-300 bg-white px-3 text-sm"
              />
              {(pessoasData?.data ?? []).length > 0 && (
                <>
                  <label htmlFor="celula-add-pessoa-select" className="sr-only">
                    Selecionar pessoa
                  </label>
                  <select
                    id="celula-add-pessoa-select"
                    value={pessoaId}
                    onChange={(e) => setPessoaId(e.target.value)}
                    className="w-full min-h-[44px] rounded-xl border border-slate-300 bg-white px-3 text-sm"
                  >
                    <option value="">Selecione uma pessoa...</option>
                    {(pessoasData?.data ?? []).map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.nome_completo}
                      </option>
                    ))}
                  </select>
                </>
              )}
              <div className="flex gap-2">
                <label htmlFor="celula-add-funcao" className="sr-only">
                  Função do participante no grupo
                </label>
                <select
                  id="celula-add-funcao"
                  value={funcao}
                  onChange={(e) => setFuncao(e.target.value)}
                  className="flex-1 min-h-[44px] rounded-xl border border-slate-300 bg-white px-3 text-sm"
                >
                  <option value="MEMBRO">Membro</option>
                  <option value="LIDER">Líder</option>
                  <option value="CO_LIDER">Co-líder</option>
                  <option value="ANFITRIAO">Anfitrião</option>
                </select>
                <Button
                  variant="primary"
                  size="sm"
                  disabled={!pessoaId || addMembroMut.isPending}
                  onClick={() => addMembroMut.mutate()}
                >
                  Vincular
                </Button>
              </div>
              {membroError && <p role="alert" className="text-xs text-red-600">{membroError}</p>}
            </div>
          )}

          <div className="relative">
            <Search className="h-4 w-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" aria-hidden="true" />
            <label htmlFor="celula-membro-filtro" className="sr-only">
              Filtrar participantes do grupo
            </label>
            <input
              id="celula-membro-filtro"
              type="search"
              value={membroFiltro}
              onChange={(e) => setMembroFiltro(e.target.value)}
              placeholder="Filtrar participantes..."
              className="w-full min-h-[44px] rounded-xl border border-slate-300 bg-white pl-9 pr-3 text-sm"
            />
          </div>

          <div className="divide-y divide-slate-100 max-h-80 overflow-y-auto pr-1">
            {membrosFiltrados.length === 0 ? (
              <p className="text-xs text-slate-500 py-4 text-center">
                Nenhum participante encontrado.
              </p>
            ) : (
              membrosFiltrados.map((m) => (
                <div key={m.id} className="py-2.5 flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2.5 min-w-0">
                    <UserAvatar nome={m.nome_completo} fotoUrl={m.foto_url} size="sm" />
                    <div className="min-w-0">
                      <p className="text-sm font-medium text-slate-900 truncate">
                        {m.nome_completo}
                      </p>
                      <p className="text-xs text-slate-500">
                        {FUNCAO_LABELS[m.funcao] ?? m.funcao}
                        {m.telefone ? ` • ${m.telefone}` : ''}
                      </p>
                    </div>
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    {canEdit && (
                      <button
                        type="button"
                        onClick={() => setTransferTarget(m)}
                        className="min-h-[44px] min-w-[44px] inline-flex items-center justify-center rounded-xl border border-slate-200 text-slate-700"
                        aria-label={`Transferir ${m.nome_completo} de grupo`}
                        title="Transferir de Grupo"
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
              ))
            )}
          </div>
        </section>

        {/* Coluna 3: Ficha Informações */}
        <section className="rounded-2xl bg-white border border-slate-200 p-4 shadow-sm space-y-3">
          <h3 className="text-sm font-semibold text-slate-900">Informações</h3>
          <dl className="space-y-2.5 text-sm">
            <div>
              <dt className="text-xs font-medium text-slate-500">Data de abertura</dt>
              <dd className="text-slate-900">
                {celula.data_abertura
                  ? formatDateOnlyPtBr(celula.data_abertura)
                  : 'Não informada'}
              </dd>
            </div>
            <div>
              <dt className="text-xs font-medium text-slate-500">Dia e horário</dt>
              <dd className="text-slate-900">
                {DIA_LABELS[celula.dia_semana] ?? celula.dia_semana}
                {celula.horario ? ` às ${celula.horario.slice(0, 5)}` : ''}
                {celula.turno ? ` (${TURNO_LABELS[celula.turno] ?? celula.turno})` : ''}
              </dd>
            </div>
            <div>
              <dt className="text-xs font-medium text-slate-500">Perfil</dt>
              <dd className="text-slate-900">
                {PERFIL_LABELS[celula.perfil_genero] ?? celula.perfil_genero}
              </dd>
            </div>
            <div>
              <dt className="text-xs font-medium text-slate-500 mb-1">Categorias</dt>
              <dd className="flex flex-wrap gap-1.5">
                {(celula.categorias ?? []).length === 0 ? (
                  <span className="text-slate-500">Sem categoria</span>
                ) : (
                  (celula.categorias ?? []).map((cat) => (
                    <span
                      key={cat.id}
                      className="rounded-full bg-primary/10 px-2.5 py-0.5 text-xs font-medium text-primary"
                    >
                      {cat.nome}
                    </span>
                  ))
                )}
              </dd>
            </div>
            <div>
              <dt className="text-xs font-medium text-slate-500">Grupo de origem</dt>
              <dd>
                {celula.celula_origem_id ? (
                  <Link
                    to={`/celulas/${celula.celula_origem_id}`}
                    className="text-primary font-medium hover:underline"
                  >
                    {celula.celula_origem_nome ?? 'Ver grupo de origem'}
                  </Link>
                ) : (
                  <span className="text-slate-500">Nenhum</span>
                )}
              </dd>
            </div>
            <div>
              <dt className="text-xs font-medium text-slate-500">Endereço</dt>
              <dd className="text-slate-900">{enderecoFormatado}</dd>
            </div>
          </dl>
        </section>
      </div>

      {/* Blocos Complementares */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <section className="rounded-2xl bg-white border border-slate-200 p-4 shadow-sm space-y-2">
          <div className="flex items-center gap-2">
            <MapPin className="h-4 w-4 text-primary" />
            <h3 className="text-sm font-semibold text-slate-900">Localização</h3>
          </div>
          <p className="text-sm text-slate-700">{enderecoFormatado}</p>
          <p className="text-xs text-slate-500">
            {celula.latitude && celula.longitude
              ? `Coordenadas: ${celula.latitude}, ${celula.longitude}`
              : 'Coordenadas ainda não cadastradas para este grupo.'}
          </p>
        </section>

        <section className="rounded-2xl bg-white border border-slate-200 p-4 shadow-sm space-y-3">
          <h3 className="text-sm font-semibold text-slate-900">Anotações do grupo</h3>
          <label htmlFor="celula-anotacoes" className="sr-only">
            Anotações do grupo
          </label>
          <textarea
            id="celula-anotacoes"
            value={anotacoes}
            onChange={(e) => setAnotacoes(e.target.value)}
            disabled={!canEdit}
            rows={3}
            placeholder="Registre observações internas sobre este grupo..."
            className="w-full rounded-xl border border-slate-300 bg-white p-3 text-sm disabled:bg-slate-50"
          />
          {canEdit && (
            <div className="flex items-center justify-between gap-2">
              <span role="status" className="text-xs text-emerald-700">
                {anotacoesSaved ? 'Anotações salvas com sucesso.' : ''}
              </span>
              <Button
                variant="primary"
                size="sm"
                disabled={saveAnotacoesMut.isPending}
                onClick={() => saveAnotacoesMut.mutate()}
              >
                <Save className="h-4 w-4" aria-hidden="true" /> Salvar anotações
              </Button>
            </div>
          )}
        </section>
      </div>

      {/* Grupos filhos */}
      <section className="rounded-2xl bg-white border border-slate-200 p-4 shadow-sm space-y-3">
        <div className="flex items-center gap-2">
          <GitBranch className="h-4 w-4 text-primary" />
          <h3 className="text-sm font-semibold text-slate-900">Grupos filhos</h3>
        </div>
        {celula.celulas_filhas.length === 0 ? (
          <p className="text-sm text-slate-500">Nenhum grupo filho vinculado.</p>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
            {celula.celulas_filhas.map((filha) => (
              <Link
                key={filha.id}
                to={`/celulas/${filha.id}`}
                className="min-h-[44px] flex items-center justify-between rounded-xl border border-slate-200 px-3.5 py-2 text-sm hover:border-primary"
              >
                <span className="font-medium text-slate-900 truncate">{filha.nome}</span>
                <span className="text-xs text-slate-500 shrink-0">
                  {formatEnumLabel(STATUS_CELULA_LABELS, filha.status)}
                </span>
              </Link>
            ))}
          </div>
        )}
      </section>

      {/* Reuniões e Painel Analítico de Presença */}
      <div className="grid grid-cols-1 xl:grid-cols-2 gap-4 items-start">
        <section className="rounded-2xl bg-white border border-slate-200 shadow-sm overflow-hidden">
          <div className="p-4 border-b border-slate-100 flex items-center justify-between gap-2">
            <h3 className="text-sm font-semibold text-slate-900">Reuniões</h3>
            {canEdit && (
              <button
                type="button"
                onClick={() => {
                  setEditingReuniao(null);
                  setChamadaOpen(true);
                }}
                className="min-h-[44px] inline-flex items-center gap-1.5 rounded-xl bg-primary px-3 text-xs font-medium text-white"
              >
                <Plus className="h-4 w-4" /> Nova reunião
              </button>
            )}
          </div>
          {(reunioesData?.data ?? []).length === 0 ? (
            <p className="p-4 text-sm text-slate-500">Nenhuma reunião registrada.</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-50 text-slate-500 uppercase">
                  <tr>
                    <th className="px-4 py-2.5">Data</th>
                    <th className="px-4 py-2.5">Assunto</th>
                    <th className="px-4 py-2.5">Participantes</th>
                    <th className="px-4 py-2.5">Visitantes</th>
                    <th className="px-4 py-2.5">Total</th>
                    {canEdit && <th className="px-4 py-2.5 text-right">Ações</th>}
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {(reunioesData?.data ?? []).map((r) => {
                    const totalGeral = r.total_geral ?? r.total_presentes + r.qtd_visitantes;
                    return (
                      <tr key={r.id}>
                        <td className="px-4 py-3 font-medium text-slate-900 whitespace-nowrap">
                          {formatDateOnlyPtBr(r.data_reuniao)}
                        </td>
                        <td className="px-4 py-3 text-slate-700">
                          <div>{r.tema || 'Reunião Semanal'}</div>
                          {r.estudo_titulo && (
                            <span className="inline-block mt-0.5 rounded-full bg-primary/10 px-2 py-0.5 text-[11px] font-medium text-primary">
                              {r.estudo_titulo}
                            </span>
                          )}
                        </td>
                        <td className="px-4 py-3 text-slate-700">{r.total_presentes}</td>
                        <td className="px-4 py-3 text-slate-700">{r.qtd_visitantes}</td>
                        <td className="px-4 py-3 font-semibold text-slate-900">{totalGeral}</td>
                        {canEdit && (
                          <td className="px-4 py-3 text-right">
                            <button
                              type="button"
                              onClick={() => {
                                setEditingReuniao(r);
                                setChamadaOpen(true);
                              }}
                              className="min-h-[44px] inline-flex items-center gap-1 rounded-lg border border-slate-200 px-3 text-xs font-medium text-slate-700"
                            >
                              <Pencil className="h-3.5 w-3.5" /> Editar
                            </button>
                          </td>
                        )}
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </section>

        <section className="rounded-2xl bg-white border border-slate-200 p-4 shadow-sm space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <BarChart3 className="h-4 w-4 text-primary" />
              <h3 className="text-sm font-semibold text-slate-900">
                Presentes nas últimas reuniões
              </h3>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <input
                type="date"
                aria-label="Data início métricas"
                value={metricasInicio}
                onChange={(e) => setMetricasInicio(e.target.value)}
                className="min-h-[44px] rounded-xl border border-slate-300 px-2.5 text-xs"
              />
              <input
                type="date"
                aria-label="Data fim métricas"
                value={metricasFim}
                onChange={(e) => setMetricasFim(e.target.value)}
                className="min-h-[44px] rounded-xl border border-slate-300 px-2.5 text-xs"
              />
            </div>
          </div>

          <div className="grid grid-cols-3 gap-2.5">
            <div className="rounded-xl bg-emerald-50 border border-emerald-200 p-3 text-center">
              <p className="text-[11px] font-semibold uppercase text-emerald-700">PARTICIPANTES</p>
              <p className="text-lg font-bold text-emerald-900">
                {metricasData?.data?.totais?.participantes ?? 0}
              </p>
            </div>
            <div className="rounded-xl bg-amber-50 border border-amber-200 p-3 text-center">
              <p className="text-[11px] font-semibold uppercase text-amber-700">VISITANTES</p>
              <p className="text-lg font-bold text-amber-900">
                {metricasData?.data?.totais?.visitantes ?? 0}
              </p>
            </div>
            <div className="rounded-xl bg-slate-100 border border-slate-200 p-3 text-center">
              <p className="text-[11px] font-semibold uppercase text-slate-600">TOTAL</p>
              <p className="text-lg font-bold text-slate-900">
                {metricasData?.data?.totais?.total ?? 0}
              </p>
            </div>
          </div>

          {(metricasData?.data?.serie ?? []).length === 0 ? (
            <p className="text-xs text-slate-500 text-center py-6">
              Sem dados de presença no período selecionado.
            </p>
          ) : (
            <div className="h-56 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={metricasData?.data?.serie ?? []}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                  <XAxis
                    dataKey="data_reuniao"
                    tickFormatter={(v) => formatDateOnlyPtBr(String(v))}
                    tick={{ fontSize: 11 }}
                  />
                  <YAxis allowDecimals={false} tick={{ fontSize: 11 }} />
                  <Tooltip labelFormatter={(label) => formatDateOnlyPtBr(String(label))} />
                  <Bar dataKey="participantes" name="Participantes" fill="#10b981" radius={[4, 4, 0, 0]} />
                  <Bar dataKey="visitantes" name="Visitantes" fill="#f59e0b" radius={[4, 4, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          )}
        </section>
      </div>

      {chamadaOpen && (
        <CelulaChamadaDrawer
          celulaId={celula.id}
          membros={celula.membros}
          reuniaoInicial={editingReuniao}
          onClose={() => {
            setChamadaOpen(false);
            setEditingReuniao(null);
          }}
        />
      )}

      <ConfirmDeleteModal
        open={archiveOpen}
        title="Arquivar grupo"
        description={`Deseja realmente arquivar o grupo "${celula.nome}"?`}
        confirmLabel="Arquivar"
        isLoading={archiveMut.isPending}
        onCancel={() => setArchiveOpen(false)}
        onConfirm={() => archiveMut.mutate()}
      />

      <ConfirmDeleteModal
        open={Boolean(removeTarget)}
        title="Remover participante"
        description={`Remover "${removeTarget?.nome_completo ?? ''}" deste grupo?`}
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
