import { z } from 'zod';

export const dashboardPeriodoQuerySchema = z
  .object({
    periodo: z.enum(['30d', '60d', '90d', 'custom']).default('30d'),
    data_inicio: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
    data_fim: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
    ranking_limit: z.coerce.number().int().min(1).max(50).default(10),
  })
  .refine(
    (data) => {
      if (data.periodo === 'custom') {
        return Boolean(data.data_inicio && data.data_fim && data.data_fim >= data.data_inicio);
      }
      return true;
    },
    {
      message: 'Para periodo=custom, informe data_inicio e data_fim válidas (data_fim >= data_inicio).',
      path: ['data_inicio'],
    }
  )
  .refine(
    (data) => {
      if (data.periodo === 'custom' && data.data_inicio && data.data_fim) {
        const diffMs =
          new Date(`${data.data_fim}T00:00:00Z`).getTime() -
          new Date(`${data.data_inicio}T00:00:00Z`).getTime();
        const diffDays = Math.floor(diffMs / (1000 * 60 * 60 * 24));
        return diffDays <= 366;
      }
      return true;
    },
    {
      message: 'O intervalo customizado não pode ultrapassar 366 dias.',
      path: ['data_fim'],
    }
  );

export const celulaReuniaoSyncSchema = z.object({
  reunioes: z
    .array(
      z.object({
        local_id: z.string().uuid(),
        data_reuniao: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
        tema: z.string().max(200).optional().nullable(),
        qtd_visitantes: z.number().int().min(0).default(0),
        nota_geral: z.number().int().min(1).max(10).nullable().optional(),
        presencas: z.array(
          z.object({
            pessoa_id: z.string().uuid(),
            presente: z.boolean(),
          })
        ),
        criado_em: z.string().datetime(),
      })
    )
    .min(1)
    .max(50),
});

export const celulaIdParamSchema = z.object({
  id: z.string().uuid(),
});

export type DashboardPeriodoQuery = z.infer<typeof dashboardPeriodoQuerySchema>;
export type CelulaReuniaoSyncInput = z.infer<typeof celulaReuniaoSyncSchema>;
