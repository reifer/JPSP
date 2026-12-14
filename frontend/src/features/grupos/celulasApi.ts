import { apiFetch } from '../../lib/api-client';

export interface CelulaItem {
  id: string;
  codigo?: number;
  igreja_id: string;
  igreja_nome?: string;
  celula_origem_id: string | null;
  celula_origem_nome?: string | null;
  nome: string;
  descricao?: string | null;
  anotacoes?: string | null;
  capa_url?: string | null;
  avatar_url?: string | null;
  data_abertura?: string | null;
  dia_semana: string;
  horario: string | null;
  turno: string | null;
  perfil_genero: string;
  endereco: string | null;
  numero: string | null;
  bairro: string | null;
  cidade: string | null;
  estado: string | null;
  latitude: string | null;
  longitude: string | null;
  ultima_reuniao_em: string | null;
  status: 'ATIVO' | 'INATIVO' | 'ARQUIVADO';
  total_membros?: number;
  categorias?: Array<{ id: string; codigo?: number; nome: string; is_sistema?: boolean }>;
  categoria_ids?: string[];
  lideres?: Array<{ id?: string; pessoa_id: string; nome_completo: string; foto_url: string | null; funcao?: string }>;
}

export interface CelulaMembroItem {
  id: string;
  codigo?: number;
  pessoa_id: string;
  nome_completo: string;
  foto_url?: string | null;
  telefone: string | null;
  funcao: 'LIDER' | 'CO_LIDER' | 'ANFITRIAO' | 'MEMBRO' | 'VISITANTE';
}

export interface CelulaReuniaoVisitanteItem {
  id?: string;
  codigo?: number;
  nome: string;
  contato?: string | null;
  pessoa_id?: string | null;
}

export interface CelulaReuniaoAvaliacao {
  recepcao_descricao?: string | null;
  recepcao_nota?: number | null;
  quebra_gelo_descricao?: string | null;
  quebra_gelo_nota?: number | null;
  musica_descricao?: string | null;
  musica_nota?: number | null;
  mensagem_descricao?: string | null;
  mensagem_nota?: number | null;
  comunhao_descricao?: string | null;
  comunhao_nota?: number | null;
  avaliacao_grupo_nota?: number | null;
  avaliacao_lider_nota?: number | null;
  nota_geral?: number | null;
  observacoes?: string | null;
}

export interface CelulaReuniaoItem extends CelulaReuniaoAvaliacao {
  id: string;
  codigo?: number;
  data_reuniao: string;
  tema: string | null;
  estudo_id?: string | null;
  estudo_titulo?: string | null;
  valor_total?: number;
  qtd_visitantes: number;
  total_presentes: number;
  total_chamados: number;
  total_geral?: number;
  presencas?: Array<{ pessoa_id: string; presente: boolean }>;
  visitantes?: CelulaReuniaoVisitanteItem[];
}

export function listCelulas(params: Record<string, string | undefined>) {
  const qs = new URLSearchParams();
  Object.entries(params).forEach(([k, v]) => {
    if (v) qs.set(k, v);
  });
  return apiFetch<{ data: CelulaItem[]; meta: { total: number; page: number; total_pages: number } }>(
    `/celulas?${qs.toString()}`
  );
}

export function getCelulaDetail(id: string) {
  return apiFetch<{
    data: CelulaItem & {
      lideres?: Array<{
        id?: string;
        pessoa_id: string;
        nome_completo: string;
        foto_url: string | null;
        funcao?: string;
      }>;
      membros: CelulaMembroItem[];
      celulas_filhas: Array<{ id: string; nome: string; status: string }>;
    };
  }>(`/celulas/${id}`);
}

export function createCelula(body: Record<string, unknown>) {
  return apiFetch<{ data: CelulaItem }>('/celulas', {
    method: 'POST',
    body: JSON.stringify(body),
  });
}

export function updateCelula(id: string, body: Record<string, unknown>) {
  return apiFetch<{ data: CelulaItem }>(`/celulas/${id}`, {
    method: 'PATCH',
    body: JSON.stringify(body),
  });
}

