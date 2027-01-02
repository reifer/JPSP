# Auditoria 01 — Segurança & Vazamento de Dados

| Campo | Valor |
|---|---|
| Data | 2026-12-20 |
| Branch / commit analisado | `main` @ `a9806fd` (commit de 2026-12-19) |
| Modo | Somente leitura (nenhum código, teste, migration, seed, `.env`, `.gitignore` ou CI alterado) |
| Modelos | Claude Opus 5.5 Medium (planejamento/revisão) e Claude Sonnet 5.5 Medium (execução das buscas e redação) |
| Status pós-execução | **Concluído (`PR-01`–`PR-15`)** — 100% dos achados endereçados e validados na `main` (rastreabilidade completa em `00-consolidado-plano-acao.md`) |
| Escopo inspecionado | `backend/src/app.ts`, `config/env.ts`, `shared/middlewares/*` (auth, tenant-guard, role-guard, audit-log), `shared/errors/AppError.ts`, `modules/auth/*` (service, repository, controller, routes, biometria, rate-limits), `modules/core/*`, `modules/pessoas/*` (rotas, `pessoa.service.ts`, `deduplicacao.service.ts`, repositório), `modules/grupos/services/celula.service.ts`, `modules/financeiro/*` (rotas, scope, `transacao.service.ts`), `modules/ensino/ensino.routes.ts`, `modules/notificacoes/*`, `modules/agenda/*` (feed ICS), `modules/uploads/uploads.routes.ts`, `frontend/src/sw.ts`, `contexts/AuthContext.tsx`, `lib/webauthn.ts`, `lib/api-client.ts`, `lib/offline-*.ts`, `frontend/nginx.conf`, `frontend/index.html`, `docker-compose.prod.yml` (apenas nomes de variáveis), `.gitignore`, `.github/workflows/deploy-hom.yml` (comentário). |

> Nenhum valor de segredo, token, senha ou chave `.env` foi lido ou reproduzido neste relatório; apenas nomes de variáveis.

---

## 1. Resumo Executivo

| Severidade | Qtde |
|---|---|
| Crítico | 1 |
| Alto | 3 |
| Médio | 9 |
| Baixo | 11 |
| **Total** | **24** |

Principais riscos:

- **SEC-01 (Crítico):** um `LIDER_CELULA` consegue trocar o e-mail de qualquer pessoa do seu grupo. A troca é replicada em `usuarios.email_login` e, via `forgot-password`, leva à **tomada da conta** (inclusive de `ADMIN_LOCAL` ou designado `FINANCEIRO` da mesma igreja).
- **SEC-02 (Alto):** o autocadastro público (sem autenticação e sem rate limit) devolve nome, e-mail e telefone de membros existentes. Também funciona como oráculo de CPF entre igrejas.
- **SEC-03 e SEC-04 (Alto):** `/auth/login` e `/auth/refresh` não têm rate limit (força bruta). `forgot-password` e `first-access` sobrescrevem a senha de qualquer conta conhecida por e-mail (negação de acesso).
- O **Stealth Gate** (`STEALTH_GATE_ENABLED` / `VITE_STEALTH_GATE_ENABLED`) **não existe no código**: só há menção em comentário de CI. Não há `X-Robots-Tag` nem `noindex`.
- O Service Worker cacheia respostas autenticadas de `/celulas`, `/agenda` e `/dashboard`, e o logout não limpa `caches` nem o IndexedDB.

Controles que **estão corretos**: seção 5.

---

## 2. Tabela de Achados

