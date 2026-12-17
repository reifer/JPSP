import { z } from 'zod';

const optionalEmailSchema = z.preprocess(
  (val) => (typeof val === 'string' && val.trim() === '' ? undefined : val),
  z.string().trim().email('E-mail inválido.').optional()
);

export const biometriaDesafioSchema = z.object({
  email: optionalEmailSchema,
  finalidade: z.enum(['autenticacao', 'registro']).default('autenticacao'),
});

export const biometriaRegistrarSchema = z.object({
  desafio_id: z.string().uuid('desafio_id inválido.'),
  credencial_id: z
    .string()
    .trim()
    .min(4, 'credencial_id deve ter ao menos 4 caracteres.')
    .max(200, 'credencial_id muito longo.')
    .refine((val) => !val.includes('.'), 'credencial_id não pode conter ponto.'),
  chave_publica_spki_b64url: z.string().trim().min(20).optional(),
  client_data_json: z.string().trim().min(10).optional(),
});

export const biometriaVerificarSchema = z.object({
  desafio_id: z.string().uuid('desafio_id inválido.'),
  email: optionalEmailSchema,
  credencial_id: z.string().trim().min(4).max(200),
  authenticator_data: z.string().trim().optional(),
  client_data_json: z.string().trim().optional(),
  signature: z.string().trim().optional(),
  modo_dispositivo: z.boolean().optional(),
});

export type BiometriaDesafioInput = z.infer<typeof biometriaDesafioSchema>;
export type BiometriaRegistrarInput = z.infer<typeof biometriaRegistrarSchema>;
export type BiometriaVerificarInput = z.infer<typeof biometriaVerificarSchema>;
