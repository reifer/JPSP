# SDD-03: Módulo de Ensino (Estudos, Escolas/Turmas e Acompanhamento Pessoal Híbrido)

- **Projeto:** Lighthouse Sistema de Gestão Ministerial *(especificação fundacional originalmente redigida como `Sistema Jovens PSP`)*
- **Módulo:** Ensino (`/ensino`)
- **Stack Alvo:** Node.js + TypeScript + React + PostgreSQL
- **Dependências Obrigatórias:** `SDD-00` (`sdd-core-arquitetura.md`, `SDD.md`), `00-DB-SCHEMA-GLOBAL.md`, `01-SDD-PESSOAS.md` e `02-SDD-GRUPOS.md`
- **Status:** Pronto para Implementação na IDE

> [!NOTE] Alinhamento Vigente na `main` (Migrations `001`–`025` / Pós-`PR-15`)
> Na `main` consolidada (até a Migration `025`), prevalecem: marca **Lighthouse Sistema de Gestão Ministerial**, `PROFESSOR_ENSINO` e `DIRETORIA_PRESBITERIO` extintos do RBAC; `ADMIN_LOCAL` e designados locais `ESTUDOS` gerenciam estudos `LOCAL`; matrículas de turmas validadas por `igreja_id`; acompanhamentos protegidos por papel/escopo `allowedCelulaIds`; e criação/edição de estudos encapsulada em transação SQL com disparo de push pós-`COMMIT`.

---

## 1. Escopo e Regras de Negócio do Presbitério

O módulo de **Ensino** centraliza a formação bíblica, teológica e ministerial da juventude do Presbitério em três frentes operacionais distintas: **Estudos** (repositório independente de materiais e séries), **Escolas e Turmas** (estrutura acadêmica formal com hierarquia `Escola -> Turma -> Matrículas`) e **Acompanhamento Pessoal** (jornadas de mentoria e discipulado vinculadas às igrejas locais e células).

Na arquitetura multi-tenant do Presbitério, o módulo opera sob o padrão de **Escopo Híbrido (`PRESBITERIO` | `LOCAL`)**. Recursos com `escopo = 'PRESBITERIO'` são publicados pelo Pastor do Presbitério (`ADMIN_GLOBAL`) ou pela `DIRETORIA_PRESBITERIO` e ficam visíveis para todas as **13 igrejas locais**, permitindo que cada unidade inscreva seus jovens em trilhas globais sem perder o isolamento dos seus próprios cursos locais (`escopo = 'LOCAL'`).

### 1.1. Matriz de Visibilidade e Permissões por Papel

A autorização combina o `TenantGuard` (injeção obrigatória de `req.tenantIgrejaId` ou modo global `X-Context-Modo = PRESBITERIO`) com a regra híbrida de leitura `WHERE (escopo = 'PRESBITERIO') OR (escopo = 'LOCAL' AND igreja_id = :tenantIgrejaId)`.

| **Papel (`papeis.codigo`)** | **Escopo no Módulo** | **Estudos e Categorias** | **Escolas e Turmas** | **Matrículas e Chamadas** | **Acompanhamento Pessoal** |
| --- | --- | --- | --- | --- | --- |
| **`ADMIN_GLOBAL`** *(Pastor do Presbitério)* | Presbitério + 13 Igrejas | CRUD completo em `PRESBITERIO`; lê e gerencia registros `LOCAL` via `TenantSwitcher`. | CRUD de escolas e turmas `PRESBITERIO`; visualiza turmas das 13 igrejas. | Consolida matrículas de todas as 13 igrejas; gerencia turmas globais. | Visão consolidada de acompanhamentos e taxas de atraso nas 13 igrejas. |
| **`DIRETORIA_PRESBITERIO`** | Presbitério (`PRESBITERIO`) | CRUD de estudos/categorias `PRESBITERIO` (apoio administrativo global). | CRUD de escolas/turmas `PRESBITERIO`; leitura consolidada de turmas. | Gerencia matrículas em turmas `PRESBITERIO`. | Somente leitura consolidada. |
| **`ADMIN_LOCAL`** *(Líder da Juventude Local)* | Apenas sua `igreja_id` | CRUD completo em `LOCAL`; somente leitura em `PRESBITERIO` (`403` ao editar/excluir). | CRUD de escolas e turmas `LOCAL`; lê escolas/turmas `PRESBITERIO`. | Matricula jovens da sua `igreja_id` em turmas `LOCAL` e `PRESBITERIO`. | CRUD completo das jornadas de acompanhamento da sua `igreja_id`. |
| **`PROFESSOR_ENSINO`** | Turmas vinculadas na `igreja_id` | Somente leitura dos estudos vinculados às suas turmas e da igreja. | Lê turmas onde possui vínculo `papel = 'PROFESSOR'` em `ensino_turma_matriculas`. | Gerencia status de matrícula/progresso apenas nas turmas onde é `PROFESSOR`. | Sem acesso administrativo (exceto se também for `LIDER` em acompanhamento). |
| **`LIDER_CELULA`** | Apenas suas `celula_id` | Somente leitura de estudos `LOCAL` e `PRESBITERIO`. | Somente leitura das turmas em que membros da sua célula estão matriculados. | Somente leitura do progresso dos alunos pertencentes às suas células. | Lê e atualiza acompanhamentos vinculados à sua `celula_id` ou onde é `LIDER`. |
| **`TESOUREIRO_LOCAL`** | Apenas sua `igreja_id` | Sem acesso operacional. | Sem acesso operacional. | Sem acesso operacional. | Sem acesso operacional. |
| **`MEMBRO`** *(Jovem)* | Próprio `pessoa_id` | Lê estudos `PRESBITERIO` e `LOCAL` da sua igreja. | Visualiza turmas disponíveis e suas próprias matrículas/histórico. | Consulta própria matrícula e status (`ATIVO`, `CONCLUIDO`, `EVADIDO`). | Visualiza apenas acompanhamentos onde figura como `MEMBRO` ou `LIDER`. |

