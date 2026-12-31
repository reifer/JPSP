import { z } from 'zod';

const normalizeIgrejaBody = (val: unknown) => {
  if (!val || typeof val !== 'object') return val;
  const obj = val as Record<string, unknown>;
  return {
    ...obj,
    nome_igreja: obj.nome_igreja ?? obj.nomeIgreja,
    nome_juventude: obj.nome_juventude ?? obj.nomeJuventude,
    cor_primaria: obj.cor_primaria ?? obj.corPrimaria,
    logo_url: obj.logo_url ?? obj.logoUrl,
  };
};

const logoUrlSchema = z
  .string()
  .trim()
  .refine(
    (val) => val.startsWith('/uploads/') || /^https?:\/\/.+/i.test(val),
    { message: 'URL de logo inválida. Use /uploads/... ou http(s)://...' }
  );

const createIgrejaBaseSchema = z.object({
  nome_igreja: z.string().min(3).max(150),
  nome_juventude: z.string().min(3).max(150),
  slug: z
    .string()
    .regex(/^[a-z0-9-]+$/, 'Slug deve conter apenas letras minúsculas, números e hífen')
    .max(100),
  logo_url: logoUrlSchema.optional().nullable(),
  cor_primaria: z
    .string()
    .regex(/^#[0-9A-Fa-f]{6}$/)
    .default('#1E3A8A'),
  cidade: z.string().max(100).optional(),
  bairro: z.string().max(100).optional(),
});

export const createIgrejaSchema = z.preprocess(normalizeIgrejaBody, createIgrejaBaseSchema);

export const updateIgrejaSchema = z.preprocess(
  normalizeIgrejaBody,
  createIgrejaBaseSchema.partial().extend({
    ativo: z.boolean().optional(),
  })
);

export const atribuirPapelSchema = z
  .object({
    usuario_id: z.string().uuid(),
    papel_codigo: z.enum(['ADMIN_LOCAL', 'LIDER_CELULA', 'MEMBRO']),
    celula_id: z.string().uuid().optional().nullable(),
  })
  .refine((data) => data.papel_codigo !== 'LIDER_CELULA' || Boolean(data.celula_id), {
    message: 'celula_id é obrigatório para o papel LIDER_CELULA',
  });

export const uuidParamSchema = z.object({
  id: z.string().uuid(),
});

export const publicSlugParamSchema = z.object({
  slug: z.string().trim().min(2).max(100),
});

export const igrejaPapeisParamsSchema = z.object({
  igrejaId: z.string().uuid(),
});

export const revogarPapelParamsSchema = z.object({
  igrejaId: z.string().uuid(),
  usuarioPapelId: z.string().uuid(),
});

export const atribuirDesignacaoSchema = z.object({
  pessoa_id: z.string().uuid(),
  tipo_designacao: z.enum(['FINANCEIRO', 'ESTUDOS']),
});

export const revogarDesignacaoParamsSchema = z.object({
  igrejaId: z.string().uuid(),
  designacaoId: z.string().uuid(),
});

export const auditLogsQuerySchema = z.object({
  igreja_id: z.string().uuid().optional(),
  entidade: z.string().max(80).optional(),
  acao: z.string().max(30).optional(),
  limit: z.coerce.number().int().min(1).max(200).default(50),
  offset: z.coerce.number().int().min(0).default(0),
});

export const updatePresbiterioBrandingSchema = z.preprocess(
  (val) => {
    if (!val || typeof val !== 'object') return val;
    const obj = val as Record<string, unknown>;
    return {
      ...obj,
      nome_ministerio: obj.nome_ministerio ?? obj.nomeMinisterio,
      logo_url: obj.logo_url ?? obj.logoUrl,
    };
  },
  z.object({
    nome_ministerio: z.string().trim().min(3).max(150).optional(),
    logo_url: logoUrlSchema.nullable().optional(),
  })
);

export type CreateIgrejaInput = z.infer<typeof createIgrejaSchema>;
export type UpdateIgrejaInput = z.infer<typeof updateIgrejaSchema>;
export type UpdatePresbiterioBrandingInput = z.infer<typeof updatePresbiterioBrandingSchema>;
export type AtribuirPapelInput = z.infer<typeof atribuirPapelSchema>;
export type AtribuirDesignacaoInput = z.infer<typeof atribuirDesignacaoSchema>;
export type AuditLogsQuery = z.infer<typeof auditLogsQuerySchema>;
