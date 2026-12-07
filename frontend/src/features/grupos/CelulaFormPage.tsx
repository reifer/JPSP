import { FormEvent, useEffect, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowLeft, Save } from 'lucide-react';
import { useNavigate, useParams } from 'react-router-dom';
import { useAuth } from '../../contexts/AuthContext';
import { apiFetch } from '../../lib/api-client';
import { listPessoas } from '../pessoas/pessoasApi';
import { createCelula, getCelulaDetail, updateCelula } from './celulasApi';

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
  const qc = useQueryClient();

  const [igrejaId, setIgrejaId] = useState(contextoAtivo?.igreja_id ?? '');
  const [nome, setNome] = useState('');
  const [diaSemana, setDiaSemana] = useState('');
  const [perfilGenero, setPerfilGenero] = useState('');
  const [horario, setHorario] = useState('');
  const [turno, setTurno] = useState('NAO_DEFINIDO');
  const [bairro, setBairro] = useState('');
  const [liderQuery, setLiderQuery] = useState('');
  const [liderId, setLiderId] = useState('');
  const [error, setError] = useState<string | null>(null);

  const { data: igrejasData } = useQuery({
    queryKey: ['igrejas', 'ativas', 'celula-form'],
    queryFn: () => apiFetch<{ data: IgrejaOption[] }>('/igrejas?ativo=true'),
    enabled: isGlobalAdmin && !isEditing,
  });

  const { data: detailData } = useQuery({
    queryKey: ['celulas', 'detail', id],
    queryFn: () => getCelulaDetail(id!),
    enabled: isEditing,
  });

  useEffect(() => {
    if (detailData?.data) {
      const c = detailData.data;
      setIgrejaId(c.igreja_id);
      setNome(c.nome);
      setDiaSemana(c.dia_semana);
      setPerfilGenero(c.perfil_genero);
      setHorario(c.horario ? c.horario.slice(0, 5) : '');
      setTurno(c.turno ?? 'NAO_DEFINIDO');
      setBairro(c.bairro ?? '');
    }
  }, [detailData]);

  const { data: pessoasData } = useQuery({
    queryKey: ['pessoas', 'autocomplete', liderQuery],
    queryFn: () => listPessoas({ q: liderQuery, status: 'ATIVO', perPage: 25 }),
    enabled: !isEditing && liderQuery.length >= 2,
  });

  const mut = useMutation({
    mutationFn: () => {
      if (isEditing && id) {
        return updateCelula(id, {
          nome,
          dia_semana: diaSemana,
          perfil_genero: perfilGenero,
          horario: horario || null,
          turno,
          bairro: bairro || null,
        });
      }
      return createCelula({
        ...(isGlobalAdmin && igrejaId ? { igrejaId } : {}),
        nome,
        dia_semana: diaSemana,
        perfil_genero: perfilGenero,
        horario: horario || null,
        turno,
        bairro: bairro || null,
        membros_iniciais: liderId ? [{ pessoa_id: liderId, funcao: 'LIDER' }] : [],
      });
    },
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['celulas'] });
      navigate(isEditing && id ? `/celulas/${id}` : '/celulas');
    },
    onError: (err: Error) => setError(err.message),
  });

  function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    if (!isEditing && isGlobalAdmin && !igrejaId) {
      setError('Selecione a igreja da célula.');
      return;
    }
    if (!diaSemana || !perfilGenero) {
      setError('Selecione explicitamente o dia da semana e o perfil de gênero.');
      return;
    }
    mut.mutate();
  }

  return (
    <form onSubmit={handleSubmit} className="space-y-5 pb-24">
      <h2 className="text-lg font-semibold text-slate-900">
        {isEditing ? 'Editar Célula' : 'Nova Célula'}
      </h2>
      {error && <p className="rounded-xl bg-red-50 border border-red-200 p-3 text-sm text-red-700">{error}</p>}

      <div className="rounded-2xl bg-white p-5 border border-slate-200 grid grid-cols-1 md:grid-cols-2 gap-4">
        {!isEditing && isGlobalAdmin && (
          <div className="md:col-span-2">
            <label className="block text-sm font-medium text-slate-700 mb-1">Igreja *</label>
            <select
              required
              value={igrejaId}
              onChange={(e) => setIgrejaId(e.target.value)}
              className="w-full min-h-[44px] rounded-xl border border-slate-300 px-3 text-sm"
            >
              <option value="">Selecione uma igreja...</option>
              {(igrejasData?.data ?? []).map((ig) => (
                <option key={ig.id} value={ig.id}>
                  {ig.nome_igreja} ({ig.nome_juventude})
                </option>
              ))}
            </select>
          </div>
        )}

        <div>
          <label className="block text-sm font-medium text-slate-700 mb-1">Nome da Célula *</label>
          <input
            required
            value={nome}
            onChange={(e) => setNome(e.target.value)}
            className="w-full min-h-[44px] rounded-xl border border-slate-300 px-3 text-sm"
          />
        </div>
        <div>
          <label className="block text-sm font-medium text-slate-700 mb-1">Dia da Semana *</label>
          <select
            required
            value={diaSemana}
            onChange={(e) => setDiaSemana(e.target.value)}
            className="w-full min-h-[44px] rounded-xl border border-slate-300 px-3 text-sm"
          >
            <option value="">Selecione o dia...</option>
            {['DOMINGO', 'SEGUNDA', 'TERCA', 'QUARTA', 'QUINTA', 'SEXTA', 'SABADO'].map((d) => (
              <option key={d} value={d}>{d}</option>
            ))}
          </select>
        </div>
        <div>
          <label className="block text-sm font-medium text-slate-700 mb-1">Perfil de Gênero *</label>
          <select
            required
            value={perfilGenero}
            onChange={(e) => setPerfilGenero(e.target.value)}
            className="w-full min-h-[44px] rounded-xl border border-slate-300 px-3 text-sm"
          >
            <option value="">Selecione o perfil...</option>
            <option value="AMBOS">Ambos</option>
            <option value="MASCULINO">Masculino</option>
            <option value="FEMININO">Feminino</option>
          </select>
        </div>
        <div>
          <label className="block text-sm font-medium text-slate-700 mb-1">Horário e Turno</label>
          <div className="flex gap-2">
            <input
              type="time"
              value={horario}
              onChange={(e) => setHorario(e.target.value)}
              className="flex-1 min-h-[44px] rounded-xl border border-slate-300 px-3 text-sm"
            />
            <select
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
          <label className="block text-sm font-medium text-slate-700 mb-1">Bairro</label>
          <input
            value={bairro}
            onChange={(e) => setBairro(e.target.value)}
            className="w-full min-h-[44px] rounded-xl border border-slate-300 px-3 text-sm"
          />
        </div>
        {!isEditing && (
          <div>
            <label className="block text-sm font-medium text-slate-700 mb-1">Líder Inicial (Busca Assíncrona)</label>
            <input
              value={liderQuery}
              onChange={(e) => setLiderQuery(e.target.value)}
              placeholder="Digite 2+ letras para buscar..."
              className="w-full min-h-[44px] rounded-xl border border-slate-300 px-3 text-sm"
            />
            {(pessoasData?.data ?? []).length > 0 && (
              <select
                value={liderId}
                onChange={(e) => setLiderId(e.target.value)}
                className="mt-2 w-full min-h-[44px] rounded-xl border border-slate-300 px-3 text-sm"
              >
                <option value="">Selecione o líder...</option>
                {(pessoasData?.data ?? []).map((p) => (
                  <option key={p.id} value={p.id}>{p.nome_completo}</option>
                ))}
              </select>
            )}
          </div>
        )}
      </div>

      <div className="fixed bottom-16 md:bottom-0 left-0 right-0 z-20 bg-white border-t border-slate-200 px-4 py-3 flex justify-end gap-3">
        <button
          type="button"
          onClick={() => navigate('/celulas')}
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
    </form>
  );
}