### 1.2. As Três Frentes Educacionais e Regras de Negócio

1. **Estudos (`ensino_estudos` e `ensino_estudo_categorias`):**
   - **Independência Estrutural:** Estudos podem ser publicados e gerenciados sem que exista nenhuma Escola ou Turma cadastrada (refletindo a operação observada em `Ensino.md`, onde 21 estudos das séries *Lighthouse* e *Doze+* operam de forma independente).
   - **Categorização Opcional:** O vínculo com `categoria_id` é opcional (`NULL` permitido). Categorias seguem o padrão híbrido (`PRESBITERIO` ou `LOCAL`), com unicidade de nome por escopo.
   - **Integração com Grupos/Células:** Um estudo pode ser consumido diretamente nas reuniões semanais das células (séries como *Lighthouse*), permitindo que líderes acessem o conteúdo HTML e anexos (`anexo_url`) pelo painel mobile antes do encontro.
2. **Escolas e Turmas (`ensino_escolas`, `ensino_turmas`, `ensino_turma_matriculas`):**
   - **Hierarquia Acadêmica Estrita:** Toda turma pertence obrigatoriamente a uma escola pai (`escola_id NOT NULL`). Uma turma `LOCAL` deve referenciar uma escola acessível pela igreja (`LOCAL` da mesma `igreja_id` ou escola `PRESBITERIO` instanciada localmente); uma turma `PRESBITERIO` referencia obrigatoriamente uma escola `PRESBITERIO`.
   - **Turno (`turno_enum`):** Suporta `NAO_DEFINIDO` (padrão), `MANHA`, `TARDE` e `NOITE`.
   - **Máquina de Estados da Turma (`status_turma_enum`):**
     - `PREPARANDO` *(padrão na criação)* — fase de planejamento e abertura de matrículas.
     - `EM_ANDAMENTO` — turma ativa em período letivo.
     - `PAUSADA` — suspensão temporária preservando matrículas.
     - `FINALIZADA` — encerramento do ciclo letivo; impede novas matrículas ativas e consolida concluintes.
   - **Matrículas Multi-Tenant (`ensino_turma_matriculas`):** Armazena explicitamente `igreja_id` junto a `(turma_id, pessoa_id)`. Quando um `ADMIN_LOCAL` inscreve um jovem em uma turma global (`escopo = 'PRESBITERIO'`), a coluna `igreja_id` registra de qual das 13 igrejas aquele aluno ou professor provém, permitindo ao `ADMIN_GLOBAL` acompanhar a participação por igreja e impedindo que uma igreja local altere ou remova matrículas de jovens de outra igreja.
3. **Acompanhamento Pessoal (`ensino_acompanhamentos` e `ensino_acompanhamento_participantes`):**
   - **Escopo Local e Sub-Escopo por Célula:** Acompanhamentos pertencem obrigatoriamente a uma `igreja_id` (`NOT NULL`), podendo opcionalmente ser vinculados a uma `celula_id` específica para que o `LIDER_CELULA` acompanhe os discipulados do seu núcleo.
   - **Distinção de Papéis:** Em `ensino_acompanhamento_participantes`, a mesma entidade `pessoas` conecta-se com papel explícito `LIDER` (orientador/mentor) ou `MEMBRO` (acompanhado/discípulo).
   - **Progresso e Detecção de Atraso:** `progresso_percentual` aceita valores de `0.00` a `100.00`. Quando `progresso_percentual = 100.00`, o status transita para `CONCLUIDO`. Quando `data_limite < CURRENT_DATE` e o status ainda está `EM_ANDAMENTO`, o sistema (via rotina diária ou avaliação em consulta) sinaliza o estado `ATRASADO`.

### 1.3. Preservação de Histórico em Transferências Inter-Igrejas

Conforme regra inegociável de `sdd-core-arquitetura.md`, quando um jovem é transferido da Igreja A para a Igreja B via `POST /api/v1/pessoas/:id/transferir`:

- Seu registro único em `pessoas` apenas atualiza `pessoas.igreja_id` para a Igreja B.
- Todas as matrículas anteriores em `ensino_turma_matriculas` (inclusive status `CONCLUIDO` em cursos locais ou do presbitério) permanecem intactas e vinculadas ao `pessoa_id` único, preservando integralmente o histórico acadêmico do jovem.
- Acompanhamentos pessoais ativos (`EM_ANDAMENTO`) na igreja de origem devem ser sinalizados para revisão ou encerramento pastoral durante a transferência.

### 1.4. Proteção contra Escrita Cross-Scope (`403 Forbidden`)

