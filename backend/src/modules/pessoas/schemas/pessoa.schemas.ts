import { z } from 'zod';
import { getDatePartsInSaoPaulo } from '../../../shared/utils/timezone';

export const ESCOLARIDADE_VALUES = [
  'NENHUM',
  'MATERNAL',
  'EDUCACAO_INFANTIL',
  'ENSINO_FUNDAMENTAL',
  'ENSINO_MEDIO',
  'TECNOLOGO',
  'BACHAREL',
  'LICENCIATURA',
  'MESTRADO',
  'DOUTORADO',
  'OUTRO',
] as const;

export const TIPO_CAMPO_ADICIONAL_VALUES = [
  'FILE',
  'DATE',
  'MULTI_SELECT',
  'SINGLE_CHOICE',
  'SHORT_TEXT',
  'LONG_TEXT',
] as const;

export const RELATORIO_TIPOS = [
  'cargos',
  'campos_adicionais',
  'faixa_etaria',
  'aniversarios',
  'sexo',
  'estado_civil',
  'batismo',
  'data_conversao',
  'bairro',
  'permissoes',
] as const;

export const cpfSchema = z
  .string()
  .transform((val) => val.replace(/\D/g, ''))
  .refine((val) => val.length === 11 && !/^(\d)\1{10}$/.test(val), {
    message: 'CPF inválido',
  });

export const phoneE164Schema = z
  .string()
  .transform((val) => {
    const digits = val.replace(/\D/g, '');
    return digits.startsWith('55') ? `+${digits}` : `+55${digits}`;
  })
  .refine((val) => /^\+\d{12,15}$/.test(val), {
    message: 'Telefone deve conter DDD e número válido',
  });

const stringOrArray = z
  .union([z.string(), z.array(z.string())])
  .transform((v) => (Array.isArray(v) ? v : v.split(',').filter(Boolean)))
  .optional();

export const listPessoasQuerySchema = z.object({
  status: z
    .enum(['ATIVO', 'INATIVO', 'VISITANTE', 'TRANSFERIDO', 'PENDENTE_REVISAO'])
    .default('ATIVO'),
  q: z.string().trim().max(120).optional(),
  igrejaId: z.string().uuid().optional(),
  igrejaIdFilter: z.string().uuid().optional(),
  categoria: z.string().trim().max(100).optional(),
  categoriaIds: stringOrArray,
  cargoIds: stringOrArray,
  genero: stringOrArray,
  estadoCivil: stringOrArray,
  escolaridade: stringOrArray,
  batizado: z
    .enum(['true', 'false'])
    .transform((v) => v === 'true')
    .optional(),
  faixaEtaria: stringOrArray,
  sortBy: z.string().default('nome_completo'),
  sortDir: z.enum(['asc', 'desc']).default('asc'),
  page: z.coerce.number().int().min(1).default(1),
  perPage: z.coerce
    .number()
    .int()
    .refine((n) => [10, 25, 50, 100, 250, 500, 1000].includes(n))
    .default(100),
  colunas: stringOrArray,
});

const normalizePessoaBody = (val: unknown) => {
  if (!val || typeof val !== 'object') return val;
  const obj = val as Record<string, unknown>;
  const composedNomeCompleto =
    obj.nome_completo ??
    obj.nomeCompleto ??
    (obj.nome || obj.sobrenome
      ? [obj.nome, obj.sobrenome].filter((v) => typeof v === 'string' && v.trim()).join(' ').trim()
      : undefined);
  const rawCpf = obj.cpf ?? obj.documento_1 ?? obj.documento1;
  const normalizedCpf = typeof rawCpf === 'string' && rawCpf.trim() === '' ? null : rawCpf;
  const rawDoc2 = obj.documento_2 ?? obj.documento2;
  const normalizedDoc2 = typeof rawDoc2 === 'string' && rawDoc2.trim() === '' ? null : rawDoc2;

  return {
    ...obj,
    igreja_id: obj.igreja_id ?? obj.igrejaId,
    nome_completo: composedNomeCompleto,
    cpf: normalizedCpf,
    documento_2: normalizedDoc2,
    estado_civil: obj.estado_civil ?? obj.estadoCivil,
    nome_conjuge: obj.nome_conjuge ?? obj.nomeConjuge,
    conjuge_convertido: obj.conjuge_convertido ?? obj.conjugeConvertido,
    conjuge_pessoa_id: obj.conjuge_pessoa_id ?? obj.conjugePessoaId,
    data_conversao: obj.data_conversao ?? obj.dataConversao,
    data_batismo: obj.data_batismo ?? obj.dataBatismo,
    local_batismo: obj.local_batismo ?? obj.localBatismo,
    lgpd_consent: obj.lgpd_consent ?? obj.lgpdConsent,
    criar_usuario: obj.criar_usuario ?? obj.criarAcesso,
    senha_inicial: obj.senha_inicial ?? obj.senhaInicial,
    celula_id: obj.celula_id ?? obj.celulaId,
    sem_celula: obj.sem_celula ?? obj.semCelula,
    celulas_lideradas_ids:
      obj.celulas_lideradas_ids ?? obj.celulasLideradasIds ?? obj.liderar_celula_ids,
    senha_atual: obj.senha_atual ?? obj.senhaAtual,
  };
};

