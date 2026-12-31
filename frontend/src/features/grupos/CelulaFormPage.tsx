import { ChangeEvent, FormEvent, useEffect, useRef, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowLeft, Camera, Save, Trash2, X } from 'lucide-react';
import { Link, useLocation, useNavigate, useParams } from 'react-router-dom';
import { GroupCoverImage } from '../../components/ui/GroupCoverImage';
import { ImageCropModal } from '../../components/ui/ImageCropModal';
import { UserAvatar } from '../../components/ui/UserAvatar';
import { useAuth } from '../../contexts/AuthContext';
import { apiFetch, uploadImagem } from '../../lib/api-client';
import { DIA_SEMANA_LABELS, formatIgrejaSelectLabel } from '../../lib/enum-labels';
import { listPessoas } from '../pessoas/pessoasApi';
import { createCelula, getCelulaDetail, listCelulaCategorias, updateCelula } from './celulasApi';

interface IgrejaOption {
  id: string;
  nome_igreja: string;
  nome_juventude: string;
}

export function CelulaFormPage() {
  const { id } = useParams<{ id?: string }>();
  const isEditing = Boolean(id);
  const { contextoAtivo } = useAuth();
  const isGlobalAdmin = contextoAtivo?.papel_codigo === 'ADMIN_GLOBAL';
  const navigate = useNavigate();
  const location = useLocation();
  const qc = useQueryClient();

  function resolveBackPath(): string {
    const from = (location.state as { from?: string } | null)?.from;
    if (from && from.startsWith('/')) return from;
    return isEditing && id ? `/celulas/${id}` : '/celulas';
  }

  const [igrejaId, setIgrejaId] = useState(contextoAtivo?.igreja_id ?? '');
  const [nome, setNome] = useState('');
  const [descricao, setDescricao] = useState('');
  const [capaUrl, setCapaUrl] = useState('');
  const [avatarUrl, setAvatarUrl] = useState('');
  const [dataAbertura, setDataAbertura] = useState('');
  const [diaSemana, setDiaSemana] = useState('');
  const [perfilGenero, setPerfilGenero] = useState('');
  const [horario, setHorario] = useState('');
  const [turno, setTurno] = useState('NAO_DEFINIDO');
  const [bairro, setBairro] = useState('');
  const [selectedCategoriaIds, setSelectedCategoriaIds] = useState<string[]>([]);
  const [uploadingCapa, setUploadingCapa] = useState(false);
  const [uploadingAvatar, setUploadingAvatar] = useState(false);
  const [mediaNotice, setMediaNotice] = useState<string | null>(null);
  const [cropState, setCropState] = useState<{ file: File; target: 'capa' | 'avatar' } | null>(null);
  const [liderQuery, setLiderQuery] = useState('');
  const [selectedLideres, setSelectedLideres] = useState<Array<{ id: string; nome: string }>>([]);
  const [error, setError] = useState<string | null>(null);
  const [invalidFields, setInvalidFields] = useState<Record<string, boolean>>({});
  const prevRouteIdRef = useRef<string | undefined>(id);
  const initializedIdRef = useRef<string | null>(null);
  const igrejaSelectRef = useRef<HTMLSelectElement | null>(null);
  const diaSemanaSelectRef = useRef<HTMLSelectElement | null>(null);
  const perfilGeneroSelectRef = useRef<HTMLSelectElement | null>(null);

  const effectiveIgrejaId = isGlobalAdmin ? igrejaId : (contextoAtivo?.igreja_id ?? '');

  const { data: igrejasData } = useQuery({
    queryKey: ['igrejas', 'ativas', 'celula-form'],
    queryFn: () => apiFetch<{ data: IgrejaOption[] }>('/igrejas?ativo=true'),
    enabled: isGlobalAdmin && !isEditing,
  });

  const { data: detailData } = useQuery({
    queryKey: ['celulas', 'detail', id],
    queryFn: () => getCelulaDetail(id!),
    enabled: isEditing,
    refetchOnWindowFocus: false,
  });

  const { data: categoriasData } = useQuery({
    queryKey: ['celulas', 'categorias'],
    queryFn: listCelulaCategorias,
  });

  useEffect(() => {
    if (prevRouteIdRef.current !== id) {
      prevRouteIdRef.current = id;
      initializedIdRef.current = null;
      setIgrejaId(contextoAtivo?.igreja_id ?? '');
      setNome('');
      setDescricao('');
      setCapaUrl('');
      setAvatarUrl('');
      setDataAbertura('');
      setDiaSemana('');
      setPerfilGenero('');
      setHorario('');
      setTurno('NAO_DEFINIDO');
      setBairro('');
      setSelectedCategoriaIds([]);
      setLiderQuery('');
      setSelectedLideres([]);
      setCropState(null);
      setMediaNotice(null);
      setError(null);
      setInvalidFields({});
    }
  }, [id, contextoAtivo?.igreja_id]);

  useEffect(() => {
    if (!isEditing || !id || !detailData?.data || detailData.data.id !== id) return;
    if (initializedIdRef.current === detailData.data.id) return;
    initializedIdRef.current = detailData.data.id;
    const c = detailData.data;
      setIgrejaId(c.igreja_id);
      setNome(c.nome);
      setDescricao(c.descricao ?? '');
      setCapaUrl(c.capa_url ?? '');
      setAvatarUrl(c.avatar_url ?? '');
      setDataAbertura(c.data_abertura ? c.data_abertura.slice(0, 10) : '');
      setDiaSemana(c.dia_semana);
      setPerfilGenero(c.perfil_genero);
      setHorario(c.horario ? c.horario.slice(0, 5) : '');
      setTurno(c.turno ?? 'NAO_DEFINIDO');
      setBairro(c.bairro ?? '');
      setSelectedCategoriaIds(c.categoria_ids ?? []);
      setSelectedLideres(
        c.membros
          .filter((m) => m.funcao === 'LIDER')
          .map((m) => ({ id: m.pessoa_id, nome: m.nome_completo }))
      );
  }, [detailData]);

  const { data: pessoasData } = useQuery({
    queryKey: ['pessoas', 'lideres-select', effectiveIgrejaId, liderQuery],
    queryFn: () =>
      listPessoas({
        q: liderQuery || undefined,
        categoria: 'LIDER',
        igrejaId: effectiveIgrejaId,
        status: 'ATIVO',
        perPage: 50,
      }),
    enabled: !isEditing && Boolean(effectiveIgrejaId),
  });

  const mut = useMutation({
    mutationFn: () => {
      if (isEditing && id) {
        return updateCelula(id, {
          nome,
          descricao: descricao.trim() || null,
          capa_url: capaUrl || null,
          avatar_url: avatarUrl || null,
          data_abertura: dataAbertura || null,
          dia_semana: diaSemana,
          perfil_genero: perfilGenero,
          horario: horario || null,
          turno,
          bairro: bairro || null,
          categoria_ids: selectedCategoriaIds,
        });
      }
      return createCelula({
        ...(isGlobalAdmin && igrejaId ? { igrejaId } : {}),
        nome,
        descricao: descricao.trim() || null,
        capa_url: capaUrl || null,
        avatar_url: avatarUrl || null,
        data_abertura: dataAbertura || null,
        dia_semana: diaSemana,
        perfil_genero: perfilGenero,
        horario: horario || null,
        turno,
        bairro: bairro || null,
        categoria_ids: selectedCategoriaIds,
        liderIds: selectedLideres.map((l) => l.id),
      });
    },
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['celulas'] });
      navigate(resolveBackPath());
    },
    onError: (err: Error) => setError(err.message),
  });

  function handleIgrejaChange(nextIgrejaId: string) {
    setIgrejaId(nextIgrejaId);
    setSelectedLideres([]);
    setLiderQuery('');
  }

  function handleAddLider(pessoaId: string) {
    if (!pessoaId) return;
    const found = (pessoasData?.data ?? []).find((p) => p.id === pessoaId);
    if (!found) return;
    setSelectedLideres((prev) =>
      prev.some((l) => l.id === found.id) ? prev : [...prev, { id: found.id, nome: found.nome_completo }]
    );
  }

  function handleRemoveLider(pessoaId: string) {
    setSelectedLideres((prev) => prev.filter((l) => l.id !== pessoaId));
  }

  function handleImageUpload(
    e: ChangeEvent<HTMLInputElement>,
    target: 'capa' | 'avatar'
  ) {
    const file = e.target.files?.[0];
    if (!file) return;
    setError(null);
    setCropState({ file, target });
    e.target.value = '';
  }

  async function handleCroppedGroupImage(croppedFile: File, target: 'capa' | 'avatar') {
    setCropState(null);
    setError(null);
    if (target === 'capa') setUploadingCapa(true);
    else setUploadingAvatar(true);

    try {
      const res = await uploadImagem(croppedFile, 'grupos');
      if (target === 'capa') setCapaUrl(res.data.url);
      else setAvatarUrl(res.data.url);
      setMediaNotice('Imagem carregada. Clique em Salvar para aplicar as alterações do grupo.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erro ao enviar imagem.');
    } finally {
      if (target === 'capa') setUploadingCapa(false);
      else setUploadingAvatar(false);
    }
  }

  function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    const nextInvalid: Record<string, boolean> = {};
    if (!isEditing && isGlobalAdmin && !igrejaId) {
      nextInvalid.igrejaId = true;
    }
    if (!diaSemana) nextInvalid.diaSemana = true;
    if (!perfilGenero) nextInvalid.perfilGenero = true;

    setInvalidFields(nextInvalid);
    if (nextInvalid.igrejaId) {
      setError('Selecione a igreja do grupo.');
      igrejaSelectRef.current?.scrollIntoView?.({ behavior: 'smooth', block: 'center' });
      igrejaSelectRef.current?.focus?.();
      return;
    }
    if (nextInvalid.diaSemana || nextInvalid.perfilGenero) {
      setError('Selecione explicitamente o dia da semana e o perfil de gênero.');
      const targetRef = nextInvalid.diaSemana ? diaSemanaSelectRef : perfilGeneroSelectRef;
      targetRef.current?.scrollIntoView?.({ behavior: 'smooth', block: 'center' });
      targetRef.current?.focus?.();
      return;
    }
    mut.mutate();
  }

  const availableLideres = (pessoasData?.data ?? []).filter(
    (p) => !selectedLideres.some((sel) => sel.id === p.id)
  );

  return (
    <form onSubmit={handleSubmit} className="space-y-5 pb-[calc(9.5rem+env(safe-area-inset-bottom))] md:pb-28">
      <nav aria-label="Breadcrumb" className="text-xs text-slate-500 flex items-center gap-1.5">
        <Link to="/celulas" className="hover:text-primary font-medium">
          Grupos
        </Link>
        {isEditing && id && (
          <>
            <span>/</span>
            <Link to={`/celulas/${id}`} className="hover:text-primary font-medium truncate max-w-[12rem]">
              {nome || 'Detalhes'}
            </Link>
          </>
        )}
        <span>/</span>
        <span className="text-slate-700 font-medium">{isEditing ? 'Editar' : 'Novo Grupo'}</span>
      </nav>
      <h2 className="text-lg font-semibold text-slate-900">
        {isEditing ? 'Editar Grupo' : 'Novo Grupo'}
      </h2>

      <div className="rounded-2xl bg-white p-5 border border-slate-200 space-y-4">
        <h3 className="text-sm font-semibold text-slate-900">Imagens do Grupo (Capa e Avatar)</h3>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4 items-center">
          <div className="space-y-2">
            <GroupCoverImage nome={nome || 'Novo Grupo'} capaUrl={capaUrl || null} />
            <div className="flex flex-wrap gap-2">
              <label className="min-h-[44px] inline-flex items-center gap-2 rounded-xl border border-slate-300 bg-white px-3.5 text-sm font-medium text-slate-700 cursor-pointer hover:bg-slate-50">
                <Camera className="h-4 w-4" />
                <span>{uploadingCapa ? 'Enviando...' : 'Upload Capa'}</span>
                <input
                  type="file"
                  accept="image/jpeg,image/png,image/webp,image/heic,image/heif,.heic,.heif"
                  onChange={(e) => void handleImageUpload(e, 'capa')}
                  disabled={uploadingCapa}
                  className="sr-only"
                />
              </label>
              {capaUrl && (
                <button
                  type="button"
                  onClick={() => {
                    setCapaUrl('');
                    setMediaNotice('Capa removida. Clique em Salvar para confirmar.');
                  }}
                  className="min-h-[44px] inline-flex items-center gap-1.5 rounded-xl border border-red-200 px-3 text-sm font-medium text-red-700"
                >
                  <Trash2 className="h-4 w-4" /> Remover Capa
                </button>
              )}
            </div>
          </div>

          <div className="flex items-center gap-4">
            <UserAvatar nome={nome || 'Grupo'} fotoUrl={avatarUrl || null} size="lg" />
            <div className="space-y-2">
              <p className="text-xs text-slate-500">Capa / Avatar do Grupo (opcional, até 5 MB)</p>
              <div className="flex flex-wrap gap-2">
                <label className="min-h-[44px] inline-flex items-center gap-2 rounded-xl border border-slate-300 bg-white px-3.5 text-sm font-medium text-slate-700 cursor-pointer hover:bg-slate-50">
                  <Camera className="h-4 w-4" />
                  <span>{uploadingAvatar ? 'Enviando...' : 'Upload Avatar'}</span>
                  <input
                    type="file"
                    accept="image/jpeg,image/png,image/webp,image/heic,image/heif,.heic,.heif"
                    onChange={(e) => void handleImageUpload(e, 'avatar')}
                    disabled={uploadingAvatar}
                    className="sr-only"
                  />
                </label>
                {avatarUrl && (
                  <button
                    type="button"
                    onClick={() => {
                      setAvatarUrl('');
                      setMediaNotice('Avatar removido. Clique em Salvar para confirmar.');
                    }}
                    className="min-h-[44px] inline-flex items-center gap-1.5 rounded-xl border border-red-200 px-3 text-sm font-medium text-red-700"
                  >
                    <Trash2 className="h-4 w-4" /> Remover
                  </button>
                )}
              </div>
              {mediaNotice && (
                <p role="status" className="text-xs font-medium text-amber-700">
                  {mediaNotice}
                </p>
              )}
            </div>
          </div>
        </div>
      </div>

      <div className="rounded-2xl bg-white p-5 border border-slate-200 grid grid-cols-1 md:grid-cols-2 gap-4">
        {!isEditing && isGlobalAdmin && (
          <div className="md:col-span-2">
            <label htmlFor="celula-igreja" className="block text-sm font-medium text-slate-700 mb-1">Igreja *</label>
            <select
              id="celula-igreja"
              ref={igrejaSelectRef}
              required
              aria-invalid={invalidFields.igrejaId || undefined}
              value={igrejaId}
              onChange={(e) => {
                handleIgrejaChange(e.target.value);
                setInvalidFields((prev) => ({ ...prev, igrejaId: false }));
              }}
              className={`w-full min-h-[44px] rounded-xl border px-3 text-sm ${
                invalidFields.igrejaId ? 'border-red-400 bg-red-50/40' : 'border-slate-300'
              }`}
            >
              <option value="">Selecione uma igreja...</option>
              {(igrejasData?.data ?? []).map((ig) => (
                <option key={ig.id} value={ig.id}>
                  {formatIgrejaSelectLabel(ig)}
                </option>
              ))}
            </select>
          </div>
        )}

        <div>
          <label htmlFor="celula-nome" className="block text-sm font-medium text-slate-700 mb-1">Nome do Grupo *</label>
          <input
            id="celula-nome"
            required
            value={nome}
            onChange={(e) => setNome(e.target.value)}
            className="w-full min-h-[44px] rounded-xl border border-slate-300 px-3 text-sm"
          />
        </div>
        <div>
          <label htmlFor="celula-dia-semana" className="block text-sm font-medium text-slate-700 mb-1">Dia da Semana *</label>
          <select
            id="celula-dia-semana"
            ref={diaSemanaSelectRef}
            required
            aria-invalid={invalidFields.diaSemana || undefined}
            value={diaSemana}
            onChange={(e) => {
              setDiaSemana(e.target.value);
              setInvalidFields((prev) => ({ ...prev, diaSemana: false }));
            }}
            className={`w-full min-h-[44px] rounded-xl border px-3 text-sm ${
              invalidFields.diaSemana ? 'border-red-400 bg-red-50/40' : 'border-slate-300'
            }`}
          >
            <option value="">Selecione o dia...</option>
            {Object.entries(DIA_SEMANA_LABELS).map(([key, label]) => (
              <option key={key} value={key}>{label}</option>
            ))}
          </select>
        </div>
        <div>
          <label htmlFor="celula-perfil-genero" className="block text-sm font-medium text-slate-700 mb-1">Perfil de Gênero *</label>
          <select
            id="celula-perfil-genero"
            ref={perfilGeneroSelectRef}
            required
            aria-invalid={invalidFields.perfilGenero || undefined}
            value={perfilGenero}
            onChange={(e) => {
              setPerfilGenero(e.target.value);
              setInvalidFields((prev) => ({ ...prev, perfilGenero: false }));
            }}
            className={`w-full min-h-[44px] rounded-xl border px-3 text-sm ${
              invalidFields.perfilGenero ? 'border-red-400 bg-red-50/40' : 'border-slate-300'
            }`}
          >
            <option value="">Selecione o perfil...</option>
            <option value="AMBOS">Ambos</option>
            <option value="MASCULINO">Masculino</option>
            <option value="FEMININO">Feminino</option>
          </select>
        </div>
        <div>
          <label htmlFor="celula-horario" className="block text-sm font-medium text-slate-700 mb-1">Horário e Turno</label>
          <div className="flex gap-2">
            <input
              id="celula-horario"
              type="time"
              value={horario}
              onChange={(e) => setHorario(e.target.value)}
              className="flex-1 min-h-[44px] rounded-xl border border-slate-300 px-3 text-sm"
            />
            <label htmlFor="celula-turno" className="sr-only">Turno do Grupo</label>
            <select
              id="celula-turno"
              value={turno}
              onChange={(e) => setTurno(e.target.value)}
              className="min-h-[44px] rounded-xl border border-slate-300 px-3 text-sm"
            >
              <option value="NAO_DEFINIDO">Não definido</option>
              <option value="MANHA">Manhã</option>
              <option value="TARDE">Tarde</option>
              <option value="NOITE">Noite</option>
            </select>
          </div>
        </div>
        <div>
          <label htmlFor="celula-bairro" className="block text-sm font-medium text-slate-700 mb-1">Bairro</label>
          <input
            id="celula-bairro"
            value={bairro}
            onChange={(e) => setBairro(e.target.value)}
            className="w-full min-h-[44px] rounded-xl border border-slate-300 px-3 text-sm"
          />
        </div>
        <div>
          <label htmlFor="celula-data-abertura" className="block text-sm font-medium text-slate-700 mb-1">Data de Abertura</label>
          <input
            id="celula-data-abertura"
            type="date"
            value={dataAbertura}
            onChange={(e) => setDataAbertura(e.target.value)}
            className="w-full min-h-[44px] rounded-xl border border-slate-300 px-3 text-sm"
          />
        </div>
        <div className="md:col-span-2">
          <label htmlFor="celula-descricao" className="block text-sm font-medium text-slate-700 mb-1">Descrição</label>
          <textarea
            id="celula-descricao"
            rows={2}
            value={descricao}
            onChange={(e) => setDescricao(e.target.value)}
            placeholder="Breve descrição do grupo..."
            className="w-full rounded-xl border border-slate-300 p-3 text-sm"
          />
        </div>
        {(categoriasData?.data ?? []).length > 0 && (
          <div className="md:col-span-2 space-y-2">
            <p className="block text-sm font-medium text-slate-700">
              Categorias do Grupo (Múltipla Seleção)
            </p>
            <div className="flex flex-wrap gap-2">
              {(categoriasData?.data ?? []).map((cat) => {
                const checked = selectedCategoriaIds.includes(cat.id);
                return (
                  <label
                    key={cat.id}
                    className={`min-h-[44px] inline-flex items-center gap-2 rounded-xl border px-3 text-sm cursor-pointer ${
                      checked
                        ? 'border-primary bg-primary/10 text-primary font-medium'
                        : 'border-slate-200 bg-white text-slate-700'
                    }`}
                  >
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={() =>
                        setSelectedCategoriaIds((prev) =>
                          prev.includes(cat.id)
                            ? prev.filter((cid) => cid !== cat.id)
                            : [...prev, cat.id]
                        )
                      }
                      className="h-4 w-4"
                    />
                    <span>{cat.nome}</span>
                  </label>
                );
              })}
            </div>
          </div>
        )}

        {!isEditing && (
          <div className="md:col-span-2 space-y-2">
            <p className="block text-sm font-medium text-slate-700">
              Líderes do Grupo (apenas categoria Líder da igreja selecionada)
            </p>
            {!effectiveIgrejaId ? (
              <p className="text-xs text-slate-500">Selecione uma igreja primeiro para listar os líderes.</p>
            ) : (
              <>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  <div>
                    <label htmlFor="celula-lider-filtro" className="sr-only">
                      Filtrar líder por nome
                    </label>
                    <input
                      id="celula-lider-filtro"
                      value={liderQuery}
                      onChange={(e) => setLiderQuery(e.target.value)}
                      placeholder="Filtrar líder por nome..."
                      className="w-full min-h-[44px] rounded-xl border border-slate-300 px-3 text-sm"
                    />
                  </div>
                  <div>
                    <label htmlFor="celula-lider-select" className="sr-only">
                      Adicionar líder ao grupo
                    </label>
                    <select
                      id="celula-lider-select"
                      value=""
                      onChange={(e) => handleAddLider(e.target.value)}
                      className="w-full min-h-[44px] rounded-xl border border-slate-300 px-3 text-sm bg-white"
                    >
                      <option value="">Adicionar líder...</option>
                      {availableLideres.map((p) => (
                        <option key={p.id} value={p.id}>
                          {p.nome_completo}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                {selectedLideres.length > 0 && (
                  <div className="flex flex-wrap gap-2 pt-1">
                    {selectedLideres.map((l) => (
                      <span
                        key={l.id}
                        className="min-h-[44px] inline-flex items-center gap-2 rounded-xl bg-slate-100 px-3 text-xs font-medium text-slate-800"
                      >
                        {l.nome}
                        <button
                          type="button"
                          onClick={() => handleRemoveLider(l.id)}
                          aria-label={`Remover líder ${l.nome}`}
                          className="min-h-[44px] min-w-[44px] inline-flex items-center justify-center rounded-lg hover:bg-slate-200"
                        >
                          <X className="h-3.5 w-3.5" />
                        </button>
                      </span>
                    ))}
                  </div>
                )}
              </>
            )}
          </div>
        )}
      </div>

      <div
        data-sticky-action-bar="true"
        className="fixed bottom-[calc(4rem+env(safe-area-inset-bottom))] md:bottom-0 md:pb-[max(0.75rem,env(safe-area-inset-bottom))] left-0 right-0 z-30 bg-white border-t border-slate-200 px-4 py-3 flex flex-wrap items-center justify-end gap-3"
      >
        {error && (
          <p role="alert" className="w-full md:w-auto md:mr-auto text-xs font-medium text-red-700">
            {error}
          </p>
        )}
        <button
          type="button"
          onClick={() => navigate(resolveBackPath())}
          className="min-h-[44px] inline-flex items-center gap-2 rounded-xl border border-slate-300 px-4 text-sm"
        >
          <ArrowLeft className="h-4 w-4" /> Voltar
        </button>
        <button
          type="submit"
          disabled={mut.isPending}
          className="min-h-[44px] inline-flex items-center gap-2 rounded-xl bg-primary px-5 text-sm font-medium text-white disabled:opacity-50"
        >
          <Save className="h-4 w-4" /> {mut.isPending ? 'Salvando...' : 'Salvar'}
        </button>
      </div>
      <ImageCropModal
        file={cropState?.file ?? null}
        aspect={cropState?.target === 'capa' ? 16 / 9 : 1}
        cropShape={cropState?.target === 'avatar' ? 'round' : 'rect'}
        categoria="grupos"
        title={cropState?.target === 'capa' ? 'Recortar capa do grupo' : 'Recortar avatar do grupo'}
        onCancel={() => setCropState(null)}
        onConfirm={(croppedFile) => {
          if (cropState) {
            void handleCroppedGroupImage(croppedFile, cropState.target);
          }
        }}
      />
    </form>
  );
}
