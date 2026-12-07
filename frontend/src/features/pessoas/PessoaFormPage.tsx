import { ChangeEvent, FormEvent, useEffect, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowLeft, Camera, Save, Trash2 } from 'lucide-react';
import { useNavigate, useParams } from 'react-router-dom';
import { UserAvatar } from '../../components/ui/UserAvatar';
import { useAuth } from '../../contexts/AuthContext';
import { apiFetch, uploadImagem } from '../../lib/api-client';
import { IgrejaResumo } from '../../types/auth';
import { createPessoa, getPessoa, updatePessoa } from './pessoasApi';

export function PessoaFormPage() {
  const { id } = useParams();
  const isEdit = Boolean(id);
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { contextoAtivo } = useAuth();
  const canSeePrivate =
    contextoAtivo?.papel_codigo === 'ADMIN_GLOBAL' ||
    contextoAtivo?.papel_codigo === 'ADMIN_LOCAL';
  const isGlobalAdmin = contextoAtivo?.papel_codigo === 'ADMIN_GLOBAL';
  const isLiderCelula = contextoAtivo?.papel_codigo === 'LIDER_CELULA';

  const perfilOptions = isGlobalAdmin
    ? [
        { value: 'ADMIN_GLOBAL', label: 'Admin Global' },
        { value: 'ADMIN_LOCAL', label: 'Admin Local' },
        { value: 'TESOUREIRO_LOCAL', label: 'Tesoureiro' },
        { value: 'LIDER_CELULA', label: 'Líder' },
        { value: 'MEMBRO', label: 'Membro' },
      ]
    : contextoAtivo?.papel_codigo === 'ADMIN_LOCAL'
    ? [
        { value: 'TESOUREIRO_LOCAL', label: 'Tesoureiro' },
        { value: 'LIDER_CELULA', label: 'Líder' },
        { value: 'MEMBRO', label: 'Membro' },
      ]
    : [{ value: 'MEMBRO', label: 'Membro' }];

  const [igrejaId, setIgrejaId] = useState<string>(contextoAtivo?.igreja_id ?? '');
  const [categoriaPessoa, setCategoriaPessoa] = useState<'PASTOR' | 'LIDER' | 'MEMBRO' | 'TESOUREIRO'>('MEMBRO');
  const [criarAcesso, setCriarAcesso] = useState(false);
  const [perfilAcesso, setPerfilAcesso] = useState<string>('MEMBRO');
  const [celulaSelection, setCelulaSelection] = useState<string>('');

  const [form, setForm] = useState({
    foto_url: '',
    nome_completo: '',
    nome_social: '',
    cpf: '',
    email: '',
    telefone: '',
    data_nascimento: '',
    genero: 'NAO_INFORMADO',
    estado_civil: 'SOLTEIRO',
    endereco_cep: '',
    endereco_logradouro: '',
    endereco_numero: '',
    endereco_bairro: '',
    endereco_cidade: 'São Paulo',
    endereco_estado: 'São Paulo',
    anotacoes_publicas: '',
    anotacoes_privadas: '',
    lgpd_consent: true,
  });
  const [notesTab, setNotesTab] = useState<'public' | 'private'>('public');
  const [uploadingPhoto, setUploadingPhoto] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const { data: pessoaData } = useQuery({
    queryKey: ['pessoas', 'detail', id],
    queryFn: () => getPessoa(id!),
    enabled: isEdit,
  });

  const { data: igrejasData } = useQuery({
    queryKey: ['core', 'igrejas'],
    queryFn: () => apiFetch<{ data: IgrejaResumo[] }>('/igrejas?ativo=true'),
    enabled: isGlobalAdmin && !isEdit,
  });

  const effectiveIgrejaId = isGlobalAdmin ? igrejaId : (contextoAtivo?.igreja_id ?? '');

  const { data: celulasData } = useQuery({
    queryKey: ['celulas', 'select', effectiveIgrejaId],
    queryFn: () =>
      apiFetch<{ data: Array<{ id: string; nome: string }> }>(
        `/celulas?igrejaId=${effectiveIgrejaId}&per_page=100`
      ),
    enabled: !isEdit && Boolean(effectiveIgrejaId),
  });

  const possuiUsuario = Boolean(
    pessoaData?.data?.possuiUsuario ?? pessoaData?.data?.possui_usuario
  );
  const canGrantAccess =
    isGlobalAdmin || contextoAtivo?.papel_codigo === 'ADMIN_LOCAL' || isLiderCelula;

  useEffect(() => {
    if (pessoaData?.data) {
      const p = pessoaData.data;
      setForm({
        foto_url: p.foto_url ?? '',
        nome_completo: p.nome_completo ?? '',
        nome_social: p.nome_social ?? '',
        cpf: p.cpf ?? '',
        email: p.email ?? '',
        telefone: p.telefone ?? '',
        data_nascimento: p.data_nascimento ? p.data_nascimento.slice(0, 10) : '',
        genero: p.genero ?? 'NAO_INFORMADO',
        estado_civil: p.estado_civil ?? 'SOLTEIRO',
        endereco_cep: p.endereco_cep ?? '',
        endereco_logradouro: p.endereco_logradouro ?? '',
        endereco_numero: p.endereco_numero ?? '',
        endereco_bairro: p.endereco_bairro ?? '',
        endereco_cidade: p.endereco_cidade ?? 'São Paulo',
        endereco_estado: p.endereco_estado ?? 'São Paulo',
        anotacoes_publicas: p.anotacoes_publicas ?? '',
        anotacoes_privadas: p.anotacoes_privadas ?? '',
        lgpd_consent: true,
      });
    }
  }, [pessoaData]);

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
      const payload: Record<string, unknown> = {
        ...form,
        foto_url: form.foto_url || null,
        cpf: form.cpf || null,
        email: form.email || null,
        telefone: form.telefone || null,
        data_nascimento: form.data_nascimento || null,
      };
      if (!isEdit) {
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
      } else if (criarAcesso && !possuiUsuario) {
        payload.criarAcesso = true;
        payload.perfilAcesso = perfilAcesso;
      }
      return isEdit ? updatePessoa(id!, payload) : createPessoa(payload);
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['pessoas'] });
      navigate('/pessoas');
    },
    onError: (err: Error) => setError(err.message),
  });

  async function handlePhotoChange(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    setError(null);
    setUploadingPhoto(true);
    try {
      const res = await uploadImagem(file, 'avatars');
      setForm((prev) => ({ ...prev, foto_url: res.data.url }));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erro ao enviar foto.');
    } finally {
      setUploadingPhoto(false);
      e.target.value = '';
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
    saveMut.mutate();
  }

  return (
    <form onSubmit={handleSubmit} className="space-y-6 pb-24">
      <div className="flex items-center justify-between">
        <h2 className="text-lg font-semibold text-slate-900">
          {isEdit ? 'Editar Pessoa' : 'Nova Pessoa'}
        </h2>
      </div>

      {error && (
        <div className="rounded-xl bg-red-50 border border-red-200 p-3 text-sm text-red-700">
          {error}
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
                accept="image/jpeg,image/png,image/webp"
                onChange={(e) => void handlePhotoChange(e)}
                disabled={uploadingPhoto}
                className="sr-only"
              />
            </label>
            {form.foto_url && (
              <button
                type="button"
                onClick={() => setForm((prev) => ({ ...prev, foto_url: '' }))}
                className="min-h-[44px] inline-flex items-center gap-1.5 rounded-xl border border-red-200 px-3 text-sm font-medium text-red-700"
              >
                <Trash2 className="h-4 w-4" /> Remover
              </button>
            )}
          </div>
          <p className="text-xs text-slate-500">JPEG, PNG ou WebP até 2 MB.</p>
        </div>
      </div>

      <div className="rounded-2xl bg-white p-5 border border-slate-200 grid grid-cols-1 md:grid-cols-2 gap-4">
        {!isEdit && (
          <>
            <div>
              <label className="block text-sm font-medium text-slate-700 mb-1">Igreja *</label>
              {isGlobalAdmin ? (
                <select
                  required
                  value={igrejaId}
                  onChange={(e) => setIgrejaId(e.target.value)}
                  className="w-full min-h-[44px] rounded-xl border border-slate-300 px-3 text-sm bg-white"
                >
                  <option value="">Selecione a igreja...</option>
                  {(igrejasData?.data ?? []).map((ig) => (
                    <option key={ig.id} value={ig.id}>
                      {ig.nome_juventude}
                    </option>
                  ))}
                </select>
              ) : (
                <input
                  disabled
                  value={contextoAtivo?.nome_juventude ?? 'Igreja Local'}
                  className="w-full min-h-[44px] rounded-xl border border-slate-200 bg-slate-100 px-3 text-sm text-slate-600"
                />
              )}
            </div>

            <div>
              <label className="block text-sm font-medium text-slate-700 mb-1">Categoria *</label>
              <select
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
              <label className="block text-sm font-medium text-slate-700 mb-1">
                Célula / Grupo (Opcional)
              </label>
              <select
                value={celulaSelection}
                onChange={(e) => setCelulaSelection(e.target.value)}
                className="w-full min-h-[44px] rounded-xl border border-slate-300 px-3 text-sm bg-white"
              >
                <option value="">Selecione uma célula/grupo...</option>
                {(celulasData?.data ?? []).map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.nome}
                  </option>
                ))}
                <option value="__SEM_CELULA__">Não possui célula/grupo</option>
              </select>
            </div>

            <div className="space-y-2">
              <label className="min-h-[44px] flex items-center gap-2 text-sm font-medium text-slate-700">
                <input
                  type="checkbox"
                  checked={criarAcesso}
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
          <label className="block text-sm font-medium text-slate-700 mb-1">Nome Completo *</label>
          <input
            required
            value={form.nome_completo}
            onChange={(e) => setForm({ ...form, nome_completo: e.target.value })}
            className="w-full min-h-[44px] rounded-xl border border-slate-300 px-3 text-sm"
          />
        </div>
        <div>
          <label className="block text-sm font-medium text-slate-700 mb-1">CPF (Único no Presbitério)</label>
          <input
            value={form.cpf}
            onChange={(e) => setForm({ ...form, cpf: e.target.value })}
            placeholder="000.000.000-00"
            className="w-full min-h-[44px] rounded-xl border border-slate-300 px-3 text-sm"
          />
        </div>
        <div>
          <label className="block text-sm font-medium text-slate-700 mb-1">E-mail</label>
          <input
            type="email"
            value={form.email}
            onChange={(e) => setForm({ ...form, email: e.target.value })}
            className="w-full min-h-[44px] rounded-xl border border-slate-300 px-3 text-sm"
          />
        </div>
        <div>
          <label className="block text-sm font-medium text-slate-700 mb-1">Telefone (E.164)</label>
          <input
            value={form.telefone}
            onChange={(e) => setForm({ ...form, telefone: e.target.value })}
            placeholder="(11) 99999-9999"
            className="w-full min-h-[44px] rounded-xl border border-slate-300 px-3 text-sm"
          />
        </div>
        <div>
          <label className="block text-sm font-medium text-slate-700 mb-1">Gênero</label>
          <select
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
          <label className="block text-sm font-medium text-slate-700 mb-1">Data de Nascimento</label>
          <input
            type="date"
            value={form.data_nascimento}
            onChange={(e) => setForm({ ...form, data_nascimento: e.target.value })}
            className="w-full min-h-[44px] rounded-xl border border-slate-300 px-3 text-sm"
          />
        </div>
        <div>
          <label className="block text-sm font-medium text-slate-700 mb-1">CEP (ViaCEP)</label>
          <input
            value={form.endereco_cep}
            onChange={(e) => setForm({ ...form, endereco_cep: e.target.value })}
            onBlur={() => void handleCepBlur()}
            placeholder="00000-000"
            className="w-full min-h-[44px] rounded-xl border border-slate-300 px-3 text-sm"
          />
        </div>
        <div>
          <label className="block text-sm font-medium text-slate-700 mb-1">Bairro</label>
          <input
            value={form.endereco_bairro}
            onChange={(e) => setForm({ ...form, endereco_bairro: e.target.value })}
            className="w-full min-h-[44px] rounded-xl border border-slate-300 px-3 text-sm"
          />
        </div>
      </div>

      {isEdit && canGrantAccess && (
        <div className="rounded-2xl bg-white p-5 border border-slate-200 space-y-3">
          <h3 className="text-sm font-semibold text-slate-900">Acesso ao Sistema</h3>
          {possuiUsuario ? (
            <p className="text-xs text-slate-600">
              Usuário já ativo: <strong>{pessoaData?.data?.usuarioEmail}</strong> (Perfil:{' '}
              <strong>{pessoaData?.data?.perfilAcesso ?? 'MEMBRO'}</strong>).
            </p>
          ) : (
            <div className="space-y-3">
              <label className="min-h-[44px] flex items-center gap-2 text-sm font-medium text-slate-700">
                <input
                  type="checkbox"
                  checked={criarAcesso}
                  onChange={(e) => setCriarAcesso(e.target.checked)}
                  className="h-5 w-5"
                />
                Conceder acesso ao sistema (envia senha provisória por e-mail)
              </label>
              {criarAcesso && (
                <div className="max-w-xs">
                  <label className="block text-xs font-medium text-slate-600 mb-1">
                    Perfil de Acesso
                  </label>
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
                </div>
              )}
            </div>
          )}
        </div>
      )}

      <div className="rounded-2xl bg-white p-5 border border-slate-200 space-y-3">
        <div className="flex gap-2 border-b border-slate-100 pb-2">
          <button
            type="button"
            onClick={() => setNotesTab('public')}
            className={`min-h-[44px] px-3 rounded-xl text-sm font-medium ${
              notesTab === 'public' ? 'bg-primary text-white' : 'text-slate-600'
            }`}
          >
            Anotações Públicas
          </button>
          {canSeePrivate && (
            <button
              type="button"
              onClick={() => setNotesTab('private')}
              className={`min-h-[44px] px-3 rounded-xl text-sm font-medium ${
                notesTab === 'private' ? 'bg-slate-900 text-white' : 'text-slate-600'
              }`}
            >
              Anotações Privadas (Pastoral)
            </button>
          )}
        </div>
        {notesTab === 'public' ? (
          <textarea
            rows={3}
            value={form.anotacoes_publicas}
            onChange={(e) => setForm({ ...form, anotacoes_publicas: e.target.value })}
            className="w-full rounded-xl border border-slate-300 p-3 text-sm"
            placeholder="Visível ao membro no portal..."
          />
        ) : (
          <textarea
            rows={3}
            value={form.anotacoes_privadas}
            onChange={(e) => setForm({ ...form, anotacoes_privadas: e.target.value })}
            className="w-full rounded-xl border border-slate-300 p-3 text-sm"
            placeholder="Restrito à liderança (ADMIN_GLOBAL / ADMIN_LOCAL)..."
          />
        )}
      </div>

      {/* Sticky footer mobile-first */}
      <div className="fixed bottom-16 md:bottom-0 left-0 right-0 z-20 bg-white border-t border-slate-200 px-4 py-3 flex items-center justify-end gap-3">
        <button
          type="button"
          onClick={() => navigate('/pessoas')}
          className="min-h-[44px] inline-flex items-center gap-2 rounded-xl border border-slate-300 px-4 text-sm font-medium text-slate-700"
        >
          <ArrowLeft className="h-4 w-4" /> Voltar
        </button>
        <button
          type="submit"
          disabled={saveMut.isPending}
          className="min-h-[44px] inline-flex items-center gap-2 rounded-xl bg-primary px-5 text-sm font-medium text-white"
        >
          <Save className="h-4 w-4" /> {saveMut.isPending ? 'Salvando...' : 'Salvar'}
        </button>
      </div>
    </form>
  );
}
