import cron, { type ScheduledTask } from 'node-cron';
import { CRON_LOCK_IDS, withCronAdvisoryLock } from '../../../shared/utils/cron-lock';
import { cleanupOrphanUploads } from '../uploads.routes';

export async function runOrphanUploadsCleanupJob(
  maxAgeMs = 24 * 60 * 60 * 1000
): Promise<{ scanned: number; deleted: number }> {
  return withCronAdvisoryLock(
    'OrphanUploadsCronJob',
    CRON_LOCK_IDS.ORPHAN_UPLOADS,
    () => cleanupOrphanUploads(maxAgeMs),
    () => ({ scanned: 0, deleted: 0 })
  );
}

export function startOrphanUploadsCronJob(): ScheduledTask {
  return cron.schedule(
    '30 3 * * *',
    async () => {
      try {
        const res = await runOrphanUploadsCleanupJob();
        if (res.deleted > 0) {
          console.log(`[OrphanUploadsCron] Limpeza concluída: ${res.deleted}/${res.scanned} arquivos órfãos removidos.`);
        }
      } catch (err) {
        console.error('[OrphanUploadsCron] Erro ao limpar uploads órfãos:', err);
      }
    },
    { timezone: 'America/Sao_Paulo' }
  );
}
