import * as webpush from 'web-push';
import type { PushSubscription } from 'web-push';
import { env } from '../../../config/env';
import { getDatePartsInSaoPaulo, todaySaoPauloISO } from '../../../shared/utils/timezone';
import * as repo from '../repositories/notificacao.repository';
import { isValidWebPushEndpoint } from '../utils/push-endpoint.validator';

export { getDatePartsInSaoPaulo, todaySaoPauloISO };

export interface DispararNotificacaoInput {
  presbiterioId?: string | null;
  igrejaId?: string | null;
  atorUsuarioId?: string | null;
  destinatarioUsuarioIds: string[];
  tipo: repo.TipoNotificacao;
  titulo: string;
  mensagem: string;
  urlDestino: string;
  entidadeOrigem: string;
  entidadeOrigemId: string;
  metadados?: Record<string, unknown>;
}

export function formatDateOnlyPtBrBackend(dateStr: string): string {
  const match = String(dateStr).trim().match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (match) {
    return `${match[3]}/${match[2]}/${match[1]}`;
  }
  return String(dateStr);
}

export function formatTimestampPtBrSaoPaulo(value: string | Date): string {
  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) {
    return formatDateOnlyPtBrBackend(String(value));
  }
  const { isoDate } = getDatePartsInSaoPaulo(date);
  return formatDateOnlyPtBrBackend(isoDate);
}

export interface INotificationService {
  notificarUsuarios(
    input: DispararNotificacaoInput
  ): Promise<{ criadas: number; pushesEnviados: number }>;

  notificarNovoEstudo(params: {
    estudoId: string;
    tituloEstudo: string;
    escopo: 'PRESBITERIO' | 'LOCAL';
    presbiterioId: string;
    igrejaId?: string | null;
    celulaIds?: string[];
    atorUsuarioId: string;
  }): Promise<void>;

  notificarAniversarianteDoDia(params: {
    pessoaId: string;
    nomePessoa: string;
    igrejaId: string;
    presbiterioId: string;
    celulaIds: string[];
    usuarioProprioId?: string | null;
    dataReferencia?: string;
  }): Promise<void>;

  notificarRelatorioCelulaPreenchido(params: {
    reuniaoId: string;
    celulaId: string;
    nomeCelula: string;
    dataReuniao: string;
    igrejaId: string;
    presbiterioId: string;
    atorUsuarioId: string;
  }): Promise<void>;

  notificarNovoEventoGlobal(params: {
    eventoId: string;
    tituloEvento: string;
    inicioEm: string;
    presbiterioId: string;
    atorUsuarioId: string;
  }): Promise<void>;

  notificarRelatorioPendente(params: {
    reuniaoId: string;
    celulaId: string;
    nomeCelula: string;
    dataReuniao: string;
    igrejaId: string;
    presbiterioId: string;
    destinatarioUsuarioIds: string[];
  }): Promise<void>;

  notificarEventoAtualizado(params: {
    eventoId: string;
    tituloEvento: string;
    inicioEm: string;
    escopo: 'PRESBITERIO' | 'LOCAL';
    presbiterioId: string | null;
    igrejaId: string | null;
    atorUsuarioId: string;
    resumoAlteracao: string;
  }): Promise<void>;

  notificarLembreteEvento(params: {
    eventoId: string;
    tituloEvento: string;
    inicioEm: string;
    escopo: 'PRESBITERIO' | 'LOCAL';
    presbiterioId: string | null;
    igrejaId: string | null;
    ehHoje: boolean;
    dataReferencia?: string;
  }): Promise<void>;

  notificarGrupoSemReuniao(params: {
    celulaId: string;
    nomeCelula: string;
    diasSemReuniao: number;
    igrejaId: string;
    presbiterioId: string;
  }): Promise<void>;

  notificarAlertaEvasao(params: {
    pessoaId: string;
    nomePessoa: string;
    celulaId: string;
    nomeCelula: string;
    faltasConsecutivas: number;
    igrejaId: string;
    presbiterioId: string;
  }): Promise<void>;
}

export type PushSender = (
  subscription: PushSubscription,
  payload: string
) => Promise<unknown>;

