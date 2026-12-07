# Ajustes.md (v5) — Especificação Técnica e Plano em Fases (Ciclo de Vida de Pessoas, Branding Contextual, Igreja vs. Ministério e Foto de Perfil)

Este documento consolida os ajustes evolutivos do **Sistema Jovens PSP**. As Fases **A1 a A10** foram concluídas e validadas; as novas **Fases A11 a A13** cobrem: (1) ciclo de vida de Pessoas (Desativar/Reativar vs. Excluir Definitivamente + transferência entre células da mesma igreja), (2) upload seguro e exibição de foto de perfil por usuário/pessoa, (3) separação clara entre Igreja e Ministério/Grupo de Jovens em `/igrejas` e branding contextual no cabeçalho por perfil, e (4) testes automatizados e validação final (`T26`–`T33`).

---

## Resumo das Fases

| Fase | Nome | Status | Escopo Principal | Dependência |
| :--- | :--- | :--- | :--- | :--- |
| **Fase A1** | Banco de Dados (Prisma/SQL) e Variáveis de Ambiente | **Concluída** | Mapeamento `mustChangePassword`, `senha_redefinida_em`, categorias padrão e `RESEND_*` | Nenhuma |
| **Fase A2** | Backend Auth — Recuperação via Resend e Troca Obrigatória | **Concluída** | `POST /auth/forgot-password` (rate limit, senha provisória, Resend), `change-password` e `PASSWORD_CHANGE_REQUIRED` | Fase A1 |
| **Fase A3** | Backend Core & Grupos — CRUD de Igrejas e Células por Igreja | **Concluída** | CRUD `/api/v1/igrejas`, criação de células por `LIDER_CELULA` e coluna `sem_celula` | Fase A1 |
| **Fase A4** | Backend Pessoas — Categoria, Igreja, Célula e Hierarquia RBAC | **Concluída** | Validação estrita de `categoriaPessoa`, `perfilAcesso`, `igrejaId` e `celulaId`/`semCelula` | Fases A1 e A3 |
| **Fase A5** | Frontend — Login, Resend, Seletor Dinâmico, Igrejas e `/pessoas/novo` | **Concluída** | Olho de senha (`>= 44px`), fluxo Resend, `TenantSwitcher` dinâmico, `/igrejas` e `/pessoas/novo` | Fases A2–A4 |
| **Fase A7** | Correções Críticas de Runtime, Resend Logs, VAPID e Code-Splitting | **Concluída** | Fix `chk_celula_cat_sistema` em modo `PRESBITERIO`, logs/erro do Resend, `VAPID_SUBJECT` (`mailto:`) e `React.lazy`/`manualChunks` | Fases A2 e A5 |
| **Fase A8** | Desbloqueio Visão Presbitério & Lacunas CRUD no Backend | **Concluída** | `POST /celulas` aceitando `igrejaId` para `ADMIN_GLOBAL` + endpoints faltantes (`GET /igrejas/:id`, `PATCH/DELETE` taxonomias Pessoas, `DELETE /agenda/eventos/:id`, `DELETE /financeiro/orcamentos/:id`) | Fases A3–A5 |
| **Fase A9** | Frontend — CRUD Completo nos 6 Módulos + Criação em Visão Presbitério | **Concluída** | Desbloqueio `+ Nova Célula` em `PRESBITERIO` + ações de Visualizar/Editar/Excluir (com confirmação) em Igrejas, Pessoas, Células, Agenda, Ensino e Financeiro | Fases A7 e A8 |
| **Fase A6** | Testes Automatizados e Validação Ponta a Ponta (`T01` a `T20`) | **Concluída** | Suíte completa cobrindo Login/Resend, RBAC, Igrejas, Células, CRUD completo, `typecheck` e builds de produção | Fases A7–A9 |
| **Fase A10** | Seed Limpo, Cadastro Flexível de Pessoas, Múltiplos Líderes em Células e Isolamento Financeiro Estrito | **Concluída** | Remoção das 13 igrejas fixas do `db:seed`, 4 categorias (`Pastor`, `Líder`, `Membro`, `Tesoureiro`), remoção da obrigatoriedade de célula em `/pessoas/novo`, múltiplos líderes filtrados por igreja em `/celulas/nova` e bloqueio total do `ADMIN_GLOBAL` no Financeiro | Fases A6–A9 |
| **Fase A11** | Ciclo de Vida de Pessoas (Desativar vs. Excluir), Upload de Imagens, Foto de Perfil e Transferência entre Células | **Concluída** | `A11.1` (Hard delete seguro de pessoas + transferência entre células), `A11.2` (Upload seguro de imagens `/uploads`), `A11.3` (UI Desativar/Reativar/Excluir com confirmação reforçada, `UserAvatar` e transferência entre células) | Fase A10 |
| **Fase A12** | Separação Igreja vs. Ministério/Grupo de Jovens (`/igrejas`) e Branding Contextual no Cabeçalho | **Concluída** | `A12.1` (Migration `009` com `presbiterios.logo_url` + endpoints de branding), `A12.2` (UI `/igrejas` com hierarquia Igreja → Ministério → Células + upload de logos), `A12.3` (Cabeçalho contextual em `AppShell.tsx` / `TenantThemeContext.tsx` para `ADMIN_GLOBAL`, `ADMIN_LOCAL` e `LIDER_CELULA`) | Fase A11 |
| **Fase A13** | Testes Automatizados e Validação Final (`T26` a `T33`) | **Concluída** | `A13.1` (Testes Backend: hard delete + liberação de CPF, transferência entre células, upload MIME/tamanho, branding RBAC e regressão Financeiro `403`), `A13.2` (Testes Frontend `AppShell`/`UserAvatar`/modal de exclusão + `typecheck` e builds de produção) | Fases A11 e A12 |

