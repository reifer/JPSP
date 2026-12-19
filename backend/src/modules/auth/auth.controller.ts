import { Request, Response } from 'express';
import jwt from 'jsonwebtoken';
import { env } from '../../config/env';
import { JwtPayload } from '../../shared/types/auth.types';
import * as authService from './auth.service';
import * as biometriaService from './biometria.service';
import {
  ChangePasswordInput,
  FirstAccessInput,
  ForgotPasswordInput,
  LoginInput,
  SwitchContextInput,
} from './auth.schemas';
import {
  BiometriaDesafioInput,
  BiometriaRegistrarInput,
  BiometriaVerificarInput,
} from './biometria.schemas';

const REFRESH_COOKIE_NAME = 'jpsp_refresh_token';
const SEVEN_DAYS_MS = 7 * 24 * 60 * 60 * 1000;

export async function loginController(req: Request, res: Response): Promise<void> {
  const input = req.body as LoginInput;
  const result = await authService.login(input, req.ip ?? null);

  res.cookie(REFRESH_COOKIE_NAME, result.refresh_token, {
    httpOnly: true,
    secure: env.NODE_ENV === 'production',
    sameSite: 'lax',
    maxAge: SEVEN_DAYS_MS,
    path: '/api/v1/auth',
  });

  res.status(200).json({
    success: true,
    access_token: result.access_token,
    usuario: result.usuario,
    presbiterio: result.presbiterio,
    celulas_lideradas: result.celulas_lideradas,
    contextos_disponiveis: result.contextos_disponiveis,
    data: {
      accessToken: result.access_token,
      user: {
        id: result.usuario.id,
        pessoaId: result.usuario.pessoa_id,
        nomeCompleto: result.usuario.nome_completo,
        emailLogin: result.usuario.email_login,
        fotoUrl: result.usuario.foto_url,
        mustChangePassword: result.usuario.mustChangePassword,
        primeiroAcessoConcluido: result.usuario.primeiro_acesso_concluido,
      },
      contextosDisponiveis: result.contextos_disponiveis,
    },
  });
}

export async function refreshController(req: Request, res: Response): Promise<void> {
  const refreshToken = req.cookies?.[REFRESH_COOKIE_NAME] as string | undefined;
  const result = await authService.refresh(refreshToken);
  res.status(200).json(result);
}

export async function logoutController(req: Request, res: Response): Promise<void> {
  await authService.logout(
    req.user?.id,
    req.presbiterioId,
    req.tenantIgrejaId,
    req.ip ?? null
  );
  res.clearCookie(REFRESH_COOKIE_NAME, { path: '/api/v1/auth' });
  res.status(200).json({ message: 'Sessão encerrada com sucesso.' });
}

export async function meController(req: Request, res: Response): Promise<void> {
  const result = await authService.getMe(req.user!.id, {
    modo: req.contextModo!,
    presbiterio_id: req.presbiterioId ?? null,
    igreja_id: req.tenantIgrejaId ?? null,
    active_roles: req.activeRoles ?? [],
    active_designacoes: req.activeDesignacoes ?? [],
    allowed_celula_ids: req.allowedCelulaIds ?? [],
  });
  res.status(200).json(result);
}

export async function switchContextController(req: Request, res: Response): Promise<void> {
  const input = req.body as SwitchContextInput;
  const result = await authService.switchContext(req.user!.id, input, req.ip ?? null);
  res.status(200).json(result);
}

export async function forgotPasswordController(req: Request, res: Response): Promise<void> {
  const input = req.body as ForgotPasswordInput;
  const result = await authService.forgotPassword(input, req.ip ?? null);
  res.status(200).json(result);
}

export async function firstAccessController(req: Request, res: Response): Promise<void> {
  const input = req.body as FirstAccessInput;
  const result = await authService.firstAccess(input, req.ip ?? null);
  res.status(200).json(result);
}

export async function changePasswordController(req: Request, res: Response): Promise<void> {
  const input = req.body as ChangePasswordInput;
  const result = await authService.changePassword(req.user!.id, input, req.ip ?? null);
  res.status(200).json(result);
}

export async function biometriaDesafioController(req: Request, res: Response): Promise<void> {
  const input = req.body as BiometriaDesafioInput;
  let usuarioAutenticadoId: string | null = null;
  const authHeader = req.headers.authorization;
  if (authHeader?.startsWith('Bearer ')) {
    try {
      const decoded = jwt.verify(authHeader.slice(7).trim(), env.JWT_ACCESS_SECRET) as JwtPayload;
      if (decoded.sub) usuarioAutenticadoId = decoded.sub;
    } catch {
      usuarioAutenticadoId = null;
    }
  }
  const result = await biometriaService.criarDesafioBiometria(
    input,
    usuarioAutenticadoId,
    req.ip ?? null
  );
  res.status(200).json(result);
}

export async function biometriaRegistrarController(req: Request, res: Response): Promise<void> {
  const input = req.body as BiometriaRegistrarInput;
  const result = await biometriaService.registrarCredencialBiometria(
    input,
    req.user!.id,
    req.ip ?? null
  );
  res.status(200).json(result);
}

export async function biometriaVerificarController(req: Request, res: Response): Promise<void> {
  const input = req.body as BiometriaVerificarInput;
  const result = await biometriaService.verificarDesafioBiometria(input, req.ip ?? null);

  res.cookie(REFRESH_COOKIE_NAME, result.refresh_token, {
    httpOnly: true,
    secure: env.NODE_ENV === 'production',
    sameSite: 'lax',
    maxAge: SEVEN_DAYS_MS,
    path: '/api/v1/auth',
  });

  res.status(200).json({
    success: true,
    access_token: result.access_token,
    usuario: result.usuario,
    presbiterio: result.presbiterio,
    celulas_lideradas: result.celulas_lideradas,
    contextos_disponiveis: result.contextos_disponiveis,
  });
}

export async function biometriaRevogarController(req: Request, res: Response): Promise<void> {
  const result = await biometriaService.revogarBiometria(req.user!.id, req.ip ?? null);
  res.status(200).json(result);
}
