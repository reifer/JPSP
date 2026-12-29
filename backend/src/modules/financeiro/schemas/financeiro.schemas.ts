import { z } from 'zod';

const baseMoneySchema = z
  .number({ invalid_type_error: 'Valor deve ser numérico' })
  .finite('Valor deve ser finito')
  .nonnegative('Valor não pode ser negativo');

const moneySchema = baseMoneySchema.refine(
  (v) => Math.abs(Math.round(v * 100) - v * 100) < 1e-6,
  'Valor deve ter no máximo 2 casas decimais'
);

const positiveMoneySchema = baseMoneySchema
  .positive('O valor do lançamento deve ser maior que zero')
  .refine(
    (v) => Math.abs(Math.round(v * 100) - v * 100) < 1e-6,
    'Valor deve ter no máximo 2 casas decimais'
  );

const stringArrayPreprocess = (val: unknown): string[] | undefined => {
  if (val === undefined || val === null || val === '') return undefined;
  if (Array.isArray(val)) return val.map(String).filter(Boolean);
  if (typeof val === 'string') {
    return val
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
  }
  return undefined;
};

export const CreateContaSchema = z.object({
  nome: z.string().trim().min(2).max(120),
  descricao: z.string().trim().max(255).optional().nullable(),
  saldo_inicial: moneySchema.default(0),
});

export const UpdateContaSchema = CreateContaSchema.partial();

export const CreateCategoriaFinanceiraSchema = z.object({
  nome: z.string().trim().min(2).max(120),
  descricao: z.string().trim().max(500).optional().nullable(),
  tipo: z.enum(['RECEITA', 'DESPESA']),
});

export const UpdateCategoriaFinanceiraSchema = CreateCategoriaFinanceiraSchema.partial();

export const CreateCentroCustoSchema = z.object({
  nome: z.string().trim().min(2).max(120),
  descricao: z.string().trim().max(500).optional().nullable(),
});

export const UpdateCentroCustoSchema = CreateCentroCustoSchema.partial();

export const CreateContatoCategoriaSchema = z.object({
  nome: z.string().trim().min(2).max(100),
});

export const CreateContatoSchema = z.object({
  categoria_id: z.string().uuid().optional().nullable(),
  tipo_pessoa: z.enum(['PF', 'PJ']).default('PF'),
  nome: z.string().trim().min(2).max(180),
  email: z.string().trim().email().max(255).optional().nullable().or(z.literal('')),
  telefone_1: z.string().trim().max(30).optional().nullable(),
  telefone_2: z.string().trim().max(30).optional().nullable(),
  anotacoes: z.string().trim().max(2000).optional().nullable(),
});

export const UpdateContatoSchema = CreateContatoSchema.partial();

export const CreateTransacaoSchema = z
  .object({
    tipo: z.enum(['RECEITA', 'DESPESA']),
    status: z.enum(['PAGO', 'PENDENTE']).default('PAGO'),
    descricao: z.string().trim().min(2).max(255),
    valor: positiveMoneySchema,
    data_competencia: z.string().date(),
    data_vencimento: z.string().date(),
    data_pagamento: z.string().date().optional().nullable(),
    conta_id: z.string().uuid().optional().nullable(),
    categoria_id: z.string().uuid().optional().nullable(),
    centro_custo_id: z.string().uuid().optional().nullable(),
    contato_id: z.string().uuid().optional().nullable(),
    pessoa_id: z.string().uuid().optional().nullable(),
    celula_id: z.string().uuid().optional().nullable(),
    inscricao_evento_id: z.string().uuid().optional().nullable(),
  })
  .refine((data) => data.status !== 'PAGO' || Boolean(data.data_pagamento), {
    message: 'data_pagamento é obrigatória quando status = PAGO',
    path: ['data_pagamento'],
  });

export const UpdateTransacaoSchema = z
  .object({
    tipo: z.enum(['RECEITA', 'DESPESA']).optional(),
    status: z.enum(['PAGO', 'PENDENTE']).optional(),
    descricao: z.string().trim().min(2).max(255).optional(),
    valor: positiveMoneySchema.optional(),
    data_competencia: z.string().date().optional(),
    data_vencimento: z.string().date().optional(),
    data_pagamento: z.string().date().optional().nullable(),
    conta_id: z.string().uuid().optional().nullable(),
    categoria_id: z.string().uuid().optional().nullable(),
    centro_custo_id: z.string().uuid().optional().nullable(),
    contato_id: z.string().uuid().optional().nullable(),
    pessoa_id: z.string().uuid().optional().nullable(),
    celula_id: z.string().uuid().optional().nullable(),
  })
  .refine((data) => data.status !== 'PAGO' || Boolean(data.data_pagamento), {
    message: 'data_pagamento é obrigatória quando status = PAGO',
    path: ['data_pagamento'],
  });