## Checklist de Acompanhamento

- [x] **Fase A1** — Banco de Dados (Prisma/SQL) e Variáveis de Ambiente *(Concluída)*
- [x] **Fase A2** — Backend Auth: Recuperação via Resend e Troca Obrigatória *(Concluída)*
- [x] **Fase A3** — Backend Core & Grupos: CRUD de Igrejas e Células por Igreja *(Concluída)*
- [x] **Fase A4** — Backend Pessoas: Categoria, Igreja, Célula Obrigatória e Hierarquia RBAC *(Concluída)*
- [x] **Fase A5** — Frontend: Login, Resend, Seletor Dinâmico, Gestão de Igrejas e `/pessoas/novo` *(Concluída)*
- [x] **Fase A7** — Correções Críticas de Runtime (`chk_celula_cat_sistema`, Resend Logs, `VAPID_SUBJECT` e Code-Splitting) *(Concluída)*
- [x] **Fase A8** — Desbloqueio Visão Presbitério & Lacunas CRUD no Backend *(Concluída)*
- [x] **Fase A9** — Frontend: CRUD Completo nos 6 Módulos + Criação em Visão Presbitério *(Concluída)*
- [x] **Fase A6** — Testes Automatizados e Validação Ponta a Ponta (`T01` a `T20`) *(Concluída)*
- [x] **Fase A10** — Seed Limpo, Cadastro Flexível de Pessoas, Múltiplos Líderes em Células e Isolamento Financeiro Estrito *(Concluída)*
- [x] **Fase A11** — Ciclo de Vida de Pessoas, Upload Seguro, Foto de Perfil e Transferência entre Células *(Concluída)*
  - [x] **A11.1** — Backend: Exclusão Definitiva Segura (`DELETE /api/v1/pessoas/:id`), CPF em Inativos e Transferência entre Células (`POST /api/v1/pessoas/:id/transferir-celula`)
  - [x] **A11.2** — Backend: Upload Seguro de Imagens (`POST /api/v1/uploads/imagem`) e Static Serving (`/uploads`)
  - [x] **A11.3** — Frontend: Desativar/Reativar vs. Excluir Definitivamente, `UserAvatar` e Transferência entre Células
