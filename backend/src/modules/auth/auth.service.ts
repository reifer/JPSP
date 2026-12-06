import bcrypt from 'bcrypt';
import jwt, { SignOptions } from 'jsonwebtoken';
import { env } from '../../config/env';
import { AppError } from '../../shared/errors/AppError';
import { recordAuditLog } from '../../shared/middlewares/audit-log.interceptor';
import { ContextoDisponivel, JwtPayload, PapelCodigo } from '../../shared/types/auth.types';
import {
  findIgrejaBrandingById,
  findUsuarioByEmail,
  findUsuarioById,
  getContextosDisponiveis,
  updateUltimoAcesso,
} from './auth.repository';
import { LoginInput, SwitchContextInput } from './auth.schemas';

function signAccessToken(payload: JwtPayload): string {
  return jwt.sign(
    { ...payload, type: 'access' },
    env.JWT_ACCESS_SECRET,
    { expiresIn: env.JWT_ACCESS_EXPIRES_IN as SignOptions['expiresIn'] }
  );
}

function signRefreshToken(payload: JwtPayload): string {
  return jwt.sign(
    { ...payload, type: 'refresh' },
    env.JWT_REFRESH_SECRET,
    { expiresIn: env.JWT_REFRESH_EXPIRES_IN as SignOptions['expiresIn'] }
  );
}

export async function login(input: LoginInput, ipAddress: string | null) {
  const user = await findUsuarioByEmail(input.email_login);
  if (!user || !user.ativo) {
    throw new AppError(401, 'Credenciais inválidas ou usuário inativo.', 'INVALID_CREDENTIALS');
  }

  const passwordValid = await bcrypt.compare(input.senha, user.senha_hash);
  if (!passwordValid) {
    throw new AppError(401, 'Credenciais inválidas ou usuário inativo.', 'INVALID_CREDENTIALS');
  }

  const contextos = await getContextosDisponiveis(user.usuario_id);
  if (contextos.length === 0) {
    throw new AppError(403, 'Usuário sem papéis ativos vinculados.', 'FORBIDDEN');
  }

  const isGlobalAdmin = contextos.some(
    (c) => c.papel_codigo === 'ADMIN_GLOBAL' || c.papel_codigo === 'DIRETORIA_PRESBITERIO'
  );

  const jwtPayload: JwtPayload = {
    sub: user.usuario_id,
    pessoa_id: user.pessoa_id,
    is_global_admin: isGlobalAdmin,
  };

  const accessToken = signAccessToken(jwtPayload);
  const refreshToken = signRefreshToken(jwtPayload);

  await updateUltimoAcesso(user.usuario_id);

  const primeiroContexto = contextos[0]!;
  await recordAuditLog({
    usuario_id: user.usuario_id,
    presbiterio_id: primeiroContexto.presbiterio_id,
    igreja_id: primeiroContexto.igreja_id,
    entidade: 'usuarios',
    entidade_id: user.usuario_id,
    acao: 'LOGIN',
    dados_novos: { email_login: user.email_login },
    ip_address: ipAddress,
  });

  return {
    access_token: accessToken,
    refresh_token: refreshToken,
    usuario: {
      id: user.usuario_id,
      pessoa_id: user.pessoa_id,
      nome_completo: user.nome_completo,
      email_login: user.email_login,
      foto_url: user.foto_url,
      precisa_trocar_senha: user.precisa_trocar_senha,
      is_global_admin: isGlobalAdmin,
    },
    contextos_disponiveis: contextos,
  };
}

export async function refresh(refreshToken: string | undefined) {
  if (!refreshToken) {
    throw new AppError(401, 'Refresh token ausente.', 'UNAUTHORIZED');
  }

  let decoded: JwtPayload;
  try {
    decoded = jwt.verify(refreshToken, env.JWT_REFRESH_SECRET) as JwtPayload;
  } catch {
    throw new AppError(401, 'Refresh token inválido ou expirado.', 'UNAUTHORIZED');
  }

  const user = await findUsuarioById(decoded.sub);
  if (!user || !user.ativo) {
    throw new AppError(401, 'Usuário inativo ou não encontrado.', 'UNAUTHORIZED');
  }

  const contextos = await getContextosDisponiveis(user.usuario_id);
  const isGlobalAdmin = contextos.some(
    (c) => c.papel_codigo === 'ADMIN_GLOBAL' || c.papel_codigo === 'DIRETORIA_PRESBITERIO'
  );

  const accessToken = signAccessToken({
    sub: user.usuario_id,
    pessoa_id: user.pessoa_id,
    is_global_admin: isGlobalAdmin,
  });

  return {
    access_token: accessToken,
    usuario: {
      id: user.usuario_id,
      pessoa_id: user.pessoa_id,
      nome_completo: user.nome_completo,
      email_login: user.email_login,
      foto_url: user.foto_url,
      precisa_trocar_senha: user.precisa_trocar_senha,
      is_global_admin: isGlobalAdmin,
    },
    contextos_disponiveis: contextos,
  };
}

