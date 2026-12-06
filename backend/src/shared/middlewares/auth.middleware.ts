import { NextFunction, Request, Response } from 'express';
import jwt from 'jsonwebtoken';
import { env } from '../../config/env';
import { AppError } from '../errors/AppError';
import { JwtPayload } from '../types/auth.types';

export function authMiddleware(req: Request, _res: Response, next: NextFunction): void {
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
    const decoded = jwt.verify(token, env.JWT_ACCESS_SECRET) as JwtPayload;
    if (!decoded.sub || !decoded.pessoa_id) {
      next(new AppError(401, 'Token de autenticação malformado.', 'UNAUTHORIZED'));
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