- [x] **Fase A12** — Separação Igreja vs. Ministério/Grupo de Jovens e Branding Contextual no Cabeçalho *(Concluída)*
  - [x] **A12.1** — Migration `009` & Backend: Logo do Presbitério (`presbiterios.logo_url`) e Endpoints de Branding
  - [x] **A12.2** — Frontend: Separação Clara em `/igrejas` (`Igreja → Ministério de Jovens → Células`) + Upload de Logos
  - [x] **A12.3** — Frontend: Cabeçalho Contextual por Perfil (`AppShell.tsx` & `TenantThemeContext.tsx`)
- [x] **Fase A13** — Testes Automatizados e Validação Final (`T26` a `T33`) *(Concluída)*
  - [x] **A13.1** — Testes Backend (`T26`–`T30`) e Regressão Multi-Tenant / Financeiro
  - [x] **A13.2** — Testes Frontend (`T31`–`T33`), `typecheck` e Builds de Produção

---

## Fases A1 a A9 e A6 *(Concluídas)*
*(Mantidas integralmente conforme entregas validadas no repositório.)*

---

## Fase A10 — Seed Limpo, Cadastro Flexível de Pessoas, Múltiplos Líderes em Células e Isolamento Financeiro Estrito

### Objetivo
Garantir que o banco inicial suba sem igrejas ou grupos fixos, simplificar o cadastro de **Nova Pessoa** (4 categorias e sem exigir célula), suportar **múltiplos líderes** isolados por igreja na criação de células e impor **isolamento financeiro estrito** (somente `ADMIN_LOCAL` e `TESOUREIRO_LOCAL` da própria igreja acessam o módulo Financeiro; `ADMIN_GLOBAL` recebe `403 Forbidden`).

### Entregas Obrigatórias

#### 1. Seed Limpo (Zero Igrejas e Grupos Fixos em `seed_core.ts`)
- **Migration `008_pessoas_igreja_nullable_admin_global.sql`:**
  - Permitir `pessoas.igreja_id NULL` para pessoas de escopo `PRESBITERIO` (`ADMIN_GLOBAL`), mantendo `igreja_id` obrigatório na API (`POST /api/v1/pessoas`) para cadastros locais.
- **Refatoração de `seed_core.ts`:**
  - Remover completamente o array `IGREJAS_INICIAIS` (as 13 igrejas fixas) e qualquer criação automática de células/grupos fictícios.
  - Manter apenas os dados estruturais: Presbitério raiz, os **7 papéis RBAC**, as **4 categorias padrão de pessoas** (`Pastor`, `Líder`, `Membro`, `Tesoureiro`), as **6 categorias nativas de células** (`is_sistema = TRUE`) e o usuário inicial `ADMIN_GLOBAL` (`env.SEED_ADMIN_EMAIL`) com `igreja_id = NULL`.
  - Mover eventuais massas de teste exclusivamente para `tests/global-setup.ts` (`NODE_ENV=test`) ou script opcional `db:seed:demo`.

#### 2. Tela e API de "Nova Pessoa" (`/pessoas/novo` e `POST /api/v1/pessoas`)
- **4 Categorias Obrigatórias:**
  - Atualizar seed, validação Zod e `<select>` de **Categoria** no frontend para contemplar exatamente 4 opções: **`Pastor`**, **`Líder`**, **`Membro`** e **`Tesoureiro`**.
- **Remoção da Obrigatoriedade de Célula/Grupo:**
  - Em `POST /api/v1/pessoas` e `PessoaFormPage.tsx`, **não exigir** mais `celulaId` nem `semCelula: true` ao cadastrar `Membro` ou criar usuário (remover erro `400 CELULA_REQUIRED`).
  - Manter vínculo obrigatório de **`igrejaId`** (selecionado pelo `ADMIN_GLOBAL`; travado em `req.tenantIgrejaId` para `ADMIN_LOCAL` e `LIDER_CELULA`).