const imageUrlSchema = z
  .string()
  .trim()
  .refine(
    (val) => val.startsWith('/uploads/') || /^https?:\/\/.+/i.test(val),
    { message: 'URL de imagem inválida. Use /uploads/... ou http(s)://...' }
  );

const createPessoaBaseSchema = z.object({
    igreja_id: z.string().uuid().optional(),
    categoriaPessoa: z.enum(['PASTOR', 'LIDER', 'MEMBRO', 'TESOUREIRO']),
    perfilAcesso: z
      .enum(['ADMIN_GLOBAL', 'ADMIN_LOCAL', 'LIDER_CELULA', 'MEMBRO'])
      .optional(),
    sem_celula: z.boolean().optional(),
    celulas_lideradas_ids: z.array(z.string().uuid()).optional(),
    foto_url: imageUrlSchema.nullable().optional(),
    nome_completo: z.string().trim().min(3).max(180),
    nome_social: z.string().trim().max(100).nullable().optional(),
    cpf: cpfSchema.nullable().optional(),
    documento_2: z.string().trim().max(50).nullable().optional(),
    email: z.string().trim().email('E-mail inválido').max(255).nullable().optional(),
    telefone: phoneE164Schema.nullable().optional(),
    telefone_2: phoneE164Schema.nullable().optional(),
    data_nascimento: z.coerce
      .date()
      .max(new Date(), 'Data de nascimento não pode ser futura')
      .nullable()
      .optional(),
    genero: z.enum(['MASCULINO', 'FEMININO', 'NAO_INFORMADO']).default('NAO_INFORMADO'),
    escolaridade: z.enum(ESCOLARIDADE_VALUES).default('NENHUM'),
    estado_civil: z.enum(['SOLTEIRO', 'CASADO', 'VIUVO', 'DIVORCIADO', 'OUTRO']).default('SOLTEIRO'),
    nome_conjuge: z.string().trim().max(180).nullable().optional(),
    conjuge_convertido: z.boolean().nullable().optional(),
    conjuge_pessoa_id: z.string().uuid().nullable().optional(),
    data_conversao: z.coerce.date().nullable().optional(),
    batizado: z.boolean().nullable().optional(),
    data_batismo: z.coerce.date().nullable().optional(),
    local_batismo: z.string().trim().max(180).nullable().optional(),
    endereco_logradouro: z.string().max(255).nullable().optional(),
    endereco_numero: z.string().max(20).nullable().optional(),
    endereco_bairro: z.string().max(100).nullable().optional(),
    endereco_cep: z.string().max(20).nullable().optional(),
    endereco_cidade: z.string().max(100).default('São Paulo'),
    endereco_estado: z.string().max(80).default('São Paulo'),
    endereco_pais: z.string().max(80).default('Brazil'),
    anotacoes_publicas: z.string().nullable().optional(),
    anotacoes_privadas: z.string().nullable().optional(),
    lgpd_consent: z.literal(true, { errorMap: () => ({ message: 'Aceite LGPD obrigatório' }) }),
    status: z.enum(['ATIVO', 'INATIVO', 'VISITANTE']).default('ATIVO'),
    celula_id: z.string().uuid().nullable().optional(),
    categoria_ids: z.array(z.string().uuid()).default([]),
    cargo_ids: z.array(z.string().uuid()).default([]),
    campos_adicionais: z
      .array(
        z.object({
          campo_id: z.string().uuid(),
          valor_texto: z.string().nullable().optional(),
          valor_data: z.coerce.date().nullable().optional(),
          valor_json: z.unknown().nullable().optional(),
          arquivo_url: z.string().url().nullable().optional(),
        })
      )
      .default([]),
    criar_usuario: z.boolean().default(false),
    senha_inicial: z.string().min(8).optional(),
  });