Qualquer requisição `POST`, `PUT`, `PATCH` ou `DELETE` sobre um estudo, categoria, escola ou turma com `escopo = 'PRESBITERIO'` disparada por usuário sem papel de nível `PRESBITERIO` (`ADMIN_GLOBAL` ou `DIRETORIA_PRESBITERIO`) deve ser rejeitada pelo backend com `403 Forbidden`. Da mesma forma, tentativas de matricular ou remover pessoas pertencentes a outra `igreja_id` por um `ADMIN_LOCAL` retornam `403 Forbidden`.

---

## 2. Modelagem de Dados Específica (PostgreSQL)

Todas as tabelas abaixo seguem integralmente o `00-DB-SCHEMA-GLOBAL.md`, utilizando `UUID` gerado por `gen_random_uuid()`, timestamps com fuso horário (`TIMESTAMPTZ`), constraints `CHECK` para garantia de escopo híbrido e *soft delete* via `deleted_at`.

### 2.1. Enums de Domínio do Módulo

Os enums `escopo_recurso_enum` (Core) e `turno_enum` (compartilhado com Grupos) são reutilizados sem duplicação; os demais pertencem ao domínio de Ensino:

```sql
-- Reutilizados do Core / Grupos:
-- CREATE TYPE escopo_recurso_enum AS ENUM ('PRESBITERIO', 'LOCAL');
-- CREATE TYPE turno_enum AS ENUM ('NAO_DEFINIDO', 'MANHA', 'TARDE', 'NOITE');

CREATE TYPE status_turma_enum AS ENUM ('PREPARANDO', 'EM_ANDAMENTO', 'PAUSADA', 'FINALIZADA');
CREATE TYPE papel_turma_enum AS ENUM ('ALUNO', 'PROFESSOR');
CREATE TYPE status_matricula_enum AS ENUM ('ATIVO', 'CONCLUIDO', 'EVADIDO');
CREATE TYPE status_acompanhamento_enum AS ENUM ('EM_ANDAMENTO', 'CONCLUIDO', 'ATRASADO');
CREATE TYPE papel_acompanhamento_enum AS ENUM ('LIDER', 'MEMBRO');
```

### 2.2. Tabelas, Constraints e Índices