| ID | Severidade | Certeza | Arquivo:Linha | Risco / Impacto | Correção Mínima |
|---|---|---|---|---|---|
| SEC-01 | Crítico | Confirmado (leitura de código; exploração não executada) | `backend/src/modules/pessoas/services/pessoa.service.ts:497-517` e `:643-661`; rota `pessoas.routes.ts` (`PATCH /:id` com `LIDER_CELULA`) | `LIDER_CELULA` edita o `email` de membros do grupo. O e-mail é copiado para `usuarios.email_login` sem confirmação do dono e sem `versao_token++`. Depois, `POST /auth/forgot-password` entrega a senha provisória ao atacante: tomada de conta de qualquer membro do grupo, mesmo com papel superior. | Remover `email` e `cpf` do `payload` do ramo não-admin quando `!isSelf`. Exigir senha atual ou confirmação por link no e-mail novo na autoedição. Não sincronizar `email_login` fora de fluxo verificado. Bloquear edição de pessoa que tenha `usuarios` com papel ≥ `ADMIN_LOCAL` por líder. |
| SEC-02 | Alto | Confirmado | `deduplicacao.service.ts:24-31` (CPF), `:35-40` e `:69` (duplicatas); `pessoa.repository.ts:298-322`; rota pública `pessoas.routes.ts:66-69` | Endpoint sem autenticação e sem rate limit. Devolve `possiveis_duplicatas` (id, `nome_completo`, `email`, `telefone`, `status`, até 5) de pessoas da igreja. Responde 409 com o nome da igreja onde um CPF já existe. Permite enumerar CPFs entre tenants, coletar PII de membros e criar cadastros pendentes em massa (spam). | Não retornar `possiveis_duplicatas` ao público (mostrar só contagem ou nada). Resposta 409 genérica, sem nome de igreja. Rate limit por IP e por slug. Captcha/limite de pendentes. Não devolver a linha completa `created`. |
| SEC-03 | Alto | Confirmado | `auth.routes.ts:38` (`/login`) e `:57` (`/refresh`); `auth.service.ts:125-135` | Sem rate limit no login. Dá para força bruta e *credential stuffing* sem bloqueio, com bcrypt custo 10. Só `forgot-password`, `first-access` e biometria têm limite. | Reaproveitar o limitador (por IP e por e-mail) em `/login` e `/refresh`. Considerar lockout progressivo e backoff. |
| SEC-04 | Alto | Confirmado | `auth.service.ts:421-462` (`firstAccess`), `:464-509` (`forgotPassword`); `auth.repository.ts:108-126`, `:128-148` | Qualquer pessoa que saiba o e-mail de uma vítima dispara `forgot-password` (5 por 15 min, por IP e por e-mail). A senha atual é substituída na hora, `versao_token++`, a biometria é desativada e a sessão cai. Negação de acesso contínua a qualquer usuário, inclusive administradores. O `first-access` também sobrescreve a senha enquanto `primeiro_acesso_concluido=false`. | Não trocar a senha no pedido. Gerar token de redefinição de uso único com expiração e só aplicar a troca quando o dono usar o link. No mínimo, manter a senha antiga válida até a confirmação. |
| SEC-05 | Médio | Confirmado | `core.repository.ts:235-262`, `core.service.ts:338-365`, `core.schemas.ts:48-56` | `ADMIN_LOCAL` atribui papel a **qualquer `usuario_id`** (UUID) sem checar que o usuário pertence à igreja. Também não valida que `celula_id` é da igreja. Um usuário de outra igreja pode ganhar papel no tenant e ter o contexto padrão trocado (`tenant-guard.middleware.ts:128`, `allowedIgrejaIds[0]`). | Validar `usuarios.pessoa_id → pessoas.igreja_id = igrejaId` e `celulas.igreja_id = igrejaId` antes do INSERT. Impedir duplicata de vínculo ativo. |
| SEC-06 | Médio | Confirmado | `frontend/src/sw.ts:46-79` (cache `jpsp-celulas-cache` NetworkFirst 7 dias, `jpsp-agenda-cache`, `jpsp-analytics-agenda-cache` SWR); `AuthContext.tsx:213-224`; `lib/offline-celula-db.ts:19` | Respostas autenticadas (membros e líderes de grupos, agenda, analytics) ficam no Cache Storage, com chave só pela URL (sem `Authorization` / `X-Context-Igreja-Id`). O logout só faz `queryClient.clear()`: não apaga `caches` nem o IndexedDB offline. Em aparelho compartilhado, o próximo usuário recebe dados do anterior. | No logout: `caches.keys().then(k => k.forEach(caches.delete))` e limpar os DBs `idb`. Passar `/celulas`, `/dashboard` e `/agenda` para `NetworkOnly`, ou usar `Vary` / chave por usuário e tenant. |
| SEC-07 | Médio | Confirmado | `auth.service.ts:205-219` (`logout`); `auth.controller.ts:63-70` | O logout só registra auditoria e limpa o cookie. Não incrementa `versao_token`. Um refresh token roubado continua válido por até 7 dias (`JWT_REFRESH_EXPIRES_IN`), mesmo após logout. | Incrementar `versao_token` no logout (ou manter lista de revogação por `jti`). Rotacionar o refresh token a cada uso. |
| SEC-08 | Médio | Confirmado (impacto de rede depende da infra) | `notificacao.schemas.ts:4`; `notificacao.repository.ts:85-110`; envio em `notification.service.ts:211-240` | `endpoint` aceita **qualquer URL** (`z.string().url()`). O servidor faz POST (web-push) para esse endpoint: SSRF cego contra `localhost`, rede interna e metadados de cloud. O `ON CONFLICT (endpoint)` reatribui a assinatura a outro usuário. | Allowlist de hosts de push (`fcm.googleapis.com`, `*.push.apple.com`, `*.push.services.mozilla.com`, `*.notify.windows.com`) e exigir `https`. Bloquear IPs privados e de loopback. |
| SEC-09 | Médio | Confirmado (regex); Hipótese (exploração) | `uploads.routes.ts:88-98` (SVG com lista negra), `:126-131` (apenas `authMiddleware`), `app.ts:79-83`; consumo por `sharp` em `core.service.ts:65` | Qualquer usuário autenticado (mesmo sem papel, sem `tenantGuard`, mesmo com `PASSWORD_CHANGE_REQUIRED`) faz upload de SVG como "logo". A regex é contornável (entidades `&#...;`, `<foreignObject>`, `<use href>`, `<animate>`). A CSP padrão do Helmet (`script-src 'self'`) reduz o risco de XSS ao abrir o arquivo, mas o SVG fica público e é processado por `sharp` em `/public/icone-pwa` (DoS/parsing). Não há vínculo upload→tenant, quota ou limpeza. | Restringir upload a `ADMIN_*` com `tenantGuard`. Remover SVG, ou sanitizar com DOMPurify/svgo e servir com `Content-Security-Policy: sandbox` e `Content-Disposition`. Rasterizar logo no upload. |
| SEC-10 | Médio | Confirmado | `grep -rniE "stealth\|x-robots"` só encontra `.github/workflows/deploy-hom.yml:19`; `frontend/index.html` (sem `robots`); `frontend/public/` (sem `robots.txt`); `frontend/nginx.conf:14-17` | O Stealth Gate (`STEALTH_GATE_ENABLED` / `VITE_STEALTH_GATE_ENABLED`) **não é lido por nenhum código** (backend, frontend, nginx). Não há `X-Robots-Tag`, `<meta name=robots>` nem `robots.txt`. O ambiente de homologação fica indexável. | Implementar o gate: middleware que lê a flag e envia `X-Robots-Tag: noindex, nofollow` (e/ou bloqueio por segredo). Adicionar `meta robots` e `robots.txt` em homologação. Ou remover a flag da documentação/CI. |
| SEC-11 | Médio | Confirmado | `biometria.service.ts:155-171` (401 distinto), `:187-195` (retorna `credencial_permitida_id`); controller `auth.controller.ts:113-128` | `/auth/biometria/desafio` (sem autenticação) permite enumerar e-mails e saber se o usuário tem biometria (`BIOMETRY_NOT_ENABLED` vs 200). Devolve o `credencial_id` salvo. O controller valida o JWT de `Authorization` sem checar `versao_token`. Em `verificar` (`:303-315`) o desafio não é comparado ao usuário alvo. | Resposta uniforme (desafio fake) para e-mail inexistente ou sem biometria. Não expor `credencial_id` sem autenticação. Usar `authMiddleware` no ramo `registro`. Comparar `desafio.usuario_id` com o usuário no `verificar`. |
| SEC-12 | Médio | Confirmado (vazamento de `detail`); Hipótese (endpoints exatos) | `AppError.ts:46-55` | Em violação de unicidade (23505) o `detail` do Postgres é devolvido ao cliente (ex.: `Key (cpf)=(...) already exists`). Se a unicidade é global (CPF e `email_login`), revela dados de outra igreja a um usuário autenticado. | Remover `details: pgErr.detail`. Mapear só para código estável (ex.: `DUPLICATE_CPF`) sem eco do valor nem do tenant. |
| SEC-13 | Médio | Confirmado (código); Hipótese (impacto) | `pessoa.service.ts:689` (`syncPessoaCargos` fora de `isGlobal \|\| isAdminLocal`); `:511-540` (autoedição altera `email`/`cpf` sem reautenticação) | `MEMBRO`/`LIDER` podem definir `cargo_ids` (a lista de campos seguros não filtra esse campo). A troca de e-mail na autoedição não exige senha: uma sessão sequestrada vira posse permanente da conta (via `forgot-password`). | Condicionar `cargo_ids` a admin. Exigir senha atual para alterar `email`/`cpf`. Registrar em `audit_logs`. |
| SEC-14 | Baixo | Confirmado | `auth.middleware.ts:32`; `auth.service.ts:156` | A revogação (`versao_token` e `ativo`) só é checada se a claim existir (`!== undefined`). Hoje todos os emissores incluem a claim (`auth.service.ts:78`, `:177`), então só há risco com tokens legados ou futuros emissores. | Tornar `versao_token` obrigatório (rejeitar token sem a claim). |
| SEC-15 | Baixo | Confirmado | `app.ts:62-72` | `/api/v1/health` (público) devolve `error.message` do banco quando falha (host, porta, usuário). | Retornar só `status` genérico. Logar o detalhe no servidor. |
| SEC-16 | Baixo | Confirmado | `app.ts:40-48` | Em `NODE_ENV !== 'production'` o CORS aceita **qualquer origem** com `credentials: true`. O compose de produção define `NODE_ENV: production` (`docker-compose.prod.yml:28`), mas qualquer ambiente de homologação com outro valor fica exposto. | Usar allowlist também fora de produção (lista de `CORS_ORIGIN`). |
| SEC-17 | Baixo | Confirmado | `auth.service.ts:127-130` (retorna sem `bcrypt.compare` se o usuário não existe); `:421-455` (`firstAccess` só faz bcrypt e e-mail quando elegível) | Diferença de tempo entre e-mail existente e inexistente (login, first-access): enumeração por *timing* apesar das mensagens genéricas. | Fazer `bcrypt.compare` contra hash fixo quando o usuário não existe. No `first-access`, executar o trabalho de forma assíncrona/uniforme. |
| SEC-18 | Baixo | Confirmado | `forgot-password-rate-limit.ts:9-10`, `first-access-rate-limit.ts:9-10` | Limitadores em `Map` na memória: zeram a cada restart, não funcionam com mais de uma instância e nunca removem chaves antigas (crescimento de memória por e-mails distintos). | Usar store compartilhado (Redis/Postgres) ou `express-rate-limit` com TTL e limpeza periódica. |
| SEC-19 | Baixo | Confirmado | `auth.service.ts:94` (`email_login` em `dados_novos`); `audit-log.interceptor.ts:58`; `pessoa.service.ts` (antes/depois de pessoa) | `audit_logs` guarda PII (e-mail, e potencialmente CPF e endereço em `dados_anteriores`/`dados_novos`) sem política de retenção nem mascaramento. Leitura: `ADMIN_GLOBAL` (todos os tenants) e `ADMIN_LOCAL` (do tenant). | Mascarar campos sensíveis antes de gravar. Definir retenção. Excluir `senha`/`token` por allowlist. |
| SEC-20 | Baixo | Confirmado | `frontend/src/lib/webauthn.ts:56` | `localStorage` guarda `email` e `credencial_id` da biometria em texto claro (persistente). O token de acesso fica só em memória (`api-client.ts`), o que está correto. | Guardar apenas um identificador opaco. Limpar no logout. |
| SEC-21 | Baixo | Confirmado | `calendario.service.ts:255-309`; rota pública `agenda.routes.ts:51-56` | O feed `.ics` público por `slug` lista todas as atividades da igreja (e as do presbitério). `SUMMARY`/`LOCATION` entram sem escape, o que permite injeção de linhas iCalendar via título (CRLF). | Escapar `\r\n,;\\` (RFC 5545). Filtrar só eventos marcados como públicos. |
| SEC-22 | Baixo | Confirmado | `core.service.ts:110` (via `/api/v1/public/manifest*`) | O manifesto público expõe `has_pending_first_access` (existe algum usuário pendente no sistema inteiro). Vaza estado global sem autenticação. | Remover do manifesto público ou limitar ao tenant do slug. |
| SEC-23 | Baixo | Hipótese | `core.routes.ts:44`; `core.service.ts:65-84` | `/public/icone-pwa/:variante` (sem autenticação) executa `sharp` a cada requisição, sem cache nem rate limit: custo de CPU amplificável. | Cache em memória/disco por versão e rate limit. |
| SEC-24 | Baixo | Confirmado (neste arquivo); a infra real pode divergir | `frontend/nginx.conf:14-17` | O nginx do repositório não define CSP, HSTS nem `X-Robots-Tag`. Não faz proxy de `/uploads/` (só `/api/`), então esse caminho depende de outro proxy. | Adicionar `Content-Security-Policy`, `Strict-Transport-Security`, `X-Robots-Tag` (homologação) e `location /uploads/`. |

