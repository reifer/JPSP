import { ChangeEvent, FormEvent, useEffect, useRef, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowLeft, Camera, Save, Trash2 } from 'lucide-react';
import { Link, useLocation, useNavigate, useParams } from 'react-router-dom';
import { UserAvatar } from '../../components/ui/UserAvatar';
import { ImageCropModal } from '../../components/ui/ImageCropModal';
import { TabPanel, Tabs } from '../../components/ui/Tabs';
import { useAuth } from '../../contexts/AuthContext';
import { apiFetch, uploadImagem } from '../../lib/api-client';
import {
  BR_UF_LIST,
  formatEnumLabel,
  formatIgrejaSelectLabel,
  normalizeUf,
  PAPEL_ACESSO_LABELS,
} from '../../lib/enum-labels';
import { IgrejaResumo } from '../../types/auth';
import {
  createPessoa,
  getPessoa,
  listCamposAdicionais,
  listCargos,
  listCategorias,
  updatePessoa,
} from './pessoasApi';

interface CampoAdicionalDraft {
  valor_texto?: string;
  valor_data?: string;
  valor_json?: string[];
  arquivo_url?: string;
}

const INITIAL_FORM_STATE = {
  foto_url: '',
  nome_completo: '',
  nome_social: '',
  cpf: '',
  documento_2: '',
  email: '',
  telefone: '',
  data_nascimento: '',
  genero: 'NAO_INFORMADO',
  estado_civil: 'SOLTEIRO',
  nome_conjuge: '',
  conjuge_convertido: '' as '' | 'true' | 'false',
  conjuge_pessoa_id: '',
  data_conversao: '',
  batizado: '' as '' | 'true' | 'false',
  data_batismo: '',
  local_batismo: '',
  endereco_cep: '',
  endereco_logradouro: '',
  endereco_numero: '',
  endereco_bairro: '',
  endereco_cidade: 'São Paulo',
  endereco_estado: 'SP',
  anotacoes_publicas: '',
  anotacoes_privadas: '',
  lgpd_consent: true,
};

