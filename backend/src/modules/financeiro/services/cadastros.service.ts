import { Request } from 'express';
import { AppError } from '../../../shared/errors/AppError';
import { recordAuditLog } from '../../../shared/middlewares/audit-log.interceptor';
import { assertSameFinanceiroScope, resolveFinanceiroScope } from '../financeiro-scope';
import * as cadastrosRepo from '../repositories/cadastros.repository';
import {
  CreateCategoriaFinanceiraInput,
  CreateCentroCustoInput,
  CreateContaInput,
  CreateContatoCategoriaInput,
  CreateContatoInput,
  UpdateCategoriaFinanceiraInput,
  UpdateCentroCustoInput,
  UpdateContaInput,
  UpdateContatoInput,
} from '../schemas/financeiro.schemas';

export async function listContas(req: Request) {
  const scope = resolveFinanceiroScope(req);
  return cadastrosRepo.listContasComSaldo(scope);
}

export async function createConta(req: Request, input: CreateContaInput) {
  const scope = resolveFinanceiroScope(req);
  const conta = await cadastrosRepo.createConta(scope, input);
  await recordAuditLog({
    usuario_id: req.user?.id,
    presbiterio_id: scope.presbiterioId,
    igreja_id: scope.igrejaId,
    entidade: 'financeiro_contas',
    entidade_id: conta.id,
    acao: 'CREATE',
    dados_novos: conta,
    ip_address: req.ip ?? null,
  });
  return conta;
}

export async function updateConta(req: Request, id: string, input: UpdateContaInput) {
  const scope = resolveFinanceiroScope(req);
  const existing = await cadastrosRepo.findContaByIdRaw(id);
  if (!existing) throw new AppError(404, 'Conta não encontrada.', 'NOT_FOUND');
  assertSameFinanceiroScope(existing, scope);

  const updated = await cadastrosRepo.updateConta(id, input);
  await recordAuditLog({
    usuario_id: req.user?.id,
    presbiterio_id: scope.presbiterioId,
    igreja_id: scope.igrejaId,
    entidade: 'financeiro_contas',
    entidade_id: id,
    acao: 'UPDATE',
    dados_anteriores: existing,
    dados_novos: updated,
    ip_address: req.ip ?? null,
  });
  return updated;
}

export async function deleteConta(req: Request, id: string) {
  const scope = resolveFinanceiroScope(req);
  const existing = await cadastrosRepo.findContaByIdRaw(id);
  if (!existing) throw new AppError(404, 'Conta não encontrada.', 'NOT_FOUND');
  assertSameFinanceiroScope(existing, scope);

  await cadastrosRepo.softDeleteConta(id);
  await recordAuditLog({
    usuario_id: req.user?.id,
    presbiterio_id: scope.presbiterioId,
    igreja_id: scope.igrejaId,
    entidade: 'financeiro_contas',
    entidade_id: id,
    acao: 'DELETE',
    dados_anteriores: existing,
    ip_address: req.ip ?? null,
  });
}

// --- Categorias ---
export async function listCategorias(req: Request, tipo?: 'RECEITA' | 'DESPESA') {
  const scope = resolveFinanceiroScope(req);
  return cadastrosRepo.listCategorias(scope, tipo);
}

export async function createCategoria(req: Request, input: CreateCategoriaFinanceiraInput) {
  const scope = resolveFinanceiroScope(req);
  const created = await cadastrosRepo.createCategoria(scope, input);
  await recordAuditLog({
    usuario_id: req.user?.id,
    presbiterio_id: scope.presbiterioId,
    igreja_id: scope.igrejaId,
    entidade: 'financeiro_categorias',
    entidade_id: created.id,
    acao: 'CREATE',
    dados_novos: created,
    ip_address: req.ip ?? null,
  });
  return created;
}

export async function updateCategoria(req: Request, id: string, input: UpdateCategoriaFinanceiraInput) {
  const scope = resolveFinanceiroScope(req);
  const existing = await cadastrosRepo.findCategoriaByIdRaw(id);
  if (!existing) throw new AppError(404, 'Categoria não encontrada.', 'NOT_FOUND');
  assertSameFinanceiroScope(existing, scope);

  const updated = await cadastrosRepo.updateCategoria(id, input);
  await recordAuditLog({
    usuario_id: req.user?.id,
    presbiterio_id: scope.presbiterioId,
    igreja_id: scope.igrejaId,
    entidade: 'financeiro_categorias',
    entidade_id: id,
    acao: 'UPDATE',
    dados_anteriores: existing,
    dados_novos: updated,
    ip_address: req.ip ?? null,
  });
  return updated;
}

export async function deleteCategoria(req: Request, id: string) {
  const scope = resolveFinanceiroScope(req);
  const existing = await cadastrosRepo.findCategoriaByIdRaw(id);
  if (!existing) throw new AppError(404, 'Categoria não encontrada.', 'NOT_FOUND');
  assertSameFinanceiroScope(existing, scope);

  await cadastrosRepo.softDeleteCategoria(id);
  await recordAuditLog({
    usuario_id: req.user?.id,
    presbiterio_id: scope.presbiterioId,
    igreja_id: scope.igrejaId,
    entidade: 'financeiro_categorias',
    entidade_id: id,
    acao: 'DELETE',
    dados_anteriores: existing,
    ip_address: req.ip ?? null,
  });
}

// --- Centros de Custos ---
export async function listCentrosCustos(req: Request) {
  const scope = resolveFinanceiroScope(req);
  return cadastrosRepo.listCentrosCustos(scope);
}

