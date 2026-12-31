import { formatDateOnlyPtBr } from './formatDate';

export const BR_UF_LIST = [
  'AC', 'AL', 'AP', 'AM', 'BA', 'CE', 'DF', 'ES', 'GO',
  'MA', 'MT', 'MS', 'MG', 'PA', 'PB', 'PR', 'PE', 'PI',
  'RJ', 'RN', 'RS', 'RO', 'RR', 'SC', 'SP', 'SE', 'TO',
] as const;

const STATE_NAME_TO_UF: Record<string, string> = {
  acre: 'AC',
  alagoas: 'AL',
  amapa: 'AP',
  amazonas: 'AM',
  bahia: 'BA',
  ceara: 'CE',
  'distrito federal': 'DF',
  'espirito santo': 'ES',
  goias: 'GO',
  maranhao: 'MA',
  'mato grosso': 'MT',
  'mato grosso do sul': 'MS',
  'minas gerais': 'MG',
  para: 'PA',
  paraiba: 'PB',
  parana: 'PR',
  pernambuco: 'PE',
  piaui: 'PI',
  'rio de janeiro': 'RJ',
  'rio grande do norte': 'RN',
  'rio grande do sul': 'RS',
  rondonia: 'RO',
  roraima: 'RR',
  'santa catarina': 'SC',
  'sao paulo': 'SP',
  sergipe: 'SE',
  tocantins: 'TO',
};

export function normalizeUf(value: string | null | undefined): string {
  const raw = (value ?? '').trim();
  if (!raw) return '';
  const upper = raw.toUpperCase();
  if ((BR_UF_LIST as readonly string[]).includes(upper)) {
    return upper;
  }
  const normalized = raw
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();
  return STATE_NAME_TO_UF[normalized] ?? raw;
}

export function formatIgrejaSelectLabel(ig: {
  nome_juventude?: string | null;
  nome_igreja?: string | null;
}): string {
  const juv = ig.nome_juventude?.trim() || '';
  const igr = ig.nome_igreja?.trim() || '';
  if (juv && igr) {
    if (juv.toLowerCase() === igr.toLowerCase()) return juv;
    return `${juv} — ${igr}`;
  }
  return juv || igr || 'Igreja Local';
}

export const DIA_SEMANA_LABELS: Record<string, string> = {
  DOMINGO: 'Domingo',
  SEGUNDA: 'Segunda',
  TERCA: 'Terça',
  QUARTA: 'Quarta',
  QUINTA: 'Quinta',
  SEXTA: 'Sexta',
  SABADO: 'Sábado',
};

export const TURNO_LABELS: Record<string, string> = {
  MANHA: 'Manhã',
  TARDE: 'Tarde',
  NOITE: 'Noite',
  NAO_DEFINIDO: 'Não definido',
};

export const PERFIL_GENERO_LABELS: Record<string, string> = {
  MASCULINO: 'Masculino',
  FEMININO: 'Feminino',
  AMBOS: 'Ambos',
};

export const GENERO_PESSOA_LABELS: Record<string, string> = {
  MASCULINO: 'Masculino',
  FEMININO: 'Feminino',
  NAO_INFORMADO: 'Não informado',
};

export const ESTADO_CIVIL_LABELS: Record<string, string> = {
  SOLTEIRO: 'Solteiro(a)',
  CASADO: 'Casado(a)',
  VIUVO: 'Viúvo(a)',
  DIVORCIADO: 'Divorciado(a)',
  OUTRO: 'Outro',
};

export const ESCOLARIDADE_LABELS: Record<string, string> = {
  NENHUM: 'Não informado',
  MATERNAL: 'Maternal',
  EDUCACAO_INFANTIL: 'Educação Infantil',
  ENSINO_FUNDAMENTAL: 'Ensino Fundamental',
  ENSINO_MEDIO: 'Ensino Médio',
  TECNOLOGO: 'Tecnólogo',
  BACHAREL: 'Bacharelado',
  LICENCIATURA: 'Licenciatura',
  MESTRADO: 'Mestrado',
  DOUTORADO: 'Doutorado',
  OUTRO: 'Outro',
};

export const STATUS_PESSOA_LABELS: Record<string, string> = {
  ATIVO: 'Ativo',
  INATIVO: 'Inativo',
  VISITANTE: 'Visitante',
  TRANSFERIDO: 'Transferido',
  PENDENTE_REVISAO: 'Pendente de revisão',
};