export const createPessoaSchema = z
  .preprocess(normalizePessoaBody, createPessoaBaseSchema)
  .superRefine((data, ctx) => {
    if (data.data_nascimento && data.estado_civil === 'CASADO') {
      const age = getDatePartsInSaoPaulo().year - data.data_nascimento.getFullYear();
      if (age < 14) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['estado_civil'],
          message: 'Estado civil CASADO inconsistente com data de nascimento informada',
        });
      }
    }
    if (data.criar_usuario && !data.email) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['email'],
        message: 'E-mail é obrigatório para criar acesso de usuário',
      });
    }
    if (data.celula_id && data.sem_celula === true) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['sem_celula'],
        message: 'Não é permitido informar celulaId e semCelula=true simultaneamente.',
      });
    }
    if (
      data.batizado === true &&
      data.data_conversao &&
      data.data_batismo &&
      data.data_batismo < data.data_conversao
    ) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['data_batismo'],
        message: 'Data do batismo não pode ser anterior à data de conversão',
      });
    }
  });

export const updatePessoaSchema = z
  .preprocess(
    normalizePessoaBody,
    createPessoaBaseSchema.partial().extend({
      senha_atual: z.string().min(1).optional(),
    })
  )
  .superRefine((data, ctx) => {
    if (
      data.batizado === true &&
      data.data_conversao &&
      data.data_batismo &&
      data.data_batismo < data.data_conversao
    ) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['data_batismo'],
        message: 'Data do batismo não pode ser anterior à data de conversão',
      });
    }
  });

export const arquivarPessoaSchema = z.object({
  arquivar: z.boolean().default(true),
});

export const updateStatusPessoaSchema = z.object({
  status: z.enum(['ATIVO', 'INATIVO']),
});

export const transferirCelulaSchema = z.preprocess(
  (val) => {
    if (!val || typeof val !== 'object') return val;
    const obj = val as Record<string, unknown>;
    return {
      ...obj,
      celula_destino_id: obj.celula_destino_id ?? obj.celulaDestinoId,
    };
  },
  z.object({
    celula_destino_id: z.string().uuid(),
    funcao: z.enum(['LIDER', 'CO_LIDER', 'ANFITRIAO', 'MEMBRO', 'VISITANTE']).default('MEMBRO'),
    motivo: z.string().trim().max(500).optional(),
  })
);

export const transferirPessoaSchema = z.object({
  igreja_destino_id: z.string().uuid(),
  motivo: z.string().trim().min(5).max(500),
});

export const autocadastroPublicoSchema = z.object({
  nome_completo: z.string().trim().min(3).max(180),
  nome_social: z.string().trim().max(100).nullable().optional(),
  cpf: cpfSchema.nullable().optional(),
  email: z.string().trim().email('E-mail inválido').max(255).nullable().optional(),
  telefone: phoneE164Schema.nullable().optional(),
  data_nascimento: z.coerce.date().max(new Date()).nullable().optional(),
  genero: z.enum(['MASCULINO', 'FEMININO', 'NAO_INFORMADO']).default('NAO_INFORMADO'),
  escolaridade: z.enum(ESCOLARIDADE_VALUES).default('NENHUM'),
  estado_civil: z.enum(['SOLTEIRO', 'CASADO', 'VIUVO', 'DIVORCIADO', 'OUTRO']).default('SOLTEIRO'),
  endereco_cep: z.string().max(20).nullable().optional(),
  endereco_logradouro: z.string().max(255).nullable().optional(),
  endereco_numero: z.string().max(20).nullable().optional(),
  endereco_bairro: z.string().max(100).nullable().optional(),
  endereco_cidade: z.string().max(100).default('São Paulo'),
  endereco_estado: z.string().max(80).default('São Paulo'),
  lgpd_consent: z.literal(true, { errorMap: () => ({ message: 'Aceite LGPD obrigatório' }) }),
});

