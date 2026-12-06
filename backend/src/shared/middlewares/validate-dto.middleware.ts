import { NextFunction, Request, Response } from 'express';
import { ZodSchema } from 'zod';
import { AppError } from '../errors/AppError';

interface ValidateSchemas {
  body?: ZodSchema;
  query?: ZodSchema;
  params?: ZodSchema;
}

export function validateDto(schemas: ValidateSchemas) {
  return (req: Request, _res: Response, next: NextFunction): void => {
    if (schemas.params) {
      const parsed = schemas.params.safeParse(req.params);
      if (!parsed.success) {
        next(new AppError(400, 'Parâmetros de rota inválidos', 'VALIDATION_ERROR', parsed.error.flatten().fieldErrors));
        return;
      }
      req.params = parsed.data;
    }

    if (schemas.query) {
      const parsed = schemas.query.safeParse(req.query);
      if (!parsed.success) {
        next(new AppError(400, 'Parâmetros de consulta inválidos', 'VALIDATION_ERROR', parsed.error.flatten().fieldErrors));
        return;
      }
      req.query = parsed.data;
    }

    if (schemas.body) {
      const parsed = schemas.body.safeParse(req.body);
      if (!parsed.success) {
        next(new AppError(400, 'Corpo da requisição inválido', 'VALIDATION_ERROR', parsed.error.flatten().fieldErrors));
        return;
      }
      req.body = parsed.data;
    }

    next();
  };
}