```sql
-- 1. Categorias de Estudos (Híbrida: PRESBITERIO | LOCAL)
CREATE TABLE ensino_estudo_categorias (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    escopo escopo_recurso_enum NOT NULL DEFAULT 'LOCAL',
    presbiterio_id UUID REFERENCES presbiterios(id) ON DELETE CASCADE,
    igreja_id UUID REFERENCES igrejas_locais(id) ON DELETE CASCADE,
    nome VARCHAR(100) NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    deleted_at TIMESTAMPTZ,
    CONSTRAINT chk_estudo_cat_escopo CHECK (
        (escopo = 'PRESBITERIO' AND presbiterio_id IS NOT NULL AND igreja_id IS NULL) OR
        (escopo = 'LOCAL' AND igreja_id IS NOT NULL)
    )
);

CREATE UNIQUE INDEX uq_ensino_estudo_cat_local
    ON ensino_estudo_categorias(igreja_id, LOWER(nome))
    WHERE escopo = 'LOCAL' AND deleted_at IS NULL;

CREATE UNIQUE INDEX uq_ensino_estudo_cat_presb
    ON ensino_estudo_categorias(presbiterio_id, LOWER(nome))
    WHERE escopo = 'PRESBITERIO' AND deleted_at IS NULL;

-- 2. Estudos / Materiais Formativos (Híbrida: PRESBITERIO | LOCAL)
CREATE TABLE ensino_estudos (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    escopo escopo_recurso_enum NOT NULL DEFAULT 'LOCAL',
    presbiterio_id UUID REFERENCES presbiterios(id) ON DELETE CASCADE,
    igreja_id UUID REFERENCES igrejas_locais(id) ON DELETE CASCADE,
    categoria_id UUID REFERENCES ensino_estudo_categorias(id) ON DELETE SET NULL,
    titulo VARCHAR(255) NOT NULL,
    conteudo_html TEXT,
    anexo_url TEXT,
    criado_por_usuario_id UUID REFERENCES usuarios(id) ON DELETE SET NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    deleted_at TIMESTAMPTZ,
    CONSTRAINT chk_estudo_escopo CHECK (
        (escopo = 'PRESBITERIO' AND presbiterio_id IS NOT NULL AND igreja_id IS NULL) OR
        (escopo = 'LOCAL' AND igreja_id IS NOT NULL)
    )
);

CREATE INDEX idx_ensino_estudos_escopo
    ON ensino_estudos(escopo, igreja_id, presbiterio_id)
    WHERE deleted_at IS NULL;

-- 3. Escolas / Cursos-Mãe (Híbrida: PRESBITERIO | LOCAL)
CREATE TABLE ensino_escolas (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    escopo escopo_recurso_enum NOT NULL DEFAULT 'LOCAL',
    presbiterio_id UUID REFERENCES presbiterios(id) ON DELETE CASCADE,
    igreja_id UUID REFERENCES igrejas_locais(id) ON DELETE CASCADE,
    nome VARCHAR(150) NOT NULL,
    descricao TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    deleted_at TIMESTAMPTZ,
    CONSTRAINT chk_escola_escopo CHECK (
        (escopo = 'PRESBITERIO' AND presbiterio_id IS NOT NULL AND igreja_id IS NULL) OR
        (escopo = 'LOCAL' AND igreja_id IS NOT NULL)
    )
);

CREATE INDEX idx_ensino_escolas_escopo
    ON ensino_escolas(escopo, igreja_id, presbiterio_id)
    WHERE deleted_at IS NULL;

-- 4. Turmas (Híbrida: PRESBITERIO | LOCAL)
CREATE TABLE ensino_turmas (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    escopo escopo_recurso_enum NOT NULL DEFAULT 'LOCAL',
    presbiterio_id UUID REFERENCES presbiterios(id) ON DELETE CASCADE,
    igreja_id UUID REFERENCES igrejas_locais(id) ON DELETE CASCADE,
    escola_id UUID NOT NULL REFERENCES ensino_escolas(id) ON DELETE RESTRICT,
    nome VARCHAR(150) NOT NULL,
    turno turno_enum NOT NULL DEFAULT 'NAO_DEFINIDO',
    status status_turma_enum NOT NULL DEFAULT 'PREPARANDO',
    descricao TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    deleted_at TIMESTAMPTZ,
    CONSTRAINT chk_turma_escopo CHECK (
        (escopo = 'PRESBITERIO' AND presbiterio_id IS NOT NULL AND igreja_id IS NULL) OR
        (escopo = 'LOCAL' AND igreja_id IS NOT NULL)
    )
);

CREATE INDEX idx_ensino_turmas_escola
    ON ensino_turmas(escola_id, status)
    WHERE deleted_at IS NULL;

CREATE INDEX idx_ensino_turmas_escopo
    ON ensino_turmas(escopo, igreja_id, presbiterio_id)
    WHERE deleted_at IS NULL;

-- 5. Matrículas em Turmas (N:N entre ensino_turmas e pessoas, com tenant do aluno)
CREATE TABLE ensino_turma_matriculas (
    turma_id UUID NOT NULL REFERENCES ensino_turmas(id) ON DELETE CASCADE,
    pessoa_id UUID NOT NULL REFERENCES pessoas(id) ON DELETE CASCADE,
    igreja_id UUID NOT NULL REFERENCES igrejas_locais(id) ON DELETE RESTRICT,
    papel papel_turma_enum NOT NULL DEFAULT 'ALUNO',
    status_matricula status_matricula_enum NOT NULL DEFAULT 'ATIVO',
    matriculado_em TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    PRIMARY KEY (turma_id, pessoa_id)
);

CREATE INDEX idx_ensino_matriculas_igreja
    ON ensino_turma_matriculas(igreja_id, turma_id);

CREATE INDEX idx_ensino_matriculas_pessoa
    ON ensino_turma_matriculas(pessoa_id, status_matricula);

-- 6. Acompanhamento Pessoal / Discipulado (Estritamente LOCAL, com sub-escopo opcional de célula)
CREATE TABLE ensino_acompanhamentos (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    igreja_id UUID NOT NULL REFERENCES igrejas_locais(id) ON DELETE CASCADE,
    celula_id UUID REFERENCES celulas(id) ON DELETE SET NULL,
    titulo VARCHAR(200) NOT NULL,
    progresso_percentual NUMERIC(5,2) NOT NULL DEFAULT 0.00
        CHECK (progresso_percentual BETWEEN 0 AND 100),
    data_limite DATE,
    status status_acompanhamento_enum NOT NULL DEFAULT 'EM_ANDAMENTO',
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    deleted_at TIMESTAMPTZ
);

CREATE INDEX idx_ensino_acomp_igreja
    ON ensino_acompanhamentos(igreja_id, status)
    WHERE deleted_at IS NULL;

CREATE INDEX idx_ensino_acomp_celula
    ON ensino_acompanhamentos(celula_id)
    WHERE celula_id IS NOT NULL AND deleted_at IS NULL;

-- 7. Participantes do Acompanhamento Pessoal (LIDER vs. MEMBRO)
CREATE TABLE ensino_acompanhamento_participantes (
    acompanhamento_id UUID NOT NULL REFERENCES ensino_acompanhamentos(id) ON DELETE CASCADE,
    pessoa_id UUID NOT NULL REFERENCES pessoas(id) ON DELETE CASCADE,
    papel papel_acompanhamento_enum NOT NULL,
    PRIMARY KEY (acompanhamento_id, pessoa_id, papel)
);
```

### 2.3. Regras de Soft Delete e Auditoria (`audit_logs`)

- **Soft Delete Obrigatório:** Nenhuma exclusão de `ensino_estudo_categorias`, `ensino_estudos`, `ensino_escolas`, `ensino_turmas` ou `ensino_acompanhamentos` executa `DELETE` físico; todas preenchem `deleted_at = NOW()`.
- **Integridade na Exclusão de Escola:** A FK `escola_id` em `ensino_turmas` utiliza `ON DELETE RESTRICT`. Na camada de serviço, uma escola não pode ser arquivada (`deleted_at`) enquanto possuir turmas ativas (`deleted_at IS NULL`), retornando `409 Conflict`.
- **Trilha Imutável em `audit_logs`:** Todas as operações de criação, edição, mudança de status, matrícula/desmatrícula e arquivamento gravam na tabela central `audit_logs` (`entidade`, `entidade_id`, `acao`, `dados_anteriores`, `dados_novos`, `usuario_id`, `igreja_id`, `presbiterio_id`, `ip_address`).

---

## 3. Contratos de API (REST)