- **Hierarquia RBAC de Perfis (incluindo `TESOUREIRO_LOCAL`):**
  - `ADMIN_GLOBAL`: cria `ADMIN_GLOBAL`, `ADMIN_LOCAL`, `TESOUREIRO_LOCAL`, `LIDER_CELULA`, `MEMBRO`.
  - `ADMIN_LOCAL`: cria apenas `TESOUREIRO_LOCAL`, `LIDER_CELULA` e `MEMBRO` (`403 RBAC_HIERARCHY_VIOLATION` para `ADMIN_GLOBAL` ou `ADMIN_LOCAL`).
  - `LIDER_CELULA`: cria apenas `MEMBRO`.

#### 3. Tela e API de "Nova Célula" (`/celulas/nova` e `POST /api/v1/celulas`)
- **Seleção de Múltiplos Líderes (`liderIds: string[]`):**
  - Atualizar `CreateCelulaSchema` e `celula.service.ts` para aceitar `liderIds?: string[]` (além de retrocompatibilidade se `liderId` único for enviado).
  - Validar no backend que **todos** os `liderIds` pertencem à mesma `igrejaId` da célula (`403 CROSS_TENANT_FORBIDDEN` se algum pertencer a outra igreja) e inseri-los em `celula_membros` (`funcao = 'LIDER'`) + `usuario_papeis` (`LIDER_CELULA` quando possuírem usuário ativo).
- **Busca Assíncrona Isolada por Igreja e Categoria `Líder`:**
  - Endpoint de busca de líderes (`GET /api/v1/pessoas?categoria=LIDER&igrejaId=...` ou dedicado) deve filtrar estritamente por `categoria = 'Líder'` **e** `igreja_id = <igreja_selecionada>` (nunca retornando líderes de outras igrejas).
  - Em `CelulaFormPage.tsx`, substituir o campo de líder único por seleção múltipla (chips/tags removíveis). Ao trocar a `Igreja` no formulário (`ADMIN_GLOBAL`), limpar os líderes selecionados e recarregar apenas os líderes da nova igreja.

#### 4. Isolamento Financeiro Estrito (`ADMIN_GLOBAL` Bloqueado)
- **Backend (`financeiro.routes.ts` e middlewares/services do módulo Financeiro):**
  - Restringir todas as rotas `/api/v1/financeiro/*` exclusivamente a **`ADMIN_LOCAL`** e **`TESOUREIRO_LOCAL`** (sempre filtrando por `req.tenantIgrejaId`).
  - **Bloquear `ADMIN_GLOBAL` com `403 Forbidden`** em todos os endpoints financeiros (inclusive na `Visão Presbitério` ou ao selecionar uma igreja no `TenantSwitcher`).
- **Frontend (`Sidebar.tsx`, `App.tsx`, `Dashboard`):**
  - Ocultar o item **Financeiro** na navegação lateral/mobile para `ADMIN_GLOBAL`, `LIDER_CELULA` e `MEMBRO` (exibir apenas para `ADMIN_LOCAL` e `TESOUREIRO_LOCAL`).
  - Proteger as rotas `/financeiro/*` no roteador frontend e garantir que o Dashboard do `ADMIN_GLOBAL` não exiba nem busque KPIs financeiros das igrejas.