export async function logout(
  usuarioId: string | undefined,
  presbiterioId: string | null | undefined,
  igrejaId: string | null | undefined,
  ipAddress: string | null
): Promise<void> {
  if (usuarioId) {
    await recordAuditLog({
      usuario_id: usuarioId,
      presbiterio_id: presbiterioId ?? null,
      igreja_id: igrejaId ?? null,
      entidade: 'usuarios',
      entidade_id: usuarioId,
      acao: 'LOGOUT',
      ip_address: ipAddress,
    });
  }
}

export async function getMe(
  usuarioId: string,
  context: {
    modo: 'PRESBITERIO' | 'LOCAL';
    presbiterio_id: string | null;
    igreja_id: string | null;
    active_roles: PapelCodigo[];
    allowed_celula_ids: string[];
  }
) {
  const user = await findUsuarioById(usuarioId);
  if (!user || !user.ativo) {
    throw new AppError(401, 'Usuário inativo ou não encontrado.', 'UNAUTHORIZED');
  }

  const contextos = await getContextosDisponiveis(usuarioId);
  const igrejaAtiva = context.igreja_id
    ? await findIgrejaBrandingById(context.igreja_id)
    : null;

  return {
    usuario: {
      id: user.usuario_id,
      pessoa_id: user.pessoa_id,
      nome_completo: user.nome_completo,
      email_login: user.email_login,
      foto_url: user.foto_url,
      precisa_trocar_senha: user.precisa_trocar_senha,
      is_global_admin: context.active_roles.includes('ADMIN_GLOBAL'),
    },
    contexto_ativo: {
      modo: context.modo,
      presbiterio_id: context.presbiterio_id,
      igreja_id: context.igreja_id,
      papeis_ativos: context.active_roles,
      allowed_celula_ids: context.allowed_celula_ids,
      igreja: igrejaAtiva,
    },
    contextos_disponiveis: contextos,
  };
}

export async function switchContext(
  usuarioId: string,
  input: SwitchContextInput,
  ipAddress: string | null
) {
  const contextos = await getContextosDisponiveis(usuarioId);
  const isGlobal = contextos.some(
    (c) => c.papel_codigo === 'ADMIN_GLOBAL' || c.papel_codigo === 'DIRETORIA_PRESBITERIO'
  );

  if (input.modo === 'PRESBITERIO') {
    if (!isGlobal) {
      throw new AppError(403, 'Acesso negado ao modo PRESBITERIO.', 'FORBIDDEN');
    }
    const globalCtx = contextos.find((c) => c.modo === 'PRESBITERIO')!;
    await recordAuditLog({
      usuario_id: usuarioId,
      presbiterio_id: globalCtx.presbiterio_id,
      igreja_id: null,
      entidade: 'usuario_papeis',
      entidade_id: usuarioId,
      acao: 'SWITCH_CONTEXT',
      dados_novos: { modo: 'PRESBITERIO', papel_codigo: globalCtx.papel_codigo },
      ip_address: ipAddress,
    });

    return {
      modo: 'PRESBITERIO' as const,
      presbiterio_id: globalCtx.presbiterio_id,
      igreja_id: null,
      papel_codigo: globalCtx.papel_codigo,
      igreja: null,
    };
  }

  const targetIgrejaId = input.igreja_id!;
  if (!isGlobal) {
    const allowed = contextos.some(
      (c) =>
        c.igreja_id === targetIgrejaId &&
        (!input.papel_codigo || c.papel_codigo === input.papel_codigo)
    );
    if (!allowed) {
      throw new AppError(403, 'Acesso negado à igreja selecionada.', 'FORBIDDEN_TENANT');
    }
  }

  const igreja = await findIgrejaBrandingById(targetIgrejaId);
  if (!igreja) {
    throw new AppError(404, 'Igreja local não encontrada.', 'NOT_FOUND');
  }

  const matchedCtx: ContextoDisponivel | undefined = contextos.find(
    (c) =>
      c.igreja_id === targetIgrejaId &&
      (!input.papel_codigo || c.papel_codigo === input.papel_codigo)
  );
  const papelCodigo =
    matchedCtx?.papel_codigo ??
    (isGlobal ? 'ADMIN_GLOBAL' : contextos[0]!.papel_codigo);

  await recordAuditLog({
    usuario_id: usuarioId,
    presbiterio_id: isGlobal ? igreja.presbiterio_id : null,
    igreja_id: igreja.id,
    entidade: 'usuario_papeis',
    entidade_id: usuarioId,
    acao: 'SWITCH_CONTEXT',
    dados_novos: { modo: 'LOCAL', igreja_id: igreja.id, papel_codigo: papelCodigo },
    ip_address: ipAddress,
  });

  return {
    modo: 'LOCAL' as const,
    presbiterio_id: isGlobal ? igreja.presbiterio_id : null,
    igreja_id: igreja.id,
    papel_codigo: papelCodigo,
    igreja,
  };
}
