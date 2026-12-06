import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { CalendarCheck, MapPin } from 'lucide-react';
import { useParams } from 'react-router-dom';
import { CelulaChamadaDrawer } from './CelulaChamadaDrawer';
import { getCelulaDetail, listReunioes } from './celulasApi';

export function CelulaDetailPage() {
  const { id } = useParams();
  const [tab, setTab] = useState<'geral' | 'membros' | 'reunioes' | 'mapa'>('geral');
  const [chamadaOpen, setChamadaOpen] = useState(false);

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
        <button
          type="button"
          onClick={() => setChamadaOpen(true)}
          className="min-h-[44px] inline-flex items-center gap-2 rounded-xl bg-primary px-4 text-sm font-medium text-white"
        >
          <CalendarCheck className="h-4 w-4" /> Lançar Frequência
        </button>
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
        <div className="rounded-2xl bg-white border border-slate-200 divide-y divide-slate-100">
          {celula.membros.map((m) => (
            <div key={m.id} className="p-4 flex items-center justify-between">
              <div>
                <p className="font-medium text-slate-900">{m.nome_completo}</p>
                <p className="text-xs text-slate-500">{m.telefone ?? 'Sem telefone'}</p>
              </div>
              <span className="rounded-full bg-slate-100 px-2.5 py-0.5 text-xs font-medium text-slate-700">
                {m.funcao}
              </span>
            </div>
          ))}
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
    </div>
  );
}