#### 5. Plano de Testes Adicional (`T21` a `T25`)
| ID | Camada | Cenário | Resultado Esperado |
| :--- | :--- | :--- | :--- |
| `T21` | DB / Seed | Executar `npm run db:seed` em banco limpo | 0 igrejas e 0 células fixas criadas; 4 categorias padrão (`Pastor`, `Líder`, `Membro`, `Tesoureiro`) e `ADMIN_GLOBAL` com `igreja_id = NULL` |
| `T22` | Back / Front | Criar `MEMBRO` em `/pessoas/novo` sem `celulaId` e sem `semCelula` | Retorna `201 Created` (sem `400 CELULA_REQUIRED`) e vincula `igrejaId` corretamente |
| `T23` | Backend | `ADMIN_LOCAL` tenta criar `ADMIN_LOCAL` vs. `TESOUREIRO_LOCAL` | `403 RBAC_HIERARCHY_VIOLATION` para `ADMIN_LOCAL`; `201 Created` para `TESOUREIRO_LOCAL` |
| `T24` | Back / Front | Criar célula com múltiplos líderes (`liderIds`) filtrados por igreja | Lista apenas líderes (`categoria = Líder`) da igreja selecionada; `403` se enviar líder de outra igreja |
| `T25` | Back / Front | `ADMIN_GLOBAL` tenta acessar `/api/v1/financeiro/*` (mesmo com igreja selecionada) | Retorna `403 Forbidden` no backend e menu/rotas ocultos no frontend; `ADMIN_LOCAL` e `TESOUREIRO_LOCAL` acessam apenas a própria igreja |

---

## Fase A11 — Ciclo de Vida de Pessoas (Desativar vs. Excluir), Upload Seguro, Foto de Perfil e Transferência entre Células

### Objetivo
Separar desativação reversível (`status = 'INATIVO'`) de exclusão definitiva (hard delete liberando CPF/e-mail), substituir a dependência operacional de transferência entre igrejas por transferência entre células na mesma igreja, e suportar foto de perfil com upload seguro.

### Subfase A11.1 — Backend: Exclusão Definitiva Segura, CPF em Inativos e Transferência entre Células
- **Diagnóstico & Robustez de Consultas:**
  - `pessoas.cpf` possui constraint `UNIQUE` no PostgreSQL e `findPessoaByCpfGlobal` (`backend/src/modules/pessoas/repositories/pessoa.repository.ts`) busca sem filtrar `deleted_at`, além de usar `INNER JOIN igrejas_locais` (converter para `LEFT JOIN` em `findPessoaById` e `findPessoaByCpfGlobal` para compatibilidade com `ADMIN_GLOBAL` com `igreja_id = NULL`).
- **Desativar / Reativar (`PATCH /api/v1/pessoas/:id/status`):**
  - Mantém `status = 'INATIVO'` + `deleted_at = NOW()` ao desativar e limpa `deleted_at = NULL` + `status = 'ATIVO'` ao reativar.
  - Se ao criar pessoa o CPF pertencer a um registro `INATIVO`, retornar erro claro `409 CPF_INATIVO_EXISTENTE` sugerindo **Reativar** ou **Excluir Definitivamente**.
- **Exclusão Definitiva — Hard Delete (`DELETE /api/v1/pessoas/:id`):**
  - **Permissão:** `ADMIN_GLOBAL` (qualquer igreja) ou `ADMIN_LOCAL` (somente própria igreja; `403` para `LIDER_CELULA`, `TESOUREIRO_LOCAL`, `MEMBRO` ou cross-tenant).
  - **Salvaguardas:** bloquear autoexclusão (`req.user.pessoaId === id` → `400 SELF_DELETE_FORBIDDEN`) e exclusão do último `ADMIN_GLOBAL` ativo (`400 LAST_ADMIN_GLOBAL_FORBIDDEN`).
  - **Ordem transacional de deleção respeitando FKs reais (`001_init_global_schema.sql`):**
    1. Registrar evento `HARD_DELETE` em `audit_logs` com snapshot `dados_anteriores` (excluindo `senha_hash`).
    2. `DELETE FROM usuarios WHERE pessoa_id = $1` (resolve `ON DELETE RESTRICT` de `usuarios.pessoa_id`, faz cascade em `usuario_papeis`, `web_push_subscriptions`, `notificacoes` e `SET NULL` em `audit_logs.usuario_id`, `celula_reunioes`, `agenda_eventos`, `agenda_evento_inscricoes`).
    3. `DELETE FROM pessoa_transferencias WHERE pessoa_id = $1` (resolve `ON DELETE RESTRICT` de `pessoa_transferencias.pessoa_id`).
    4. `DELETE FROM pessoas WHERE id = $1` (faz `CASCADE` em vínculos de categoria/cargo/campos/família/células/presenças/ensino e preserva integridade histórica com `ON DELETE SET NULL` em `financeiro_transacoes.pessoa_id` e `agenda_evento_inscricoes.pessoa_id`).
  - **Resultado:** CPF e e-mail ficam imediatamente livres para novo cadastro.