---

## 3. Detalhamento dos Achados Críticos e Altos

### SEC-01 — Tomada de conta por `LIDER_CELULA` (Crítico)
1. `PATCH /api/v1/pessoas/:id` permite `LIDER_CELULA`. Em `pessoa.service.ts:497` o líder passa se a pessoa está num grupo seu (`isPessoaInCelulas`). O `payload` seguro (`:511-540`) **inclui `email`** (`:517`).
2. Em `:643-661`, se a pessoa tem `usuarios`, `usuarios.email_login` é atualizado para o e-mail novo (só há checagem de duplicidade).
3. O atacante chama `POST /auth/forgot-password` com o e-mail novo. `auth.service.ts:464-509` troca a senha da vítima e envia a provisória para o atacante.
4. Resultado: acesso com os papéis da vítima (`ADMIN_LOCAL`, designação `FINANCEIRO`, etc.), na mesma igreja. Não há bloqueio por hierarquia de papéis.

### SEC-02 — PII e oráculo de CPF no autocadastro público (Alto)
1. `POST /api/v1/public/igrejas/:slug/autocadastro` (`pessoas.routes.ts:66-69`) não exige autenticação nem rate limit. O `slug` é público (manifesto e feed `.ics`).
2. Com `nome_completo`, `email` ou `telefone` informados, `findPossiveisDuplicatas` (`pessoa.repository.ts:298-322`) devolve linhas reais (`id`, `nome_completo`, `email`, `telefone`, `status`), e `deduplicacao.service.ts:69` as inclui na resposta.
3. Com `cpf`, o erro 409 (`:24-31`) informa o nome da igreja onde o CPF existe. Isso permite sondar CPFs em todo o presbitério. Cada chamada válida cria um registro pendente (spam).