export const BatchStatusTransacaoSchema = z
  .object({
    ids: z.array(z.string().uuid()).min(1).max(200),
    status: z.enum(['PAGO', 'PENDENTE']),
    data_pagamento: z.string().date().optional().nullable(),
  })
  .refine((data) => data.status !== 'PAGO' || Boolean(data.data_pagamento), {
    message: 'data_pagamento é obrigatória quando status = PAGO',
    path: ['data_pagamento'],
  });

export const CreateTransferenciaSchema = z
  .object({
    conta_origem_id: z.string().uuid(),
    conta_destino_id: z.string().uuid(),
    valor: positiveMoneySchema,
    data_transferencia: z.string().date(),
    descricao: z.string().trim().min(2).max(255).default('Transferência entre contas'),
  })
  .refine((data) => data.conta_origem_id !== data.conta_destino_id, {
    message: 'Conta de origem e destino devem ser diferentes',
    path: ['conta_destino_id'],
  });

export const ImportarTransacoesSchema = z.object({
  formato: z.enum(['CSV', 'OFX']),
  conteudo: z.string().min(5, 'Conteúdo do arquivo é obrigatório'),
  conta_id: z.string().uuid().optional().nullable(),
  confirmar: z.boolean().default(false),
});

export const ListTransacoesQuerySchema = z.object({
  data_inicio: z.string().date().optional(),
  data_fim: z.string().date().optional(),
  tipos: z.preprocess(
    stringArrayPreprocess,
    z.array(z.enum(['RECEITA', 'DESPESA', 'TRANSF_ENVIADA', 'TRANSF_RECEBIDA'])).optional()
  ),
  status: z.preprocess(stringArrayPreprocess, z.array(z.enum(['PAGO', 'PENDENTE'])).optional()),
  conta_ids: z.preprocess(
    stringArrayPreprocess,
    z.array(z.string().uuid().or(z.literal('SEM_CONTA'))).optional()
  ),
  centro_custo_ids: z.preprocess(
    stringArrayPreprocess,
    z.array(z.string().uuid().or(z.literal('SEM_CENTRO_CUSTO'))).optional()
  ),
  categoria_ids: z.preprocess(
    stringArrayPreprocess,
    z.array(z.string().uuid().or(z.literal('SEM_CATEGORIA'))).optional()
  ),
  q: z.string().trim().max(120).optional(),
  sort_by: z.enum(['data_vencimento', 'descricao', 'valor']).default('data_vencimento'),
  sort_dir: z.enum(['asc', 'desc']).default('desc'),
  page: z.coerce.number().int().min(1).default(1),
  per_page: z.coerce
    .number()
    .int()
    .refine((n) => [10, 20, 50, 100, 200].includes(n))
    .default(100),
});

export const CreateOrcamentoSchema = z.object({
  ano_fiscal: z.number().int().min(2017).max(2100),
  nome: z.string().trim().min(3).max(150),
  metodo_contabil: z.enum(['CAIXA', 'COMPETENCIA']).default('CAIXA'),
  versao_rotulo: z.string().trim().min(2).max(50).default('Versão inicial'),
  observacoes: z.string().trim().max(2000).optional().nullable(),
});

export const UpdateOrcamentoSchema = z.object({
  nome: z.string().trim().min(3).max(150).optional(),
  metodo_contabil: z.enum(['CAIXA', 'COMPETENCIA']).optional(),
  versao_rotulo: z.string().trim().min(2).max(50).optional(),
  status: z.enum(['RASCUNHO', 'APROVADO', 'ENCERRADO', 'CANCELADO']).optional(),
  observacoes: z.string().trim().max(2000).optional().nullable(),
});

