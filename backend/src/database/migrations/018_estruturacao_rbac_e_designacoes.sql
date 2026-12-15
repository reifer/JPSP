-- 018_estruturacao_rbac_e_designacoes.sql
-- Reestruturação RBAC (4 papéis), tabela de designações locais (FINANCEIRO, ESTUDOS) e marca Lighthouse

CREATE TABLE IF NOT EXISTS igreja_designacoes (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  igreja_id UUID NOT NULL REFERENCES igrejas_locais(id) ON DELETE CASCADE,
  pessoa_id UUID NOT NULL REFERENCES pessoas(id) ON DELETE CASCADE,
  tipo_designacao VARCHAR(30) NOT NULL CHECK (tipo_designacao IN ('FINANCEIRO', 'ESTUDOS')),
  ativo BOOLEAN NOT NULL DEFAULT TRUE,
  atribuido_por_usuario_id UUID REFERENCES usuarios(id) ON DELETE SET NULL,
  atribuido_em TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  revogado_em TIMESTAMPTZ
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_igreja_designacoes_ativo
  ON igreja_designacoes (igreja_id, pessoa_id, tipo_designacao)
  WHERE ativo = TRUE;

CREATE INDEX IF NOT EXISTS idx_igreja_designacoes_igreja_ativo
  ON igreja_designacoes (igreja_id, ativo);

CREATE INDEX IF NOT EXISTS idx_igreja_designacoes_pessoa_ativo
  ON igreja_designacoes (pessoa_id, ativo);

-- Migrar vínculos ativos de TESOUREIRO_LOCAL para igreja_designacoes (FINANCEIRO)
INSERT INTO igreja_designacoes (igreja_id, pessoa_id, tipo_designacao, ativo, atribuido_por_usuario_id, atribuido_em)
SELECT DISTINCT up.igreja_id, u.pessoa_id, 'FINANCEIRO', TRUE, up.atribuido_por_usuario_id, up.atribuido_em
FROM usuario_papeis up
INNER JOIN papeis p ON p.id = up.papel_id
INNER JOIN usuarios u ON u.id = up.usuario_id
WHERE p.codigo = 'TESOUREIRO_LOCAL'
  AND up.ativo = TRUE
  AND up.igreja_id IS NOT NULL
ON CONFLICT DO NOTHING;

-- Garantir papel base MEMBRO para usuários que possuíam TESOUREIRO_LOCAL ativo
INSERT INTO usuario_papeis (usuario_id, papel_id, presbiterio_id, igreja_id, celula_id, ativo)
SELECT DISTINCT up.usuario_id, pm.id, NULL::uuid, up.igreja_id, NULL::uuid, TRUE
FROM usuario_papeis up
INNER JOIN papeis pt ON pt.id = up.papel_id
CROSS JOIN papeis pm
WHERE pt.codigo = 'TESOUREIRO_LOCAL'
  AND pm.codigo = 'MEMBRO'
  AND up.ativo = TRUE
  AND up.igreja_id IS NOT NULL
  AND NOT EXISTS (
    SELECT 1 FROM usuario_papeis up2
    WHERE up2.usuario_id = up.usuario_id
      AND up2.papel_id = pm.id
      AND up2.igreja_id = up.igreja_id
      AND up2.ativo = TRUE
  );

-- Remover papéis extintos de usuario_papeis e papeis
DELETE FROM usuario_papeis
WHERE papel_id IN (
  SELECT id FROM papeis WHERE codigo IN ('DIRETORIA_PRESBITERIO', 'PROFESSOR_ENSINO', 'TESOUREIRO_LOCAL')
);

DELETE FROM papeis
WHERE codigo IN ('DIRETORIA_PRESBITERIO', 'PROFESSOR_ENSINO', 'TESOUREIRO_LOCAL');

-- Atualizar nome oficial do ministério do presbitério para Lighthouse
UPDATE presbiterios
SET nome_ministerio = 'Lighthouse Sistema de Gestão Ministerial'
WHERE nome_ministerio IS NULL
   OR nome_ministerio = 'Sistema Jovens PSP';
