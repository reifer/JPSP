import { z } from 'zod';

export const loginSchema = z.object({
  email_login: z.string().email('E-mail inválido').max(180),
  senha: z.string().min(6, 'Senha deve ter no mínimo 6 caracteres'),
});

export const switchContextSchema = z
  .object({
    modo: z.enum(['PRESBITERIO', 'LOCAL']),
    igreja_id: z.string().uuid().optional().nullable(),
    papel_codigo: z.string().max(50).optional(),
  })
  .refine((data) => data.modo === 'PRESBITERIO' || Boolean(data.igreja_id), {
    message: 'igreja_id é obrigatório quando modo = LOCAL',
  });

export type LoginInput = z.infer<typeof loginSchema>;
export type SwitchContextInput = z.infer<typeof switchContextSchema>;
