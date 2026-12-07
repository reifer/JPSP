import { apiFetch } from '../../lib/api-client';

export interface CelulaItem {
  id: string;
  igreja_id: string;
  igreja_nome?: string;
  celula_origem_id: string | null;
  nome: string;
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
}

export interface CelulaMembroItem {
  id: string;
  pessoa_id: string;
  nome_completo: string;
  foto_url?: string | null;
  telefone: string | null;
  funcao: 'LIDER' | 'CO_LIDER' | 'ANFITRIAO' | 'MEMBRO' | 'VISITANTE';
}

export interface CelulaReuniaoItem {
  id: string;
  data_reuniao: string;
  tema: string | null;
  qtd_visitantes: number;
  total_presentes: number;
  total_chamados: number;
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
    qtd_visitantes: number;
    presencas: Array<{ pessoa_id: string; presente: boolean }>;
  }
) {
  return apiFetch(`/celulas/${celulaId}/reunioes`, {
    method: 'POST',
    body: JSON.stringify(body),
  });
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
    data: Array<{ id: string; nome: string; is_sistema: boolean; total_celulas: number }>;
  }>('/celula-categorias');
}

export function createCelulaCategoria(body: { nome: string; descricao?: string }) {
  return apiFetch('/celula-categorias', { method: 'POST', body: JSON.stringify(body) });
}

export function updateCelulaCategoria(id: string, body: { nome?: string; descricao?: string | null }) {
  return apiFetch(`/celula-categorias/${id}`, { method: 'PATCH', body: JSON.stringify(body) });
}

export function deleteCelulaCategoria(id: string) {
  return apiFetch(`/celula-categorias/${id}`, { method: 'DELETE' });
}

export function getCelulaRelatorio(tipo: string) {
  return apiFetch<{ tipo: string; data: Array<{ label: string; total: number }> }>(
    `/celulas/relatorios/${tipo}`
  );
}
