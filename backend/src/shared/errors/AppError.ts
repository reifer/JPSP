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

  const httpErr = err as { type?: string; status?: number; statusCode?: number; message?: string };
  if (
    httpErr?.type === 'entity.too.large' ||
    httpErr?.status === 413 ||
    httpErr?.statusCode === 413
  ) {
    res.status(413).json({
      error: 'PAYLOAD_TOO_LARGE',
      message: 'O tamanho da requisição excede o limite permitido.',
    });
    return;
  }

  if (
    httpErr?.type === 'entity.parse.failed' ||
    (err instanceof SyntaxError && (httpErr?.status === 400 || httpErr?.statusCode === 400))
  ) {
    res.status(400).json({
      error: 'INVALID_JSON',
      message: 'JSON malformado no corpo da requisição.',
    });
    return;
  }

  if (
    err instanceof Error &&
    typeof err.message === 'string' &&
    err.message.includes('Origem não permitida pelo CORS')
  ) {
    res.status(403).json({
      error: 'CORS_FORBIDDEN',
      message: 'Origem não permitida pelo CORS.',
    });
    return;
  }

  const pgErr = err as { code?: string; detail?: string };
  if (pgErr?.code === '23505') {
    res.status(409).json({
      error: 'CONFLICT',
      message: 'Registro duplicado viola restrição de unicidade.',
    });
    return;
  }

  if (pgErr?.code === '23503') {
    res.status(409).json({
      error: 'CONFLICT',
      message: 'Operação não permitida pois o registro possui vínculos ativos.',
    });
    return;
  }

  if (pgErr?.code === '23514') {
    res.status(400).json({
      error: 'VALIDATION_ERROR',
      message: 'Os dados informados violam uma regra de integridade.',
    });
    return;
  }

  if (pgErr?.code === '22001') {
    res.status(400).json({
      error: 'VALIDATION_ERROR',
      message: 'Um ou mais campos excedem o tamanho máximo permitido.',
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
