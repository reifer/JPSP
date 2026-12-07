export type PapelCodigo =
  | 'ADMIN_GLOBAL'
  | 'DIRETORIA_PRESBITERIO'
  | 'ADMIN_LOCAL'
  | 'TESOUREIRO_LOCAL'
  | 'LIDER_CELULA'
  | 'PROFESSOR_ENSINO'
  | 'MEMBRO';

export type ContextModo = 'PRESBITERIO' | 'LOCAL';

export interface ContextoDisponivel {
  modo: ContextModo;
  papel_codigo: PapelCodigo;
  papel_nome: string;
  presbiterio_id: string | null;
  igreja_id: string | null;
  igreja_slug: string | null;
  nome_igreja?: string | null;
  nome_juventude: string | null;
  logo_url: string | null;
  cor_primaria: string | null;
  celula_id: string | null;
  celula_nome: string | null;
}

export interface UsuarioAuth {
  id: string;
  pessoa_id: string;
  nome_completo: string;
  email_login: string;
  foto_url: string | null;
  precisa_trocar_senha: boolean;
  mustChangePassword?: boolean;
  is_global_admin: boolean;
}

export interface IgrejaResumo {
  id: string;
  presbiterio_id: string;
  nome_igreja: string;
  nome_juventude: string;
  slug: string;
  logo_url: string | null;
  cor_primaria: string;
  cidade?: string | null;
  bairro?: string | null;
  ativo: boolean;
}

export interface PresbiterioBranding {
  id: string;
  nome: string;
  sigla: string;
  nome_ministerio: string;
  logo_url: string | null;
}

export interface CelulaLideradaResumo {
  id: string;
  nome: string;
  igreja_id: string;
}
