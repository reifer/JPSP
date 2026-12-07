import { Router } from 'express';
import { authMiddleware } from '../../../shared/middlewares/auth.middleware';
import { roleGuard } from '../../../shared/middlewares/role-guard.middleware';
import { tenantGuard } from '../../../shared/middlewares/tenant-guard.middleware';
import { validateDto } from '../../../shared/middlewares/validate-dto.middleware';
import * as ctrl from '../controllers/financeiro.controller';
import {
  BatchStatusTransacaoSchema,
  CreateCategoriaFinanceiraSchema,
  CreateCentroCustoSchema,
  CreateContaSchema,
  CreateContatoCategoriaSchema,
  CreateContatoSchema,
  CreateOrcamentoSchema,
  CreateTransacaoSchema,
  CreateTransferenciaSchema,
  ImportarTransacoesSchema,
  UpdateCategoriaFinanceiraSchema,
  UpdateCentroCustoSchema,
  UpdateContaSchema,
  UpdateContatoSchema,
  UpdateOrcamentoSchema,
  UpdateTransacaoSchema,
  UpsertOrcamentoLinhasSchema,
} from '../schemas/financeiro.schemas';

export const financeiroRouter = Router();

financeiroRouter.use(authMiddleware, tenantGuard);

const READ_ROLES = roleGuard(
  'ADMIN_GLOBAL',
  'DIRETORIA_PRESBITERIO',
  'ADMIN_LOCAL',
  'TESOUREIRO_LOCAL'
);
const WRITE_ROLES = roleGuard('ADMIN_GLOBAL', 'ADMIN_LOCAL', 'TESOUREIRO_LOCAL');

// Visão Geral & Consolidado
financeiroRouter.get('/visao-geral', READ_ROLES, ctrl.visaoGeral);
financeiroRouter.get(
  '/consolidado-presbiterio',
  roleGuard('ADMIN_GLOBAL', 'DIRETORIA_PRESBITERIO'),
  ctrl.consolidadoPresbiterio
);

// Transações (rotas estáticas antes de /:id)
financeiroRouter.get(
  '/transacoes/meus-comprovantes',
  roleGuard('MEMBRO', 'ADMIN_LOCAL', 'TESOUREIRO_LOCAL', 'ADMIN_GLOBAL', 'DIRETORIA_PRESBITERIO'),
  ctrl.meusComprovantes
);
financeiroRouter.get('/transacoes', READ_ROLES, ctrl.listTransacoes);
financeiroRouter.post('/transacoes', WRITE_ROLES, validateDto({ body: CreateTransacaoSchema }), ctrl.createTransacao);
financeiroRouter.post(
  '/transacoes/transferencia',
  WRITE_ROLES,
  validateDto({ body: CreateTransferenciaSchema }),
  ctrl.createTransferencia
);
financeiroRouter.post(
  '/transacoes/importar',
  WRITE_ROLES,
  validateDto({ body: ImportarTransacoesSchema }),
  ctrl.importarTransacoes
);
financeiroRouter.patch(
  '/transacoes/lote/status',
  WRITE_ROLES,
  validateDto({ body: BatchStatusTransacaoSchema }),
  ctrl.batchUpdateStatus
);
financeiroRouter.patch(
  '/transacoes/:id',
  WRITE_ROLES,
  validateDto({ body: UpdateTransacaoSchema }),
  ctrl.updateTransacao
);
financeiroRouter.delete('/transacoes/:id', WRITE_ROLES, ctrl.deleteTransacao);

// Contas
financeiroRouter.get('/contas', READ_ROLES, ctrl.listContas);
financeiroRouter.post('/contas', WRITE_ROLES, validateDto({ body: CreateContaSchema }), ctrl.createConta);
financeiroRouter.patch('/contas/:id', WRITE_ROLES, validateDto({ body: UpdateContaSchema }), ctrl.updateConta);
financeiroRouter.delete('/contas/:id', WRITE_ROLES, ctrl.deleteConta);

// Categorias
financeiroRouter.get('/categorias', READ_ROLES, ctrl.listCategorias);
financeiroRouter.post(
  '/categorias',
  WRITE_ROLES,
  validateDto({ body: CreateCategoriaFinanceiraSchema }),
  ctrl.createCategoria
);
financeiroRouter.patch(
  '/categorias/:id',
  WRITE_ROLES,
  validateDto({ body: UpdateCategoriaFinanceiraSchema }),
  ctrl.updateCategoria
);
financeiroRouter.delete('/categorias/:id', WRITE_ROLES, ctrl.deleteCategoria);

// Centros de Custos
financeiroRouter.get('/centros-custos', READ_ROLES, ctrl.listCentrosCustos);
financeiroRouter.post(
  '/centros-custos',
  WRITE_ROLES,
  validateDto({ body: CreateCentroCustoSchema }),
  ctrl.createCentroCusto
);
financeiroRouter.patch(
  '/centros-custos/:id',
  WRITE_ROLES,
  validateDto({ body: UpdateCentroCustoSchema }),
  ctrl.updateCentroCusto
);
financeiroRouter.delete('/centros-custos/:id', WRITE_ROLES, ctrl.deleteCentroCusto);

// Contatos
financeiroRouter.get('/contato-categorias', READ_ROLES, ctrl.listContatoCategorias);
financeiroRouter.post(
  '/contato-categorias',
  WRITE_ROLES,
  validateDto({ body: CreateContatoCategoriaSchema }),
  ctrl.createContatoCategoria
);
financeiroRouter.get('/contatos', READ_ROLES, ctrl.listContatos);
financeiroRouter.post('/contatos', WRITE_ROLES, validateDto({ body: CreateContatoSchema }), ctrl.createContato);
financeiroRouter.patch('/contatos/:id', WRITE_ROLES, validateDto({ body: UpdateContatoSchema }), ctrl.updateContato);
financeiroRouter.delete('/contatos/:id', WRITE_ROLES, ctrl.deleteContato);

// Orçamentos
financeiroRouter.get('/orcamentos', READ_ROLES, ctrl.listOrcamentos);
financeiroRouter.get('/orcamentos/:id', READ_ROLES, ctrl.getOrcamentoDetalhado);
financeiroRouter.post('/orcamentos', WRITE_ROLES, validateDto({ body: CreateOrcamentoSchema }), ctrl.createOrcamento);
financeiroRouter.patch(
  '/orcamentos/:id',
  WRITE_ROLES,
  validateDto({ body: UpdateOrcamentoSchema }),
  ctrl.updateOrcamento
);
financeiroRouter.patch(
  '/orcamentos/:id/linhas',
  WRITE_ROLES,
  validateDto({ body: UpsertOrcamentoLinhasSchema }),
  ctrl.upsertOrcamentoLinhas
);
financeiroRouter.delete('/orcamentos/:id', WRITE_ROLES, ctrl.deleteOrcamento);

// Relatórios & Histórico
financeiroRouter.get('/relatorios/:tipo', READ_ROLES, ctrl.gerarRelatorio);
financeiroRouter.get('/historico', READ_ROLES, ctrl.listHistorico);