- **Transferência entre Células da Mesma Igreja (`POST /api/v1/pessoas/:id/transferir-celula`):**
  - Payload Zod: `{ celulaDestinoId: UUID, funcao?: 'MEMBRO' | 'LIDER' | 'COLIDER', motivo?: string }`.
  - Validação multi-tenant: pessoa e `celulaDestinoId` devem pertencer à mesma `igreja_id` (e `deleted_at IS NULL`; caso contrário `403 CROSS_TENANT_FORBIDDEN` ou `404`).
  - Permissão: `ADMIN_GLOBAL`, `ADMIN_LOCAL` (própria igreja) e `LIDER_CELULA` (transferindo membros sob sua igreja/célula conforme escopo).
  - Transação: encerra vínculos ativos em `celula_membros` (`ativo = FALSE, data_saida = CURRENT_DATE`), insere/reativa vínculo na célula destino (`ativo = TRUE, data_entrada = CURRENT_DATE`), atualiza `pessoas.sem_celula = FALSE` e registra `TRANSFER_CELL` em `audit_logs`.

### Subfase A11.2 — Backend: Upload Seguro de Imagens (Foto de Perfil e Logos)
- Novo endpoint autenticado `POST /api/v1/uploads/imagem` (aceitando payload multipart ou JSON base64/DataURL validado — MIME whitelist `image/jpeg`, `image/png`, `image/webp`, validação de magic bytes, tamanho máximo `2 MB`, nome aleatório via `crypto.randomUUID()`).
- Armazenamento em disco em `backend/uploads/<categoria>/` (adicionando `backend/uploads/` ao `.gitignore`), servido via `express.static` em `/uploads` no `backend/src/app.ts` com header `Cross-Origin-Resource-Policy: cross-origin` (resolvendo o bloqueio atual de `helmet({ crossOriginResourcePolicy: { policy: 'same-origin' } })` entre portas `3001` e `5173`).
- Atualizar schemas Zod (`pessoa.schemas.ts` e `core.schemas.ts`) para aceitar `foto_url` e `logo_url` nos formatos `/uploads/...` ou URL `https?://...` (ou `null`).

### Subfase A11.3 — Frontend: Ciclo de Vida de Pessoas, `UserAvatar` e Transferência entre Células
- Novo componente reutilizável `frontend/src/components/ui/UserAvatar.tsx` (exibe `foto_url` com tratamento de erro/fallback para iniciais coloridas, tamanhos configuráveis `sm`/`md`/`lg`).
- `PessoaFormPage.tsx`: adicionar campo de upload/preview/remoção de foto de perfil (`foto_url`) com botões `>= 44px`.
- `PessoasListPage.tsx` e `PessoaDetailPage.tsx`:
  - Exibir `UserAvatar` nos cards/linhas e no cabeçalho de detalhe.
  - Separar explicitamente os botões **Desativar / Reativar** (reversível, mantém histórico) e **Excluir Definitivamente** (somente `ADMIN_GLOBAL`/`ADMIN_LOCAL`, com modal de confirmação reforçada exigindo digitar `"EXCLUIR"` ou o nome da pessoa e avisando que a ação é irreversível e libera o CPF/e-mail).
  - Remover a dependência operacional do fluxo de transferência entre igrejas na UI principal e adicionar modal simples **"Transferir de Célula"** (selecionando outra célula da mesma igreja).