export const UpsertOrcamentoLinhasSchema = z.object({
  linhas: z
    .array(
      z.object({
        categoria_id: z.string().uuid().nullable().optional(),
        centro_custo_id: z.string().uuid().nullable().optional(),
        mes: z.number().int().min(1).max(12),
        valor_planejado: moneySchema,
      })
    )
    .min(1)
    .max(500),
});

export const RelatorioQuerySchema = z.object({
  data_inicio: z.string().date().optional(),
  data_fim: z.string().date().optional(),
  formato: z.enum(['json', 'csv', 'xlsx', 'pdf']).default('json'),
});

export const RELATORIOS_FINANCEIROS_CATALOGO = [
  'fluxo-caixa-mensal',
  'fluxo-caixa-diario',
  'saldos-por-conta',
  'transferencias',
  'inadimplencia-atrasos',
  'receitas-por-categoria',
  'receitas-por-centro-custo',
  'receitas-por-conta',
  'receitas-por-pessoa',
  'receitas-pendentes',
  'despesas-por-categoria',
  'despesas-por-centro-custo',
  'despesas-por-conta',
  'despesas-por-contato',
  'despesas-pendentes',
] as const;

export const UuidParamSchema = z.object({
  id: z.string().uuid(),
});

export const RelatorioTipoParamSchema = z.object({
  tipo: z.enum(RELATORIOS_FINANCEIROS_CATALOGO),
});

export const VisaoGeralQuerySchema = z.object({
  janela: z.enum(['mes_atual', 'hoje', '7d', '1m', '3m', 'todo']).default('mes_atual'),
});

export const ConsolidadoQuerySchema = z.object({
  ano_fiscal: z.coerce.number().int().min(2017).max(2100).optional(),
});

export const ListCategoriasFinanceirasQuerySchema = z.object({
  tipo: z.enum(['RECEITA', 'DESPESA']).optional(),
});

export const ListContatosQuerySchema = z.object({
  categoria_id: z.string().uuid().optional(),
});

export const ListOrcamentosQuerySchema = z.object({
  ano_fiscal: z.coerce.number().int().min(2017).max(2100).optional(),
  status: z.enum(['RASCUNHO', 'APROVADO', 'ENCERRADO', 'CANCELADO']).optional(),
});

export const HistoricoQuerySchema = z.object({
  data_inicio: z.string().date().optional(),
  data_fim: z.string().date().optional(),
  entidade: z.string().trim().max(80).optional(),
  acao: z.string().trim().max(40).optional(),
  page: z.coerce.number().int().min(1).default(1),
  per_page: z.coerce.number().int().min(1).max(100).default(50),
});

export type CreateContaInput = z.infer<typeof CreateContaSchema>;
export type UpdateContaInput = z.infer<typeof UpdateContaSchema>;
export type CreateCategoriaFinanceiraInput = z.infer<typeof CreateCategoriaFinanceiraSchema>;
export type UpdateCategoriaFinanceiraInput = z.infer<typeof UpdateCategoriaFinanceiraSchema>;
export type CreateCentroCustoInput = z.infer<typeof CreateCentroCustoSchema>;
export type UpdateCentroCustoInput = z.infer<typeof UpdateCentroCustoSchema>;
export type CreateContatoCategoriaInput = z.infer<typeof CreateContatoCategoriaSchema>;
export type CreateContatoInput = z.infer<typeof CreateContatoSchema>;
export type UpdateContatoInput = z.infer<typeof UpdateContatoSchema>;
export type CreateTransacaoInput = z.infer<typeof CreateTransacaoSchema>;
export type UpdateTransacaoInput = z.infer<typeof UpdateTransacaoSchema>;
export type BatchStatusTransacaoInput = z.infer<typeof BatchStatusTransacaoSchema>;
export type CreateTransferenciaInput = z.infer<typeof CreateTransferenciaSchema>;
export type ImportarTransacoesInput = z.infer<typeof ImportarTransacoesSchema>;
export type ListTransacoesQuery = z.infer<typeof ListTransacoesQuerySchema>;
export type CreateOrcamentoInput = z.infer<typeof CreateOrcamentoSchema>;
export type UpdateOrcamentoInput = z.infer<typeof UpdateOrcamentoSchema>;
export type UpsertOrcamentoLinhasInput = z.infer<typeof UpsertOrcamentoLinhasSchema>;
export type RelatorioQuery = z.infer<typeof RelatorioQuerySchema>;
export type HistoricoQuery = z.infer<typeof HistoricoQuerySchema>;