Todas as rotas exigem `Authorization: Bearer <access_token>` e passam pelo `TenantGuard` (com leitura de `X-Context-Igreja-Id` e `X-Context-Modo`).

### 3.1. Catálogo de Endpoints

| **Método** | **Rota** | **Descrição** | **Permissões Exigidas** |
| --- | --- | --- | --- |
| `GET` | `/api/v1/ensino/estudos/categorias` | Lista categorias de estudos (`PRESBITERIO` + `LOCAL`). | `ADMIN_GLOBAL`, `DIRETORIA_PRESBITERIO`, `ADMIN_LOCAL`, `PROFESSOR_ENSINO`, `LIDER_CELULA`, `MEMBRO` |
| `POST` | `/api/v1/ensino/estudos/categorias` | Cria categoria (`PRESBITERIO` ou `LOCAL`). | `ADMIN_GLOBAL`, `DIRETORIA_PRESBITERIO` (ambos escopos); `ADMIN_LOCAL` (apenas `LOCAL`) |
| `DELETE` | `/api/v1/ensino/estudos/categorias/:id` | Arquiva categoria (soft delete). | Mesma regra de escopo do `POST` |
| `GET` | `/api/v1/ensino/estudos` | Lista estudos paginados com busca, filtro por categoria e ordenação. | Todos os papéis autenticados do módulo |
| `POST` | `/api/v1/ensino/estudos` | Cria novo estudo (conteúdo HTML e/ou anexo). | `ADMIN_GLOBAL`, `DIRETORIA_PRESBITERIO`, `ADMIN_LOCAL` (respeitando escopo) |
| `GET` | `/api/v1/ensino/estudos/:id` | Detalha um estudo (conteúdo completo e anexos). | Todos os papéis autenticados (visibilidade híbrida) |
| `PATCH` | `/api/v1/ensino/estudos/:id` | Atualiza estudo existente. | `ADMIN_GLOBAL`, `DIRETORIA_PRESBITERIO` (`PRESBITERIO`/`LOCAL`); `ADMIN_LOCAL` (`LOCAL`) |
| `DELETE` | `/api/v1/ensino/estudos/:id` | Arquiva estudo (`deleted_at`). | Mesma regra de escopo do `PATCH` |
| `GET` | `/api/v1/ensino/escolas` | Lista escolas (`PRESBITERIO` + `LOCAL`). | Todos os papéis autenticados do módulo |
| `POST` | `/api/v1/ensino/escolas` | Cria nova escola. | `ADMIN_GLOBAL`, `DIRETORIA_PRESBITERIO`, `ADMIN_LOCAL` (respeitando escopo) |
| `PATCH` | `/api/v1/ensino/escolas/:id` | Atualiza dados da escola. | Mesma regra de escopo do `POST` |
| `DELETE` | `/api/v1/ensino/escolas/:id` | Arquiva escola (bloqueia com `409` se houver turmas ativas). | Mesma regra de escopo do `POST` |
| `GET` | `/api/v1/ensino/turmas` | Lista turmas paginadas com filtros (`escola_id`, `status`, `turno`, `escopo`). | Todos os papéis autenticados do módulo |
| `POST` | `/api/v1/ensino/turmas` | Cria turma vinculada a uma escola. | `ADMIN_GLOBAL`, `DIRETORIA_PRESBITERIO`, `ADMIN_LOCAL` (respeitando escopo) |
| `GET` | `/api/v1/ensino/turmas/:id` | Detalha turma, escola pai e resumo de matrículas. | Todos os papéis autenticados (com escopo) |
| `PATCH` | `/api/v1/ensino/turmas/:id` | Atualiza turma ou transiciona `status`. | `ADMIN_GLOBAL`, `DIRETORIA_PRESBITERIO`, `ADMIN_LOCAL` (respeitando escopo) |
| `DELETE` | `/api/v1/ensino/turmas/:id` | Arquiva turma (`deleted_at`). | Mesma regra de escopo do `PATCH` |
| `GET` | `/api/v1/ensino/turmas/:id/matriculas` | Lista alunos e professores da turma (filtrado por `igreja_id` para locais em turmas globais). | `ADMIN_GLOBAL`, `DIRETORIA_PRESBITERIO`, `ADMIN_LOCAL`, `PROFESSOR_ENSINO` (se professor da turma), `LIDER_CELULA` (apenas membros da célula) |
| `POST` | `/api/v1/ensino/turmas/:id/matriculas` | Matricula pessoa(s) na turma (`ALUNO` ou `PROFESSOR`). | `ADMIN_GLOBAL`, `DIRETORIA_PRESBITERIO`, `ADMIN_LOCAL` (apenas pessoas da própria `igreja_id`) |
| `PATCH` | `/api/v1/ensino/turmas/:id/matriculas/:pessoaId` | Atualiza `papel` ou `status_matricula` (`ATIVO`, `CONCLUIDO`, `EVADIDO`). | `ADMIN_GLOBAL`, `DIRETORIA_PRESBITERIO`, `ADMIN_LOCAL` (própria igreja), `PROFESSOR_ENSINO` (turma vinculada) |
| `DELETE` | `/api/v1/ensino/turmas/:id/matriculas/:pessoaId` | Remove vínculo de matrícula da turma. | `ADMIN_GLOBAL`, `DIRETORIA_PRESBITERIO`, `ADMIN_LOCAL` (própria igreja) |
| `GET` | `/api/v1/ensino/acompanhamentos` | Lista jornadas de acompanhamento pessoal (filtros: `status`, `celula_id`, `q`). | `ADMIN_GLOBAL`, `DIRETORIA_PRESBITERIO`, `ADMIN_LOCAL`, `LIDER_CELULA` (suas células), `MEMBRO` (onde participa) |
| `POST` | `/api/v1/ensino/acompanhamentos` | Cria novo acompanhamento com líderes (`LIDER`) e acompanhados (`MEMBRO`). | `ADMIN_GLOBAL`, `ADMIN_LOCAL`, `LIDER_CELULA` (apenas na sua `celula_id`) |
| `GET` | `/api/v1/ensino/acompanhamentos/:id` | Detalha acompanhamento, participantes e progresso. | Mesma regra de leitura da listagem |
| `PATCH` | `/api/v1/ensino/acompanhamentos/:id` | Atualiza título, `progresso_percentual`, `data_limite`, `status` ou participantes. | `ADMIN_GLOBAL`, `ADMIN_LOCAL`, `LIDER_CELULA` (se `celula_id` permitida ou se for `LIDER`) |
| `DELETE` | `/api/v1/ensino/acompanhamentos/:id` | Arquiva acompanhamento (`deleted_at`). | `ADMIN_GLOBAL`, `ADMIN_LOCAL` |

