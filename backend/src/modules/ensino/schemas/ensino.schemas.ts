import { z } from 'zod';

export const escopoRecursoSchema = z.enum(['PRESBITERIO', 'LOCAL']);
export const turnoSchema = z.enum(['NAO_DEFINIDO', 'MANHA', 'TARDE', 'NOITE']);
export const statusTurmaSchema = z.enum(['PREPARANDO', 'EM_ANDAMENTO', 'PAUSADA', 'FINALIZADA']);
export const papelTurmaSchema = z.enum(['ALUNO', 'PROFESSOR']);
export const statusMatriculaSchema = z.enum(['ATIVO', 'CONCLUIDO', 'EVADIDO']);
export const statusAcompanhamentoSchema = z.enum(['EM_ANDAMENTO', 'CONCLUIDO', 'ATRASADO']);
export const papelAcompanhamentoSchema = z.enum(['LIDER', 'MEMBRO']);

export const ensinoListQuerySchema = z.object({
  q: z.string().trim().max(150).optional(),
  escopo: escopoRecursoSchema.optional(),
  categoria_id: z.string().uuid().optional(),
  sort_by: z
    .enum(['titulo', 'categoria', 'temporada_serie', 'data_referencia', 'created_at'])
    .default('created_at'),
  sort_dir: z.enum(['asc', 'desc']).default('desc'),
  page: z.coerce.number().int().min(1).default(1),
  per_page: z.coerce
    .number()
    .int()
    .refine((v) => [20, 50, 100, 200].includes(v), {
      message: 'per_page deve ser 20, 50, 100 ou 200',
    })
    .default(20),
});

export const createEstudoCategoriaSchema = z.object({
  escopo: escopoRecursoSchema.optional(),
  nome: z.string().trim().min(2).max(100),
  descricao: z.string().trim().max(500).nullable().optional(),
});

export const createEstudoSchema = z.object({
  escopo: escopoRecursoSchema.optional(),
  categoria_id: z.string().uuid().nullable().optional(),
  titulo: z.string().trim().min(3).max(255),
  texto_biblico: z.string().trim().max(255).nullable().optional(),
  temporada_serie: z.string().trim().max(150).nullable().optional(),
  data_referencia: z.string().date().nullable().optional(),
  datas_planejadas: z.array(z.string().date()).optional(),
  grupo_ids: z.array(z.string().uuid()).optional(),
  gerar_reunioes: z.boolean().optional().default(false),
  conteudo_html: z.string().nullable().optional(),
  anexo_url: z.string().url().nullable().optional(),
});

export const updateEstudoSchema = createEstudoSchema.omit({ escopo: true }).partial();

export const createEscolaSchema = z.object({
  escopo: escopoRecursoSchema.optional(),
  nome: z.string().trim().min(2).max(150),
  descricao: z.string().trim().max(2000).nullable().optional(),
});

export const updateEscolaSchema = createEscolaSchema.omit({ escopo: true }).partial();

export const createTurmaSchema = z.object({
  escopo: escopoRecursoSchema.optional(),
  escola_id: z.string().uuid(),
  nome: z.string().trim().min(2).max(150),
  turno: turnoSchema.default('NAO_DEFINIDO'),
  status: statusTurmaSchema.default('PREPARANDO'),
  descricao: z.string().trim().max(2000).nullable().optional(),
});

export const updateTurmaSchema = createTurmaSchema.omit({ escopo: true, escola_id: true }).partial();

export const createMatriculaSchema = z.object({
  pessoa_id: z.string().uuid(),
  papel: papelTurmaSchema.default('ALUNO'),
});

export const updateMatriculaSchema = z
  .object({
    papel: papelTurmaSchema.optional(),
    status_matricula: statusMatriculaSchema.optional(),
  })
  .refine((data) => data.papel !== undefined || data.status_matricula !== undefined, {
    message: 'Informe ao menos papel ou status_matricula para atualização',
  });

export const participanteAcompanhamentoSchema = z.object({
  pessoa_id: z.string().uuid(),
  papel: papelAcompanhamentoSchema,
});

export const createAcompanhamentoSchema = z
  .object({
    celula_id: z.string().uuid().nullable().optional(),
    titulo: z.string().trim().min(3).max(200),
    progresso_percentual: z.number().min(0).max(100).default(0),
    data_limite: z
      .string()
      .regex(/^\d{4}-\d{2}-\d{2}$/)
      .nullable()
      .optional(),
    participantes: z.array(participanteAcompanhamentoSchema).min(1),
  })
  .refine((data) => data.participantes.some((p) => p.papel === 'MEMBRO'), {
    message: 'O acompanhamento deve possuir ao menos um participante com papel MEMBRO',
  });

export const updateAcompanhamentoSchema = z
  .object({
    celula_id: z.string().uuid().nullable().optional(),
    titulo: z.string().trim().min(3).max(200).optional(),
    progresso_percentual: z.number().min(0).max(100).optional(),
    data_limite: z
      .string()
      .regex(/^\d{4}-\d{2}-\d{2}$/)
      .nullable()
      .optional(),
    status: statusAcompanhamentoSchema.optional(),
    participantes: z.array(participanteAcompanhamentoSchema).min(1).optional(),
  })
  .refine(
    (data) => !data.participantes || data.participantes.some((p) => p.papel === 'MEMBRO'),
    {
      message: 'O acompanhamento deve possuir ao menos um participante com papel MEMBRO',
    }
  );

export const uuidParamSchema = z.object({ id: z.string().uuid() });
export const matriculaParamSchema = z.object({
  id: z.string().uuid(),
  pessoaId: z.string().uuid(),
});

export type EnsinoListQuery = z.infer<typeof ensinoListQuerySchema>;
export type CreateEstudoCategoriaInput = z.infer<typeof createEstudoCategoriaSchema>;
export type CreateEstudoInput = z.infer<typeof createEstudoSchema>;
export type UpdateEstudoInput = z.infer<typeof updateEstudoSchema>;
export type CreateEscolaInput = z.infer<typeof createEscolaSchema>;
export type UpdateEscolaInput = z.infer<typeof updateEscolaSchema>;
export type CreateTurmaInput = z.infer<typeof createTurmaSchema>;
export type UpdateTurmaInput = z.infer<typeof updateTurmaSchema>;
export type CreateMatriculaInput = z.infer<typeof createMatriculaSchema>;
export type UpdateMatriculaInput = z.infer<typeof updateMatriculaSchema>;
export type CreateAcompanhamentoInput = z.infer<typeof createAcompanhamentoSchema>;
export type UpdateAcompanhamentoInput = z.infer<typeof updateAcompanhamentoSchema>;
