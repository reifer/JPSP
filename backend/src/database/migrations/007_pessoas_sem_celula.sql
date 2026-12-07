-- Fase A3: Flag explícita de jovem sem vínculo de célula/grupo
ALTER TABLE pessoas
    ADD COLUMN IF NOT EXISTS sem_celula BOOLEAN NOT NULL DEFAULT FALSE;
