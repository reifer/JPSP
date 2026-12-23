import { apiFetch } from '../../lib/api-client';

export interface PessoaItem {
  id: string;
  codigo?: number;
  igreja_id: string;
  igreja_nome?: string;
  foto_url: string | null;
  nome_completo: string;
  nome_social: string | null;
  cpf: string | null;
  documento_2?: string | null;
  email: string | null;
  telefone: string | null;
  telefone_2: string | null;
  data_nascimento: string | null;
  idade: number | null;
  faixa_etaria: string | null;
  genero: 'MASCULINO' | 'FEMININO' | 'NAO_INFORMADO';
  escolaridade: string;
  estado_civil: string;
  nome_conjuge?: string | null;
  conjuge_convertido?: boolean | null;
  conjuge_pessoa_id?: string | null;
  data_conversao?: string | null;
  batizado: boolean | null;
  data_batismo?: string | null;
  local_batismo?: string | null;
  endereco_cep: string | null;
  endereco_logradouro: string | null;
  endereco_numero: string | null;
  endereco_bairro: string | null;
  endereco_cidade: string | null;
  endereco_estado: string | null;
  anotacoes_publicas: string | null;
  anotacoes_privadas?: string | null;
  lgpd_consent: boolean;
  status: 'ATIVO' | 'INATIVO' | 'VISITANTE' | 'TRANSFERIDO' | 'PENDENTE_REVISAO';
  possuiUsuario?: boolean;
  possui_usuario?: boolean;
  usuarioEmail?: string | null;
  usuarioAtivo?: boolean | null;
  perfilAcesso?: string | null;
  perfil_acesso?: string | null;
  celula_ids?: string[];
  celulas_lideradas?: Array<{ id: string; nome: string; funcao: string }>;
  celulas_lideradas_ids?: string[];
  categorias?: Array<{
    id: string;
    codigo?: number;
    escopo: string;
    nome: string;
    descricao?: string | null;
  }>;
  categoria_ids?: string[];
  cargos?: Array<{
    id: string;
    escopo: string;
    nome: string;
  }>;
  cargo_ids?: string[];
  campos_adicionais?: Array<{
    campo_id: string;
    rotulo?: string;
    tipo_campo?: string;
    valor_texto?: string | null;
    valor_data?: string | null;
    valor_json?: unknown;
    arquivo_url?: string | null;
  }>;
  possiveis_duplicatas?: Array<{
    id: string;
    nome_completo: string;
    email: string | null;
    telefone: string | null;
    status: string;
  }>;
  vinculos_familiares?: Array<{
    id: string;
    pessoa_relacionada_id: string;
    nome_completo: string;
    tipo_vinculo: string;
  }>;
  transferencias?: Array<{
    id: string;
    igreja_origem_nome: string;
    igreja_destino_nome: string;
    motivo: string;
    data_transferencia: string;
  }>;
}

export interface PessoasListResponse {
  data: PessoaItem[];
  meta: {
    total: number;
    page: number;
    perPage: number;
    totalPages: number;
    countsByStatus: Record<string, number>;
  };
}

export const ALL_22_COLUMNS = [
  { key: 'nome_completo', label: 'Nome Completo' },
  { key: 'nome_social', label: 'Nome Social' },
  { key: 'igreja_nome', label: 'Igreja Local' },
  { key: 'cpf', label: 'CPF' },
  { key: 'email', label: 'E-mail' },
  { key: 'telefone', label: 'Telefone' },
  { key: 'telefone_2', label: 'Telefone 2' },
  { key: 'data_nascimento', label: 'Nascimento' },
  { key: 'idade', label: 'Idade' },
  { key: 'faixa_etaria', label: 'Faixa Etária' },
  { key: 'genero', label: 'Gênero' },
  { key: 'escolaridade', label: 'Escolaridade' },
  { key: 'estado_civil', label: 'Estado Civil' },
  { key: 'batizado', label: 'Batizado' },
  { key: 'data_batismo', label: 'Data Batismo' },
  { key: 'data_conversao', label: 'Conversão' },
  { key: 'endereco_bairro', label: 'Bairro' },
  { key: 'endereco_cidade', label: 'Cidade' },
  { key: 'endereco_estado', label: 'Estado' },
  { key: 'status', label: 'Status' },
  { key: 'created_at', label: 'Criado em' },
  { key: 'updated_at', label: 'Atualizado em' },
] as const;

export function listPessoas(params: Record<string, string | number | undefined>) {
  const qs = new URLSearchParams();
  Object.entries(params).forEach(([k, v]) => {
    if (v !== undefined && v !== '') qs.set(k, String(v));
  });
  return apiFetch<PessoasListResponse>(`/pessoas?${qs.toString()}`);
}

export function getPessoa(id: string) {
  return apiFetch<{ data: PessoaItem }>(`/pessoas/${id}`);
}

export function createPessoa(body: Record<string, unknown>) {
  return apiFetch<{ data: PessoaItem }>('/pessoas', {
    method: 'POST',
    body: JSON.stringify(body),
  });
}

export function updatePessoa(id: string, body: Record<string, unknown>) {
  return apiFetch<{ data: PessoaItem }>(`/pessoas/${id}`, {
    method: 'PATCH',
    body: JSON.stringify(body),
  });
}