export interface NotificationServiceOptions {
  concurrency?: number;
  timeoutMs?: number;
  maxConsecutiveFailures?: number;
}

async function withPushTimeout<T>(promise: Promise<T>, timeoutMs: number): Promise<T> {
  let timer: NodeJS.Timeout | undefined;
  try {
    return await Promise.race([
      promise,
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => {
          reject(new Error(`Web Push timeout após ${timeoutMs}ms`));
        }, timeoutMs);
        timer.unref?.();
      }),
    ]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

async function runWithConcurrency<T, R>(
  items: T[],
  concurrency: number,
  worker: (item: T) => Promise<R>
): Promise<R[]> {
  if (items.length === 0) return [];
  const limit = Math.max(1, Math.min(concurrency, items.length));
  const results = new Array<R>(items.length);
  let nextIndex = 0;

  async function runWorker(): Promise<void> {
    while (true) {
      const current = nextIndex++;
      if (current >= items.length) return;
      results[current] = await worker(items[current]!);
    }
  }

  await Promise.all(Array.from({ length: limit }, () => runWorker()));
  return results;
}

export class NotificationService implements INotificationService {
  private readonly vapidConfigured: boolean;
  private readonly hasCustomPushSender: boolean;
  private readonly pushSender: PushSender;
  private readonly concurrency: number;
  private readonly timeoutMs: number;
  private readonly maxConsecutiveFailures: number;

  constructor(customPushSender?: PushSender, options?: NotificationServiceOptions) {
    this.vapidConfigured = Boolean(env.VAPID_PUBLIC_KEY && env.VAPID_PRIVATE_KEY);
    this.hasCustomPushSender = Boolean(customPushSender);
    this.concurrency = options?.concurrency ?? env.WEB_PUSH_CONCURRENCY;
    this.timeoutMs = options?.timeoutMs ?? env.WEB_PUSH_TIMEOUT_MS;
    this.maxConsecutiveFailures = options?.maxConsecutiveFailures ?? env.WEB_PUSH_MAX_FAILURES;

    if (this.vapidConfigured) {
      webpush.setVapidDetails(
        env.VAPID_SUBJECT,
        env.VAPID_PUBLIC_KEY,
        env.VAPID_PRIVATE_KEY
      );
    }
    this.pushSender =
      customPushSender ??
      ((sub, payload) => webpush.sendNotification(sub, payload, { timeout: this.timeoutMs }));
  }

  public async notificarUsuarios(
    input: DispararNotificacaoInput
  ): Promise<{ criadas: number; pushesEnviados: number }> {
    const destinatariosUnicos = Array.from(new Set(input.destinatarioUsuarioIds)).filter(
      (id) => Boolean(id) && id !== input.atorUsuarioId
    );

    if (destinatariosUnicos.length === 0) {
      return { criadas: 0, pushesEnviados: 0 };
    }

    const insertedIds = await repo.insertNotificacoesBatch({
      presbiterioId: input.presbiterioId ?? null,
      igrejaId: input.igrejaId ?? null,
      atorUsuarioId: input.atorUsuarioId ?? null,
      destinatarioUsuarioIds: destinatariosUnicos,
      tipo: input.tipo,
      titulo: input.titulo,
      mensagem: input.mensagem,
      urlDestino: input.urlDestino,
      entidadeOrigem: input.entidadeOrigem,
      entidadeOrigemId: input.entidadeOrigemId,
      metadados: input.metadados ?? {},
    });

    if (!this.vapidConfigured && !this.hasCustomPushSender) {
      return { criadas: insertedIds.length, pushesEnviados: 0 };
    }

    const subscriptions = await repo.listActiveSubscriptionsByUsuarioIds(destinatariosUnicos);
    if (subscriptions.length === 0) {
      return { criadas: insertedIds.length, pushesEnviados: 0 };
    }

    const payload = JSON.stringify({
      title: input.titulo,
      body: input.mensagem,
      url: input.urlDestino,
      tag: `${input.tipo}:${input.entidadeOrigemId}`,
    });

    const usuariosComSucesso = new Set<string>();
    const results = await runWithConcurrency(
      subscriptions,
      this.concurrency,
      async (sub) => {
        if (!isValidWebPushEndpoint(sub.endpoint)) {
          await repo.deactivatePushSubscriptionById(
            sub.id,
            'Endpoint bloqueado (anti-SSRF)'
          );
          return false;
        }

        try {
          await withPushTimeout(
            this.pushSender(
              {
                endpoint: sub.endpoint,
                keys: { p256dh: sub.p256dh, auth: sub.auth },
              },
              payload
            ),
            this.timeoutMs
          );
          usuariosComSucesso.add(sub.usuario_id);
          return true;
        } catch (err) {
          const statusCode = (err as { statusCode?: number })?.statusCode;
          const message = err instanceof Error ? err.message : 'Push error';
          if (
            statusCode === 404 ||
            statusCode === 410 ||
            statusCode === 401 ||
            statusCode === 403
          ) {
            await repo.deactivatePushSubscriptionById(sub.id, `HTTP ${statusCode}`);
          } else {
            await repo.recordPushSubscriptionFailure(
              sub.id,
              message,
              this.maxConsecutiveFailures
            );
          }
          return false;
        }
      }
    );

    const pushesEnviados = results.filter(Boolean).length;

    if (usuariosComSucesso.size > 0) {
      await repo.markPushEnviado(insertedIds, Array.from(usuariosComSucesso));
    }

    return { criadas: insertedIds.length, pushesEnviados };
  }