### SEC-03 — Login e refresh sem rate limit (Alto)
1. `auth.routes.ts:38` registra `/login` apenas com `validateDto`. `/refresh` (`:57`) também está sem limite.
2. `auth.service.ts:125-135` retorna 401 com mensagem genérica, mas sem contagem de falhas por IP ou conta.
3. Resultado: tentativas ilimitadas de senha contra qualquer e-mail conhecido. A cadência é limitada só pelo custo do bcrypt.

### SEC-04 — Redefinição de senha destrutiva (Alto)
1. `forgotPassword` (`auth.service.ts:464-509`) gera a senha provisória e chama `updatePasswordWithResetFlag` (`auth.repository.ts:108-126`) **antes** de o dono confirmar nada.
2. Essa função troca `senha_hash`, liga `precisa_trocar_senha`, desativa a biometria e incrementa `versao_token`.
3. Um terceiro que conheça o e-mail repete o pedido a cada janela do rate limit e mantém a conta travada para sempre. O mesmo vale para `firstAccess` (`:421-462`) enquanto `primeiro_acesso_concluido=false`.

---

## 4. Itens do escopo sem achado (confirmados)

Veja a seção 5 para a lista de controles. Itens do escopo que **não** geraram falha confirmada:
- **IDOR/BOLA em grupos:** `assertCelulaAccess` (`celula.service.ts:34-58`) valida tenant, liderança e participação.
- **Sobrescrita de `igreja_id`:** `tenant-guard.middleware.ts:140-146` ignora o `igreja_id` do corpo quando o usuário é local (o `igrejaId` camelCase é checado no serviço, `celula.service.ts:107-112`).
- **Path traversal em uploads:** nomes `crypto.randomUUID()` e `path.resolve` com prefixo verificado (`core.service.ts:23-32`).

