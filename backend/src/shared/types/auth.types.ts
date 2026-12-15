export type PapelCodigo =
  | 'ADMIN_GLOBAL'
  | 'ADMIN_LOCAL'
  | 'LIDER_CELULA'
  | 'MEMBRO';

export type DesignacaoTipo = 'FINANCEIRO' | 'ESTUDOS';

export type CategoriaPadraoPessoa = 'PASTOR' | 'LIDER' | 'MEMBRO';

export interface UsuarioConta {
  id: string;
  pessoa_id: string;
  email_login: string;
  ativo: boolean;
  precisa_trocar_senha: boolean;
  mustChangePassword: boolean;
  senha_redefinida_em: string | null;
  passwordResetAt: string | null;
}

export type ContextModo = 'PRESBITERIO' | 'LOCAL';

export interface JwtPayload {
  sub: string;
  pessoa_id: string;
  is_global_admin: boolean;
  type?: 'access' | 'refresh';
}

export interface UsuarioPapelAtivo {
  usuario_papel_id: string;
  papel_id: string;
  papel_codigo: PapelCodigo;
  papel_nome: string;
  nivel_escopo: 'PRESBITERIO' | 'IGREJA' | 'CELULA' | 'PROPRIO';
  presbiterio_id: string | null;
  igreja_id: string | null;
  celula_id: string | null;
}

export interface ContextoDisponivel {
  modo: ContextModo;
  papel_codigo: PapelCodigo;
  papel_nome: string;
  presbiterio_id: string | null;
  igreja_id: string | null;
  igreja_slug: string | null;
  nome_igreja: string | null;
  nome_juventude: string | null;
  logo_url: string | null;
  cor_primaria: string | null;
  celula_id: string | null;
  celula_nome: string | null;
  designacoes?: DesignacaoTipo[];
}

declare global {
  namespace Express {
    interface Request {
      user?: {
        id: string;
        pessoa_id: string;
        is_global_admin: boolean;
      };
      papeisAtivos?: UsuarioPapelAtivo[];
      contextModo?: ContextModo;
      presbiterioId?: string | null;
      tenantIgrejaId?: string | null;
      requestedIgrejaId?: string | null;
      allowedCelulaIds?: string[];
      // TODO(Fase 4): estreitar para PapelCodigo[] após limpeza dos módulos
      activeRoles?: (PapelCodigo | string)[];
      activeDesignacoes?: DesignacaoTipo[];
    }
  }
}
