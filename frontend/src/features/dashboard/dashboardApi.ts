import { apiFetch } from '../../lib/api-client';

export type PeriodoDashboard = '30d' | '60d' | '90d' | 'custom';

export interface RankingItem {
  pessoa_id: string;
  nome_completo: string;
  foto_url: string | null;
  presencas_celula: number;
  presencas_agenda: number;
  total_presencas_geral: number;
  assiduidade_geral_pct: number | null;
}

export interface RadarEvasaoItem {
  pessoa_id: string;
  nome_completo: string;
  telefone: string | null;
  celula_id: string;
  celula_nome: string;
  faltas_consecutivas: number;
  ultima_presenca_em: string | null;
  nivel_alerta: 'ATENCAO' | 'CRITICO';
  faltou_ultimo_evento: boolean;
}

export interface DashboardPresbiterioData {
  periodo: { tipo: string; data_inicio: string; data_fim: string };
  kpis: {
    jovens_ativos: number;
    celulas_ativas: number;
    celulas_inativas: number;
    pessoas_sem_celula: number;
    inscritos_eventos_globais: number;
    assiduidade_media_pct: number | null;
    saldo_presbiterio: string;
    saldo_local_total: string;
  };
  comparativo_igrejas: Array<{
    igreja_id: string;
    nome_igreja: string;
    nome_juventude: string;
    slug: string;
    jovens_ativos: number;
    celulas_ativas: number;
    assiduidade_pct: number | null;
  }>;
  evolucao_presencas: Array<{ semana: string; membros_presentes: number; visitantes: number }>;
  celulas_em_risco: Array<{
    id: string;
    nome: string;
    nome_igreja: string;
    ultima_reuniao_em: string | null;
    dias_sem_reuniao: number;
  }>;
  transferencias_recentes: Array<{
    id: string;
    nome_completo: string;
    origem_nome: string;
    destino_nome: string;
    data_transferencia: string;
  }>;
}

export interface DashboardIgrejaData {
  periodo: { tipo: string; data_inicio: string; data_fim: string };
  kpis: {
    jovens_ativos: number;
    visitantes_pendentes_revisao: number;
    celulas_ativas: number;
    celulas_inativas: number;
    pessoas_sem_celula: number;
    alunos_ensino_ativos: number;
    saldo_atual: string;
    assiduidade_celula_pct: number | null;
    assiduidade_agenda_pct: number | null;
    assiduidade_geral_pct: number | null;
  };
  graficos: {
    assiduidade_por_celula: Array<{
      celula_id: string;
      nome: string;
      assiduidade_pct: number | null;
      total_reunioes: number;
    }>;
    serie_presencas_visitantes: Array<{ semana: string; membros_presentes: number; visitantes: number }>;
  };
  ranking_mais_presentes: RankingItem[];
  radar_evasao: RadarEvasaoItem[];
  visitantes_pendentes: Array<{ id: string; nome_completo: string; telefone: string | null; status: string }>;
  aniversariantes_7d: Array<{ id: string; nome_completo: string; data_nascimento: string }>;
}

export interface DashboardCelulaData {
  periodo: { tipo: string; data_inicio: string; data_fim: string };
  celula: {
    id: string;
    nome: string;
    status: string;
    ultima_reuniao_em: string | null;
    dias_sem_reuniao: number | null;
    membros_ativos: number;
    visitantes_periodo: number;
  } | null;
  kpis: {
    assiduidade_celula_pct: number | null;
    assiduidade_agenda_pct: number | null;
    assiduidade_geral_pct: number | null;
    membros_ativos: number;
    visitantes_periodo: number;
    total_radar_evasao: number;
  };
  historico_reunioes: Array<{ data_reuniao: string; presentes: number; visitantes: number }>;
  ranking_mais_presentes: RankingItem[];
  radar_evasao: RadarEvasaoItem[];
}

export const dashboardApi = {
  getPresbiterio: (periodo: PeriodoDashboard = '30d') =>
    apiFetch<{ data: DashboardPresbiterioData }>(`/dashboard/presbiterio?periodo=${periodo}`),

  getIgreja: (periodo: PeriodoDashboard = '30d') =>
    apiFetch<{ data: DashboardIgrejaData }>(`/dashboard/igreja?periodo=${periodo}`),

  getCelula: (celulaId: string, periodo: PeriodoDashboard = '30d') =>
    apiFetch<{ data: DashboardCelulaData }>(`/dashboard/celula/${celulaId}?periodo=${periodo}`),
};