### 3.2. Schemas de Validação (Zod / TypeScript)

```typescript
import { z } from 'zod';

export const escopoRecursoSchema = z.enum(['PRESBITERIO', 'LOCAL']);
export const turnoSchema = z.enum(['NAO_DEFINIDO', 'MANHA', 'TARDE', 'NOITE']);
export const statusTurmaSchema = z.enum(['PREPARANDO', 'EM_ANDAMENTO', 'PAUSADA', 'FINALIZADA']);
export const papelTurmaSchema = z.enum(['ALUNO', 'PROFESSOR']);
export const statusMatriculaSchema = z.enum(['ATIVO', 'CONCLUIDO', 'EVADIDO']);
export const statusAcompanhamentoSchema = z.enum(['EM_ANDAMENTO', 'CONCLUIDO', 'ATRASADO']);
export const papelAcompanhamentoSchema = z.enum(['LIDER', 'MEMBRO']);

// Paginação e Query Padrão
export const ensinoListQuerySchema = z.object({
  q: z.string().trim().max(150).optional(),
  escopo: escopoRecursoSchema.optional(),
  page: z.coerce.number().int().min(1).default(1),
  per_page: z.coerce.number().int().refine((v) => [20, 50, 100, 200].includes(v), {
    message: 'per_page deve ser 20, 50, 100 ou 200',
  }).default(20),
  sort_by: z.string().optional(),
  sort_dir: z.enum(['asc', 'desc']).default('desc'),
});

// 1. Estudos e Categorias
export const createEstudoCategoriaSchema = z.object({
  escopo: escopoRecursoSchema.default('LOCAL'),
  nome: z.string().trim().min(2).max(100),
});

export const createEstudoSchema = z.object({
  escopo: escopoRecursoSchema.default('LOCAL'),
  categoria_id: z.string().uuid().nullable().optional(),
  titulo: z.string().trim().min(3).max(255),
  conteudo_html: z.string().nullable().optional(),
  anexo_url: z.string().url().nullable().optional(),
});

export const updateEstudoSchema = createEstudoSchema.omit({ escopo: true }).partial();

// 2. Escolas e Turmas
export const createEscolaSchema = z.object({
  escopo: escopoRecursoSchema.default('LOCAL'),
  nome: z.string().trim().min(2).max(150),
  descricao: z.string().trim().max(2000).nullable().optional(),
});

export const updateEscolaSchema = createEscolaSchema.omit({ escopo: true }).partial();

export const createTurmaSchema = z.object({
  escopo: escopoRecursoSchema.default('LOCAL'),
  escola_id: z.string().uuid(),
  nome: z.string().trim().min(2).max(150),
  turno: turnoSchema.default('NAO_DEFINIDO'),
  status: statusTurmaSchema.default('PREPARANDO'),
  descricao: z.string().trim().max(2000).nullable().optional(),
});

export const updateTurmaSchema = createTurmaSchema.omit({ escopo: true, escola_id: true }).partial();

// 3. Matrículas
export const createMatriculaSchema = z.object({
  pessoa_id: z.string().uuid(),
  papel: papelTurmaSchema.default('ALUNO'),
});

export const updateMatriculaSchema = z.object({
  papel: papelTurmaSchema.optional(),
  status_matricula: statusMatriculaSchema.optional(),
}).refine((data) => data.papel !== undefined || data.status_matricula !== undefined, {
  message: 'Informe ao menos papel ou status_matricula para atualização',
});

// 4. Acompanhamento Pessoal
export const participanteAcompanhamentoSchema = z.object({
  pessoa_id: z.string().uuid(),
  papel: papelAcompanhamentoSchema,
});

export const createAcompanhamentoSchema = z.object({
  celula_id: z.string().uuid().nullable().optional(),
  titulo: z.string().trim().min(3).max(200),
  progresso_percentual: z.number().min(0).max(100).default(0),
  data_limite: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable().optional(),
  participantes: z.array(participanteAcompanhamentoSchema).min(1),
}).refine(
  (data) => data.participantes.some((p) => p.papel === 'MEMBRO'),
  { message: 'O acompanhamento deve possuir ao menos um participante com papel MEMBRO' }
);

export const updateAcompanhamentoSchema = z.object({
  celula_id: z.string().uuid().nullable().optional(),
  titulo: z.string().trim().min(3).max(200).optional(),
  progresso_percentual: z.number().min(0).max(100).optional(),
  data_limite: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable().optional(),
  status: statusAcompanhamentoSchema.optional(),
  participantes: z.array(participanteAcompanhamentoSchema).min(1).optional(),
});
```

