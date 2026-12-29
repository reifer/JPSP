import { Router } from 'express';
import { authMiddleware } from '../../../shared/middlewares/auth.middleware';
import { roleGuard, roleOrDesignacaoGuard } from '../../../shared/middlewares/role-guard.middleware';
import { tenantGuard } from '../../../shared/middlewares/tenant-guard.middleware';
import { validateDto } from '../../../shared/middlewares/validate-dto.middleware';
import * as ctrl from '../controllers/financeiro.controller';
import {
  BatchStatusTransacaoSchema,
  ConsolidadoQuerySchema,
  CreateCategoriaFinanceiraSchema,
  CreateCentroCustoSchema,
  CreateContaSchema,
  CreateContatoCategoriaSchema,
  CreateContatoSchema,
  CreateOrcamentoSchema,
  CreateTransacaoSchema,
  CreateTransferenciaSchema,
  HistoricoQuerySchema,
  ImportarTransacoesSchema,
  ListCategoriasFinanceirasQuerySchema,
  ListContatosQuerySchema,
  ListOrcamentosQuerySchema,
  ListTransacoesQuerySchema,
  RelatorioQuerySchema,
  RelatorioTipoParamSchema,
  UpdateCategoriaFinanceiraSchema,
  UpdateCentroCustoSchema,
  UpdateContaSchema,
  UpdateContatoSchema,
  UpdateOrcamentoSchema,
  UpdateTransacaoSchema,
  UpsertOrcamentoLinhasSchema,
  UuidParamSchema,
  VisaoGeralQuerySchema,
} from '../schemas/financeiro.schemas';

export const financeiroRouter = Router();

const FINANCEIRO_GUARD = roleOrDesignacaoGuard({
  roles: ['ADMIN_LOCAL'],
  designacoes: ['FINANCEIRO'],
});

const MEUS_COMPROVANTES_GUARD = roleGuard(
  'ADMIN_GLOBAL',
  'ADMIN_LOCAL',
  'LIDER_CELULA',
  'MEMBRO'
);

financeiroRouter.use(authMiddleware, tenantGuard);

// Rota individual do titular autenticada antes do bloqueio geral da tesouraria (FINANCEIRO_GUARD)
financeiroRouter.get(
  '/transacoes/meus-comprovantes',
  MEUS_COMPROVANTES_GUARD,
  ctrl.meusComprovantes
);

// Demais rotas financeiras exigem estritamente ADMIN_LOCAL ou designação FINANCEIRO
financeiroRouter.use(FINANCEIRO_GUARD);

const READ_ROLES = FINANCEIRO_GUARD;
const WRITE_ROLES = FINANCEIRO_GUARD;

// Visão Geral & Consolidado
financeiroRouter.get(
  '/visao-geral',
  READ_ROLES,
  validateDto({ query: VisaoGeralQuerySchema }),
  ctrl.visaoGeral
);
financeiroRouter.get(
  '/consolidado-presbiterio',
  FINANCEIRO_GUARD,
  validateDto({ query: ConsolidadoQuerySchema }),
  ctrl.consolidadoPresbiterio
);

// Transações (rotas estáticas antes de /:id)
financeiroRouter.get(
  '/transacoes',
  READ_ROLES,
  validateDto({ query: ListTransacoesQuerySchema }),
  ctrl.listTransacoes
);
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
  validateDto({ params: UuidParamSchema, body: UpdateTransacaoSchema }),
  ctrl.updateTransacao
);
financeiroRouter.delete(
  '/transacoes/:id',
  WRITE_ROLES,
  validateDto({ params: UuidParamSchema }),
  ctrl.deleteTransacao
);

// Contas
financeiroRouter.get('/contas', READ_ROLES, ctrl.listContas);
financeiroRouter.post('/contas', WRITE_ROLES, validateDto({ body: CreateContaSchema }), ctrl.createConta);
financeiroRouter.patch(
  '/contas/:id',
  WRITE_ROLES,
  validateDto({ params: UuidParamSchema, body: UpdateContaSchema }),
  ctrl.updateConta
);
financeiroRouter.delete(
  '/contas/:id',
  WRITE_ROLES,
  validateDto({ params: UuidParamSchema }),
  ctrl.deleteConta
);

