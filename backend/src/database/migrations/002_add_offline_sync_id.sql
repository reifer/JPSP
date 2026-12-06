-- Adiciona coluna de idempotência para sincronização offline de chamadas de células (PWA IndexedDB)
ALTER TABLE celula_reunioes
    ADD COLUMN IF NOT EXISTS offline_local_id UUID UNIQUE;
