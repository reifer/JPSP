import { NextFunction, Request, Response } from 'express';
import { ZodError } from 'zod';

export class AppError extends Error {
  public readonly statusCode: number;
  public readonly code: string;
  public readonly details?: unknown;

  constructor(
    statusCode: number,
    message: string,
    code = 'APP_ERROR',
    details?: unknown
  ) {
    super(message);
    this.statusCode = statusCode;
    this.code = code;
    this.details = details;
    Object.setPrototypeOf(this, AppError.prototype);
  }
}

export function errorHandler(
  err: unknown,
  _req: Request,
  res: Response,
  _next: NextFunction
): void {
  if (err instanceof AppError) {
    res.status(err.statusCode).json({
      error: err.code,
      message: err.message,
      ...(err.details !== undefined ? { details: err.details } : {}),
    });
    return;
  }

  if (err instanceof ZodError) {
    res.status(400).json({
      error: 'VALIDATION_ERROR',
      message: 'Payload inválido',
      details: err.flatten().fieldErrors,
    });
    return;
  }

  const pgErr = err as { code?: string; detail?: string };
  if (pgErr?.code === '23505') {
    res.status(409).json({
      error: 'CONFLICT',
      message: 'Registro duplicado viola restrição de unicidade.',
      details: pgErr.detail,
    });
    return;
  }

  if (pgErr?.code === '22P02') {
    res.status(400).json({
      error: 'INVALID_SYNTAX',
      message: 'Formato de identificador inválido.',
    });
    return;
  }

  console.error('[JPSP API Error]', err);
  res.status(500).json({
    error: 'INTERNAL_SERVER_ERROR',
    message: 'Erro interno do servidor.',
  });
}