---

## 5. Controles verificados como corretos

- **`ADMIN_GLOBAL` bloqueado em `/api/v1/financeiro/*`:** `FINANCEIRO_GUARD` (`financeiro.routes.ts:29-34`) só aceita `ADMIN_LOCAL` ou designação `FINANCEIRO`. No modo `LOCAL`, o `tenantGuard` define `activeRoles=['ADMIN_GLOBAL']` e `activeDesignacoes=[]`, então o resultado é 403. `resolveFinanceiroScope` (`financeiro-scope.ts:12-18`) é uma segunda barreira. `/consolidado-presbiterio` exige modo `PRESBITERIO` (`transacao.service.ts:75-83`), que nunca passa pelo guard: a rota é inalcançável (código morto).
- **Designações:** `ESTUDOS` e `FINANCEIRO` são lidas de `igreja_designacoes` por `pessoa_id` + `igreja_id` + `ativo` em cada requisição (`tenant-guard.middleware.ts:130-141`). A atribuição e revogação de designação exigem `ADMIN_LOCAL` e o tenant correto (`core.service.ts:269-328`).
- **Autoedição:** `MEMBRO`/`LIDER` não alteram grupo, papel, `igreja_id` ou status (`pessoa.service.ts:497-540`), com a ressalva de SEC-01 e SEC-13.
- **Anti-enumeração de mensagens** em `forgot-password` e `first-access` (mensagens genéricas, `auth.service.ts:407-412`), com a ressalva de SEC-17. Há rollback: o envio do e-mail ocorre dentro de `withTransaction`, então falha de envio desfaz a troca de senha. `change-password` incrementa `versao_token` e desativa a biometria (`auth.repository.ts:181`).
- **WebAuthn:** desafio de uso único com TTL de 5 min (`biometria.service.ts:25-52`). Valida `type`, `challenge`, `origin`, `crossOrigin`, hash do RP ID, flags UP/UV, `signCount` e assinatura. `MODO_BIOMETRIA_DEV` é proibido fora de `development` (`env.ts:88-95`). Em produção, `WEBAUTHN_RP_ID` e `WEBAUTHN_ORIGEM` não podem apontar para localhost (`env.ts:96-125`).
- **Senhas e tokens:** nenhuma resposta devolve `senha_hash` (a única ocorrência fora de `auth/` é um INSERT em `pessoa.service.ts:160`). O token de acesso fica em memória no front. O cookie de refresh é `httpOnly`, `sameSite=lax`, `secure` em produção, com `path=/api/v1/auth`.
- **Uploads:** validação de assinatura mágica JPEG/PNG/WebP, tamanho por categoria (3/3/5 MB) e nome aleatório. `/uploads` usa `Cross-Origin-Resource-Policy: cross-origin` de propósito (imagens de branding).
- **Service Worker:** a regra `NetworkOnly` (`sw.ts:38-44`) cobre `auth`, `financeiro`, `pessoas`, `presbiterio`, `uploads`, `audit-logs` e `public/manifest(.webmanifest)`. A navegação nega `/api/` e `/uploads/` (`sw.ts:28-33`). Pendências em SEC-06.
- **Audit logs:** `ADMIN_LOCAL` só lê o próprio tenant (`core.service.ts:396-400`); `igreja_id` forçado.
- **Papéis e designações:** `listIgrejas`, `getIgrejaById`, `listPapeis`, `listDesignacoes` e `atribuirPapel` verificam `tenantIgrejaId` (`core.service.ts:152-395`), com a lacuna de SEC-05.

