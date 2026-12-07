# Ajustes.md (v4) — Especificação Técnica e Plano em Fases (Seed Limpo, Pessoas/Células, Múltiplos Líderes e Isolamento Financeiro)

Este documento consolida os ajustes evolutivos do **Sistema Jovens PSP**. As Fases **A1 a A9** e **A6** foram concluídas e validadas; a nova **Fase A10** implementa a remoção das igrejas fixas do `db:seed`, o ajuste do cadastro de **Nova Pessoa** (4 categorias e célula não obrigatória), a seleção de **múltiplos líderes por célula** isolada por igreja e o **isolamento financeiro estrito** (`ADMIN_GLOBAL` sem acesso às finanças das igrejas).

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
