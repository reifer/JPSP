import type { ScheduledTask } from 'node-cron';
import { app } from './app';
import { env } from './config/env';
import { pool } from './config/database';
import { startAniversariantesCronJob } from './modules/pessoas/jobs/aniversariantes.cron';
import { startCelulaHealthCronJob } from './modules/grupos/jobs/celula-health.cron';
import { startReunioesPendentesCronJob } from './modules/grupos/jobs/reunioes-pendentes.cron';
import { startAcompanhamentosCronJob } from './modules/ensino/jobs/acompanhamento-atraso.cron';
import { startEstudosNaoLidosCronJob } from './modules/ensino/jobs/estudos-nao-lidos.cron';
import { startAgendaLembretesCronJob } from './modules/agenda/jobs/agenda-lembretes.cron';
import { startOrphanUploadsCronJob } from './modules/uploads/jobs/orphan-uploads.cron';

const cronTasks: ScheduledTask[] = [];
let shuttingDown = false;

const server = app.listen(env.PORT, () => {
  console.log(`[JPSP API] Servidor rodando na porta ${env.PORT} (${env.NODE_ENV})`);
  cronTasks.push(
    startAniversariantesCronJob(),
    startCelulaHealthCronJob(),
    startReunioesPendentesCronJob(),
    startAcompanhamentosCronJob(),
    startEstudosNaoLidosCronJob(),
    startAgendaLembretesCronJob(),
    startOrphanUploadsCronJob()
  );
});

async function shutdown(signal: string): Promise<void> {
  if (shuttingDown) return;
  shuttingDown = true;

  console.log(`[JPSP API] Encerrando (${signal})...`);

  const forceExitTimer = setTimeout(() => {
    console.error('[JPSP API] Timeout no shutdown gracioso, forçando saída.');
    process.exit(1);
  }, 10_000);
  forceExitTimer.unref();

  try {
    await Promise.allSettled(cronTasks.map((task) => Promise.resolve(task.stop())));

    server.closeIdleConnections?.();
    await new Promise<void>((resolve) => {
      server.close(() => resolve());
    });

    await pool.end().catch((err) => {
      console.error('[JPSP API] Erro ao encerrar pool:', err);
    });
  } finally {
    clearTimeout(forceExitTimer);
    process.exit(0);
  }
}

process.on('SIGTERM', () => void shutdown('SIGTERM'));
process.on('SIGINT', () => void shutdown('SIGINT'));
