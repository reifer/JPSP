import { apiFetch } from '../../lib/api-client';

export interface CalendarioItem {
  origem: 'ATIVIDADE' | 'EVENTO' | 'CELULA';
  id: string;
  escopo: 'PRESBITERIO' | 'LOCAL';
  titulo: string;
  inicio_em?: string;
  fim_em?: string;
  local?: string | null;
  descricao?: string | null;
  cor_hex?: string;
}

export interface EventoItem {
  id: string;
  escopo: 'PRESBITERIO' | 'LOCAL';
  titulo: string;
  descricao: string | null;
  inicio_em: string;
  fim_em: string | null;
  local_nome: string | null;
  pago: boolean;
  valor_inscricao: string;
  status: 'RASCUNHO' | 'PUBLICADO' | 'ARQUIVADO';
  limite_vagas: number | null;
  vagas_ocupadas: number;
  total_checkins: number;
  minha_inscricao?: InscricaoItem | null;
}

export interface InscricaoItem {
  id: string;
  pessoa_id: string | null;
  nome_completo?: string;
  visitante_nome?: string;
  igreja_nome: string;
  status_inscricao: string;
  codigo_checkin: string;
  checkin_em: string | null;
}

export interface MuralItem {
  id: string;
  escopo: 'PRESBITERIO' | 'LOCAL';
  tipo_item: 'TEXTO' | 'IMAGEM';
  titulo: string | null;
  conteudo_texto: string | null;
  imagem_url: string | null;
  expira_em: string | null;
}

export function getCalendario(
  inicio: string,
  fim: string,
  options?: { incluirCelulas?: boolean }
) {
  const incluirCelulas = options?.incluirCelulas ? 'true' : 'false';
  return apiFetch<{ data: CalendarioItem[] }>(
    `/agenda/calendario?inicio=${encodeURIComponent(inicio)}&fim=${encodeURIComponent(fim)}&incluir_celulas=${incluirCelulas}`
  );
}

export function createAtividade(body: Record<string, unknown>) {
  return apiFetch('/agenda/atividades', { method: 'POST', body: JSON.stringify(body) });
}

export function updateAtividade(id: string, body: Record<string, unknown>) {
  return apiFetch(`/agenda/atividades/${id}`, { method: 'PATCH', body: JSON.stringify(body) });
}

export function deleteAtividade(id: string) {
  return apiFetch(`/agenda/atividades/${id}`, { method: 'DELETE' });
}

export function listAgendaCategorias() {
  return apiFetch<{
    data: Array<{ id: string; escopo: 'PRESBITERIO' | 'LOCAL'; nome: string; cor_hex: string }>;
  }>('/agenda/categorias');
}

export function createAgendaCategoria(body: {
  escopo?: 'PRESBITERIO' | 'LOCAL';
  nome: string;
  cor_hex?: string;
}) {
  return apiFetch('/agenda/categorias', { method: 'POST', body: JSON.stringify(body) });
}

export function updateAgendaCategoria(id: string, body: { nome?: string; cor_hex?: string }) {
  return apiFetch(`/agenda/categorias/${id}`, { method: 'PATCH', body: JSON.stringify(body) });
}

export function deleteAgendaCategoria(id: string) {
  return apiFetch(`/agenda/categorias/${id}`, { method: 'DELETE' });
}

export function listEventos(status?: string) {
  const qs = status ? `?status=${status}` : '';
  return apiFetch<{ data: EventoItem[] }>(`/agenda/eventos${qs}`);
}

export function getEvento(id: string) {
  return apiFetch<{ data: EventoItem }>(`/agenda/eventos/${id}`);
}

export function createEvento(body: Record<string, unknown>) {
  return apiFetch<{ data: EventoItem }>('/agenda/eventos', {
    method: 'POST',
    body: JSON.stringify(body),
  });
}

export function updateEvento(id: string, body: Record<string, unknown>) {
  return apiFetch<{ data: EventoItem }>(`/agenda/eventos/${id}`, {
    method: 'PATCH',
    body: JSON.stringify(body),
  });
}

export function deleteEvento(id: string) {
  return apiFetch(`/agenda/eventos/${id}`, { method: 'DELETE' });
}

export function duplicarEvento(id: string) {
  return apiFetch<{ data: EventoItem }>(`/agenda/eventos/${id}/duplicar`, { method: 'POST' });
}

export function listInscricoesEvento(id: string) {
  return apiFetch<{ data: InscricaoItem[] }>(`/agenda/eventos/${id}/inscricoes`);
}

export function createInscricaoLote(eventoId: string, pessoa_ids: string[]) {
  return apiFetch<{ data: InscricaoItem[] }>(`/agenda/eventos/${eventoId}/inscricoes`, {
    method: 'POST',
    body: JSON.stringify({ pessoa_ids }),
  });
}

export function cancelarInscricaoEvento(eventoId: string, inscricaoId: string) {
  return apiFetch<{ data: InscricaoItem }>(
    `/agenda/eventos/${eventoId}/inscricoes/${inscricaoId}/cancelar`,
    { method: 'PATCH' }
  );
}

export function checkinOnline(eventoId: string, codigo_checkin: string) {
  return apiFetch(`/agenda/eventos/${eventoId}/checkin`, {
    method: 'POST',
    body: JSON.stringify({ codigo_checkin }),
  });
}

export function syncCheckinsOffline(
  eventoId: string,
  registros: Array<{ codigo_checkin: string; checkin_em: string }>
) {
  return apiFetch<{ data: { processados: number; ja_realizados: number; nao_encontrados: number } }>(
    `/agenda/eventos/${eventoId}/checkin/sync`,
    { method: 'POST', body: JSON.stringify({ registros }) }
  );
}

export function listMurais() {
  return apiFetch<{ data: MuralItem[] }>('/agenda/murais');
}

export function createMural(body: Record<string, unknown>) {
  return apiFetch('/agenda/murais', { method: 'POST', body: JSON.stringify(body) });
}

export function updateMural(id: string, body: Record<string, unknown>) {
  return apiFetch(`/agenda/murais/${id}`, { method: 'PATCH', body: JSON.stringify(body) });
}

export function deleteMural(id: string) {
  return apiFetch(`/agenda/murais/${id}`, { method: 'DELETE' });
}
