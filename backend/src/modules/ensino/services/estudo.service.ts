import { Request } from 'express';
import { pool } from '../../../config/database';
import { AppError } from '../../../shared/errors/AppError';
import { recordAuditLog } from '../../../shared/middlewares/audit-log.interceptor';
import { assertCanMutateScope } from '../../../shared/middlewares/role-guard.middleware';
import {
  INotificationService,
  notificationService as defaultNotificationService,
} from '../../notificacoes/services/notification.service';
import * as estudoRepo from '../repositories/estudo.repository';
import {
  CreateEstudoCategoriaInput,
  CreateEstudoInput,
  EnsinoListQuery,
  UpdateEstudoInput,
} from '../schemas/ensino.schemas';

export async function listCategorias(req: Request) {
  return estudoRepo.listCategorias(req.tenantIgrejaId ?? null);
}

export async function createCategoria(req: Request, input: CreateEstudoCategoriaInput) {
  assertCanMutateScope(input.escopo, req);
  return estudoRepo.createCategoria({
    presbiterioId: req.presbiterioId ?? null,
    igrejaId: req.tenantIgrejaId ?? null,
    input,
  });
}

export async function deleteCategoria(req: Request, id: string) {
  const cat = await estudoRepo.findCategoriaById(id);
  if (!cat) throw new AppError(404, 'Categoria não encontrada.', 'NOT_FOUND');
  assertCanMutateScope(cat.escopo, req);
  if (cat.escopo === 'LOCAL' && !req.activeRoles?.includes('ADMIN_GLOBAL') && cat.igreja_id !== req.tenantIgrejaId) {
    throw new AppError(403, 'Acesso negado a categoria de outra igreja.', 'FORBIDDEN_TENANT');
  }
  await estudoRepo.softDeleteCategoria(id);
  return { deleted: true };
}

export async function listEstudos(req: Request, query: EnsinoListQuery) {
  return estudoRepo.listEstudos(req.tenantIgrejaId ?? null, query);
}

export async function getEstudoById(req: Request, id: string) {
  const estudo = await estudoRepo.findEstudoById(id);
  if (!estudo) throw new AppError(404, 'Estudo não encontrado.', 'NOT_FOUND');

  const isGlobal =
    req.activeRoles?.includes('ADMIN_GLOBAL') ||
    req.activeRoles?.includes('DIRETORIA_PRESBITERIO');

  if (!isGlobal && estudo.escopo === 'LOCAL' && estudo.igreja_id !== req.tenantIgrejaId) {
    throw new AppError(403, 'Acesso negado a estudo de outra igreja.', 'FORBIDDEN_TENANT');
  }

  return estudo;
}

export async function createEstudo(
  req: Request,
  input: CreateEstudoInput,
  notifService: INotificationService = defaultNotificationService
) {
  assertCanMutateScope(input.escopo, req);

  let presbiterioId = req.presbiterioId ?? null;
  if (input.escopo === 'PRESBITERIO' && !presbiterioId) {
    const pRes = await pool.query<{ id: string }>(`SELECT id FROM presbiterios LIMIT 1`);
    presbiterioId = pRes.rows[0]?.id ?? null;
  }

  const created = await estudoRepo.createEstudo({
    presbiterioId,
    igrejaId: req.tenantIgrejaId ?? null,
    usuarioId: req.user!.id,
    input,
  });

  await recordAuditLog({
    usuario_id: req.user!.id,
    presbiterio_id: presbiterioId,
    igreja_id: input.escopo === 'LOCAL' ? (req.tenantIgrejaId ?? null) : null,
    entidade: 'ensino_estudos',
    entidade_id: created.id,
    acao: 'CREATE',
    dados_novos: created,
    ip_address: req.ip ?? null,
  });

  // Gatilho 1 de Notificação: notifica LIDER_CELULA da igreja (LOCAL) ou das 13 igrejas (PRESBITERIO)
  if (!presbiterioId && req.tenantIgrejaId) {
    const igRes = await pool.query<{ presbiterio_id: string }>(
      `SELECT presbiterio_id FROM igrejas_locais WHERE id = $1 LIMIT 1`,
      [req.tenantIgrejaId]
    );
    presbiterioId = igRes.rows[0]?.presbiterio_id ?? null;
  }

  if (presbiterioId) {
    void notifService
      .notificarNovoEstudo({
        estudoId: created.id,
        tituloEstudo: created.titulo,
        escopo: created.escopo,
        presbiterioId,
        igrejaId: created.igreja_id,
        atorUsuarioId: req.user!.id,
      })
      .catch((err) => console.error('[EstudoService] Erro push novo estudo:', err));
  }

  return created;
}

export async function updateEstudo(req: Request, id: string, input: UpdateEstudoInput) {
  const before = await getEstudoById(req, id);
  assertCanMutateScope(before.escopo, req);
  if (before.escopo === 'LOCAL' && !req.activeRoles?.includes('ADMIN_GLOBAL') && before.igreja_id !== req.tenantIgrejaId) {
    throw new AppError(403, 'Acesso negado a estudo de outra igreja.', 'FORBIDDEN_TENANT');
  }
  return estudoRepo.updateEstudo(id, input);
}

export async function deleteEstudo(req: Request, id: string) {
  const before = await getEstudoById(req, id);
  assertCanMutateScope(before.escopo, req);
  if (before.escopo === 'LOCAL' && !req.activeRoles?.includes('ADMIN_GLOBAL') && before.igreja_id !== req.tenantIgrejaId) {
    throw new AppError(403, 'Acesso negado a estudo de outra igreja.', 'FORBIDDEN_TENANT');
  }
  await estudoRepo.softDeleteEstudo(id);
  return { deleted: true };
}
