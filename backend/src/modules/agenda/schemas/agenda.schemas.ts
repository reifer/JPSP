import { z } from 'zod';

export const EscopoRecursoSchema = z.enum(['PRESBITERIO', 'LOCAL']);
export const StatusEventoSchema = z.enum(['RASCUNHO', 'PUBLICADO', 'ARQUIVADO']);
export const TipoMuralSchema = z.enum(['IMAGEM', 'TEXTO']);

export const CreateAgendaCategoriaSchema = z.object({
  nome: z.string().trim().min(2).max(100),
  cor_hex: z
    .string()
    .regex(/^#[0-9A-Fa-f]{6}$/)
    .optional()
    .nullable(),
  escopo: EscopoRecursoSchema.optional(),
});

export const UpdateAgendaCategoriaSchema = CreateAgendaCategoriaSchema.partial();

export const CalendarioQuerySchema = z.object({
  inicio: z.string().datetime(),
  fim: z.string().datetime(),
  categoria_id: z.string().uuid().optional(),
  incluir_eventos: z
    .enum(['true', 'false'])
    .transform((v) => v === 'true')
    .default('true'),
  incluir_celulas: z
    .enum(['true', 'false'])
    .transform((v) => v === 'true')
    .default('true'),
});

export const CreateAtividadeSchema = z
  .object({
    titulo: z.string().trim().min(2).max(200),
    categoria_id: z.string().uuid().optional().nullable(),
    celula_id: z.string().uuid().optional().nullable(),
    inicio_em: z.string().datetime(),
    fim_em: z.string().datetime(),
    dia_inteiro: z.boolean().default(false),
    rrule: z
      .string()
      .trim()
      .max(500)
      .optional()
      .nullable()
      .transform((v) => (v && v.length > 0 ? v : null)),
    local: z.string().trim().max(255).optional().nullable(),
    descricao: z.string().trim().max(2000).optional().nullable(),
    escopo: EscopoRecursoSchema.optional(),
    igreja_id: z.string().uuid().optional().nullable(),
  })
  .refine((d) => new Date(d.fim_em) >= new Date(d.inicio_em), {
    message: 'fim_em deve ser maior ou igual a inicio_em',
    path: ['fim_em'],
  });

export const UpdateAtividadeSchema = CreateAtividadeSchema.innerType().partial().extend({
  excecao_data_original: z.string().datetime().optional(),
  cancelar_ocorrencia: z.boolean().optional(),
});

export const CreateEventoSchema = z
  .object({
    titulo: z.string().trim().min(2).max(200),
    descricao: z.string().trim().max(5000).optional().nullable(),
    inicio_em: z.string().datetime(),
    fim_em: z.string().datetime().optional().nullable(),
    local_nome: z.string().trim().max(255).optional().nullable(),
    centro_custo_id: z.string().uuid().optional().nullable(),
    pago: z.boolean().default(false),
    valor_inscricao: z.number().min(0).max(999999.99).default(0),
    limite_vagas: z.number().int().positive().optional().nullable(),
    status: z.enum(['RASCUNHO', 'PUBLICADO']).default('RASCUNHO'),
    escopo: EscopoRecursoSchema.optional(),
  })
  .refine((d) => !d.fim_em || new Date(d.fim_em) >= new Date(d.inicio_em), {
    message: 'fim_em deve ser maior ou igual a inicio_em',
    path: ['fim_em'],
  })
  .refine((d) => !d.pago || d.valor_inscricao > 0, {
    message: 'valor_inscricao deve ser maior que zero quando pago = true',
    path: ['valor_inscricao'],
  });

export const UpdateEventoSchema = CreateEventoSchema.innerType()
  .innerType()
  .partial()
  .extend({
    status: StatusEventoSchema.optional(),
  });

export const CreateInscricaoSchema = z
  .object({
    pessoa_ids: z.array(z.string().uuid()).min(1).max(100).optional(),
    visitante_nome: z.string().trim().min(2).max(180).optional(),
    visitante_email: z.string().email().optional(),
    visitante_telefone: z.string().trim().max(30).optional(),
  })
  .refine((d) => (d.pessoa_ids && d.pessoa_ids.length > 0) || Boolean(d.visitante_nome), {
    message: 'Informe pessoa_ids ou visitante_nome',
  });

export const CheckinOnlineSchema = z.object({
  codigo_checkin: z.string().trim().min(6).max(64),
});

export const CheckinOfflineSyncSchema = z.object({
  registros: z
    .array(
      z.object({
        codigo_checkin: z.string().trim().min(6).max(64),
        checkin_em: z.string().datetime(),
      })
    )
    .min(1)
    .max(500),
});

export const CreateMuralSchema = z
  .object({
    tipo_item: TipoMuralSchema,
    titulo: z.string().trim().max(150).optional().nullable(),
    conteudo_texto: z.string().trim().max(5000).optional().nullable(),
    imagem_url: z.string().url().optional().nullable(),
    ordem_exibicao: z.number().int().min(0).default(0),
    expira_em: z.string().datetime().optional().nullable(),
    escopo: EscopoRecursoSchema.optional(),
  })
  .refine((d) => (d.tipo_item === 'TEXTO' ? Boolean(d.conteudo_texto) : Boolean(d.imagem_url)), {
    message: 'conteudo_texto é obrigatório para TEXTO e imagem_url é obrigatório para IMAGEM',
  });

export const UpdateMuralSchema = CreateMuralSchema.innerType().partial();

export const UuidParamSchema = z.object({
  id: z.string().uuid(),
});

export const InscricaoParamSchema = z.object({
  id: z.string().uuid(),
  inscricaoId: z.string().uuid(),
});

export const FeedIcsQuerySchema = z.object({
  categoria_id: z.string().uuid().optional(),
});

export const ListEventosQuerySchema = z.object({
  status: StatusEventoSchema.optional(),
});

export const SlugParamSchema = z.object({
  slug: z.string().min(2).max(100),
});

export type CreateAgendaCategoriaInput = z.infer<typeof CreateAgendaCategoriaSchema>;
export type UpdateAgendaCategoriaInput = z.infer<typeof UpdateAgendaCategoriaSchema>;
export type CalendarioQuery = z.infer<typeof CalendarioQuerySchema>;
export type CreateAtividadeInput = z.infer<typeof CreateAtividadeSchema>;
export type UpdateAtividadeInput = z.infer<typeof UpdateAtividadeSchema>;
export type CreateEventoInput = z.infer<typeof CreateEventoSchema>;
export type UpdateEventoInput = z.infer<typeof UpdateEventoSchema>;
export type CreateInscricaoInput = z.infer<typeof CreateInscricaoSchema>;
export type CheckinOnlineInput = z.infer<typeof CheckinOnlineSchema>;
export type CheckinOfflineSyncInput = z.infer<typeof CheckinOfflineSyncSchema>;
export type CreateMuralInput = z.infer<typeof CreateMuralSchema>;
export type UpdateMuralInput = z.infer<typeof UpdateMuralSchema>;