export const STATUS_CELULA_LABELS: Record<string, string> = {
  ATIVO: 'Ativo',
  INATIVO: 'Inativo',
  ARQUIVADO: 'Arquivado',
};

export const FUNCAO_CELULA_LABELS: Record<string, string> = {
  LIDER: 'Líder',
  CO_LIDER: 'Co-líder',
  ANFITRIAO: 'Anfitrião',
  MEMBRO: 'Membro',
  VISITANTE: 'Visitante',
};

export const PAPEL_ACESSO_LABELS: Record<string, string> = {
  ADMIN_GLOBAL: 'Administrador Global',
  ADMIN_LOCAL: 'Administrador Local',
  LIDER_CELULA: 'Líder de Grupo',
  MEMBRO: 'Membro',
};

export const DESIGNACAO_LABELS: Record<string, string> = {
  FINANCEIRO: 'Responsável Financeiro',
  ESTUDOS: 'Responsável por Estudos',
};

export const ESCOPO_RECURSO_LABELS: Record<string, string> = {
  PRESBITERIO: 'Presbitério',
  LOCAL: 'Igreja Local',
};

export const TIPO_CAMPO_ADICIONAL_LABELS: Record<string, string> = {
  SHORT_TEXT: 'Texto curto',
  LONG_TEXT: 'Texto longo',
  DATE: 'Data',
  SINGLE_CHOICE: 'Seleção única',
  MULTI_SELECT: 'Múltipla escolha',
  FILE: 'Arquivo',
};

export const STATUS_TURMA_LABELS: Record<string, string> = {
  PREPARANDO: 'Em preparação',
  EM_ANDAMENTO: 'Em andamento',
  PAUSADA: 'Pausada',
  FINALIZADA: 'Finalizada',
};

export const PAPEL_TURMA_LABELS: Record<string, string> = {
  ALUNO: 'Aluno(a)',
  PROFESSOR: 'Professor(a)',
};

export const STATUS_MATRICULA_LABELS: Record<string, string> = {
  ATIVO: 'Ativo',
  CONCLUIDO: 'Concluído',
  EVADIDO: 'Evadido',
};

export const STATUS_ACOMPANHAMENTO_LABELS: Record<string, string> = {
  EM_ANDAMENTO: 'Em andamento',
  CONCLUIDO: 'Concluído',
  ATRASADO: 'Atrasado',
};

export const STATUS_EVENTO_LABELS: Record<string, string> = {
  RASCUNHO: 'Rascunho',
  PUBLICADO: 'Publicado',
  ARQUIVADO: 'Arquivado',
};

export const STATUS_INSCRICAO_LABELS: Record<string, string> = {
  PENDENTE: 'Pendente',
  CONFIRMADA: 'Confirmada',
  CANCELADA: 'Cancelada',
  LISTA_ESPERA: 'Lista de espera',
};

export const NIVEL_ALERTA_EVASAO_LABELS: Record<string, string> = {
  ATENCAO: 'Atenção',
  CRITICO: 'Crítico',
  ALTO: 'Alto',
  MODERADO: 'Moderado',
  BAIXO: 'Baixo',
};

export const TIPO_TRANSACAO_LABELS: Record<string, string> = {
  RECEITA: 'Receita',
  DESPESA: 'Despesa',
  TRANSF_ENVIADA: 'Transferência enviada',
  TRANSF_RECEBIDA: 'Transferência recebida',
};

export const STATUS_TRANSACAO_LABELS: Record<string, string> = {
  PAGO: 'Pago',
  PENDENTE: 'Pendente',
};

export const TIPO_PESSOA_CONTATO_LABELS: Record<string, string> = {
  PF: 'Pessoa Física (PF)',
  PJ: 'Pessoa Jurídica (PJ)',
};

export const METODO_CONTABIL_LABELS: Record<string, string> = {
  CAIXA: 'Regime de Caixa',
  COMPETENCIA: 'Regime de Competência',
};

export const STATUS_ORCAMENTO_LABELS: Record<string, string> = {
  RASCUNHO: 'Rascunho',
  APROVADO: 'Aprovado',
  ENCERRADO: 'Encerrado',
  CANCELADO: 'Cancelado',
};