// Categorias
financeiroRouter.get(
  '/categorias',
  READ_ROLES,
  validateDto({ query: ListCategoriasFinanceirasQuerySchema }),
  ctrl.listCategorias
);
financeiroRouter.post(
  '/categorias',
  WRITE_ROLES,
  validateDto({ body: CreateCategoriaFinanceiraSchema }),
  ctrl.createCategoria
);
financeiroRouter.patch(
  '/categorias/:id',
  WRITE_ROLES,
  validateDto({ params: UuidParamSchema, body: UpdateCategoriaFinanceiraSchema }),
  ctrl.updateCategoria
);
financeiroRouter.delete(
  '/categorias/:id',
  WRITE_ROLES,
  validateDto({ params: UuidParamSchema }),
  ctrl.deleteCategoria
);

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
  validateDto({ params: UuidParamSchema, body: UpdateCentroCustoSchema }),
  ctrl.updateCentroCusto
);
financeiroRouter.delete(
  '/centros-custos/:id',
  WRITE_ROLES,
  validateDto({ params: UuidParamSchema }),
  ctrl.deleteCentroCusto
);

// Contatos
financeiroRouter.get('/contato-categorias', READ_ROLES, ctrl.listContatoCategorias);
financeiroRouter.post(
  '/contato-categorias',
  WRITE_ROLES,
  validateDto({ body: CreateContatoCategoriaSchema }),
  ctrl.createContatoCategoria
);
financeiroRouter.get(
  '/contatos',
  READ_ROLES,
  validateDto({ query: ListContatosQuerySchema }),
  ctrl.listContatos
);
financeiroRouter.post('/contatos', WRITE_ROLES, validateDto({ body: CreateContatoSchema }), ctrl.createContato);
financeiroRouter.patch(
  '/contatos/:id',
  WRITE_ROLES,
  validateDto({ params: UuidParamSchema, body: UpdateContatoSchema }),
  ctrl.updateContato
);
financeiroRouter.delete(
  '/contatos/:id',
  WRITE_ROLES,
  validateDto({ params: UuidParamSchema }),
  ctrl.deleteContato
);

// Orçamentos
financeiroRouter.get(
  '/orcamentos',
  READ_ROLES,
  validateDto({ query: ListOrcamentosQuerySchema }),
  ctrl.listOrcamentos
);
financeiroRouter.get(
  '/orcamentos/:id',
  READ_ROLES,
  validateDto({ params: UuidParamSchema }),
  ctrl.getOrcamentoDetalhado
);
financeiroRouter.post('/orcamentos', WRITE_ROLES, validateDto({ body: CreateOrcamentoSchema }), ctrl.createOrcamento);
financeiroRouter.patch(
  '/orcamentos/:id',
  WRITE_ROLES,
  validateDto({ params: UuidParamSchema, body: UpdateOrcamentoSchema }),
  ctrl.updateOrcamento
);
financeiroRouter.patch(
  '/orcamentos/:id/linhas',
  WRITE_ROLES,
  validateDto({ params: UuidParamSchema, body: UpsertOrcamentoLinhasSchema }),
  ctrl.upsertOrcamentoLinhas
);
financeiroRouter.delete(
  '/orcamentos/:id',
  WRITE_ROLES,
  validateDto({ params: UuidParamSchema }),
  ctrl.deleteOrcamento
);

// Relatórios & Histórico
financeiroRouter.get(
  '/relatorios/:tipo',
  READ_ROLES,
  validateDto({ params: RelatorioTipoParamSchema, query: RelatorioQuerySchema }),
  ctrl.gerarRelatorio
);
financeiroRouter.get(
  '/historico',
  READ_ROLES,
  validateDto({ query: HistoricoQuerySchema }),
  ctrl.listHistorico
);
