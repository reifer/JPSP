import { NextFunction, Request, Response } from 'express';
import { PoolClient } from 'pg';
import { pool } from '../../config/database';

export interface AuditLogInput {
  usuario_id?: string | null;
  presbiterio_id?: string | null;
  igreja_id?: string | null;
  entidade: string;
  entidade_id: string;
  acao: string;
  dados_anteriores?: unknown;
  dados_novos?: unknown;
  ip_address?: string | null;
}

export async function recordAuditLog(
  input: AuditLogInput,
  client?: PoolClient
): Promise<void> {
  const executor = client ?? pool;
  await executor.query(
    `INSERT INTO audit_logs (
       usuario_id, presbiterio_id, igreja_id, entidade, entidade_id,
       acao, dados_anteriores, dados_novos, ip_address
     ) VALUES ($1, $2, $3, $4, $5, $6, $7::jsonb, $8::jsonb, $9)`,
    [
      input.usuario_id ?? null,
      input.presbiterio_id ?? null,
      input.igreja_id ?? null,
      input.entidade,
      input.entidade_id,
      input.acao,
      input.dados_anteriores !== undefined ? JSON.stringify(input.dados_anteriores) : null,
      input.dados_novos !== undefined ? JSON.stringify(input.dados_novos) : null,
      input.ip_address ?? null,
    ]
  );
}

export function auditLogInterceptor(entidade: string, acao: string) {
  return (req: Request, res: Response, next: NextFunction): void => {
    res.on('finish', () => {
      if (res.statusCode >= 200 && res.statusCode < 300 && req.user) {
        const entidadeId =
          (res.locals.auditEntidadeId as string | undefined) ??
          (typeof req.params.id === 'string' ? req.params.id : undefined) ??
          req.user.id;

        void recordAuditLog({
          usuario_id: req.user.id,
          presbiterio_id: req.presbiterioId ?? null,
          igreja_id: req.tenantIgrejaId ?? null,
          entidade,
          entidade_id: entidadeId,
          acao,
          dados_anteriores: res.locals.dadosAnteriores,
          dados_novos: res.locals.dadosNovos,
          ip_address: req.ip ?? null,
        }).catch((err) => {
          console.error('[AuditLogInterceptor] Falha ao gravar audit_logs:', err);
        });
      }
    });
    next();
  };
}