export const aprovarPendenteSchema = z
  .object({
    acao: z.enum(['APROVAR_NOVO', 'MESCLAR']),
    targetPessoaId: z.string().uuid().optional(),
    status_final: z.enum(['ATIVO', 'VISITANTE']).default('ATIVO'),
  })
  .refine((d) => d.acao !== 'MESCLAR' || Boolean(d.targetPessoaId), {
    message: 'targetPessoaId é obrigatório para mesclar cadastro',
  });

export const batchPessoasSchema = z
  .object({
    pessoa_ids: z.array(z.string().uuid()).min(1).max(200),
    acao: z.enum(['ARQUIVAR', 'ATRIBUIR_CATEGORIA', 'ATRIBUIR_CARGO']),
    referencia_id: z.string().uuid().optional(),
  })
  .refine((d) => d.acao === 'ARQUIVAR' || Boolean(d.referencia_id), {
    message: 'referencia_id é obrigatório para esta ação em lote',
    path: ['referencia_id'],
  });

export const createCategoriaSchema = z.object({
  escopo: z.enum(['PRESBITERIO', 'LOCAL']).optional(),
  nome: z.string().trim().min(2).max(100),
  descricao: z.string().max(500).nullable().optional(),
});

export const updateCategoriaSchema = createCategoriaSchema.partial();

export const createCargoSchema = z.object({
  escopo: z.enum(['PRESBITERIO', 'LOCAL']).optional(),
  nome: z.string().trim().min(2).max(100),
});

export const updateCargoSchema = createCargoSchema.partial();

export const createCampoAdicionalSchema = z.object({
  escopo: z.enum(['PRESBITERIO', 'LOCAL']).optional(),
  rotulo: z.string().trim().min(2).max(120),
  tipo_campo: z.enum(TIPO_CAMPO_ADICIONAL_VALUES),
  opcoes_json: z.array(z.string()).nullable().optional(),
});

export const updateCampoAdicionalSchema = createCampoAdicionalSchema.partial();

export const createVinculoFamiliarSchema = z.object({
  pessoa_relacionada_id: z.string().uuid(),
  tipo_vinculo: z.enum(['SPOUSE', 'PARENT', 'CHILD', 'SIBLING']),
});

export const aniversariantesQuerySchema = z.object({
  mes: z.coerce.number().int().min(1).max(12).optional(),
  page: z.coerce.number().int().min(1).default(1),
  perPage: z.coerce.number().int().min(10).max(200).default(50),
});

export const relatorioTipoParamSchema = z.object({
  tipo: z.enum(RELATORIO_TIPOS),
});

export const uuidParamSchema = z.object({
  id: z.string().uuid(),
});

export const vinculoParamSchema = z.object({
  id: z.string().uuid(),
  vinculoId: z.string().uuid(),
});

export const slugParamSchema = z.object({
  slug: z.string().min(2).max(100),
});

export type ListPessoasQuery = z.infer<typeof listPessoasQuerySchema>;
export type CreatePessoaInput = z.infer<typeof createPessoaSchema>;
export type UpdatePessoaInput = z.infer<typeof updatePessoaSchema>;
export type UpdateStatusPessoaInput = z.infer<typeof updateStatusPessoaSchema>;
export type TransferirCelulaInput = z.infer<typeof transferirCelulaSchema>;
export type TransferirPessoaInput = z.infer<typeof transferirPessoaSchema>;
export type AutocadastroPublicoInput = z.infer<typeof autocadastroPublicoSchema>;
export type AprovarPendenteInput = z.infer<typeof aprovarPendenteSchema>;
export type BatchPessoasInput = z.infer<typeof batchPessoasSchema>;
export type CreateCategoriaInput = z.infer<typeof createCategoriaSchema>;
export type UpdateCategoriaInput = z.infer<typeof updateCategoriaSchema>;
export type CreateCargoInput = z.infer<typeof createCargoSchema>;
export type UpdateCargoInput = z.infer<typeof updateCargoSchema>;
export type CreateCampoAdicionalInput = z.infer<typeof createCampoAdicionalSchema>;
export type UpdateCampoAdicionalInput = z.infer<typeof updateCampoAdicionalSchema>;
export type CreateVinculoFamiliarInput = z.infer<typeof createVinculoFamiliarSchema>;
export type AniversariantesQuery = z.infer<typeof aniversariantesQuerySchema>;
