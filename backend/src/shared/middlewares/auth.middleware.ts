import { NextFunction, Request, Response } from 'express';
import jwt from 'jsonwebtoken';
import { pool } from '../../config/database';
import { env } from '../../config/env';
import { AppError } from '../errors/AppError';
import { JwtPayload } from '../types/auth.types';

export async function authMiddleware(
  req: Request,
  _res: Response,
  next: NextFunction
): Promise<void> {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    next(new AppError(401, 'Token de autenticação ausente.', 'UNAUTHORIZED'));
    return;
  }

  const token = authHeader.slice(7).trim();
  if (!token) {
    next(new AppError(401, 'Token de autenticação inválido.', 'UNAUTHORIZED'));
    return;
  }

  try {
    const decoded = jwt.verify(token, env.JWT_ACCESS_SECRET) as Partial<JwtPayload>;
    if (
      !decoded.sub ||
      !decoded.pessoa_id ||
      typeof decoded.versao_token !== 'number' ||
      !Number.isInteger(decoded.versao_token)
    ) {
      next(new AppError(401, 'Token de autenticação malformado.', 'UNAUTHORIZED'));
      return;
    }
    if (decoded.type !== undefined && decoded.type !== 'access') {
      next(new AppError(401, 'Tipo de token inválido.', 'UNAUTHORIZED'));
      return;
    }

    const userRes = await pool.query<{ ativo: boolean; versao_token: number }>(
      `SELECT ativo, versao_token FROM usuarios WHERE id = $1 LIMIT 1`,
      [decoded.sub]
    );
    const userRow = userRes.rows[0];
    if (!userRow || !userRow.ativo || userRow.versao_token !== decoded.versao_token) {
      next(new AppError(401, 'Sessão revogada ou usuário inativo.', 'TOKEN_REVOKED'));
      return;
    }

    req.user = {
      id: decoded.sub,
      pessoa_id: decoded.pessoa_id,
      is_global_admin: Boolean(decoded.is_global_admin),
    };
    next();
  } catch {
    next(new AppError(401, 'Token de autenticação inválido ou expirado.', 'UNAUTHORIZED'));
  }
}
