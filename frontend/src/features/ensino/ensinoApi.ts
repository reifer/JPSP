import { apiFetch } from '../../lib/api-client';

export interface EstudoCategoriaItem {
  id: string;
  codigo?: number;
  escopo: 'PRESBITERIO' | 'LOCAL';
  nome: string;
  descricao?: string | null;
}

export interface EstudoItem {
  id: string;
  codigo?: number;
  escopo: 'PRESBITERIO' | 'LOCAL';
  categoria_id?: string | null;
  titulo: string;
  texto_biblico?: string | null;
  categoria_nome: string | null;
  temporada_serie?: string | null;
  data_referencia?: string | null;
  datas_planejadas?: string[];
  grupo_ids?: string[];
  grupos?: Array<{ id: string; nome: string }>;
  conteudo_html: string | null;
  anexo_url: string | null;
  lido_pelo_usuario?: boolean;
  created_at: string;
}

export interface EscolaItem {
  id: string;
  escopo: 'PRESBITERIO' | 'LOCAL';
  nome: string;
  descricao: string | null;
  total_turmas: number;
}

export interface TurmaItem {
  id: string;
  escopo: 'PRESBITERIO' | 'LOCAL';
  escola_id: string;
  escola_nome: string;
  nome: string;
  turno: string;
  status: 'PREPARANDO' | 'EM_ANDAMENTO' | 'PAUSADA' | 'FINALIZADA';
  total_matriculas: number;
}

export interface MatriculaItem {
  turma_id: string;
  pessoa_id: string;
  nome_completo: string;
  igreja_nome: string;
  papel: 'ALUNO' | 'PROFESSOR';
  status_matricula: 'ATIVO' | 'CONCLUIDO' | 'EVADIDO';
}

export interface AcompanhamentoItem {
  id: string;
  titulo: string;
  celula_id?: string | null;
  celula_nome: string | null;
  progresso_percentual: string;
  data_limite: string | null;
  status: 'EM_ANDAMENTO' | 'CONCLUIDO' | 'ATRASADO';
  participantes: Array<{ pessoa_id: string; papel: 'LIDER' | 'MEMBRO'; nome_completo: string }>;
}

export function listEstudoCategorias() {
  return apiFetch<{ data: EstudoCategoriaItem[] }>('/ensino/estudos/categorias');
}

export function createEstudoCategoria(body: { nome: string; descricao?: string | null }) {
  return apiFetch<{ data: EstudoCategoriaItem }>('/ensino/estudos/categorias', {
    method: 'POST',
    body: JSON.stringify(body),
  });
}

export function deleteEstudoCategoria(id: string) {
  return apiFetch(`/ensino/estudos/categorias/${id}`, { method: 'DELETE' });
}

export function listEstudos(
  params?:
    | string
    | {
        q?: string;
        categoria_id?: string;
        page?: number;
        per_page?: number;
        sort_by?: string;
        sort_dir?: 'asc' | 'desc';
      }
) {
  const qs = new URLSearchParams();
  if (typeof params === 'string') {
    if (params) qs.set('q', params);
  } else if (params) {
    if (params.q) qs.set('q', params.q);
    if (params.categoria_id) qs.set('categoria_id', params.categoria_id);
    if (params.page) qs.set('page', String(params.page));
    if (params.per_page) qs.set('per_page', String(params.per_page));
    if (params.sort_by) qs.set('sort_by', params.sort_by);
    if (params.sort_dir) qs.set('sort_dir', params.sort_dir);
  }
  const query = qs.toString();
  return apiFetch<{
    data: EstudoItem[];
    meta?: { page: number; per_page: number; total: number; total_pages: number };
  }>(`/ensino/estudos${query ? `?${query}` : ''}`);
}

export function createEstudo(body: Record<string, unknown>) {
  return apiFetch('/ensino/estudos', { method: 'POST', body: JSON.stringify(body) });
}

export function marcarEstudoLido(id: string) {
  return apiFetch<{ data: { estudo_id: string; lido_pelo_usuario: boolean; lido_em: string } }>(
    `/ensino/estudos/${id}/marcar-lido`,
    { method: 'POST' }
  );
}

export function updateEstudo(id: string, body: Record<string, unknown>) {
  return apiFetch(`/ensino/estudos/${id}`, { method: 'PATCH', body: JSON.stringify(body) });
}

export function deleteEstudo(id: string) {
  return apiFetch(`/ensino/estudos/${id}`, { method: 'DELETE' });
}

export function listEscolas() {
  return apiFetch<{ data: EscolaItem[] }>('/ensino/escolas');
}

export function createEscola(body: Record<string, unknown>) {
  return apiFetch('/ensino/escolas', { method: 'POST', body: JSON.stringify(body) });
}

export function updateEscola(id: string, body: Record<string, unknown>) {
  return apiFetch(`/ensino/escolas/${id}`, { method: 'PATCH', body: JSON.stringify(body) });
}

export function deleteEscola(id: string) {
  return apiFetch(`/ensino/escolas/${id}`, { method: 'DELETE' });
}

export function listTurmas() {
  return apiFetch<{ data: TurmaItem[] }>('/ensino/turmas');
}

export function getTurma(id: string) {
  return apiFetch<{ data: TurmaItem }>(`/ensino/turmas/${id}`);
}

export function createTurma(body: Record<string, unknown>) {
  return apiFetch('/ensino/turmas', { method: 'POST', body: JSON.stringify(body) });
}

export function updateTurma(id: string, body: Record<string, unknown>) {
  return apiFetch(`/ensino/turmas/${id}`, { method: 'PATCH', body: JSON.stringify(body) });
}

export function deleteTurma(id: string) {
  return apiFetch(`/ensino/turmas/${id}`, { method: 'DELETE' });
}

export function listMatriculas(turmaId: string) {
  return apiFetch<{ data: MatriculaItem[] }>(`/ensino/turmas/${turmaId}/matriculas`);
}

export function createMatricula(turmaId: string, body: { pessoa_id: string; papel: string }) {
  return apiFetch(`/ensino/turmas/${turmaId}/matriculas`, {
    method: 'POST',
    body: JSON.stringify(body),
  });
}

export function updateMatricula(
  turmaId: string,
  pessoaId: string,
  body: { papel?: string; status_matricula?: string }
) {
  return apiFetch(`/ensino/turmas/${turmaId}/matriculas/${pessoaId}`, {
    method: 'PATCH',
    body: JSON.stringify(body),
  });
}

export function deleteMatricula(turmaId: string, pessoaId: string) {
  return apiFetch(`/ensino/turmas/${turmaId}/matriculas/${pessoaId}`, { method: 'DELETE' });
}

export function listAcompanhamentos() {
  return apiFetch<{ data: AcompanhamentoItem[] }>('/ensino/acompanhamentos');
}

export function createAcompanhamento(body: Record<string, unknown>) {
  return apiFetch('/ensino/acompanhamentos', { method: 'POST', body: JSON.stringify(body) });
}

export function updateAcompanhamento(id: string, body: Record<string, unknown>) {
  return apiFetch(`/ensino/acompanhamentos/${id}`, {
    method: 'PATCH',
    body: JSON.stringify(body),
  });
}

export function deleteAcompanhamento(id: string) {
  return apiFetch(`/ensino/acompanhamentos/${id}`, { method: 'DELETE' });
}