export function archiveCelula(id: string) {
  return apiFetch(`/celulas/${id}`, { method: 'DELETE' });
}

export function addMembroCelula(celulaId: string, body: { pessoa_id: string; funcao: string }) {
  return apiFetch(`/celulas/${celulaId}/membros`, {
    method: 'POST',
    body: JSON.stringify(body),
  });
}

export function updateMembroCelula(
  celulaId: string,
  membroId: string,
  body: { funcao?: string; ativo?: boolean }
) {
  return apiFetch(`/celulas/${celulaId}/membros/${membroId}`, {
    method: 'PATCH',
    body: JSON.stringify(body),
  });
}

export function listReunioes(celulaId: string) {
  return apiFetch<{ data: CelulaReuniaoItem[] }>(`/celulas/${celulaId}/reunioes`);
}

export function createReuniao(
  celulaId: string,
  body: {
    data_reuniao: string;
    tema?: string | null;
    estudo_id?: string | null;
    valor_total?: number;
    qtd_visitantes: number;
    visitantes?: CelulaReuniaoVisitanteItem[];
    presencas: Array<{ pessoa_id: string; presente: boolean }>;
  } & CelulaReuniaoAvaliacao
) {
  return apiFetch(`/celulas/${celulaId}/reunioes`, {
    method: 'POST',
    body: JSON.stringify(body),
  });
}

export function updateReuniao(
  celulaId: string,
  reuniaoId: string,
  body: {
    data_reuniao?: string;
    tema?: string | null;
    estudo_id?: string | null;
    valor_total?: number;
    qtd_visitantes?: number;
    visitantes?: CelulaReuniaoVisitanteItem[];
    presencas?: Array<{ pessoa_id: string; presente: boolean }>;
  } & CelulaReuniaoAvaliacao
) {
  return apiFetch(`/celulas/${celulaId}/reunioes/${reuniaoId}`, {
    method: 'PATCH',
    body: JSON.stringify(body),
  });
}

export function getMetricasReunioes(
  celulaId: string,
  params?: { data_inicio?: string; data_fim?: string }
) {
  const qs = new URLSearchParams();
  if (params?.data_inicio) qs.set('data_inicio', params.data_inicio);
  if (params?.data_fim) qs.set('data_fim', params.data_fim);
  const query = qs.toString();
  return apiFetch<{
    data: {
      serie: Array<{
        reuniao_id: string;
        data_reuniao: string;
        participantes: number;
        visitantes: number;
        total: number;
      }>;
      totais: {
        participantes: number;
        visitantes: number;
        total: number;
      };
    };
  }>(`/celulas/${celulaId}/reunioes/metricas${query ? `?${query}` : ''}`);
}

export function createVisitanteCelula(
  celulaId: string,
  body: { nome_completo: string; telefone: string; genero: string; lgpd_consent: true }
) {
  return apiFetch(`/celulas/${celulaId}/visitantes`, {
    method: 'POST',
    body: JSON.stringify(body),
  });
}

export function listCelulaCategorias() {
  return apiFetch<{
    data: Array<{
      id: string;
      codigo?: number;
      nome: string;
      descricao?: string | null;
      is_sistema: boolean;
      total_celulas: number;
    }>;
  }>('/celula-categorias');
}

export function createCelulaCategoria(body: { nome: string; descricao?: string }) {
  return apiFetch('/celula-categorias', { method: 'POST', body: JSON.stringify(body) });
}

export function updateCelulaCategoria(id: string, body: { nome?: string; descricao?: string | null }) {
  return apiFetch(`/celula-categorias/${id}`, { method: 'PATCH', body: JSON.stringify(body) });
}

export function deleteCelulaCategoria(id: string, opts?: { desvincular?: boolean }) {
  const qs = opts?.desvincular ? '?desvincular=true' : '';
  return apiFetch(`/celula-categorias/${id}${qs}`, { method: 'DELETE' });
}

export function getCelulaRelatorio(tipo: string) {
  return apiFetch<{ tipo: string; data: Array<{ label: string; total: number }> }>(
    `/celulas/relatorios/${tipo}`
  );
}