export async function createCentroCusto(req: Request, input: CreateCentroCustoInput) {
  const scope = resolveFinanceiroScope(req);
  const created = await cadastrosRepo.createCentroCusto(scope, input);
  await recordAuditLog({
    usuario_id: req.user?.id,
    presbiterio_id: scope.presbiterioId,
    igreja_id: scope.igrejaId,
    entidade: 'financeiro_centros_custos',
    entidade_id: created.id,
    acao: 'CREATE',
    dados_novos: created,
    ip_address: req.ip ?? null,
  });
  return created;
}

export async function updateCentroCusto(req: Request, id: string, input: UpdateCentroCustoInput) {
  const scope = resolveFinanceiroScope(req);
  const existing = await cadastrosRepo.findCentroCustoByIdRaw(id);
  if (!existing) throw new AppError(404, 'Centro de custo não encontrado.', 'NOT_FOUND');
  assertSameFinanceiroScope(existing, scope);

  const updated = await cadastrosRepo.updateCentroCusto(id, input);
  await recordAuditLog({
    usuario_id: req.user?.id,
    presbiterio_id: scope.presbiterioId,
    igreja_id: scope.igrejaId,
    entidade: 'financeiro_centros_custos',
    entidade_id: id,
    acao: 'UPDATE',
    dados_anteriores: existing,
    dados_novos: updated,
    ip_address: req.ip ?? null,
  });
  return updated;
}

export async function deleteCentroCusto(req: Request, id: string) {
  const scope = resolveFinanceiroScope(req);
  const existing = await cadastrosRepo.findCentroCustoByIdRaw(id);
  if (!existing) throw new AppError(404, 'Centro de custo não encontrado.', 'NOT_FOUND');
  assertSameFinanceiroScope(existing, scope);

  await cadastrosRepo.softDeleteCentroCusto(id);
  await recordAuditLog({
    usuario_id: req.user?.id,
    presbiterio_id: scope.presbiterioId,
    igreja_id: scope.igrejaId,
    entidade: 'financeiro_centros_custos',
    entidade_id: id,
    acao: 'DELETE',
    dados_anteriores: existing,
    ip_address: req.ip ?? null,
  });
}

// --- Contatos ---
export async function listContatoCategorias(req: Request) {
  const scope = resolveFinanceiroScope(req);
  return cadastrosRepo.listContatoCategorias(scope);
}

export async function createContatoCategoria(req: Request, input: CreateContatoCategoriaInput) {
  const scope = resolveFinanceiroScope(req);
  return cadastrosRepo.createContatoCategoria(scope, input);
}

export async function listContatos(req: Request, categoriaId?: string) {
  const scope = resolveFinanceiroScope(req);
  return cadastrosRepo.listContatos(scope, categoriaId);
}

export async function createContato(req: Request, input: CreateContatoInput) {
  const scope = resolveFinanceiroScope(req);
  if (input.categoria_id) {
    const cat = await cadastrosRepo.findContatoCategoriaByIdRaw(input.categoria_id);
    if (!cat) throw new AppError(404, 'Categoria de contato não encontrada.', 'NOT_FOUND');
    assertSameFinanceiroScope(cat, scope);
  }
  const created = await cadastrosRepo.createContato(scope, input);
  await recordAuditLog({
    usuario_id: req.user?.id,
    presbiterio_id: scope.presbiterioId,
    igreja_id: scope.igrejaId,
    entidade: 'financeiro_contatos',
    entidade_id: created.id,
    acao: 'CREATE',
    dados_novos: created,
    ip_address: req.ip ?? null,
  });
  return created;
}

export async function updateContato(req: Request, id: string, input: UpdateContatoInput) {
  const scope = resolveFinanceiroScope(req);
  const existing = await cadastrosRepo.findContatoByIdRaw(id);
  if (!existing) throw new AppError(404, 'Contato não encontrado.', 'NOT_FOUND');
  assertSameFinanceiroScope(existing, scope);

  if (input.categoria_id) {
    const cat = await cadastrosRepo.findContatoCategoriaByIdRaw(input.categoria_id);
    if (!cat) throw new AppError(404, 'Categoria de contato não encontrada.', 'NOT_FOUND');
    assertSameFinanceiroScope(cat, scope);
  }

  const updated = await cadastrosRepo.updateContato(id, input);
  await recordAuditLog({
    usuario_id: req.user?.id,
    presbiterio_id: scope.presbiterioId,
    igreja_id: scope.igrejaId,
    entidade: 'financeiro_contatos',
    entidade_id: id,
    acao: 'UPDATE',
    dados_anteriores: existing,
    dados_novos: updated,
    ip_address: req.ip ?? null,
  });
  return updated;
}

export async function deleteContato(req: Request, id: string) {
  const scope = resolveFinanceiroScope(req);
  const existing = await cadastrosRepo.findContatoByIdRaw(id);
  if (!existing) throw new AppError(404, 'Contato não encontrado.', 'NOT_FOUND');
  assertSameFinanceiroScope(existing, scope);

  await cadastrosRepo.softDeleteContato(id);
  await recordAuditLog({
    usuario_id: req.user?.id,
    presbiterio_id: scope.presbiterioId,
    igreja_id: scope.igrejaId,
    entidade: 'financeiro_contatos',
    entidade_id: id,
    acao: 'DELETE',
    dados_anteriores: existing,
    ip_address: req.ip ?? null,
  });
}
