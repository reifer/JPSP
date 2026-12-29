import { z } from 'zod';

export const DiaSemanaSchema = z.enum([
  'DOMINGO',
  'SEGUNDA',
  'TERCA',
  'QUARTA',
  'QUINTA',
  'SEXTA',
  'SABADO',
]);

export const TurnoSchema = z.enum(['NAO_DEFINIDO', 'MANHA', 'TARDE', 'NOITE']);

export const PerfilGeneroCelulaSchema = z.enum(['MASCULINO', 'FEMININO', 'AMBOS']);

export const StatusCelulaSchema = z.enum(['ATIVO', 'INATIVO', 'ARQUIVADO']);

export const FuncaoCelulaSchema = z.enum([
  'LIDER',
  'CO_LIDER',
  'ANFITRIAO',
  'MEMBRO',
  'VISITANTE',
]);

export const RELATORIO_CELULA_TIPOS = [
  'reunioes',
  'pessoas_vs_visitantes',
  'pessoas_ausentes',
  'pessoas_presentes',
  'pessoas_sem_grupos',
  'categorias',
  'novos_grupos',
  'grupos_ativos',
  'grupos_inativos',
  'lideres',
  'co_lideres',
  'anfitrioes',
  'mapa_grupos',
  'dias_horarios',
] as const;

const stringOrArray = <T extends z.ZodTypeAny>(schema: T) =>
  z
    .union([z.string(), z.array(z.string())])
    .transform((v) => (Array.isArray(v) ? v : v.split(',').filter(Boolean)))
    .pipe(z.array(schema))
    .optional();

export const ListCelulasQuerySchema = z.object({
  igrejaId: z.string().uuid().optional(),
  q: z.string().trim().max(120).optional(),
  categoria_ids: stringOrArray(z.string().uuid()),
  perfil_genero: stringOrArray(PerfilGeneroCelulaSchema),
  dia_semana: stringOrArray(DiaSemanaSchema),
  turno: stringOrArray(TurnoSchema),
  horario: z.preprocess(
    (v) => (typeof v === 'string' && v.trim() === '' ? undefined : v),
    z
      .string()
      .trim()
      .regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'Horário deve estar no formato HH:MM (00:00 a 23:59)')
      .optional()
  ),
  status: stringOrArray(StatusCelulaSchema).default(['ATIVO', 'INATIVO']),
  page: z.coerce.number().int().min(1).default(1),
  per_page: z.coerce.number().int().min(1).max(100).default(20),
});

const groupImageUrlSchema = z
  .string()
  .trim()
  .refine(
    (val) => val.startsWith('/uploads/') || /^https?:\/\/.+/i.test(val),
    { message: 'URL de imagem inválida. Use /uploads/... ou http(s)://...' }
  );

export const CreateCelulaSchema = z.object({
  igrejaId: z.string().uuid().optional(),
  igreja_id: z.string().uuid().optional(),
  nome: z.string().trim().min(3, 'Nome deve ter ao menos 3 caracteres').max(150),
  descricao: z.string().trim().max(1000).nullable().optional(),
  celula_origem_id: z.string().uuid().nullable().optional(),
  capa_url: groupImageUrlSchema.nullable().optional(),
  avatar_url: groupImageUrlSchema.nullable().optional(),
  data_abertura: z.string().date().nullable().optional(),
  dia_semana: DiaSemanaSchema,
  horario: z.string().regex(/^\d{2}:\d{2}(:\d{2})?$/, 'Formato HH:MM').nullable().optional(),
  turno: TurnoSchema.default('NAO_DEFINIDO'),
  perfil_genero: PerfilGeneroCelulaSchema,
  endereco: z.string().trim().max(255).nullable().optional(),
  numero: z.string().trim().max(30).nullable().optional(),
  bairro: z.string().trim().max(120).nullable().optional(),
  cidade: z.string().trim().max(120).default('São Paulo'),
  estado: z.string().trim().max(80).default('São Paulo'),
  pais: z.string().trim().max(80).default('Brazil'),
  latitude: z.number().min(-90).max(90).nullable().optional(),
  longitude: z.number().min(-180).max(180).nullable().optional(),
  anotacoes: z.string().max(4000).nullable().optional(),
  categoria_ids: z.array(z.string().uuid()).default([]),
  liderId: z.string().uuid().optional(),
  liderIds: z.array(z.string().uuid()).default([]),
  membros_iniciais: z
    .array(
      z.object({
        pessoa_id: z.string().uuid(),
        funcao: FuncaoCelulaSchema.default('MEMBRO'),
      })
    )
    .default([]),
});

export const UpdateCelulaSchema = CreateCelulaSchema.partial();

export const AddMembroCelulaSchema = z.object({
  pessoa_id: z.string().uuid(),
  funcao: FuncaoCelulaSchema.default('MEMBRO'),
  data_entrada: z.string().date().optional(),
});

export const UpdateMembroCelulaSchema = z
  .object({
    funcao: FuncaoCelulaSchema.optional(),
    ativo: z.boolean().optional(),
    data_saida: z.string().date().nullable().optional(),
  })
  .refine(
    (d) => d.funcao !== undefined || d.ativo !== undefined || d.data_saida !== undefined,
    { message: 'Informe ao menos um campo para atualização do membro' }
  );