  public async notificarNovoEstudo(params: {
    estudoId: string;
    tituloEstudo: string;
    escopo: 'PRESBITERIO' | 'LOCAL';
    presbiterioId: string;
    igrejaId?: string | null;
    celulaIds?: string[];
    atorUsuarioId: string;
  }): Promise<void> {
    const destinatarios =
      params.celulaIds && params.celulaIds.length > 0
        ? await repo.findLideresByCelulaIds(params.celulaIds)
        : await repo.findLideresCelulaUsuarios({
            presbiterioId: params.presbiterioId,
            igrejaId: params.escopo === 'LOCAL' ? params.igrejaId : null,
          });

    await this.notificarUsuarios({
      presbiterioId: params.presbiterioId,
      igrejaId: params.escopo === 'LOCAL' ? (params.igrejaId ?? null) : null,
      atorUsuarioId: params.atorUsuarioId,
      destinatarioUsuarioIds: destinatarios,
      tipo: 'NOVO_ESTUDO',
      titulo: 'Novo Estudo Disponível',
      mensagem: `O estudo "${params.tituloEstudo}" foi publicado.`,
      urlDestino: '/ensino',
      entidadeOrigem: 'ensino_estudos',
      entidadeOrigemId: params.estudoId,
    });
  }

  public async notificarAniversarianteDoDia(params: {
    pessoaId: string;
    nomePessoa: string;
    igrejaId: string;
    presbiterioId: string;
    celulaIds: string[];
    usuarioProprioId?: string | null;
    dataReferencia?: string;
  }): Promise<void> {
    const destinatarios = await repo.findAniversarianteDestinatarios({
      igrejaId: params.igrejaId,
      celulaIds: params.celulaIds,
    });

    await this.notificarUsuarios({
      presbiterioId: params.presbiterioId,
      igrejaId: params.igrejaId,
      atorUsuarioId: params.usuarioProprioId ?? null,
      destinatarioUsuarioIds: destinatarios,
      tipo: 'ANIVERSARIANTE_DIA',
      titulo: 'Aniversariante do Dia',
      mensagem: `${params.nomePessoa} faz aniversário hoje!`,
      urlDestino: '/pessoas',
      entidadeOrigem: 'pessoas',
      entidadeOrigemId: params.pessoaId,
      metadados: params.dataReferencia ? { data_referencia: params.dataReferencia } : undefined,
    });
  }