### 3.3. Padrão de Respostas de Sucesso e Erro

- **`200 OK` / `201 Created`:** Retorno padronizado com `{ data, meta?: { page, per_page, total, total_pages } }`.
- **`400 Bad Request`:** Falha de validação Zod (ex.: `progresso_percentual > 100`, acompanhamento sem participante `MEMBRO`, `per_page` inválido).
- **`403 Forbidden`:** Tentativa de usuário local editar/excluir recurso `escopo = 'PRESBITERIO'`, matricular pessoa de outra `igreja_id` ou acessar acompanhamento de célula não autorizada.
- **`404 Not Found`:** Registro inexistente ou já arquivado (`deleted_at IS NOT NULL`) fora do escopo visível.
- **`409 Conflict`:** Categoria duplicada no mesmo escopo, pessoa já matriculada na mesma turma (`PRIMARY KEY (turma_id, pessoa_id)`), tentativa de matricular em turma com status `FINALIZADA` ou tentativa de arquivar escola com turmas ativas.

---

## 4. Especificação de Frontend (UI/UX em React + TypeScript)

### 4.1. Mapa de Rotas, Abas e Melhorias de Usabilidade

Para eliminar a ambiguidade terminológica identificada em `Ensino.md` (onde o botão de Acompanhamento Pessoal também se chamava *"Criar turma"*), a interface separa explicitamente os rótulos e padroniza a barra de ferramentas (paginação `20/50/100/200`, ordenação, exportação CSV/XLSX e seletor de colunas) em todas as sub-abas.

| **Rota React** | **Aba / Submódulo** | **Componentes e Funcionalidades Principais** |
| --- | --- | --- |
| `/ensino/estudos` | **Estudos** | Tabela ordenável (`Título`, `Categoria`, `Escopo`, `Criado em`), filtro por categoria e busca textual, badge `Presbitério` vs. `Local`, drawer/modal de leitura rica (HTML + download de anexo) e formulário `+ Adicionar estudo`. |
| `/ensino/escolas` | **Escolas** | Listagem de escolas/cursos-mãe com contagem de turmas vinculadas, filtro de escopo (`Todas`, `Presbitério`, `Local`) e modal de cadastro/edição. |
| `/ensino/turmas` | **Turmas** | Listagem paginada e ordenável (`Nome`, `Escola`, `Turno`, `Status`, `Escopo`), painel integrado/modal `Criar turma` e tela interna `/ensino/turmas/:id` com abas de **Alunos**, **Professores** e **Matricular Jovens**. |
| `/ensino/acompanhamentos` | **Acompanhamento Pessoal** | Listagem com colunas `Título`, `Célula`, `Líderes`, `Acompanhados`, `Progresso` (barra percentual), `Prazo` e `Status` (`EM_ANDAMENTO`, `CONCLUIDO`, `ATRASADO`), com botão primário claro **`+ Novo Acompanhamento`**. |

### 4.2. Comportamento do Seletor de Contexto (`Presbitério` vs. `Igreja Local`)

1. **Modo `Visão Presbitério` (`ADMIN_GLOBAL` com `X-Context-Modo = PRESBITERIO`):**
   - O botão de criação permite escolher `Escopo: Presbitério (Global)` ao publicar novos estudos, escolas ou turmas.
   - A aba de **Turmas** exibe indicadores consolidados de matrículas por igreja (ex.: *"42 jovens inscritos de 9 igrejas"*).
   - A aba de **Acompanhamento Pessoal** exibe visão agregada com filtro por igreja local.
2. **Modo `Igreja Local` (`ADMIN_LOCAL` ou `ADMIN_GLOBAL` em suporte a uma unidade):**
   - Estudos, escolas e turmas com `escopo = 'PRESBITERIO'` aparecem com o badge **`Global / Presbitério`** e botões de edição/exclusão ocultos para usuários locais.
   - Em uma turma global (`PRESBITERIO`), o botão **`Matricular Jovem da Igreja`** abre um autocomplete assíncrono filtrado exclusivamente pelos jovens da `igreja_id` ativa.

### 4.3. Regras de Responsividade Mobile-First (`< 768px`)

- **Leitura de Estudos em Célula:** Em telas móveis, a tela de estudo prioriza tipografia legível, largura fluida de conteúdo HTML e botão de ação fixa para abrir/baixar anexo PDF com alvo de toque mínimo de `44px`.
- **Conversão de Tabelas em Cards:** Nas rotas `/ensino/turmas` e `/ensino/acompanhamentos`, as linhas da tabela convertem-se em cards empilhados exibindo título, badge de status/escopo, barra de progresso e ações rápidas em menu contextual.
- **Atualização Rápida de Progresso:** Líderes de célula podem ajustar `progresso_percentual` em acompanhamentos diretamente no card via controle deslizante ou incremento de etapas, sem exigir navegação profunda.