export function PessoaFormPage() {
  const { id } = useParams();
  const isEdit = Boolean(id);
  const navigate = useNavigate();
  const location = useLocation();
  const queryClient = useQueryClient();
  const { contextoAtivo, usuario, refreshSession } = useAuth();
  const canSeePrivate =
    contextoAtivo?.papel_codigo === 'ADMIN_GLOBAL' ||
    contextoAtivo?.papel_codigo === 'ADMIN_LOCAL';
  const isGlobalAdmin = contextoAtivo?.papel_codigo === 'ADMIN_GLOBAL';
  const isLiderCelula = contextoAtivo?.papel_codigo === 'LIDER_CELULA';
  const isSelfEdit = isEdit && Boolean(usuario?.pessoa_id) && usuario?.pessoa_id === id && !canSeePrivate;
  const isMembroRole = contextoAtivo?.papel_codigo === 'MEMBRO';

  function resolveBackPath(): string {
    if (isMembroRole) {
      const from = (location.state as { from?: string } | null)?.from;
      if (from && from.startsWith('/') && !from.startsWith('/pessoas')) {
        return from;
      }
      return '/';
    }
    const from = (location.state as { from?: string } | null)?.from;
    if (from && from.startsWith('/')) {
      return from;
    }
    return isEdit && id ? `/pessoas/${id}` : '/pessoas';
  }

  const perfilOptions = isGlobalAdmin
    ? [
        { value: 'ADMIN_GLOBAL', label: 'Admin Global' },
        { value: 'ADMIN_LOCAL', label: 'Admin Local' },
        { value: 'LIDER_CELULA', label: 'Líder' },
        { value: 'MEMBRO', label: 'Membro' },
      ]
    : contextoAtivo?.papel_codigo === 'ADMIN_LOCAL'
    ? [
        { value: 'LIDER_CELULA', label: 'Líder' },
        { value: 'MEMBRO', label: 'Membro' },
      ]
    : [{ value: 'MEMBRO', label: 'Membro' }];

  const [igrejaId, setIgrejaId] = useState<string>(contextoAtivo?.igreja_id ?? '');
  const [categoriaPessoa, setCategoriaPessoa] = useState<'PASTOR' | 'LIDER' | 'MEMBRO' | 'TESOUREIRO'>('MEMBRO');
  const [criarAcesso, setCriarAcesso] = useState(false);
  const [perfilAcesso, setPerfilAcesso] = useState<string>('MEMBRO');
  const [celulaSelection, setCelulaSelection] = useState<string>('');
  const [celulasLideradasIds, setCelulasLideradasIds] = useState<string[]>([]);
  const [selectedCategoriaIds, setSelectedCategoriaIds] = useState<string[]>([]);
  const [selectedCargoIds, setSelectedCargoIds] = useState<string[]>([]);
  const [camposValores, setCamposValores] = useState<Record<string, CampoAdicionalDraft>>({});

  const [form, setForm] = useState(INITIAL_FORM_STATE);
  const [notesTab, setNotesTab] = useState<'public' | 'private'>('public');
  const [uploadingPhoto, setUploadingPhoto] = useState(false);
  const [photoStatusMsg, setPhotoStatusMsg] = useState<string | null>(null);
  const [cropFile, setCropFile] = useState<File | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [isHydrated, setIsHydrated] = useState(!isEdit);
  const prevRouteIdRef = useRef<string | undefined>(id);
  const initializedIdRef = useRef<string | null>(null);
  const initialSnapshotRef = useRef<{
    categoria_ids: string[];
    cargo_ids: string[];
    celulas_lideradas_ids: string[];
    perfilAcesso: string;
    camposSerialized: string;
    scalarForm: typeof INITIAL_FORM_STATE;
  }>({
    categoria_ids: [],
    cargo_ids: [],
    celulas_lideradas_ids: [],
    perfilAcesso: 'MEMBRO',
    camposSerialized: '[]',
    scalarForm: INITIAL_FORM_STATE,
  });
  const errorRef = useRef<HTMLParagraphElement | null>(null);

  function sameIdSet(a: string[], b: string[]): boolean {
    if (a.length !== b.length) return false;
    const setB = new Set(b);
    return a.every((item) => setB.has(item));
  }

  function buildCamposAdicionaisPayload(
    valores: Record<string, CampoAdicionalDraft>,
    definicoes: Array<{ id: string; tipo_campo: string }>
  ) {
    const tipoById = new Map(definicoes.map((d) => [d.id, d.tipo_campo]));
    return Object.entries(valores)
      .map(([campo_id, draft]) => {
        const tipo = tipoById.get(campo_id);
        if (tipo === 'DATE') {
          const v = draft.valor_data?.trim();
          return v ? { campo_id, valor_data: v } : null;
        }
        if (tipo === 'MULTI_SELECT') {
          const arr = (draft.valor_json ?? []).filter(Boolean);
          return arr.length > 0 ? { campo_id, valor_json: arr } : null;
        }
        if (tipo === 'FILE') {
          const url = draft.arquivo_url?.trim();
          return url ? { campo_id, arquivo_url: url } : null;
        }
        const txt = draft.valor_texto?.trim();
        return txt ? { campo_id, valor_texto: txt } : null;
      })
      .filter((item): item is NonNullable<typeof item> => item !== null)
      .sort((a, b) => a.campo_id.localeCompare(b.campo_id));
  }

  useEffect(() => {
    if (prevRouteIdRef.current !== id) {
      prevRouteIdRef.current = id;
      initializedIdRef.current = null;
      setIsHydrated(!id);
      setIgrejaId(contextoAtivo?.igreja_id ?? '');
      setCategoriaPessoa('MEMBRO');
      setCelulaSelection('');
      setNotesTab('public');
      setCropFile(null);
      setForm(INITIAL_FORM_STATE);
      setSelectedCategoriaIds([]);
      setSelectedCargoIds([]);
      setCelulasLideradasIds([]);
      setCamposValores({});
      setCriarAcesso(false);
      setPerfilAcesso('MEMBRO');
      setError(null);
      setPhotoStatusMsg(null);
      initialSnapshotRef.current = {
        categoria_ids: [],
        cargo_ids: [],
        celulas_lideradas_ids: [],
        perfilAcesso: 'MEMBRO',
        camposSerialized: '[]',
        scalarForm: INITIAL_FORM_STATE,
      };
    }
  }, [id, contextoAtivo?.igreja_id]);

  useEffect(() => {
    if (error) {
      errorRef.current?.scrollIntoView?.({ behavior: 'smooth', block: 'center' });
    }
  }, [error]);

  const { data: pessoaData } = useQuery({
    queryKey: ['pessoas', 'detail', id],
    queryFn: () => getPessoa(id!),
    enabled: isEdit,
    refetchOnWindowFocus: false,
  });

  const { data: igrejasData } = useQuery({
    queryKey: ['core', 'igrejas'],
    queryFn: () => apiFetch<{ data: IgrejaResumo[] }>('/igrejas?ativo=true'),
    enabled: isGlobalAdmin && !isEdit,
  });

  const effectiveIgrejaId = isGlobalAdmin ? igrejaId : (contextoAtivo?.igreja_id ?? '');

  const { data: categoriasData } = useQuery({
    queryKey: ['pessoas', 'categorias'],
    queryFn: () =>
      typeof listCategorias === 'function' ? listCategorias() : Promise.resolve({ data: [] }),
  });

  const { data: cargosData } = useQuery({
    queryKey: ['pessoas', 'cargos'],
    queryFn: () =>
      typeof listCargos === 'function' ? listCargos() : Promise.resolve({ data: [] }),
    enabled: canSeePrivate,
  });

  const { data: camposAdicionaisData } = useQuery({
    queryKey: ['pessoas', 'campos-adicionais'],
    queryFn: () =>
      typeof listCamposAdicionais === 'function'
        ? listCamposAdicionais()
        : Promise.resolve({ data: [] }),
  });
  const targetIgrejaIdForCelulas = isEdit
    ? (pessoaData?.data?.igreja_id ?? '')
    : effectiveIgrejaId;

  const { data: celulasData } = useQuery({
    queryKey: ['celulas', 'select', targetIgrejaIdForCelulas],
    queryFn: () =>
      apiFetch<{ data: Array<{ id: string; nome: string }> }>(
        `/celulas?igrejaId=${targetIgrejaIdForCelulas}&per_page=100`
      ),
    enabled: Boolean(targetIgrejaIdForCelulas) && (!isEdit || canSeePrivate),
  });

  const possuiUsuario = Boolean(
    pessoaData?.data?.possuiUsuario ?? pessoaData?.data?.possui_usuario
  );
  const canGrantAccess = canSeePrivate;

  useEffect(() => {
    if (!isEdit || !id || !pessoaData?.data || pessoaData.data.id !== id) return;
    if (initializedIdRef.current === pessoaData.data.id) return;
    initializedIdRef.current = pessoaData.data.id;
    const p = pessoaData.data;
    const initialCategorias = p.categoria_ids ?? [];
    const initialCargos = p.cargo_ids ?? [];
    const initialCelulas = p.celulas_lideradas_ids ?? [];
    const initialPerfil = p.perfilAcesso ?? p.perfil_acesso ?? 'MEMBRO';
    const initialCamposMap: Record<string, CampoAdicionalDraft> = {};
    for (const c of p.campos_adicionais ?? []) {
      initialCamposMap[c.campo_id] = {
        valor_texto: c.valor_texto ?? '',
        valor_data: c.valor_data ? String(c.valor_data).slice(0, 10) : '',
        valor_json: Array.isArray(c.valor_json) ? c.valor_json.map(String) : [],
        arquivo_url: c.arquivo_url ?? '',
      };
    }
    const initialCamposPayload = (p.campos_adicionais ?? [])
      .map((c) => {
        if (c.tipo_campo === 'DATE' && c.valor_data) {
          return { campo_id: c.campo_id, valor_data: String(c.valor_data).slice(0, 10) };
        }
        if (c.tipo_campo === 'MULTI_SELECT' && Array.isArray(c.valor_json) && c.valor_json.length > 0) {
          return { campo_id: c.campo_id, valor_json: c.valor_json.map(String) };
        }
        if (c.tipo_campo === 'FILE' && c.arquivo_url) {
          return { campo_id: c.campo_id, arquivo_url: c.arquivo_url };
        }
        if (c.valor_texto) {
          return { campo_id: c.campo_id, valor_texto: c.valor_texto };
        }
        return null;
      })
      .filter((x): x is NonNullable<typeof x> => x !== null)
      .sort((a, b) => a.campo_id.localeCompare(b.campo_id));
    const hydratedForm: typeof INITIAL_FORM_STATE = {
      foto_url: p.foto_url ?? '',
      nome_completo: p.nome_completo ?? '',
      nome_social: p.nome_social ?? '',
      cpf: p.cpf ?? '',
      documento_2: p.documento_2 ?? '',
      email: p.email ?? '',
      telefone: p.telefone ?? '',
      data_nascimento: p.data_nascimento ? p.data_nascimento.slice(0, 10) : '',
      genero: p.genero ?? 'NAO_INFORMADO',
      estado_civil: p.estado_civil ?? 'SOLTEIRO',
      nome_conjuge: p.nome_conjuge ?? '',
      conjuge_convertido:
        p.conjuge_convertido === true ? 'true' : p.conjuge_convertido === false ? 'false' : '',
      conjuge_pessoa_id: p.conjuge_pessoa_id ?? '',
      data_conversao: p.data_conversao ? p.data_conversao.slice(0, 10) : '',
      batizado: p.batizado === true ? 'true' : p.batizado === false ? 'false' : '',
      data_batismo: p.data_batismo ? p.data_batismo.slice(0, 10) : '',
      local_batismo: p.local_batismo ?? '',
      endereco_cep: p.endereco_cep ?? '',
      endereco_logradouro: p.endereco_logradouro ?? '',
      endereco_numero: p.endereco_numero ?? '',
      endereco_bairro: p.endereco_bairro ?? '',
      endereco_cidade: p.endereco_cidade ?? 'São Paulo',
      endereco_estado: normalizeUf(p.endereco_estado) || 'SP',
      anotacoes_publicas: p.anotacoes_publicas ?? '',
      anotacoes_privadas: p.anotacoes_privadas ?? '',
      lgpd_consent: true,
    };
    initialSnapshotRef.current = {
      categoria_ids: initialCategorias,
      cargo_ids: initialCargos,
      celulas_lideradas_ids: initialCelulas,
      perfilAcesso: initialPerfil,
      camposSerialized: JSON.stringify(initialCamposPayload),
      scalarForm: hydratedForm,
    };
    setCriarAcesso(false);
    setSelectedCategoriaIds(initialCategorias);
    setSelectedCargoIds(initialCargos);
    setCelulasLideradasIds(initialCelulas);
    setCamposValores(initialCamposMap);
    setPerfilAcesso(initialPerfil);
    setForm(hydratedForm);
    setIsHydrated(true);
  }, [isEdit, id, pessoaData]);

  async function handleCepBlur() {
    const digits = form.endereco_cep.replace(/\D/g, '');
    if (digits.length !== 8) return;
    try {
      const res = await fetch(`https://viacep.com.br/ws/${digits}/json/`);
      const json = (await res.json()) as {
        erro?: boolean;
        logradouro?: string;
        bairro?: string;
        localidade?: string;
        uf?: string;
      };
      if (!json.erro) {
        setForm((prev) => ({
          ...prev,
          endereco_logradouro: json.logradouro ?? prev.endereco_logradouro,
          endereco_bairro: json.bairro ?? prev.endereco_bairro,
          endereco_cidade: json.localidade ?? prev.endereco_cidade,
          endereco_estado: json.uf ?? prev.endereco_estado,
        }));
      }
    } catch {
      // ignore ViaCEP network errors
    }
  }

  const saveMut = useMutation({
    mutationFn: () => {
      const isCasado = form.estado_civil === 'CASADO';
      const isBatizado = form.batizado === 'true';
      const initial = initialSnapshotRef.current;
      const categoriasChanged = !sameIdSet(selectedCategoriaIds, initial.categoria_ids);
      const cargosChanged = !sameIdSet(selectedCargoIds, initial.cargo_ids);
      const celulasChanged = !sameIdSet(celulasLideradasIds, initial.celulas_lideradas_ids);
      const perfilChanged = perfilAcesso !== initial.perfilAcesso;
      const camposPayload = buildCamposAdicionaisPayload(
        camposValores,
        camposAdicionaisData?.data ?? []
      );
      const camposChanged = JSON.stringify(camposPayload) !== initial.camposSerialized;

      const normalizedScalars: Record<string, unknown> = {
        ...form,
        foto_url: form.foto_url || null,
        cpf: form.cpf || null,
        documento_2: form.documento_2 || null,
        email: form.email || null,
        telefone: form.telefone || null,
        data_nascimento: form.data_nascimento || null,
        nome_conjuge: isCasado ? (form.nome_conjuge || null) : null,
        conjuge_convertido:
          isCasado && form.conjuge_convertido !== '' ? form.conjuge_convertido === 'true' : null,
        conjuge_pessoa_id: isCasado ? (form.conjuge_pessoa_id || null) : null,
        data_conversao: form.data_conversao || null,
        batizado: form.batizado === '' ? null : isBatizado,
        data_batismo: isBatizado ? (form.data_batismo || null) : null,
        local_batismo: isBatizado ? (form.local_batismo || null) : null,
      };

      const scalarPayload: Record<string, unknown> = !isEdit
        ? normalizedScalars
        : Object.entries(normalizedScalars).reduce<Record<string, unknown>>((acc, [key, val]) => {
            if (key === 'lgpd_consent') return acc;
            const prevRaw = initial.scalarForm[key as keyof typeof INITIAL_FORM_STATE];
            if (form[key as keyof typeof INITIAL_FORM_STATE] !== prevRaw) {
              acc[key] = val;
            } else if (
              key === 'nome_conjuge' ||
              key === 'conjuge_convertido' ||
              key === 'conjuge_pessoa_id'
            ) {
              if (form.estado_civil !== initial.scalarForm.estado_civil) acc[key] = val;
            } else if (key === 'data_batismo' || key === 'local_batismo') {
              if (form.batizado !== initial.scalarForm.batizado) acc[key] = val;
            }
            return acc;
          }, {});

      const payload: Record<string, unknown> = {
        ...scalarPayload,
        ...(!isEdit
          ? {
              categoria_ids: selectedCategoriaIds,
              ...(canSeePrivate && selectedCargoIds.length > 0
                ? { cargo_ids: selectedCargoIds }
                : {}),
              ...(camposPayload.length > 0 ? { campos_adicionais: camposPayload } : {}),
            }
          : {
              ...(canSeePrivate && categoriasChanged ? { categoria_ids: selectedCategoriaIds } : {}),
              ...(canSeePrivate && cargosChanged ? { cargo_ids: selectedCargoIds } : {}),
              ...(camposChanged ? { campos_adicionais: camposPayload } : {}),
            }),
      };
      if (isEdit && !canSeePrivate) {
        delete payload.anotacoes_privadas;
      } else if (isEdit && canSeePrivate) {
        const shouldSendCelulas =
          celulasChanged || ((perfilChanged || (!possuiUsuario && criarAcesso)) && perfilAcesso === 'LIDER_CELULA');
        if (shouldSendCelulas) {
          payload.celulas_lideradas_ids = celulasLideradasIds;
        }
        if (possuiUsuario && perfilChanged) {
          payload.perfilAcesso = perfilAcesso;
        } else if (!possuiUsuario && criarAcesso) {
          payload.criarAcesso = true;
          payload.perfilAcesso = perfilAcesso;
        }
      } else if (!isEdit) {
        payload.igrejaId = effectiveIgrejaId;
        payload.categoriaPessoa = categoriaPessoa;
        payload.criarAcesso = criarAcesso;
        if (criarAcesso) {
          payload.perfilAcesso = perfilAcesso;
        }
        if (celulaSelection === '__SEM_CELULA__') {
          payload.semCelula = true;
        } else if (celulaSelection) {
          payload.celulaId = celulaSelection;
        }
      }
      return isEdit ? updatePessoa(id!, payload) : createPessoa(payload);
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['pessoas'] });
      void queryClient.invalidateQueries({ queryKey: ['celulas'] });
      if (isEdit && id === usuario?.pessoa_id) {
        void refreshSession();
      }
      navigate(resolveBackPath());
    },
    onError: (err: Error) => setError(err.message),
  });

  function handlePhotoChange(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    setError(null);
    setCropFile(file);
    e.target.value = '';
  }

  async function handleCroppedPhotoUpload(croppedFile: File) {
    setCropFile(null);
    setError(null);
    setPhotoStatusMsg(null);
    setUploadingPhoto(true);
    try {
      const res = await uploadImagem(croppedFile, 'avatars');
      setForm((prev) => ({ ...prev, foto_url: res.data.url }));
      if (isEdit && id) {
        await updatePessoa(id, { foto_url: res.data.url });
        await queryClient.invalidateQueries({ queryKey: ['pessoas'] });
        if (id === usuario?.pessoa_id) {
          await refreshSession();
        }
        setPhotoStatusMsg('Foto atualizada com sucesso.');
      } else {
        setPhotoStatusMsg('Foto carregada. Clique em Salvar para concluir o cadastro.');
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erro ao enviar foto.');
      setPhotoStatusMsg(null);
    } finally {
      setUploadingPhoto(false);
    }
  }

  async function handleRemovePhoto() {
    setError(null);
    setPhotoStatusMsg(null);
    if (isEdit && id) {
      setUploadingPhoto(true);
      try {
        await updatePessoa(id, { foto_url: null });
        setForm((prev) => ({ ...prev, foto_url: '' }));
        initialSnapshotRef.current.scalarForm = {
          ...initialSnapshotRef.current.scalarForm,
          foto_url: '',
        };
        await queryClient.invalidateQueries({ queryKey: ['pessoas'] });
        if (id === usuario?.pessoa_id) {
          await refreshSession();
        }
        setPhotoStatusMsg('Foto removida com sucesso.');
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Erro ao remover foto.');
      } finally {
        setUploadingPhoto(false);
      }
    } else {
      setForm((prev) => ({ ...prev, foto_url: '' }));
    }
  }

  function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    if (!isEdit) {
      if (!effectiveIgrejaId) {
        setError('Selecione uma igreja.');
        return;
      }
    }
    if (criarAcesso && !possuiUsuario && !form.email.trim()) {
      setError('Informe um e-mail válido para conceder acesso ao sistema.');
      return;
    }
    const initial = initialSnapshotRef.current;
    const celulasChanged = !sameIdSet(celulasLideradasIds, initial.celulas_lideradas_ids);
    const perfilChanged = perfilAcesso !== initial.perfilAcesso;
    const grantingLeaderAccess = criarAcesso && !possuiUsuario && perfilAcesso === 'LIDER_CELULA';
    if (
      isEdit &&
      canSeePrivate &&
      (grantingLeaderAccess ||
        (possuiUsuario && (perfilChanged || celulasChanged) && perfilAcesso === 'LIDER_CELULA')) &&
      celulasLideradasIds.length === 0
    ) {
      setError('Selecione ao menos um grupo para vincular à liderança.');
      return;
    }
    if (!isEdit && !form.lgpd_consent) {
      setError('O aceite de consentimento LGPD/GDPR é obrigatório.');
      return;
    }
    if (
      form.batizado === 'true' &&
      form.data_conversao &&
      form.data_batismo &&
      form.data_batismo < form.data_conversao
    ) {
      setError('A data do batismo não pode ser anterior à data de conversão.');
      return;
    }
    saveMut.mutate();
  }

  return (
    <form onSubmit={handleSubmit} className="space-y-6 pb-[calc(9.5rem+env(safe-area-inset-bottom))] md:pb-24">
      <nav aria-label="Breadcrumb" className="text-xs text-slate-500 flex items-center gap-1.5">
        {isMembroRole ? (
          <>
            <Link to="/" className="hover:text-primary font-medium">
              Início
            </Link>
            <span>/</span>
            <span className="text-slate-700 font-medium">Meu Perfil</span>
          </>
        ) : (
          <>
            <Link to="/pessoas" className="hover:text-primary font-medium">
              Pessoas
            </Link>
            {isEdit && id && (
              <>
                <span>/</span>
                <Link to={`/pessoas/${id}`} className="hover:text-primary font-medium truncate max-w-[12rem]">
                  {form.nome_completo || 'Detalhes'}
                </Link>
              </>
            )}
            <span>/</span>
            <span className="text-slate-700 font-medium">{isEdit ? 'Editar' : 'Nova Pessoa'}</span>
          </>
        )}
      </nav>
      <div className="flex items-center justify-between">
        <h2 className="text-lg font-semibold text-slate-900">
          {isEdit ? 'Editar Pessoa' : 'Nova Pessoa'}
        </h2>
      </div>

      {isSelfEdit && (
        <div className="rounded-xl bg-primary/10 border border-primary/20 p-3 text-xs text-slate-800">
          Você está editando o seu próprio cadastro. Alterações de grupo são gerenciadas pela liderança da igreja.
        </div>
      )}

      <div className="rounded-2xl bg-white p-5 border border-slate-200 flex flex-wrap items-center gap-4">
        <UserAvatar
          nome={form.nome_completo || 'Nova Pessoa'}
          fotoUrl={form.foto_url || null}
          size="lg"
        />
        <div className="space-y-2">
          <p className="text-sm font-medium text-slate-800">Foto de Perfil</p>
          <div className="flex flex-wrap items-center gap-2">
            <label className="min-h-[44px] inline-flex items-center gap-2 rounded-xl border border-slate-300 bg-white px-3.5 text-sm font-medium text-slate-700 cursor-pointer hover:bg-slate-50">
              <Camera className="h-4 w-4" />
              <span>{uploadingPhoto ? 'Enviando...' : 'Escolher Foto'}</span>
              <input
                type="file"
                accept="image/*"
                onChange={(e) => void handlePhotoChange(e)}
                disabled={uploadingPhoto}
                className="sr-only"
              />
            </label>
            {form.foto_url && (
              <button
                type="button"
                disabled={uploadingPhoto}
                onClick={() => void handleRemovePhoto()}
                className="min-h-[44px] inline-flex items-center gap-1.5 rounded-xl border border-red-200 px-3 text-sm font-medium text-red-700 disabled:opacity-60"
              >
                <Trash2 className="h-4 w-4" /> Remover
              </button>
            )}
          </div>
          <p className="text-xs text-slate-500">JPEG, PNG ou WebP até 3 MB.</p>
          {photoStatusMsg && (
            <p role="status" className="text-xs text-emerald-700 font-medium">
              {photoStatusMsg}
            </p>
          )}
        </div>
      </div>

      <div className="rounded-2xl bg-white p-5 border border-slate-200 grid grid-cols-1 md:grid-cols-2 gap-4">
        {!isEdit && (
          <>
            <div>
              <label htmlFor={isGlobalAdmin ? 'pessoa-igreja' : 'pessoa-igreja-fixa'} className="block text-sm font-medium text-slate-700 mb-1">Igreja *</label>
              {isGlobalAdmin ? (
                <select
                  id="pessoa-igreja"
                  required
                  value={igrejaId}
                  onChange={(e) => setIgrejaId(e.target.value)}
                  className="w-full min-h-[44px] rounded-xl border border-slate-300 px-3 text-sm bg-white"
                >
                  <option value="">Selecione a igreja...</option>
                  {(igrejasData?.data ?? []).map((ig) => (
                    <option key={ig.id} value={ig.id}>
                      {formatIgrejaSelectLabel(ig)}
                    </option>
                  ))}
                </select>
              ) : (
                <input
                  id="pessoa-igreja-fixa"
                  disabled
                  value={contextoAtivo ? formatIgrejaSelectLabel(contextoAtivo) : 'Igreja Local'}
                  className="w-full min-h-[44px] rounded-xl border border-slate-200 bg-slate-100 px-3 text-sm text-slate-600"
                />
              )}
            </div>

            <div>
              <label htmlFor="pessoa-categoria" className="block text-sm font-medium text-slate-700 mb-1">Categoria *</label>
              <select
                id="pessoa-categoria"
                required
                value={categoriaPessoa}
                onChange={(e) =>
                  setCategoriaPessoa(e.target.value as 'PASTOR' | 'LIDER' | 'MEMBRO' | 'TESOUREIRO')
                }
                className="w-full min-h-[44px] rounded-xl border border-slate-300 px-3 text-sm bg-white"
              >
                <option value="PASTOR">Pastor</option>
                <option value="LIDER">Líder</option>
                <option value="MEMBRO">Membro</option>
                <option value="TESOUREIRO">Tesoureiro</option>
              </select>
            </div>

            <div>
              <label htmlFor="pessoa-grupo" className="block text-sm font-medium text-slate-700 mb-1">
                Grupo (Opcional)
              </label>
              <select
                id="pessoa-grupo"
                value={celulaSelection}
                onChange={(e) => setCelulaSelection(e.target.value)}
                className="w-full min-h-[44px] rounded-xl border border-slate-300 px-3 text-sm bg-white"
              >
                <option value="">Selecione um grupo...</option>
                {(celulasData?.data ?? []).map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.nome}
                  </option>
                ))}
                <option value="__SEM_CELULA__">Não possui grupo</option>
              </select>
            </div>

            <div className="space-y-2">
              <label className="min-h-[44px] flex items-center gap-2 text-sm font-medium text-slate-700">
                <input
                  type="checkbox"
                  checked={criarAcesso}
                  disabled={isEdit && !isHydrated}
                  onChange={(e) => setCriarAcesso(e.target.checked)}
                  className="h-5 w-5"
                />
                Criar acesso ao sistema
              </label>
              {criarAcesso && (
                <select
                  aria-label="Perfil de Acesso"
                  value={perfilAcesso}
                  onChange={(e) => setPerfilAcesso(e.target.value)}
                  className="w-full min-h-[44px] rounded-xl border border-slate-300 px-3 text-sm bg-white"
                >
                  {perfilOptions.map((opt) => (
                    <option key={opt.value} value={opt.value}>
                      {opt.label}
                    </option>
                  ))}
                </select>
              )}
            </div>
          </>
        )}

        <div>
          <label htmlFor="pessoa-nome-completo" className="block text-sm font-medium text-slate-700 mb-1">Nome Completo *</label>
          <input
            id="pessoa-nome-completo"
            required
            value={form.nome_completo}
            onChange={(e) => setForm({ ...form, nome_completo: e.target.value })}
            className="w-full min-h-[44px] rounded-xl border border-slate-300 px-3 text-sm"
          />
        </div>
        <div>
          <label htmlFor="pessoa-cpf" className="block text-sm font-medium text-slate-700 mb-1">Documento 1 / CPF (Opcional)</label>
          <input
            id="pessoa-cpf"
            inputMode="numeric"
            value={form.cpf}
            onChange={(e) => setForm({ ...form, cpf: e.target.value })}
            placeholder="000.000.000-00"
            className="w-full min-h-[44px] rounded-xl border border-slate-300 px-3 text-sm"
          />
        </div>
        <div>
          <label htmlFor="pessoa-documento-2" className="block text-sm font-medium text-slate-700 mb-1">Documento 2 (Opcional)</label>
          <input
            id="pessoa-documento-2"
            value={form.documento_2}
            onChange={(e) => setForm({ ...form, documento_2: e.target.value })}
            placeholder="RG ou outro documento"
            className="w-full min-h-[44px] rounded-xl border border-slate-300 px-3 text-sm"
          />
        </div>
        <div>
          <label htmlFor="pessoa-email" className="block text-sm font-medium text-slate-700 mb-1">E-mail</label>
          <input
            id="pessoa-email"
            type="email"
            value={form.email}
            onChange={(e) => setForm({ ...form, email: e.target.value })}
            className="w-full min-h-[44px] rounded-xl border border-slate-300 px-3 text-sm"
          />
          {isEdit && possuiUsuario && (
            <p className="mt-1 text-xs text-slate-500">
              Alterar este e-mail também atualiza o e-mail de login do usuário.
            </p>
          )}
        </div>
        <div>
          <label htmlFor="pessoa-telefone" className="block text-sm font-medium text-slate-700 mb-1">Telefone / WhatsApp</label>
          <input
            id="pessoa-telefone"
            type="tel"
            inputMode="tel"
            autoComplete="tel"
            value={form.telefone}
            onChange={(e) => setForm({ ...form, telefone: e.target.value })}
            placeholder="(11) 99999-9999"
            className="w-full min-h-[44px] rounded-xl border border-slate-300 px-3 text-sm"
          />
        </div>
        <div>
          <label htmlFor="pessoa-genero" className="block text-sm font-medium text-slate-700 mb-1">Gênero</label>
          <select
            id="pessoa-genero"
            value={form.genero}
            onChange={(e) => setForm({ ...form, genero: e.target.value })}
            className="w-full min-h-[44px] rounded-xl border border-slate-300 px-3 text-sm"
          >
            <option value="NAO_INFORMADO">Não informado</option>
            <option value="MASCULINO">Masculino</option>
            <option value="FEMININO">Feminino</option>
          </select>
        </div>
        <div>
          <label htmlFor="pessoa-data-nascimento" className="block text-sm font-medium text-slate-700 mb-1">Data de Nascimento</label>
          <input
            id="pessoa-data-nascimento"
            type="date"
            value={form.data_nascimento}
            onChange={(e) => setForm({ ...form, data_nascimento: e.target.value })}
            className="w-full min-h-[44px] rounded-xl border border-slate-300 px-3 text-sm"
          />
        </div>
        <div>
          <label htmlFor="pessoa-estado-civil" className="block text-sm font-medium text-slate-700 mb-1">Estado Civil</label>
          <select
            id="pessoa-estado-civil"
            aria-label="Estado Civil"
            value={form.estado_civil}
            onChange={(e) => {
              const nextEstado = e.target.value;
              setForm((prev) => ({
                ...prev,
                estado_civil: nextEstado,
                ...(nextEstado !== 'CASADO'
                  ? { nome_conjuge: '', conjuge_convertido: '', conjuge_pessoa_id: '' }
                  : {}),
              }));
            }}
            className="w-full min-h-[44px] rounded-xl border border-slate-300 px-3 text-sm"
          >
            <option value="SOLTEIRO">Solteiro(a)</option>
            <option value="CASADO">Casado(a)</option>
            <option value="VIUVO">Viúvo(a)</option>
            <option value="DIVORCIADO">Divorciado(a)</option>
            <option value="OUTRO">Outro</option>
          </select>
        </div>
        {form.estado_civil === 'CASADO' && (
          <>
            <div>
              <label htmlFor="pessoa-nome-conjuge" className="block text-sm font-medium text-slate-700 mb-1">Nome do cônjuge</label>
              <input
                id="pessoa-nome-conjuge"
                value={form.nome_conjuge}
                onChange={(e) => setForm({ ...form, nome_conjuge: e.target.value })}
                placeholder="Nome completo do cônjuge"
                className="w-full min-h-[44px] rounded-xl border border-slate-300 px-3 text-sm"
              />
            </div>
            <div>
              <label htmlFor="pessoa-conjuge-convertido" className="block text-sm font-medium text-slate-700 mb-1">Cônjuge é convertido?</label>
              <select
                id="pessoa-conjuge-convertido"
                aria-label="Cônjuge é convertido?"
                value={form.conjuge_convertido}
                onChange={(e) =>
                  setForm({ ...form, conjuge_convertido: e.target.value as '' | 'true' | 'false' })
                }
                className="w-full min-h-[44px] rounded-xl border border-slate-300 px-3 text-sm"
              >
                <option value="">Não informado</option>
                <option value="true">Sim</option>
                <option value="false">Não</option>
              </select>
            </div>
          </>
        )}
        <div>
          <label htmlFor="pessoa-data-conversao" className="block text-sm font-medium text-slate-700 mb-1">Data de Conversão</label>
          <input
            id="pessoa-data-conversao"
            type="date"
            value={form.data_conversao}
            onChange={(e) => setForm({ ...form, data_conversao: e.target.value })}
            className="w-full min-h-[44px] rounded-xl border border-slate-300 px-3 text-sm"
          />
        </div>
        <div>
          <label htmlFor="pessoa-batizado" className="block text-sm font-medium text-slate-700 mb-1">Batizado(a)?</label>
          <select
            id="pessoa-batizado"
            aria-label="Batizado(a)?"
            value={form.batizado}
            onChange={(e) => {
              const nextBat = e.target.value as '' | 'true' | 'false';
              setForm((prev) => ({
                ...prev,
                batizado: nextBat,
                ...(nextBat !== 'true' ? { data_batismo: '', local_batismo: '' } : {}),
              }));
            }}
            className="w-full min-h-[44px] rounded-xl border border-slate-300 px-3 text-sm"
          >
            <option value="">Não informado</option>
            <option value="true">Sim</option>
            <option value="false">Não</option>
          </select>
        </div>
        {form.batizado === 'true' && (
          <>
            <div>
              <label htmlFor="pessoa-data-batismo" className="block text-sm font-medium text-slate-700 mb-1">Data do batismo</label>
              <input
                id="pessoa-data-batismo"
                type="date"
                aria-label="Data do batismo"
                value={form.data_batismo}
                onChange={(e) => setForm({ ...form, data_batismo: e.target.value })}
                className="w-full min-h-[44px] rounded-xl border border-slate-300 px-3 text-sm"
              />
            </div>
            <div>
              <label htmlFor="pessoa-local-batismo" className="block text-sm font-medium text-slate-700 mb-1">
                Local / Igreja do batismo (opcional)
              </label>
              <input
                id="pessoa-local-batismo"
                aria-label="Local / Igreja do batismo"
                value={form.local_batismo}
                onChange={(e) => setForm({ ...form, local_batismo: e.target.value })}
                placeholder="Ex.: IPR São Miguel"
                className="w-full min-h-[44px] rounded-xl border border-slate-300 px-3 text-sm"
              />
            </div>
          </>
        )}
        <div>
          <label htmlFor="pessoa-endereco-cep" className="block text-sm font-medium text-slate-700 mb-1">
            CEP (ViaCEP)
          </label>
          <input
            id="pessoa-endereco-cep"
            inputMode="numeric"
            autoComplete="postal-code"
            value={form.endereco_cep}
            onChange={(e) => setForm({ ...form, endereco_cep: e.target.value })}
            onBlur={() => void handleCepBlur()}
            placeholder="00000-000"
            className="w-full min-h-[44px] rounded-xl border border-slate-300 px-3 text-sm"
          />
        </div>
        <div>
          <label htmlFor="pessoa-endereco-logradouro" className="block text-sm font-medium text-slate-700 mb-1">
            Logradouro / Rua
          </label>
          <input
            id="pessoa-endereco-logradouro"
            value={form.endereco_logradouro}
            onChange={(e) => setForm({ ...form, endereco_logradouro: e.target.value })}
            placeholder="Rua, Avenida..."
            className="w-full min-h-[44px] rounded-xl border border-slate-300 px-3 text-sm"
          />
        </div>
        <div>
          <label htmlFor="pessoa-endereco-numero" className="block text-sm font-medium text-slate-700 mb-1">
            Número
          </label>
          <input
            id="pessoa-endereco-numero"
            value={form.endereco_numero}
            onChange={(e) => setForm({ ...form, endereco_numero: e.target.value })}
            placeholder="Ex.: 123"
            className="w-full min-h-[44px] rounded-xl border border-slate-300 px-3 text-sm"
          />
        </div>
        <div>
          <label htmlFor="pessoa-endereco-bairro" className="block text-sm font-medium text-slate-700 mb-1">
            Bairro
          </label>
          <input
            id="pessoa-endereco-bairro"
            value={form.endereco_bairro}
            onChange={(e) => setForm({ ...form, endereco_bairro: e.target.value })}
            className="w-full min-h-[44px] rounded-xl border border-slate-300 px-3 text-sm"
          />
        </div>
        <div>
          <label htmlFor="pessoa-endereco-cidade" className="block text-sm font-medium text-slate-700 mb-1">
            Cidade
          </label>
          <input
            id="pessoa-endereco-cidade"
            value={form.endereco_cidade}
            onChange={(e) => setForm({ ...form, endereco_cidade: e.target.value })}
            className="w-full min-h-[44px] rounded-xl border border-slate-300 px-3 text-sm"
          />
        </div>
        <div>
          <label htmlFor="pessoa-endereco-uf" className="block text-sm font-medium text-slate-700 mb-1">
            UF / Estado
          </label>
          <select
            id="pessoa-endereco-uf"
            value={normalizeUf(form.endereco_estado) || 'SP'}
            onChange={(e) => setForm({ ...form, endereco_estado: e.target.value })}
            className="w-full min-h-[44px] rounded-xl border border-slate-300 bg-white px-3 text-sm"
          >
            {BR_UF_LIST.map((uf) => (
              <option key={uf} value={uf}>
                {uf}
              </option>
            ))}
          </select>
        </div>
      </div>

      {canSeePrivate && (cargosData?.data ?? []).length > 0 && (
        <div className="rounded-2xl bg-white p-5 border border-slate-200 space-y-2.5">
          <h3 className="text-sm font-semibold text-slate-900">
            Cargos Ministeriais (Múltipla Seleção)
          </h3>
          <div className="flex flex-wrap gap-2">
            {(cargosData?.data ?? []).map((cargo) => {
              const checked = selectedCargoIds.includes(cargo.id);
              return (
                <label
                  key={cargo.id}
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
                      setSelectedCargoIds((prev) =>
                        prev.includes(cargo.id)
                          ? prev.filter((cid) => cid !== cargo.id)
                          : [...prev, cargo.id]
                      )
                    }
                    className="h-4 w-4"
                  />
                  <span>{cargo.nome}</span>
                </label>
              );
            })}
          </div>
        </div>
      )}

      {(camposAdicionaisData?.data ?? []).length > 0 && (
        <div className="rounded-2xl bg-white p-5 border border-slate-200 space-y-3">
          <h3 className="text-sm font-semibold text-slate-900">Campos Adicionais</h3>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {(camposAdicionaisData?.data ?? []).map((campo) => {
              const draft = camposValores[campo.id] ?? {};
              const inputId = `campo-adicional-${campo.id}`;
              return (
                <div key={campo.id}>
                  <label htmlFor={inputId} className="block text-sm font-medium text-slate-700 mb-1">
                    {campo.rotulo}
                  </label>
                  {campo.tipo_campo === 'LONG_TEXT' ? (
                    <textarea
                      id={inputId}
                      rows={3}
                      value={draft.valor_texto ?? ''}
                      onChange={(e) =>
                        setCamposValores((prev) => ({
                          ...prev,
                          [campo.id]: { ...prev[campo.id], valor_texto: e.target.value },
                        }))
                      }
                      className="w-full rounded-xl border border-slate-300 p-3 text-sm"
                    />
                  ) : campo.tipo_campo === 'DATE' ? (
                    <input
                      id={inputId}
                      type="date"
                      value={draft.valor_data ?? ''}
                      onChange={(e) =>
                        setCamposValores((prev) => ({
                          ...prev,
                          [campo.id]: { ...prev[campo.id], valor_data: e.target.value },
                        }))
                      }
                      className="w-full min-h-[44px] rounded-xl border border-slate-300 px-3 text-sm"
                    />
                  ) : campo.tipo_campo === 'SINGLE_CHOICE' && (campo.opcoes_json ?? []).length > 0 ? (
                    <select
                      id={inputId}
                      value={draft.valor_texto ?? ''}
                      onChange={(e) =>
                        setCamposValores((prev) => ({
                          ...prev,
                          [campo.id]: { ...prev[campo.id], valor_texto: e.target.value },
                        }))
                      }
                      className="w-full min-h-[44px] rounded-xl border border-slate-300 bg-white px-3 text-sm"
                    >
                      <option value="">Selecione...</option>
                      {(campo.opcoes_json ?? []).map((opt) => (
                        <option key={opt} value={opt}>
                          {opt}
                        </option>
                      ))}
                    </select>
                  ) : campo.tipo_campo === 'MULTI_SELECT' && (campo.opcoes_json ?? []).length > 0 ? (
                    <div id={inputId} className="flex flex-wrap gap-2">
                      {(campo.opcoes_json ?? []).map((opt) => {
                        const selected = (draft.valor_json ?? []).includes(opt);
                        return (
                          <label
                            key={opt}
                            className="min-h-[44px] inline-flex items-center gap-2 rounded-xl border border-slate-200 px-3 text-sm cursor-pointer"
                          >
                            <input
                              type="checkbox"
                              checked={selected}
                              onChange={() =>
                                setCamposValores((prev) => {
                                  const curr = prev[campo.id]?.valor_json ?? [];
                                  const next = selected
                                    ? curr.filter((x) => x !== opt)
                                    : [...curr, opt];
                                  return {
                                    ...prev,
                                    [campo.id]: { ...prev[campo.id], valor_json: next },
                                  };
                                })
                              }
                            />
                            <span>{opt}</span>
                          </label>
                        );
                      })}
                    </div>
                  ) : campo.tipo_campo === 'FILE' ? (
                    <input
                      id={inputId}
                      type="url"
                      value={draft.arquivo_url ?? ''}
                      onChange={(e) =>
                        setCamposValores((prev) => ({
                          ...prev,
                          [campo.id]: { ...prev[campo.id], arquivo_url: e.target.value },
                        }))
                      }
                      placeholder="https://..."
                      className="w-full min-h-[44px] rounded-xl border border-slate-300 px-3 text-sm"
                    />
                  ) : (
                    <input
                      id={inputId}
                      type="text"
                      value={draft.valor_texto ?? ''}
                      onChange={(e) =>
                        setCamposValores((prev) => ({
                          ...prev,
                          [campo.id]: { ...prev[campo.id], valor_texto: e.target.value },
                        }))
                      }
                      className="w-full min-h-[44px] rounded-xl border border-slate-300 px-3 text-sm"
                    />
                  )}
                </div>
              );
            })}
          </div>
        </div>
      )}

      {(categoriasData?.data ?? []).length > 0 && (
        <div className="rounded-2xl bg-white p-5 border border-slate-200 space-y-2.5">
          <h3 className="text-sm font-semibold text-slate-900">
            Categorias Adicionais (Múltipla Seleção)
          </h3>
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

      {isEdit && canGrantAccess && (
        <div className="rounded-2xl bg-white p-5 border border-slate-200 space-y-3">
          <h3 className="text-sm font-semibold text-slate-900">Acesso ao Sistema</h3>
          {possuiUsuario ? (
            <p className="text-xs text-slate-600">
              Usuário já ativo: <strong>{pessoaData?.data?.usuarioEmail}</strong> (Perfil:{' '}
              <strong>{formatEnumLabel(PAPEL_ACESSO_LABELS, pessoaData?.data?.perfilAcesso ?? 'MEMBRO')}</strong>).
            </p>
          ) : (
            <div className="space-y-3">
              <label className="min-h-[44px] flex items-center gap-2 text-sm font-medium text-slate-700">
                <input
                  type="checkbox"
                  checked={criarAcesso}
                  disabled={isEdit && !isHydrated}
                  onChange={(e) => setCriarAcesso(e.target.checked)}
                  className="h-5 w-5"
                />
                Conceder acesso ao sistema (libera o Primeiro Acesso pelo e-mail cadastrado)
              </label>
              {criarAcesso && (
                <div className="max-w-xs space-y-2">
                  {!form.email.trim() && (
                    <p className="text-xs text-amber-700">
                      Preencha o campo E-mail acima para habilitar o acesso.
                    </p>
                  )}
                  <label htmlFor="pessoa-conceder-perfil-acesso" className="block text-xs font-medium text-slate-600 mb-1">
                    Perfil de Acesso
                  </label>
                  <select
                    id="pessoa-conceder-perfil-acesso"
                    aria-label="Perfil de Acesso"
                    value={perfilAcesso}
                    onChange={(e) => setPerfilAcesso(e.target.value)}
                    className="w-full min-h-[44px] rounded-xl border border-slate-300 px-3 text-sm bg-white"
                  >
                    {perfilOptions.map((opt) => (
                      <option key={opt.value} value={opt.value}>
                        {opt.label}
                      </option>
                    ))}
                  </select>
                </div>
              )}
            </div>
          )}
        </div>
      )}

      <div className="rounded-2xl bg-white p-5 border border-slate-200 space-y-3">
        <Tabs
          variant="tablist"
          idPrefix="pessoa-anotacoes"
          ariaLabel="Tipo de anotações"
          activeKey={notesTab}
          onChange={(key) => setNotesTab(key as 'public' | 'private')}
          items={[
            { key: 'public', label: 'Anotações Públicas' },
            ...(canSeePrivate ? [{ key: 'private', label: 'Anotações Privadas (Pastoral)' }] : []),
          ]}
          className="border-b border-slate-100 pb-2"
        />
        <TabPanel
          id="pessoa-anotacoes-panel-public"
          tabId="pessoa-anotacoes-tab-public"
          active={notesTab === 'public'}
          className="space-y-2"
        >
          <p className="text-xs text-amber-800 bg-amber-50 border border-amber-200 rounded-xl px-3 py-2">
            Aviso de privacidade: estas anotações podem ser visualizadas pela própria pessoa no portal.
          </p>
          <label htmlFor="pessoa-anotacoes-publicas" className="sr-only">
            Anotações Públicas
          </label>
          <textarea
            id="pessoa-anotacoes-publicas"
            rows={3}
            value={form.anotacoes_publicas}
            onChange={(e) => setForm({ ...form, anotacoes_publicas: e.target.value })}
            className="w-full rounded-xl border border-slate-300 p-3 text-sm"
            placeholder="Visível ao membro no portal..."
          />
        </TabPanel>
        {canSeePrivate && (
          <TabPanel
            id="pessoa-anotacoes-panel-private"
            tabId="pessoa-anotacoes-tab-private"
            active={notesTab === 'private'}
            className="space-y-2"
          >
            <p className="text-xs text-slate-600 bg-slate-50 border border-slate-200 rounded-xl px-3 py-2">
              Restrito à liderança pastoral (Administradores); não visível ao membro.
            </p>
            <label htmlFor="pessoa-anotacoes-privadas" className="sr-only">
              Anotações Privadas (Pastoral)
            </label>
            <textarea
              id="pessoa-anotacoes-privadas"
              rows={3}
              value={form.anotacoes_privadas}
              onChange={(e) => setForm({ ...form, anotacoes_privadas: e.target.value })}
              className="w-full rounded-xl border border-slate-300 p-3 text-sm"
              placeholder="Restrito à liderança pastoral (Administradores)..."
            />
          </TabPanel>
        )}
      </div>

      {isEdit && canSeePrivate && (
        <div className="rounded-2xl bg-white p-5 border border-slate-200 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="text-sm font-semibold text-slate-900">
                Liderança de Grupos
              </h3>
              <p className="text-xs text-slate-500">
                Visualize, adicione, transfira ou remova os grupos liderados por esta pessoa.
              </p>
            </div>
            {celulasLideradasIds.length > 0 && (
              <span className="rounded-full bg-primary/10 px-2.5 py-1 text-xs font-medium text-primary">
                {celulasLideradasIds.length} grupo(s) liderado(s)
              </span>
            )}
          </div>

          {possuiUsuario && (
            <div className="max-w-xs">
              <label
                htmlFor="edit-perfil-acesso"
                className="block text-xs font-medium text-slate-600 mb-1"
              >
                Perfil de Acesso (promoção / papel)
              </label>
              <select
                id="edit-perfil-acesso"
                value={perfilAcesso}
                onChange={(e) => setPerfilAcesso(e.target.value)}
                className="w-full min-h-[44px] rounded-xl border border-slate-300 px-3 text-sm bg-white"
              >
                {perfilOptions.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </select>
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
            {(celulasData?.data ?? []).map((cel) => {
              const checked = celulasLideradasIds.includes(cel.id);
              return (
                <label
                  key={cel.id}
                  className={`min-h-[44px] flex items-center gap-2.5 rounded-xl border px-3 py-2 text-sm cursor-pointer transition ${
                    checked
                      ? 'border-primary bg-primary/5 text-slate-900 font-medium'
                      : 'border-slate-200 bg-white text-slate-700'
                  }`}
                >
                  <input
                    type="checkbox"
                    checked={checked}
                    onChange={() =>
                      setCelulasLideradasIds((prev) =>
                        checked ? prev.filter((cid) => cid !== cel.id) : [...prev, cel.id]
                      )
                    }
                    className="h-4 w-4"
                  />
                  <span className="truncate">{cel.nome}</span>
                </label>
              );
            })}
          </div>
          {(celulasData?.data ?? []).length === 0 && (
            <p className="text-xs text-slate-500">Nenhum grupo cadastrado nesta igreja.</p>
          )}
        </div>
      )}

      {!isEdit && (
        <div className="rounded-2xl bg-white p-5 border border-slate-200">
          <label className="min-h-[44px] flex items-center gap-2.5 text-sm text-slate-700">
            <input
              type="checkbox"
              checked={form.lgpd_consent}
              onChange={(e) => setForm({ ...form, lgpd_consent: e.target.checked })}
              className="h-5 w-5"
            />
            <span>
              Confirmo o aceite de consentimento LGPD/GDPR para tratamento dos dados cadastrais. *
            </span>
          </label>
        </div>
      )}

      {/* Sticky footer mobile-first */}
      <div
        data-sticky-action-bar="true"
        className="fixed bottom-[calc(4rem+env(safe-area-inset-bottom))] md:bottom-0 md:pb-[max(0.75rem,env(safe-area-inset-bottom))] left-0 right-0 z-30 bg-white border-t border-slate-200 px-4 py-3 flex flex-wrap items-center justify-end gap-3"
      >
        {error && (
          <p ref={errorRef} role="alert" className="w-full md:w-auto md:mr-auto text-xs text-red-700 font-medium">
            {error}
          </p>
        )}
        <button
          type="button"
          onClick={() => navigate(resolveBackPath())}
          className="min-h-[44px] inline-flex items-center gap-2 rounded-xl border border-slate-300 px-4 text-sm font-medium text-slate-700"
        >
          <ArrowLeft className="h-4 w-4" /> Voltar
        </button>
        <button
          type="submit"
          disabled={saveMut.isPending || uploadingPhoto || (isEdit && !isHydrated)}
          className="min-h-[44px] inline-flex items-center gap-2 rounded-xl bg-primary px-5 text-sm font-medium text-white disabled:opacity-60"
        >
          <Save className="h-4 w-4" />{' '}
          {isEdit && !isHydrated
            ? 'Carregando...'
            : uploadingPhoto
            ? 'Enviando foto...'
            : saveMut.isPending
            ? 'Salvando...'
            : 'Salvar'}
        </button>
      </div>
      <ImageCropModal
        file={cropFile}
        aspect={1}
        cropShape="round"
        categoria="avatars"
        title="Recortar foto da pessoa"
        onCancel={() => setCropFile(null)}
        onConfirm={(croppedFile) => void handleCroppedPhotoUpload(croppedFile)}
      />
    </form>
  );
}
