import crypto from 'node:crypto';
import bcrypt from 'bcrypt';
import jwt, { SignOptions } from 'jsonwebtoken';
import { withTransaction } from '../../config/database';
import { env } from '../../config/env';
import { AppError } from '../../shared/errors/AppError';
import { recordAuditLog } from '../../shared/middlewares/audit-log.interceptor';
import { ContextoDisponivel, DesignacaoTipo, JwtPayload, PapelCodigo } from '../../shared/types/auth.types';
import {
  findIgrejaBrandingById,
  findUsuarioByEmail,
  findUsuarioById,
  getCelulasLideradas,
  getContextosDisponiveis,
  getDesignacoesAtivasByPessoa,
  getPresbiterioBrandingDefault,
  updatePasswordAndClearResetFlag,
  updatePasswordForFirstAccess,
  updatePasswordWithResetFlag,
  updateUltimoAcesso,
} from './auth.repository';
import {
  ChangePasswordInput,
  FirstAccessInput,
  ForgotPasswordInput,
  LoginInput,
  SwitchContextInput,
} from './auth.schemas';
import {
  generateFirstAccessPassword,
  resolvePrimaryGroupNameForPessoa,
} from './first-access-password';
import { getEmailService, sendFirstAccessEmail } from './resend-email.service';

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

export async function issueSessionForUsuario(
  user: Awaited<ReturnType<typeof findUsuarioById>> & {},
  ipAddress: string | null,
  auditAction: string = 'LOGIN',
  auditDetails?: Record<string, unknown>
) {
  const contextosRaw = await getContextosDisponiveis(user.usuario_id);
  if (contextosRaw.length === 0) {
    throw new AppError(403, 'Usuário sem papéis ativos vinculados.', 'FORBIDDEN');
  }

  const isGlobalAdmin = contextosRaw.some((c) => c.papel_codigo === 'ADMIN_GLOBAL');
  const designacoesPessoa = isGlobalAdmin ? [] : await getDesignacoesAtivasByPessoa(user.pessoa_id);
  const contextos = contextosRaw.map((c) => ({
    ...c,
    designacoes:
      c.modo === 'LOCAL' && c.igreja_id
        ? designacoesPessoa
            .filter((d) => d.igreja_id === c.igreja_id)
            .map((d) => d.tipo_designacao)
        : [],
  }));

  const jwtPayload: JwtPayload = {
    sub: user.usuario_id,
    pessoa_id: user.pessoa_id,
    is_global_admin: isGlobalAdmin,
    versao_token: user.versao_token,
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
    acao: auditAction,
    dados_novos: { email_login: user.email_login, ...(auditDetails ?? {}) },
    ip_address: ipAddress,
  });

  const [presbiterio, celulasLideradas] = await Promise.all([
    getPresbiterioBrandingDefault(primeiroContexto.presbiterio_id),
    getCelulasLideradas(user.usuario_id),
  ]);

  return {
    access_token: accessToken,
    refresh_token: refreshToken,
    usuario: {
      id: user.usuario_id,
      pessoa_id: user.pessoa_id,
      nome_completo: user.nome_completo,
      email_login: user.email_login,
      foto_url: user.foto_url,
      fotoUrl: user.foto_url,
      precisa_trocar_senha: user.precisa_trocar_senha,
      mustChangePassword: user.precisa_trocar_senha,
      primeiro_acesso_concluido: user.primeiro_acesso_concluido,
      biometria_habilitada: user.biometria_habilitada,
      is_global_admin: isGlobalAdmin,
    },
    presbiterio,
    celulas_lideradas: celulasLideradas,
    contextos_disponiveis: contextos,
  };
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

  return issueSessionForUsuario(user, ipAddress, 'LOGIN');
}