---

## 6. Arquivos/Áreas Não Lidos ou Limitações

- **Sem execução dinâmica:** nada foi executado (sem testes, sem exploração, sem servidor). Todos os achados vêm de leitura estática. SEC-01, SEC-02, SEC-03 e SEC-04 devem ser reproduzidos em ambiente de teste.
- **Pasta `sql/` inexistente:** as migrations estão em `backend/src/database/migrations/` (`001`–`022`). Não foram lidas por completo. Não foi verificada a existência dos índices únicos `LOWER(TRIM(email_login))` (migrations 021/022) nem os `UNIQUE` globais de CPF (relevantes para SEC-12).
- **Leitura parcial em repositórios e serviços:** foram lidos integralmente `auth/*`, `core.service.ts`, `uploads.routes.ts` e os middlewares. Em `pessoas`, `grupos`, `agenda`, `ensino`, `dashboard`, `notificacoes` e `financeiro` a leitura foi dirigida (rotas, guards, funções de acesso por id). Não foram revisadas uma a uma as queries `WHERE id = $1` de todos os repositórios, e `dashboard.*`, `ensino/services/*`, `agenda/services/{evento,mural,checkin}.service.ts`, `grupos/services/celula-reuniao.service.ts` e `financeiro/services/{importacao,relatorios,orcamento,cadastros}.service.ts` ficaram sem revisão linha a linha. Podem existir IDOR adicionais.
- **Infraestrutura fora do repositório:** nginx/VM reais, TLS, HSTS, `X-Robots-Tag` efetivo em homologação, valores reais de `.env`, `NODE_ENV` da homologação e Cloudflare/proxy a montante não foram inspecionados (`trust proxy 1` assume um único proxy). O `docker-compose.prod.yml` foi lido apenas pelos nomes das variáveis.
- **Frontend:** não foi feita revisão exaustiva de XSS (`dangerouslySetInnerHTML` não aparece em `frontend/src` na busca realizada). `vite.config.ts` e a configuração do `vite-plugin-pwa` não foram lidos.
- **Dependências:** não foi rodado `npm audit` nem revisão de versões.
- **Observação de repositório:** `.gitignore:12` contém `docs/`. Este relatório e os demais arquivos de `docs/` ficam **fora do versionamento** (`git status` não os mostra) até que se ajuste essa regra.

