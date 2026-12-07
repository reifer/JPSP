import { FormEvent, useEffect, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowLeft, Save, X } from 'lucide-react';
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
  const [selectedLideres, setSelectedLideres] = useState<Array<{ id: string; nome: string }>>([]);
  const [error, setError] = useState<string | null>(null);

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
      setSelectedLideres(
        c.membros
          .filter((m) => m.funcao === 'LIDER')
          .map((m) => ({ id: m.pessoa_id, nome: m.nome_completo }))
      );
    }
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
        liderIds: selectedLideres.map((l) => l.id),
      });
    },
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['celulas'] });
      navigate(isEditing && id ? `/celulas/${id}` : '/celulas');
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

  const availableLideres = (pessoasData?.data ?? []).filter(
    (p) => !selectedLideres.some((sel) => sel.id === p.id)
  );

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
              onChange={(e) => handleIgrejaChange(e.target.value)}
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
          <div className="md:col-span-2 space-y-2">
            <label className="block text-sm font-medium text-slate-700">
              Líderes da Célula (apenas categoria Líder da igreja selecionada)
            </label>
            {!effectiveIgrejaId ? (
              <p className="text-xs text-slate-500">Selecione uma igreja primeiro para listar os líderes.</p>
            ) : (
              <>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  <input
                    value={liderQuery}
                    onChange={(e) => setLiderQuery(e.target.value)}
                    placeholder="Filtrar líder por nome..."
                    className="w-full min-h-[44px] rounded-xl border border-slate-300 px-3 text-sm"
                  />
                  <select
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
                          className="min-h-[32px] min-w-[32px] inline-flex items-center justify-center rounded-lg hover:bg-slate-200"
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
