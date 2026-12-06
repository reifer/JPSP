import { apiFetch } from '../../lib/api-client';

export interface EstudoItem {
  id: string;
  escopo: 'PRESBITERIO' | 'LOCAL';
  titulo: string;
  categoria_nome: string | null;
  conteudo_html: string | null;
  anexo_url: string | null;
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
  celula_nome: string | null;
  progresso_percentual: string;
  data_limite: string | null;
  status: 'EM_ANDAMENTO' | 'CONCLUIDO' | 'ATRASADO';
  participantes: Array<{ pessoa_id: string; papel: 'LIDER' | 'MEMBRO'; nome_completo: string }>;
}

export function listEstudos(q?: string) {
  const qs = q ? `?q=${encodeURIComponent(q)}` : '';
  return apiFetch<{ data: EstudoItem[] }>(`/ensino/estudos${qs}`);
}

export function createEstudo(body: Record<string, unknown>) {
  return apiFetch('/ensino/estudos', { method: 'POST', body: JSON.stringify(body) });
}

export function listEscolas() {
  return apiFetch<{ data: EscolaItem[] }>('/ensino/escolas');
}

export function createEscola(body: Record<string, unknown>) {
  return apiFetch('/ensino/escolas', { method: 'POST', body: JSON.stringify(body) });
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

export function listMatriculas(turmaId: string) {
  return apiFetch<{ data: MatriculaItem[] }>(`/ensino/turmas/${turmaId}/matriculas`);
}

export function createMatricula(turmaId: string, body: { pessoa_id: string; papel: string }) {
  return apiFetch(`/ensino/turmas/${turmaId}/matriculas`, {
    method: 'POST',
    body: JSON.stringify(body),
  });
}

export function listAcompanhamentos() {
  return apiFetch<{ data: AcompanhamentoItem[] }>('/ensino/acompanhamentos');
}

export function updateAcompanhamento(id: string, body: Record<string, unknown>) {
  return apiFetch(`/ensino/acompanhamentos/${id}`, {
    method: 'PATCH',
    body: JSON.stringify(body),
  });
}