export const CreateVisitanteCelulaSchema = z.object({
  nome_completo: z.string().trim().min(3).max(180),
  telefone: z
    .string()
    .trim()
    .transform((val) => {
      const digits = val.replace(/\D/g, '');
      return digits.startsWith('55') ? `+${digits}` : `+55${digits}`;
    })
    .refine((val) => /^\+\d{12,15}$/.test(val), {
      message: 'Telefone deve conter DDD e número válido',
    }),
  email: z.string().trim().email().max(255).nullable().optional(),
  data_nascimento: z.string().date().nullable().optional(),
  genero: z.enum(['MASCULINO', 'FEMININO', 'NAO_INFORMADO']).default('NAO_INFORMADO'),
  lgpd_consent: z.literal(true, {
    errorMap: () => ({ message: 'Aceite LGPD obrigatório para cadastro de visitante' }),
  }),
});

export const ReuniaoVisitanteItemSchema = z.object({
  nome: z.string().trim().min(2, 'Nome do visitante deve ter ao menos 2 caracteres').max(180),
  contato: z.string().trim().max(100).nullable().optional(),
  pessoa_id: z.string().uuid().nullable().optional(),
});

const nota0a10Schema = z.coerce
  .number({ invalid_type_error: 'Nota deve ser um número inteiro de 0 a 10' })
  .int('Nota deve ser um número inteiro de 0 a 10')
  .min(0, 'Nota mínima é 0')
  .max(10, 'Nota máxima é 10');

const textoObrigatorioReuniaoSchema = z
  .string({ required_error: 'Campo obrigatório' })
  .trim()
  .min(1, 'Campo obrigatório')
  .max(2000);

export const CreateReuniaoCelulaSchema = z.object({
  data_reuniao: z.string().date(),
  tema: z.string().trim().max(200).nullable().optional(),
  estudo_id: z.string().uuid().nullable().optional(),
  valor_total: z.coerce.number().min(0).default(0),
  qtd_visitantes: z.number().int().min(0).default(0),
  visitantes: z.array(ReuniaoVisitanteItemSchema).default([]),
  presencas: z
    .array(
      z.object({
        pessoa_id: z.string().uuid(),
        presente: z.boolean(),
      })
    )
    .min(1, 'Informe ao menos um membro na lista de presença')
    .refine((list) => list.some((p) => p.presente === true), {
      message: 'Marque ao menos um participante presente na reunião',
    }),
  recepcao_descricao: textoObrigatorioReuniaoSchema,
  recepcao_nota: nota0a10Schema,
  quebra_gelo_descricao: textoObrigatorioReuniaoSchema,
  quebra_gelo_nota: nota0a10Schema,
  musica_descricao: textoObrigatorioReuniaoSchema,
  musica_nota: nota0a10Schema,
  mensagem_descricao: textoObrigatorioReuniaoSchema,
  mensagem_nota: nota0a10Schema,
  comunhao_descricao: textoObrigatorioReuniaoSchema,
  comunhao_nota: nota0a10Schema,
  avaliacao_grupo_nota: nota0a10Schema,
  avaliacao_lider_nota: nota0a10Schema,
  nota_geral: nota0a10Schema,
  observacoes: textoObrigatorioReuniaoSchema,
});

export const UpdateReuniaoCelulaSchema = CreateReuniaoCelulaSchema.partial();

export const MetricasReunioesQuerySchema = z.object({
  data_inicio: z.string().date().optional(),
  data_fim: z.string().date().optional(),
});

export const CreateCategoriaCelulaSchema = z.object({
  escopo: z.enum(['PRESBITERIO', 'LOCAL']).optional(),
  nome: z.string().trim().min(2).max(100),
  descricao: z.string().trim().max(255).nullable().optional(),
});

export const UpdateCategoriaCelulaSchema = CreateCategoriaCelulaSchema.partial();

export const RelatorioCelulaQuerySchema = z.object({
  data_inicio: z.string().date().optional(),
  data_fim: z.string().date().optional(),
  celula_id: z.string().uuid().optional(),
  categoria_id: z.string().uuid().optional(),
});

export const RelatorioCelulaTipoParamSchema = z.object({
  tipo: z.enum(RELATORIO_CELULA_TIPOS),
});

export const UuidIdParamSchema = z.object({
  id: z.string().uuid(),
});

export const CelulaMembroParamSchema = z.object({
  id: z.string().uuid(),
  membroId: z.string().uuid(),
});

export const CelulaReuniaoParamSchema = z.object({
  id: z.string().uuid(),
  reuniaoId: z.string().uuid(),
});

export type ListCelulasQuery = z.infer<typeof ListCelulasQuerySchema>;
export type CreateCelulaInput = z.infer<typeof CreateCelulaSchema>;
export type UpdateCelulaInput = z.infer<typeof UpdateCelulaSchema>;
export type AddMembroCelulaInput = z.infer<typeof AddMembroCelulaSchema>;
export type UpdateMembroCelulaInput = z.infer<typeof UpdateMembroCelulaSchema>;
export type CreateVisitanteCelulaInput = z.infer<typeof CreateVisitanteCelulaSchema>;
export type CreateReuniaoCelulaInput = z.infer<typeof CreateReuniaoCelulaSchema>;
export type UpdateReuniaoCelulaInput = z.infer<typeof UpdateReuniaoCelulaSchema>;
export type MetricasReunioesQuery = z.infer<typeof MetricasReunioesQuerySchema>;
export type CreateCategoriaCelulaInput = z.infer<typeof CreateCategoriaCelulaSchema>;
export type UpdateCategoriaCelulaInput = z.infer<typeof UpdateCategoriaCelulaSchema>;
export type RelatorioCelulaQuery = z.infer<typeof RelatorioCelulaQuerySchema>;