- `CelulaDetailPage.tsx`: renderizar `UserAvatar` para líderes e participantes e incluir ação rápida **"Transferir de Célula"** no card do participante.

---

## Fase A12 — Separação Igreja vs. Ministério/Grupo de Jovens (`/igrejas`) e Branding Contextual no Cabeçalho

### Objetivo
Deixar explícita a hierarquia `Igreja → Ministério de Jovens → Células/Grupos` mantendo o isolamento multi-tenant por `igreja_id`, e adaptar o cabeçalho (`AppShell.tsx`) ao perfil e contexto ativo do usuário.

### Subfase A12.1 — Migration `009` & Backend: Logo do Presbitério e Separação Igreja/Ministério
- Nova migration `backend/src/database/migrations/009_branding_presbiterio_logo.sql`: adicionar `logo_url TEXT` e `nome_ministerio VARCHAR(150) DEFAULT 'Sistema Jovens PSP'` na tabela `presbiterios`.
- Endpoints em `core.routes.ts` / `core.controller.ts` / `core.service.ts`:
  - `GET /api/v1/presbiterio/branding` (autenticado): retorna `nome`, `sigla`, `nome_ministerio`, `logo_url`.
  - `PATCH /api/v1/presbiterio/branding` (exclusivo `ADMIN_GLOBAL`, `403` para perfis locais): atualiza `nome_ministerio` e `logo_url`, registrando em `audit_logs`.
- Enriquecer respostas de `/auth/login`, `/auth/refresh`, `/auth/me` e `/auth/switch-context` (`auth.service.ts` / `auth.repository.ts`) com `presbiterio: { nome, sigla, nome_ministerio, logo_url }` e garantir que `contextoAtivo` traga `nome_igreja`, `nome_juventude`, `logo_url` e `celula_nome` (para `LIDER_CELULA`).
- Manter `igrejas_locais.nome_igreja` e `igrejas_locais.nome_juventude` bem documentados e permitir `logo_url` com path `/uploads/...` em `core.schemas.ts`.

### Subfase A12.2 — Frontend: Gestão de Igrejas & Ministérios (`/igrejas`) com Upload de Logos
- Em `IgrejasAdminPage.tsx`:
  - Adicionar card superior **"Identidade do Presbitério"** (para `ADMIN_GLOBAL`) permitindo enviar/alterar o **Logo Oficial do Ministério de Jovens do Presbitério** (`PATCH /api/v1/presbiterio/branding`).
  - No formulário e listagem de igrejas, separar visualmente:
    - **Nome da Igreja** (`nome_igreja`, ex.: *Igreja Presbiteriana Renovada de São Miguel Paulista*)
    - **Nome do Ministério / Grupo de Jovens** (`nome_juventude`, ex.: *GAAJ*)
    - **Logo do Ministério de Jovens** (`logo_url`, com upload/preview e remoção).
  - Exibir breadcrumb/hierarquia clara `Igreja → Ministério de Jovens → Células` nos cards e no `TenantSwitcher.tsx`.

### Subfase A12.3 — Frontend: Cabeçalho Contextual por Perfil (`AppShell.tsx` e `TenantThemeContext.tsx`)
- Substituir o badge fixo `"PSP"` em `AppShell.tsx` por logo dinâmico (com fallback elegante caso ainda não haja upload):
  - **`ADMIN_GLOBAL` (Visão Presbitério):** Logo oficial do Presbitério (`presbiterio.logo_url`) + título `"Sistema Jovens PSP"` (ou `presbiterio.nome_ministerio`) + subtítulo `"Administrador do Presbitério"`.
  - **`ADMIN_LOCAL`, `TESOUREIRO_LOCAL` e `MEMBRO` (e `ADMIN_GLOBAL` em contexto local):** Logo do ministério local (`contextoAtivo.logo_url`) + título `"Sistema de Jovens {nome_juventude}"` (ex.: `"Sistema de Jovens GAAJ"`) + subtítulo com o nome da igreja (`nome_igreja`).
  - **`LIDER_CELULA`:** Logo do ministério local + título em destaque com o **nome da célula/grupo liderado** (ex.: `"Connect I"`) + subtítulo com o ministério local (ex.: `"GAAJ"`).