---

## 7. Pontos de Melhorias e Plano de Ação

### Crítico / Alto — esforço rápido (corrigir primeiro)
- [ ] **SEC-01** · `backend/src/modules/pessoas/services/pessoa.service.ts` — remover `email` e `cpf` do `payload` de líder editando outra pessoa; exigir reautenticação/confirmação por e-mail na autoedição; não sincronizar `usuarios.email_login` fora de fluxo verificado.
- [ ] **SEC-03** · `backend/src/modules/auth/auth.routes.ts` — aplicar rate limit por IP + e-mail em `/login` e `/refresh`.
- [ ] **SEC-02** · `backend/src/modules/pessoas/services/deduplicacao.service.ts` — remover `possiveis_duplicatas` e o nome da igreja do 409; adicionar rate limit ao `POST /public/igrejas/:slug/autocadastro`.

### Alto — esforço médio
- [ ] **SEC-04** · `backend/src/modules/auth/auth.service.ts`, `auth.repository.ts` — trocar o fluxo por token de redefinição de uso único com expiração; não sobrescrever a senha antes da confirmação (`forgotPassword` e `firstAccess`).

### Médio — esforço rápido
- [ ] **SEC-06** · `frontend/src/contexts/AuthContext.tsx`, `frontend/src/sw.ts` — limpar `caches` e IndexedDB no logout; mover `/celulas`, `/agenda`, `/dashboard` para `NetworkOnly` (ou chave por usuário/tenant).
- [ ] **SEC-07** · `backend/src/modules/auth/auth.service.ts` (`logout`) — incrementar `versao_token` e rotacionar refresh token.
- [ ] **SEC-12** · `backend/src/shared/errors/AppError.ts` — remover `details: pgErr.detail` no 23505.
- [ ] **SEC-13** · `backend/src/modules/pessoas/services/pessoa.service.ts:689` — restringir `cargo_ids` a admin; exigir senha para trocar `email`/`cpf`.
- [ ] **SEC-08** · `backend/src/modules/notificacoes/schemas/notificacao.schemas.ts` — allowlist de hosts de push e `https` obrigatório.
- [ ] **SEC-05** · `backend/src/modules/core/core.service.ts`, `core.repository.ts` — validar que `usuario_id` e `celula_id` pertencem à igreja antes de atribuir papel.