export function arquivarPessoa(id: string, arquivar: boolean) {
  return apiFetch<{ data: PessoaItem }>(`/pessoas/${id}/arquivar`, {
    method: 'PATCH',
    body: JSON.stringify({ arquivar }),
  });
}

export function updateStatusPessoa(id: string, status: 'ATIVO' | 'INATIVO') {
  return apiFetch<{ data: PessoaItem }>(`/pessoas/${id}/status`, {
    method: 'PATCH',
    body: JSON.stringify({ status }),
  });
}

export function hardDeletePessoa(id: string) {
  return apiFetch<{ data: { deleted: boolean; id: string } }>(`/pessoas/${id}`, {
    method: 'DELETE',
  });
}

export function transferirCelula(
  id: string,
  body: { celula_destino_id: string; funcao?: string; motivo?: string }
) {
  return apiFetch<{ data: { pessoa_id: string; celula_destino_id: string; celula_destino_nome: string } }>(
    `/pessoas/${id}/transferir-celula`,
    {
      method: 'POST',
      body: JSON.stringify(body),
    }
  );
}

export function transferirPessoa(id: string, body: { igreja_destino_id: string; motivo: string }) {
  return apiFetch<{ data: unknown }>(`/pessoas/${id}/transferir`, {
    method: 'POST',
    body: JSON.stringify(body),
  });
}

export function listPendentes() {
  return apiFetch<{ data: PessoaItem[] }>('/pessoas/pendentes');
}

export function aprovarPendente(
  id: string,
  body: {
    acao: 'APROVAR_NOVO' | 'MESCLAR';
    targetPessoaId?: string;
    status_final?: 'ATIVO' | 'VISITANTE';
  }
) {
  return apiFetch<{ data: unknown }>(`/pessoas/pendentes/${id}/aprovar`, {
    method: 'POST',
    body: JSON.stringify(body),
  });
}

export function batchPessoas(body: { pessoa_ids: string[]; acao: string; referencia_id?: string }) {
  return apiFetch<{ data: { processados: number } }>('/pessoas/lote', {
    method: 'POST',
    body: JSON.stringify(body),
  });
}

export function listAniversariantes(mes: number) {
  return apiFetch<{
    data: Array<{ id: string; nome_completo: string; dia: number; telefone: string | null; igreja_nome: string }>;
    mes: number;
    contadores_mensais: Array<{ mes: number; total: number }>;
  }>(`/pessoas/aniversariantes?mes=${mes}`);
}

export function getRelatorio(tipo: string) {
  return apiFetch<{ tipo: string; data: Array<{ label: string; total: number }> }>(`/pessoas/relatorios/${tipo}`);
}

export function listHistoricoPessoas() {
  return apiFetch<{
    data: Array<{ id: string; acao: string; email_login: string | null; created_at: string; dados_novos: unknown }>;
  }>('/pessoas/historico');
}

export function listCategorias() {
  return apiFetch<{
    data: Array<{
      id: string;
      codigo?: number;
      escopo: string;
      nome: string;
      descricao: string | null;
      total_pessoas?: number;
    }>;
  }>('/pessoas/categorias');
}

export function createCategoria(body: { escopo: 'PRESBITERIO' | 'LOCAL'; nome: string; descricao?: string }) {
  return apiFetch('/pessoas/categorias', { method: 'POST', body: JSON.stringify(body) });
}

export function updateCategoria(id: string, body: { nome?: string; descricao?: string | null }) {
  return apiFetch(`/pessoas/categorias/${id}`, { method: 'PATCH', body: JSON.stringify(body) });
}

export function deleteCategoria(id: string, opts?: { desvincular?: boolean }) {
  const qs = opts?.desvincular ? '?desvincular=true' : '';
  return apiFetch(`/pessoas/categorias/${id}${qs}`, { method: 'DELETE' });
}

export function listCargos() {
  return apiFetch<{ data: Array<{ id: string; escopo: string; nome: string }> }>('/pessoas/cargos');
}

export function createCargo(body: { escopo: 'PRESBITERIO' | 'LOCAL'; nome: string }) {
  return apiFetch('/pessoas/cargos', { method: 'POST', body: JSON.stringify(body) });
}

export function updateCargo(id: string, body: { nome?: string }) {
  return apiFetch(`/pessoas/cargos/${id}`, { method: 'PATCH', body: JSON.stringify(body) });
}

export function deleteCargo(id: string) {
  return apiFetch(`/pessoas/cargos/${id}`, { method: 'DELETE' });
}

export function listCamposAdicionais() {
  return apiFetch<{
    data: Array<{
      id: string;
      escopo: string;
      rotulo: string;
      tipo_campo: string;
      opcoes_json?: string[] | null;
    }>;
  }>('/pessoas/campos-adicionais');
}

export function createCampoAdicional(body: { escopo: 'PRESBITERIO' | 'LOCAL'; rotulo: string; tipo_campo: string }) {
  return apiFetch('/pessoas/campos-adicionais', { method: 'POST', body: JSON.stringify(body) });
}

export function updateCampoAdicional(id: string, body: { rotulo?: string; tipo_campo?: string }) {
  return apiFetch(`/pessoas/campos-adicionais/${id}`, { method: 'PATCH', body: JSON.stringify(body) });
}

export function deleteCampoAdicional(id: string) {
  return apiFetch(`/pessoas/campos-adicionais/${id}`, { method: 'DELETE' });
}