- Renderizar o `UserAvatar` do usuário logado (`usuario.foto_url` / iniciais) no cabeçalho/menu do `AppShell.tsx` mantendo área de toque `>= 44px` no mobile.
- Garantir que o isolamento financeiro da Fase A10 permaneça intacto (`ADMIN_GLOBAL` continua sem acesso e sem menu Financeiro).

---

## Fase A13 — Testes Automatizados e Validação Final (`T26` a `T33`)

### Subfase A13.1 — Testes Backend (`T26` a `T30`)
### Subfase A13.2 — Testes Frontend & Builds (`T31` a `T33`)

| ID | Camada | Cenário | Resultado Esperado |
| :--- | :--- | :--- | :--- |
| `T26` | Backend | `PATCH /pessoas/:id/status` (desativar/reativar) vs. `DELETE /pessoas/:id` (hard delete) | Hard delete remove `usuarios`/`pessoa_transferencias`/`pessoas`, libera CPF e e-mail para recadastro, preserva `financeiro_transacoes` (`pessoa_id = NULL`), registra `HARD_DELETE` em `audit_logs` e bloqueia autoexclusão/último `ADMIN_GLOBAL` |
| `T27` | Backend | `POST /pessoas/:id/transferir-celula` | Transfere jovem entre células da mesma igreja, encerra vínculo anterior (`ativo = FALSE, data_saida`), cria novo vínculo ativo e retorna `403 CROSS_TENANT_FORBIDDEN` se célula destino for de outra igreja |
| `T28` | Backend | `POST /uploads/imagem` | Aceita PNG/JPEG/WebP `<= 2 MB`, retorna `/uploads/...` acessível via HTTP com `Cross-Origin-Resource-Policy: cross-origin` e rejeita `> 2 MB` ou MIME inválido (`400`) |
| `T29` | Backend | `GET/PATCH /presbiterio/branding` e `/auth/me` | `ADMIN_GLOBAL` atualiza `logo_url` do Presbitério; `ADMIN_LOCAL` recebe `403` no `PATCH`; `/auth/me` retorna branding do Presbitério + `celula_nome` para `LIDER_CELULA` |
| `T30` | Backend (Regressão) | Isolamento multi-tenant (`igreja_id`) e bloqueio estrito Financeiro (`403` para `ADMIN_GLOBAL`) | Todos os fluxos de isolamento por igreja e bloqueio financeiro do `ADMIN_GLOBAL` continuam passando integralmente |
| `T31` | Frontend | `AppShell` contextual por perfil (`ADMIN_GLOBAL`, `ADMIN_LOCAL`, `LIDER_CELULA`) | Renderiza corretamente título, subtítulo e logo/fallback para cada perfil, além do `UserAvatar` do usuário logado |
| `T32` | Frontend | `PessoasListPage`/`PessoaDetailPage` e `UserAvatar` | Distinguem **Desativar/Reativar** de **Excluir Definitivamente** (exigindo confirmação reforçada antes de chamar `DELETE`) e `UserAvatar` exibe foto ou iniciais de fallback |
| `T33` | Qualidade & Builds | `npm run typecheck`, `npm run test:backend`, `npm --workspace=frontend run test`, `npm run build:backend`, `npm run build:frontend` | 0 erros de TypeScript, 100% dos testes passando, builds limpos sem warnings de chunk `> 500 kB` e `dist/sw.js` gerado |