### Médio — esforço médio/estrutural
- [ ] **SEC-09** · `backend/src/modules/uploads/uploads.routes.ts`, `app.ts` — restringir upload a `ADMIN_*` com `tenantGuard`; remover SVG ou sanitizar; `Content-Security-Policy: sandbox` no `/uploads`.
- [ ] **SEC-10** · `backend/src/app.ts`, `frontend/index.html`, `frontend/nginx.conf` — implementar o Stealth Gate com `X-Robots-Tag: noindex, nofollow`, `meta robots` e `robots.txt`; ou remover as flags de CI.
- [ ] **SEC-11** · `backend/src/modules/auth/biometria.service.ts`, `auth.controller.ts` — resposta uniforme no desafio; não expor `credencial_id`; vincular desafio ao usuário no `verificar`.

### Baixo — rápido
- [ ] **SEC-14** · `auth.middleware.ts:32`, `auth.service.ts:156` — tornar `versao_token` obrigatório.
- [ ] **SEC-15** · `backend/src/app.ts:62-72` — não devolver `error.message` no `/health`.
- [ ] **SEC-16** · `backend/src/app.ts:40-48` — allowlist de CORS também fora de produção.
- [ ] **SEC-17** · `backend/src/modules/auth/auth.service.ts` — `bcrypt.compare` fictício quando o usuário não existe.
- [ ] **SEC-20** · `frontend/src/lib/webauthn.ts` — não persistir e-mail em `localStorage`.
- [ ] **SEC-22** · `backend/src/modules/core/core.service.ts:110` — remover `has_pending_first_access` do manifesto público.
- [ ] **SEC-21** · `backend/src/modules/agenda/services/calendario.service.ts` — escapar valores do ICS e filtrar eventos públicos.
- [ ] **SEC-24** · `frontend/nginx.conf` — adicionar CSP, HSTS e `location /uploads/`.

### Baixo — médio/estrutural
- [ ] **SEC-18** · `backend/src/modules/auth/*-rate-limit.ts` — store compartilhado com TTL (Redis/Postgres).
- [ ] **SEC-19** · `backend/src/shared/middlewares/audit-log.interceptor.ts` — mascarar PII e definir retenção.
- [ ] **SEC-23** · `backend/src/modules/core/core.service.ts` — cache e rate limit para `icone-pwa`.
- [ ] **Geral** — reproduzir SEC-01 a SEC-04 em ambiente de teste, completar a revisão dos repositórios listados na seção 6 e rodar `npm audit`.