  public async notificarRelatorioCelulaPreenchido(params: {
    reuniaoId: string;
    celulaId: string;
    nomeCelula: string;
    dataReuniao: string;
    igrejaId: string;
    presbiterioId: string;
    atorUsuarioId: string;
  }): Promise<void> {
    const destinatarios = await repo.findRelatorioCelulaDestinatarios({
      presbiterioId: params.presbiterioId,
      igrejaId: params.igrejaId,
    });

    const dataFmt = formatDateOnlyPtBrBackend(params.dataReuniao);
    await this.notificarUsuarios({
      presbiterioId: params.presbiterioId,
      igrejaId: params.igrejaId,
      atorUsuarioId: params.atorUsuarioId,
      destinatarioUsuarioIds: destinatarios,
      tipo: 'RELATORIO_CELULA',
      titulo: 'Relatório de Grupo Enviado',
      mensagem: `O grupo ${params.nomeCelula} enviou o relatório da reunião do dia ${dataFmt}.`,
      urlDestino: `/celulas/${params.celulaId}`,
      entidadeOrigem: 'celula_reunioes',
      entidadeOrigemId: params.reuniaoId,
      metadados: { celula_id: params.celulaId },
    });
  }

  public async notificarRelatorioPendente(params: {
    reuniaoId: string;
    celulaId: string;
    nomeCelula: string;
    dataReuniao: string;
    igrejaId: string;
    presbiterioId: string;
    destinatarioUsuarioIds: string[];
  }): Promise<void> {
    const dataFmt = formatDateOnlyPtBrBackend(params.dataReuniao);
    await this.notificarUsuarios({
      presbiterioId: params.presbiterioId,
      igrejaId: params.igrejaId,
      atorUsuarioId: null,
      destinatarioUsuarioIds: params.destinatarioUsuarioIds,
      tipo: 'RELATORIO_PENDENTE',
      titulo: 'Relatório de Reunião Pendente',
      mensagem: `O grupo ${params.nomeCelula} possui relatório pendente da reunião de ${dataFmt}.`,
      urlDestino: `/celulas/${params.celulaId}`,
      entidadeOrigem: 'celula_reunioes',
      entidadeOrigemId: params.reuniaoId,
      metadados: { celula_id: params.celulaId },
    });
  }

  public async notificarNovoEventoGlobal(params: {
    eventoId: string;
    tituloEvento: string;
    inicioEm: string;
    presbiterioId: string;
    atorUsuarioId: string;
  }): Promise<void> {
    const destinatarios = await repo.findEventoGlobalDestinatarios({
      presbiterioId: params.presbiterioId,
    });

    await this.notificarUsuarios({
      presbiterioId: params.presbiterioId,
      igrejaId: null,
      atorUsuarioId: params.atorUsuarioId,
      destinatarioUsuarioIds: destinatarios,
      tipo: 'NOVO_EVENTO_GLOBAL',
      titulo: 'Novo Evento do Presbitério',
      mensagem: `${params.tituloEvento} (${params.inicioEm}) foi publicado na agenda.`,
      urlDestino: '/agenda',
      entidadeOrigem: 'agenda_eventos',
      entidadeOrigemId: params.eventoId,
    });
  }

  private async resolveEventoDestinatarios(params: {
    eventoId?: string;
    escopo: 'PRESBITERIO' | 'LOCAL';
    presbiterioId: string | null;
    igrejaId: string | null;
  }): Promise<string[]> {
    const base =
      params.escopo === 'PRESBITERIO' && params.presbiterioId
        ? await repo.findEventoGlobalDestinatarios({ presbiterioId: params.presbiterioId })
        : params.escopo === 'LOCAL' && params.igrejaId
        ? await repo.findEventoLocalDestinatarios(params.igrejaId)
        : [];

    if (!params.eventoId) {
      return base;
    }

    const inscritos = await repo.findEventoInscritosUsuarios(params.eventoId);
    return Array.from(new Set([...base, ...inscritos]));
  }

  public async notificarEventoAtualizado(params: {
    eventoId: string;
    tituloEvento: string;
    inicioEm: string;
    escopo: 'PRESBITERIO' | 'LOCAL';
    presbiterioId: string | null;
    igrejaId: string | null;
    atorUsuarioId: string;
    resumoAlteracao: string;
  }): Promise<void> {
    const destinatarios = await this.resolveEventoDestinatarios(params);
    const dataFmt = formatTimestampPtBrSaoPaulo(params.inicioEm);

    await this.notificarUsuarios({
      presbiterioId: params.presbiterioId,
      igrejaId: params.escopo === 'LOCAL' ? params.igrejaId : null,
      atorUsuarioId: params.atorUsuarioId,
      destinatarioUsuarioIds: destinatarios,
      tipo: 'LEMBRETE_EVENTO',
      titulo: 'Evento Atualizado',
      mensagem: `${params.tituloEvento} (${dataFmt}): ${params.resumoAlteracao}`,
      urlDestino: '/agenda',
      entidadeOrigem: 'agenda_eventos',
      entidadeOrigemId: params.eventoId,
    });
  }

