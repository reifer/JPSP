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
  status: stringOrArray(StatusCelulaSchema).default(['ATIVO', 'INATIVO']),
  page: z.coerce.number().int().min(1).default(1),
  per_page: z.coerce.number().int().min(1).max(100).default(20),
});

export const CreateCelulaSchema = z.object({
  igrejaId: z.string().uuid().optional(),
  igreja_id: z.string().uuid().optional(),
  nome: z.string().trim().min(3, 'Nome deve ter ao menos 3 caracteres').max(150),
  celula_origem_id: z.string().uuid().nullable().optional(),
  capa_url: z.string().url().nullable().optional(),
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

export const UpdateMembroCelulaSchema = z.object({
  funcao: FuncaoCelulaSchema.optional(),
  ativo: z.boolean().optional(),
  data_saida: z.string().date().nullable().optional(),
});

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
  email: z.string().email().nullable().optional(),
  data_nascimento: z.string().date().nullable().optional(),
  genero: z.enum(['MASCULINO', 'FEMININO', 'NAO_INFORMADO']).default('NAO_INFORMADO'),
  lgpd_consent: z.literal(true, {
    errorMap: () => ({ message: 'Aceite LGPD obrigatório para cadastro de visitante' }),
  }),
});

export const CreateReuniaoCelulaSchema = z.object({
  data_reuniao: z.string().date(),
  tema: z.string().trim().max(200).nullable().optional(),
  qtd_visitantes: z.number().int().min(0).default(0),
  presencas: z
    .array(
      z.object({
        pessoa_id: z.string().uuid(),
        presente: z.boolean(),
      })
    )
    .min(1, 'Informe ao menos um membro na lista de presença'),
});

export const UpdateReuniaoCelulaSchema = CreateReuniaoCelulaSchema.partial();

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
export type CreateCategoriaCelulaInput = z.infer<typeof CreateCategoriaCelulaSchema>;
export type UpdateCategoriaCelulaInput = z.infer<typeof UpdateCategoriaCelulaSchema>;
export type RelatorioCelulaQuery = z.infer<typeof RelatorioCelulaQuerySchema>;