export async function refresh(refreshToken: string | undefined) {
  if (!refreshToken) {
    throw new AppError(401, 'Refresh token ausente.', 'UNAUTHORIZED');
  }

  let decoded: Partial<JwtPayload>;
  try {
    decoded = jwt.verify(refreshToken, env.JWT_REFRESH_SECRET) as Partial<JwtPayload>;
  } catch {
    throw new AppError(401, 'Refresh token inválido ou expirado.', 'UNAUTHORIZED');
  }

  if (
    !decoded.sub ||
    typeof decoded.versao_token !== 'number' ||
    !Number.isInteger(decoded.versao_token) ||
    (decoded.type !== undefined && decoded.type !== 'refresh')
  ) {
    throw new AppError(401, 'Refresh token malformado.', 'UNAUTHORIZED');
  }

  const user = await findUsuarioById(decoded.sub);
  if (!user || !user.ativo) {
    throw new AppError(401, 'Usuário inativo ou não encontrado.', 'UNAUTHORIZED');
  }

  if (decoded.versao_token !== user.versao_token) {
    throw new AppError(401, 'Sessão revogada. Faça login novamente.', 'TOKEN_REVOKED');
  }

  const contextosRaw = await getContextosDisponiveis(user.usuario_id);
  if (contextosRaw.length === 0) {
    throw new AppError(403, 'Usuário sem papéis ativos vinculados.', 'FORBIDDEN');
  }

  const isGlobalAdmin = contextosRaw.some((c) => c.papel_codigo === 'ADMIN_GLOBAL');
  const designacoesPessoa = isGlobalAdmin ? [] : await getDesignacoesAtivasByPessoa(user.pessoa_id);
  const contextos = contextosRaw.map((c) => ({
    ...c,
    designacoes:
      c.modo === 'LOCAL' && c.igreja_id
        ? designacoesPessoa
            .filter((d) => d.igreja_id === c.igreja_id)
            .map((d) => d.tipo_designacao)
        : [],
  }));

  const accessToken = signAccessToken({
    sub: user.usuario_id,
    pessoa_id: user.pessoa_id,
    is_global_admin: isGlobalAdmin,
    versao_token: user.versao_token,
  });

  const [presbiterio, celulasLideradas] = await Promise.all([
    getPresbiterioBrandingDefault(contextos[0]?.presbiterio_id),
    getCelulasLideradas(user.usuario_id),
  ]);

  return {
    access_token: accessToken,
    usuario: {
      id: user.usuario_id,
      pessoa_id: user.pessoa_id,
      nome_completo: user.nome_completo,
      email_login: user.email_login,
      foto_url: user.foto_url,
      fotoUrl: user.foto_url,
      precisa_trocar_senha: user.precisa_trocar_senha,
      mustChangePassword: user.precisa_trocar_senha,
      primeiro_acesso_concluido: user.primeiro_acesso_concluido,
      biometria_habilitada: user.biometria_habilitada,
      is_global_admin: isGlobalAdmin,
    },
    presbiterio,
    celulas_lideradas: celulasLideradas,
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
    await withTransaction(async (client) => {
      await client.query(
        `UPDATE usuarios
         SET versao_token = versao_token + 1,
             updated_at = NOW()
         WHERE id = $1`,
        [usuarioId]
      );
      await recordAuditLog(
        {
          usuario_id: usuarioId,
          presbiterio_id: presbiterioId ?? null,
          igreja_id: igrejaId ?? null,
          entidade: 'usuarios',
          entidade_id: usuarioId,
          acao: 'LOGOUT',
          ip_address: ipAddress,
        },
        client
      );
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
    active_designacoes: DesignacaoTipo[];
    allowed_celula_ids: string[];
  }
) {
  const user = await findUsuarioById(usuarioId);
  if (!user || !user.ativo) {
    throw new AppError(401, 'Usuário inativo ou não encontrado.', 'UNAUTHORIZED');
  }

  const [contextosRaw, igrejaAtiva, presbiterio, celulasLideradas] = await Promise.all([
    getContextosDisponiveis(usuarioId),
    context.igreja_id ? findIgrejaBrandingById(context.igreja_id) : Promise.resolve(null),
    getPresbiterioBrandingDefault(context.presbiterio_id),
    getCelulasLideradas(usuarioId),
  ]);

  const isGlobalAdmin = contextosRaw.some((c) => c.papel_codigo === 'ADMIN_GLOBAL');
  const designacoesPessoa = isGlobalAdmin ? [] : await getDesignacoesAtivasByPessoa(user.pessoa_id);
  const contextos = contextosRaw.map((c) => ({
    ...c,
    designacoes:
      c.modo === 'LOCAL' && c.igreja_id
        ? designacoesPessoa
            .filter((d) => d.igreja_id === c.igreja_id)
            .map((d) => d.tipo_designacao)
        : [],
  }));

  return {
    usuario: {
      id: user.usuario_id,
      pessoa_id: user.pessoa_id,
      nome_completo: user.nome_completo,
      email_login: user.email_login,
      foto_url: user.foto_url,
      fotoUrl: user.foto_url,
      precisa_trocar_senha: user.precisa_trocar_senha,
      mustChangePassword: user.precisa_trocar_senha,
      primeiro_acesso_concluido: user.primeiro_acesso_concluido,
      biometria_habilitada: user.biometria_habilitada,
      is_global_admin: context.active_roles.includes('ADMIN_GLOBAL'),
    },
    data: {
      user: {
        id: user.usuario_id,
        pessoaId: user.pessoa_id,
        nomeCompleto: user.nome_completo,
        emailLogin: user.email_login,
        fotoUrl: user.foto_url,
        mustChangePassword: user.precisa_trocar_senha,
        primeiroAcessoConcluido: user.primeiro_acesso_concluido,
        biometriaHabilitada: user.biometria_habilitada,
      },
    },
    presbiterio,
    celulas_lideradas: celulasLideradas,
    contexto_ativo: {
      modo: context.modo,
      presbiterio_id: context.presbiterio_id,
      igreja_id: context.igreja_id,
      papeis_ativos: context.active_roles,
      designacoes: context.active_designacoes,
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
  const isGlobal = contextos.some((c) => c.papel_codigo === 'ADMIN_GLOBAL');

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
      designacoes: [] as DesignacaoTipo[],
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

  const user = await findUsuarioById(usuarioId);
  const designacoes =
    !isGlobal && user
      ? (await getDesignacoesAtivasByPessoa(user.pessoa_id, igreja.id)).map((d) => d.tipo_designacao)
      : ([] as DesignacaoTipo[]);

  return {
    modo: 'LOCAL' as const,
    presbiterio_id: isGlobal ? igreja.presbiterio_id : null,
    igreja_id: igreja.id,
    papel_codigo: papelCodigo,
    designacoes,
    celula_id: matchedCtx?.celula_id ?? null,
    celula_nome: matchedCtx?.celula_nome ?? null,
    igreja,
  };
}

function generateTemporaryPassword(length = 14): string {
  const upper = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
  const lower = 'abcdefghijkmnopqrstuvwxyz';
  const digits = '23456789';
  const symbols = '!@#$%&*';
  const all = upper + lower + digits + symbols;

  const chars: string[] = [
    upper[crypto.randomInt(upper.length)]!,
    lower[crypto.randomInt(lower.length)]!,
    digits[crypto.randomInt(digits.length)]!,
    symbols[crypto.randomInt(symbols.length)]!,
  ];

  for (let i = chars.length; i < length; i++) {
    chars.push(all[crypto.randomInt(all.length)]!);
  }

  for (let i = chars.length - 1; i > 0; i--) {
    const j = crypto.randomInt(i + 1);
    const tmp = chars[i]!;
    chars[i] = chars[j]!;
    chars[j] = tmp;
  }

  return chars.join('');
}

const GENERIC_FORGOT_PASSWORD_MESSAGE =
  'Se o e-mail informado estiver cadastrado, você receberá as instruções com uma senha provisória em instantes.';

const GENERIC_FIRST_ACCESS_MESSAGE =
  "Se o seu e-mail estiver elegível para o primeiro acesso, você receberá as instruções com a senha inicial em instantes. Caso já tenha acessado antes, utilize 'Esqueci minha senha'.";

export async function firstAccess(
  input: FirstAccessInput,
  ipAddress: string | null
) {
  const user = await findUsuarioByEmail(input.email);

  if (user && user.ativo && !user.primeiro_acesso_concluido) {
    await withTransaction(async (client) => {
      const groupName = await resolvePrimaryGroupNameForPessoa(client, user.pessoa_id, null);
      const senhaInicial = generateFirstAccessPassword(groupName);
      const senhaHash = await bcrypt.hash(senhaInicial, 10);

      await updatePasswordForFirstAccess(client, user.usuario_id, senhaHash);

      await recordAuditLog(
        {
          usuario_id: user.usuario_id,
          entidade: 'usuarios',
          entidade_id: user.usuario_id,
          acao: 'FIRST_ACCESS_REQUESTED',
          dados_novos: {
            email_login: user.email_login,
            mustChangePassword: true,
          },
          ip_address: ipAddress,
        },
        client
      );

      await sendFirstAccessEmail({
        to: user.email_login,
        nomeCompleto: user.nome_completo,
        senhaInicial,
      });
    });
  }

  return {
    success: true,
    message: GENERIC_FIRST_ACCESS_MESSAGE,
  };
}

export async function forgotPassword(
  input: ForgotPasswordInput,
  ipAddress: string | null
) {
  const user = await findUsuarioByEmail(input.email);

  if (!user || !user.ativo) {
    if (env.NODE_ENV === 'development') {
      console.info(
        '[AuthService.forgotPassword] E-mail não encontrado ou usuário inativo; nenhum e-mail disparado:',
        { email: input.email }
      );
    }
  } else {
    const senhaProvisoria = generateTemporaryPassword(14);
    const senhaHash = await bcrypt.hash(senhaProvisoria, 10);

    await withTransaction(async (client) => {
      await updatePasswordWithResetFlag(client, user.usuario_id, senhaHash);

      await recordAuditLog(
        {
          usuario_id: user.usuario_id,
          entidade: 'usuarios',
          entidade_id: user.usuario_id,
          acao: 'PASSWORD_RESET_REQUESTED',
          dados_novos: {
            email_login: user.email_login,
            mustChangePassword: true,
          },
          ip_address: ipAddress,
        },
        client
      );

      const sendResult = await getEmailService().sendTemporaryPasswordEmail({
        to: user.email_login,
        nomeCompleto: user.nome_completo,
        senhaProvisoria,
      });

      if (env.NODE_ENV === 'development') {
        console.info('[AuthService.forgotPassword] E-mail de recuperação aceito pelo Resend:', {
          to: user.email_login,
          messageId: sendResult && typeof sendResult === 'object' ? sendResult.id ?? null : null,
        });
      }
    });
  }

  return {
    success: true,
    message: GENERIC_FORGOT_PASSWORD_MESSAGE,
  };
}

export async function changePassword(
  usuarioId: string,
  input: ChangePasswordInput,
  ipAddress: string | null
) {
  const user = await findUsuarioById(usuarioId);
  if (!user || !user.ativo) {
    throw new AppError(401, 'Usuário inativo ou não encontrado.', 'UNAUTHORIZED');
  }

  const valid = await bcrypt.compare(input.currentPassword, user.senha_hash);
  if (!valid) {
    throw new AppError(401, 'Senha atual inválida.', 'INVALID_CREDENTIALS');
  }

  const newHash = await bcrypt.hash(input.newPassword, 10);

  await withTransaction(async (client) => {
    await updatePasswordAndClearResetFlag(client, usuarioId, newHash);

    await recordAuditLog(
      {
        usuario_id: usuarioId,
        entidade: 'usuarios',
        entidade_id: usuarioId,
        acao: 'PASSWORD_CHANGED',
        dados_novos: { mustChangePassword: false },
        ip_address: ipAddress,
      },
      client
    );
  });

  return {
    success: true,
    message: 'Senha atualizada com sucesso. Seu acesso completo foi liberado.',
    data: {
      mustChangePassword: false,
      primeiro_acesso_concluido: true,
    },
  };
}