  public async notificarLembreteEvento(params: {
    eventoId: string;
    tituloEvento: string;
    inicioEm: string;
    escopo: 'PRESBITERIO' | 'LOCAL';
    presbiterioId: string | null;
    igrejaId: string | null;
    ehHoje: boolean;
    dataReferencia?: string;
  }): Promise<void> {
    const destinatarios = await this.resolveEventoDestinatarios(params);
    const dataFmt = formatTimestampPtBrSaoPaulo(params.inicioEm);

    await this.notificarUsuarios({
      presbiterioId: params.presbiterioId,
      igrejaId: params.escopo === 'LOCAL' ? params.igrejaId : null,
      atorUsuarioId: null,
      destinatarioUsuarioIds: destinatarios,
      tipo: 'LEMBRETE_EVENTO',
      titulo: params.ehHoje ? 'Evento Hoje' : 'Lembrete de Evento Amanhã',
      mensagem: `${params.tituloEvento} acontece ${params.ehHoje ? 'hoje' : 'amanhã'} (${dataFmt}).`,
      urlDestino: '/agenda',
      entidadeOrigem: 'agenda_eventos',
      entidadeOrigemId: params.eventoId,
      metadados: params.dataReferencia ? { data_referencia: params.dataReferencia } : undefined,
    });
  }

  public async notificarGrupoSemReuniao(params: {
    celulaId: string;
    nomeCelula: string;
    diasSemReuniao: number;
    igrejaId: string;
    presbiterioId: string;
  }): Promise<void> {
    const destinatarios = await repo.findCuidadoPastoralDestinatarios({
      igrejaId: params.igrejaId,
      celulaId: params.celulaId,
    });

    await this.notificarUsuarios({
      presbiterioId: params.presbiterioId,
      igrejaId: params.igrejaId,
      atorUsuarioId: null,
      destinatarioUsuarioIds: destinatarios,
      tipo: 'GRUPO_SEM_REUNIAO',
      titulo: 'Grupo sem Reunião Recente',
      mensagem: `O grupo ${params.nomeCelula} está há ${params.diasSemReuniao} dias sem reunião registrada.`,
      urlDestino: `/celulas/${params.celulaId}`,
      entidadeOrigem: 'celulas',
      entidadeOrigemId: params.celulaId,
      metadados: {
        celula_id: params.celulaId,
        dias_sem_reuniao: params.diasSemReuniao,
      },
    });
  }

  public async notificarAlertaEvasao(params: {
    pessoaId: string;
    nomePessoa: string;
    celulaId: string;
    nomeCelula: string;
    faltasConsecutivas: number;
    igrejaId: string;
    presbiterioId: string;
  }): Promise<void> {
    const destinatarios = await repo.findCuidadoPastoralDestinatarios({
      igrejaId: params.igrejaId,
      celulaId: params.celulaId,
    });

    await this.notificarUsuarios({
      presbiterioId: params.presbiterioId,
      igrejaId: params.igrejaId,
      atorUsuarioId: null,
      destinatarioUsuarioIds: destinatarios,
      tipo: 'ALERTA_EVASAO',
      titulo: 'Atenção Pastoral: Faltas Consecutivas',
      mensagem: `${params.nomePessoa} acumula ${params.faltasConsecutivas} faltas consecutivas no grupo ${params.nomeCelula}.`,
      urlDestino: `/celulas/${params.celulaId}`,
      entidadeOrigem: 'pessoas',
      entidadeOrigemId: params.pessoaId,
      metadados: {
        celula_id: params.celulaId,
        faltas_consecutivas: params.faltasConsecutivas,
      },
    });
  }
}

export const notificationService = new NotificationService();