export const AUDIT_ACAO_LABELS: Record<string, string> = {
  CREATE: 'Criação',
  UPDATE: 'Atualização',
  DELETE: 'Exclusão',
  HARD_DELETE: 'Exclusão definitiva',
  DEACTIVATE: 'Desativação',
  ARCHIVE: 'Arquivamento',
  REVOKE: 'Revogação',
  CLONE: 'Duplicação',
  TRANSFER: 'Transferência de igreja',
  TRANSFER_CELL: 'Transferência de grupo',
  TRANSFERENCIA: 'Transferência financeira',
  BATCH_STATUS: 'Atualização de status em lote',
  DELETE_TRANSFER_PAIR: 'Exclusão de transferência',
  IMPORT: 'Importação de extrato',
  UPSERT_LINHAS: 'Atualização de planejamento',
  CHECKIN: 'Check-in realizado',
  CHECKIN_SYNC: 'Sincronização de check-in',
  SYNC_OFFLINE: 'Sincronização offline',
  SWITCH_CONTEXT: 'Troca de contexto',
  LOGOUT: 'Saída da sessão',
  PASSWORD_CHANGED: 'Senha alterada',
  PASSWORD_RESET_REQUESTED: 'Solicitação de redefinição de senha',
  FIRST_ACCESS_REQUESTED: 'Solicitação de primeiro acesso',
  BIOMETRIA_HABILITADA: 'Biometria habilitada',
  BIOMETRIA_REVOGADA: 'Biometria revogada',
  BIOMETRIA_DESAFIO_NEGADO: 'Desafio biométrico negado',
  BIOMETRIA_REGISTRO_NEGADO: 'Registro biométrico negado',
  LOGIN_BIOMETRIA_FALHA: 'Falha no login biométrico',
  RBAC_HIERARCHY_VIOLATION: 'Tentativa de alteração sem permissão',
  BIRTHDAY_PUSH_SENT: 'Notificação de aniversário enviada',
};

export const AUDIT_ENTIDADE_LABELS: Record<string, string> = {
  pessoas: 'Pessoas',
  pessoa_categorias: 'Categorias de Pessoas',
  pessoa_cargos: 'Cargos Ministeriais',
  pessoa_campos_adicionais: 'Campos Adicionais',
  pessoa_vinculos_familiares: 'Vínculos Familiares',
  celulas: 'Grupos',
  celula_categorias: 'Categorias de Grupos',
  celula_membros: 'Participantes de Grupo',
  celula_reunioes: 'Reuniões de Grupo',
  agenda_atividades: 'Atividades da Agenda',
  agenda_eventos: 'Eventos',
  agenda_evento_inscricoes: 'Inscrições em Eventos',
  ensino_estudos: 'Estudos',
  ensino_turma_matriculas: 'Matrículas de Turma',
  financeiro_transacoes: 'Transações Financeiras',
  financeiro_contas: 'Contas Financeiras',
  financeiro_categorias: 'Categorias Financeiras',
  financeiro_centros_custos: 'Centros de Custo',
  financeiro_contatos: 'Contatos Financeiros',
  financeiro_orcamentos: 'Orçamentos',
  financeiro_orcamento_linhas: 'Linhas de Orçamento',
  igrejas_locais: 'Igrejas Locais',
  igreja_designacoes: 'Designações',
  usuario_papeis: 'Papéis de Usuário',
  usuarios: 'Usuários',
  presbiterios: 'Presbitério',
};

export function formatEnumLabel(
  dict: Record<string, string>,
  value: string | null | undefined,
  fallback = '—'
): string {
  if (!value) return fallback;
  return dict[value] ?? value;
}

export function formatAuditAcao(acao: string | null | undefined): string {
  return formatEnumLabel(AUDIT_ACAO_LABELS, acao);
}

export function formatAuditEntidade(entidade: string | null | undefined): string {
  return formatEnumLabel(AUDIT_ENTIDADE_LABELS, entidade);
}

export function formatPessoaColumnValue(colKey: string, rawValue: unknown): string {
  if (rawValue === null || rawValue === undefined || rawValue === '') return '—';
  if (typeof rawValue === 'boolean') return rawValue ? 'Sim' : 'Não';

  const str = String(rawValue);
  switch (colKey) {
    case 'status':
      return formatEnumLabel(STATUS_PESSOA_LABELS, str);
    case 'genero':
      return formatEnumLabel(GENERO_PESSOA_LABELS, str);
    case 'estado_civil':
      return formatEnumLabel(ESTADO_CIVIL_LABELS, str);
    case 'escolaridade':
      return formatEnumLabel(ESCOLARIDADE_LABELS, str);
    case 'endereco_estado':
      return normalizeUf(str) || '—';
    case 'data_nascimento':
    case 'data_conversao':
    case 'data_batismo':
      return formatDateOnlyPtBr(str);
    default:
      return str;
  }
}
