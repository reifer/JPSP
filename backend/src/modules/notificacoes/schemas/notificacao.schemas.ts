import { z } from 'zod';
import { isValidWebPushEndpoint } from '../utils/push-endpoint.validator';

const pushEndpointSchema = z
  .string()
  .url('Endpoint de notificação deve ser uma URL válida.')
  .max(2000)
  .refine(isValidWebPushEndpoint, {
    message: 'Endpoint Web Push inválido ou provedor não permitido.',
  });

export const pushSubscribeSchema = z.object({
  endpoint: pushEndpointSchema,
  keys: z.object({
    p256dh: z.string().min(10).max(500),
    auth: z.string().min(10).max(500),
  }),
  dispositivo_nome: z.string().max(100).optional(),
});

export const pushUnsubscribeSchema = z.object({
  endpoint: pushEndpointSchema,
});

export const listarNotificacoesQuerySchema = z.object({
  apenas_nao_lidas: z
    .enum(['true', 'false'])
    .transform((v) => v === 'true')
    .optional(),
  page: z.coerce.number().int().min(1).default(1),
  per_page: z.coerce.number().int().min(1).max(50).default(20),
});

export const notificacaoIdParamSchema = z.object({
  id: z.string().uuid(),
});

export type PushSubscribeInput = z.infer<typeof pushSubscribeSchema>;
export type PushUnsubscribeInput = z.infer<typeof pushUnsubscribeSchema>;
export type ListarNotificacoesQuery = z.infer<typeof listarNotificacoesQuerySchema>;