---

## 5. Checklist de Tarefas Atômicas (Execução na IDE)

Execute as tarefas abaixo estritamente nesta sequência, validando `tsc --noEmit` e testes antes de avançar para a camada seguinte.

### Fase 1: Database (PostgreSQL Migrations & Seeds)

1. **Task 01 — Migration do Módulo de Ensino:** Criar `004_init_ensino_schema.sql` (após Core, Pessoas e Grupos) contendo os 5 novos enums (`status_turma_enum`, `papel_turma_enum`, `status_matricula_enum`, `status_acompanhamento_enum`, `papel_acompanhamento_enum`), as 7 tabelas (`ensino_estudo_categorias`, `ensino_estudos`, `ensino_escolas`, `ensino_turmas`, `ensino_turma_matriculas`, `ensino_acompanhamentos`, `ensino_acompanhamento_participantes`), constraints `CHECK` de escopo e índices parciais.
2. **Task 02 — Seed Inicial de Ensino:** Atualizar o script de seed para popular categorias e estudos iniciais de exemplo no escopo `PRESBITERIO` (ex.: série *Lighthouse*).

### Fase 2: Repository (Camada de Acesso a Dados)

3. **Task 03 — EstudoRepository (`src/modules/ensino/repositories/estudo.repository.ts`):** Implementar CRUD com filtro híbrido `(escopo = 'PRESBITERIO') OR (escopo = 'LOCAL' AND igreja_id = :tenantIgrejaId)`, paginação, busca textual e soft delete.
4. **Task 04 — EscolaTurmaRepository (`src/modules/ensino/repositories/escola-turma.repository.ts`):** Implementar queries de escolas, turmas e `ensino_turma_matriculas` (incluindo contagem de alunos por `igreja_id` no modo `PRESBITERIO` e filtro por `allowedCelulaIds` para `LIDER_CELULA`).
5. **Task 05 — AcompanhamentoRepository (`src/modules/ensino/repositories/acompanhamento.repository.ts`):** Implementar CRUD de `ensino_acompanhamentos` e sincronização transacional de `ensino_acompanhamento_participantes` com filtro por `igreja_id`, `celula_id` e `pessoa_id`.

### Fase 3: Service (Regras de Negócio, Escopo e Auditoria)

6. **Task 06 — EstudoService:** Implementar validação de escopo (`403` se usuário local tentar mutar recurso `PRESBITERIO`), checagem de unicidade de categoria (`409`) e registro em `audit_logs`.
7. **Task 07 — EscolaTurmaService:** Implementar regras de bloqueio de arquivamento de escola com turmas ativas (`409`), transição de estados da turma, validação cross-tenant de matrícula (garantindo que `ADMIN_LOCAL` matricule apenas pessoas da sua `igreja_id`) e registro em `audit_logs`.
8. **Task 08 — AcompanhamentoService e Job de Atraso:** Implementar cálculo automático de transição para `CONCLUIDO` ao atingir `100.00%`, detecção de `ATRASADO` quando `data_limite < CURRENT_DATE`, e atualização automática via job diário.

### Fase 4: Controller & Routes (API REST + Zod + Guards)

9. **Task 09 — Schemas Zod (`ensino.schemas.ts`):** Implementar todos os schemas da Seção 3.2 com tipagem exportada para uso compartilhado.
10. **Task 10 — Controllers e Rotas (`/api/v1/ensino/*`):** Conectar Estudos, Categorias, Escolas, Turmas, Matrículas e Acompanhamentos aplicando `TenantGuard` e `RoleGuard`.

### Fase 5: Testes Automatizados (Unitários & Integração)

11. **Task 11 — Testes de Segurança Híbrida e Multi-Tenant:** Validar que `ADMIN_LOCAL` lê estudos/turmas `PRESBITERIO`, recebe `403` ao tentar editar/excluir recursos `PRESBITERIO`, não vê turmas/acompanhamentos `LOCAL` de outra igreja e não consegue matricular jovem de outra `igreja_id`.
12. **Task 12 — Testes de Regras de Domínio:** Testar bloqueio de exclusão de escola com turmas (`409`), bloqueio de matrícula em turma `FINALIZADA` (`409`), preservação de matrículas após transferência de igreja e transição automática para `CONCLUIDO` / `ATRASADO` em acompanhamentos.

### Fase 6: Frontend (React + TypeScript + Mobile-First)

13. **Task 13 — API Client e Hooks React Query:** Criar `ensinoApi.ts` e hooks para Estudos, Escolas, Turmas, Matrículas e Acompanhamentos integrados aos headers do `TenantSwitcher`.
14. **Task 14 — Telas de Estudos e Escolas:** Implementar `/ensino/estudos` (com leitor HTML responsivo e gestão de categorias) e `/ensino/escolas` com badges de escopo (`Presbitério` vs. `Local`).
15. **Task 15 — Telas de Turmas e Matrículas:** Implementar `/ensino/turmas` (padronizada com paginação/ordenação/exportação) e `/ensino/turmas/:id` com busca assíncrona de jovens da igreja para matrícula em turmas locais ou do Presbitério.
16. **Task 16 — Tela de Acompanhamento Pessoal:** Implementar `/ensino/acompanhamentos` com botão `+ Novo Acompanhamento`, seleção de `LIDER` e `MEMBRO`, barra de progresso e layout em cards no mobile (`< 768px`).
