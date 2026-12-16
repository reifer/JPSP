# Especificação Técnica de Transferência — `nova_funcao.md`
**Sistema de Origem:** Sistema Lighthouse  
**Funcionalidades Documentadas:**
1. **Leitura da Digital (Biometria / Passkeys / WebAuthn)**
2. **PWA WebApp (Android & iOS com Logo Dinâmica)**

---

## Parte 1 — Leitura da Digital (Biometria / Passkeys / WebAuthn)

### 1.1 Visão Geral e Modos de Operação
O sistema implementa autenticação biométrica baseada em **WebAuthn / Passkeys** (`PublicKeyCredential`, `navigator.credentials.create` e `navigator.credentials.get`) utilizando o autenticador de plataforma do dispositivo (`authenticatorAttachment: 'platform'`, ex.: leitor de digital, Face ID, Windows Hello) com verificação obrigatória do usuário (`userVerification: 'required'`).

Existem **dois modos de operação**:
1. **Modo Real (WebAuthn / Passkeys):**
   - Utilizado em produção e em navegadores com suporte a `PublicKeyCredential`.
   - Algoritmos aceitos na criação: `ES256` (`alg: -7`, curva `prime256v1` / P-256 ou `secp384r1`) e `RS256` (`alg: -257`, RSA `>= 2048` bits).
   - `attestation: 'none'`.
   - O backend valida criptograficamente `clientDataJSON`, `authenticatorData` (`rpIdHash`, flags `UP` e `UV`, `signCount`) e a assinatura DER/SPKI via `node:crypto`.
2. **Modo Simulação Local (Desenvolvimento):**
   - Ativado **exclusivamente** quando `NODE_ENV === 'development'` e `MODO_BIOMETRIA_DEV=true` (no backend) e `import.meta.env.DEV && import.meta.env.VITE_MODO_BIOMETRIA_DEV === 'true'` (no frontend).
   - Permite registrar credencial sintética (`dispositivo-dev-<uuid>`) sem chave pública SPKI e autenticar enviando `modo_dispositivo: true` em `/auth/biometria/verificar`.

#### Variáveis de Ambiente e Travas de Segurança
- **Backend (`backend/src/configuracao/ambiente.ts`):**
  - `WEBAUTHN_RP_ID` (default `'localhost'`): em `NODE_ENV=production`, **não pode** ser vazio, `'localhost'`, `'127.0.0.1'` ou `'::1'`.
  - `WEBAUTHN_RP_NOME` (default `'Sistema Lighthouse'`).
  - `WEBAUTHN_ORIGEM` (default `'http://localhost:5173'`): em `NODE_ENV=production`, exige URL `https://` válida e não-localhost.
  - `MODO_BIOMETRIA_DEV` (`'true' | 'false'`, default `'false'`): `ambiente.ts` **aborta o boot** se `MODO_BIOMETRIA_DEV=true` com `NODE_ENV !== 'development'`.
- **Frontend (`frontend/src/paginas/PaginaLogin.tsx` e `PainelEscopoAutenticado.tsx`):**
  - `VITE_MODO_BIOMETRIA_DEV`: só tem efeito quando `import.meta.env.DEV === true`.
- **Riscos/cuidados em produção:**
  - WebAuthn exige **HTTPS** válido (exceto `localhost`).
  - `WEBAUTHN_RP_ID` deve corresponder ao domínio exato onde o frontend roda (ex.: `light.iprsm.com.br`).
  - Os desafios efêmeros são mantidos **em memória** (`Map` no processo Node.js); portanto, em arquitetura multi-instância (múltiplos processos/containers), seria necessário mover o armazenamento de desafios para PostgreSQL ou Redis.

---

### 1.2 Dados, Campos e Persistência

#### Banco de Dados (PostgreSQL)
- **Colunas ativas na tabela `usuarios`** (`sql/01_schema_lighthouse.sql` + `sql/08_seguranca_tokens_biometria_lgpd.sql`):
  - `biometria_habilitada BOOLEAN NOT NULL DEFAULT FALSE`
  - `credencial_biometria_id VARCHAR(512) UNIQUE` — armazena `"<credencial_id>.<chave_publica_spki_b64url>"` (ou apenas `<credencial_id>` no modo simulação dev). O `<credencial_id>` não pode conter `.` e o conjunto não pode exceder 512 caracteres.
  - `biometria_sign_count BIGINT NOT NULL DEFAULT 0` — contador monotônico anti-clonagem do autenticador.
  - `versao_token INTEGER NOT NULL DEFAULT 1` — incrementado na troca/definição de senha ou revogação de sessão.
- **Ressalva conhecida no código atual:** a migração `sql/09_integridade_rls_biometria_auditoria.sql` já cria as tabelas `credenciais_biometria` e `desafios_biometria` com RLS por `instituicao_id`, porém `backend/src/servicos/biometria.servico.ts` **ainda** persiste uma única credencial por usuário diretamente nas colunas de `usuarios` e mantém os desafios em memória.
- **Limpeza automática na troca de senha (`backend/src/servicos/senha_temporaria.servico.ts`):** ao definir nova senha em `/auth/primeiro-acesso/definir-senha`, `biometria_habilitada = FALSE`, `credencial_biometria_id = NULL` e `biometria_sign_count = 0` são resetados.

#### Desafios em Memória (`backend/src/servicos/biometria.servico.ts`)
- Estrutura `Map<string, RegistroDesafio>`:
  - Chave: `desafio_id` (`crypto.randomUUID()`).
  - Valor: `{ desafio, usuario_id, instituicao_id, email, finalidade ('autenticacao' | 'registro'), expira_em }`.
  - `desafio`: 32 bytes aleatórios codificados em `base64url`.
  - `TTL_DESAFIO_MS = 300_000` (5 minutos).
  - `MAX_DESAFIOS_ATIVOS = 5000` (descarta expirados e remove o mais antigo se atingir o limite).
  - **Uso único:** `desafiosAtivos.delete(entrada.desafio_id)` é executado imediatamente ao ler o desafio em `vincularCredencialBiometria` e `verificarDesafioBiometria`.

#### Sessão, JWT e Armazenamento no Navegador
- **JWT (`backend/src/servicos/token.servico.ts`):**
  - Assinado com `HS256`, `issuer: 'sistema-lighthouse'`, expiração `JWT_EXPIRACAO` (padrão `'8h'`).
  - Claims: `{ sub, usuario_id, instituicao_id, funcao, grupo_id, provedor_auth: 'biometria', nome, email, versao_token }`.
- **Middleware (`backend/src/middlewares/autenticacao.middleware.ts`):**
  - Valida `Authorization: Bearer <token>`, confirma no banco que `usuarios.ativo = TRUE` e `instituicoes.ativo = TRUE`, e compara `versao_token`.
- **Navegador (`frontend/src/servicos/armazenamentoSessao.ts`):**
  - `sessionStorage['lighthouse_access_token']`: armazena o `access_token` JWT.
  - `localStorage['lighthouse_biometria_dispositivo']`: armazena apenas metadados não sensíveis `{ email: string, credencial_id: string, modo_dev?: boolean }` para exibir o botão de atalho na tela de login.

#### Eventos de Auditoria (`logs_auditoria`, `modulo: 'autenticacao'`)
- `biometria_desafio_negado_nao_habilitada`
- `biometria_registro_negado_usuario_divergente`
- `biometria_habilitada` (`payload_alteracao: { possui_chave_publica_webauthn }`)
- `biometria_revogada`
- `login_biometria_negado_nao_habilitada`
- `login_biometria_falha` (`payload_alteracao: { motivo }`)
- `login_biometria_sucesso` (`payload_alteracao: { modo_simulacao }`)

---

### 1.3 Endpoints, Contratos e Códigos HTTP
Todos os endpoints ficam sob `/api/auth/biometria/*` (definidos em `backend/src/rotas/autenticacao.rotas.ts`).  
`/auth/biometria/desafio` e `/auth/biometria/verificar` possuem rate limit estrito `limitadorAuthSensivel` (**15 requisições / 15 min por IP** em `backend/src/app.ts`).

1. **`POST /api/auth/biometria/desafio`**
   - **Autenticação:** obrigatória (inline via `exigirAutenticacao`) quando `finalidade === 'registro'`; pública quando `finalidade === 'autenticacao'`.
   - **Entrada (JSON):** `{ email?: string, finalidade?: 'autenticacao' | 'registro' }` (default `'autenticacao'`).
   - **Saída `200 OK`:**
     ```json
     {
       "desafio_id": "uuid",
       "desafio": "base64url-32-bytes",
       "rp_id": "light.iprsm.com.br",
       "rp_nome": "Sistema Lighthouse",
       "origem": "https://light.iprsm.com.br",
       "expira_em_segundos": 300,
       "credencial_permitida_id": "id-ou-null",
       "usuario": { "id": "uuid", "nome": "...", "email": "..." }
     }
     ```
     *(O campo `usuario` só é retornado quando `finalidade === 'registro'`.)*
   - **Erros:** `400` (e-mail ausente/inválido), `401` (token ausente/inválido no registro, ou biometria não habilitada na autenticação), `404` (usuário não encontrado/inativo no registro), `429` (rate limit), `500`.

2. **`POST /api/auth/biometria/registrar`**
   - **Autenticação:** obrigatória (`Authorization: Bearer <token>`).
   - **Entrada (JSON):** `{ desafio_id: string (uuid), credencial_id: string (min 4), chave_publica_spki_b64url?: string, client_data_json?: string }`.
   - **Validações:** desafio válido/não expirado/uso único, `finalidade === 'registro'`, `usuario_id` igual ao do JWT, `chave_publica_spki_b64url` obrigatória fora do modo dev, `clientData.type === 'webauthn.create'`, `challenge` exato, `origin === WEBAUTHN_ORIGEM`, `crossOrigin !== true`, chave SPKI válida (`ec` P-256/P-384 ou `rsa >= 2048`).
   - **Saída `200 OK`:** `{ "biometria_habilitada": true, "credencial_id": "..." }`.
   - **Erros:** `400`, `401`, `403` (desafio de outro usuário), `500`.

3. **`POST /api/auth/biometria/verificar`**
   - **Autenticação:** pública (`limitadorAuthSensivel`).
   - **Entrada (JSON):** `{ desafio_id: string (uuid), email: string, credencial_id: string, authenticator_data?: string, client_data_json?: string, signature?: string, modo_dispositivo?: boolean }`.
   - **Validações WebAuthn:** `clientData.type === 'webauthn.get'`, `challenge` exato, `origin === WEBAUTHN_ORIGEM`, `crossOrigin !== true`, `authenticatorData.length >= 37`, `rpIdHash` igual a `sha256(WEBAUTHN_RP_ID)` via `crypto.timingSafeEqual`, flags `(authData[32] & 0x05) === 0x05` (`UP` + `UV`), `signCount > biometria_sign_count` (quando `> 0`), e `crypto.verify('sha256', Buffer.concat([authData, sha256(clientData)]), spkiKey, signature)`.
   - **Saída `200 OK`:** `RespostaTokenAcesso` (`{ access_token, tipo_token: 'Bearer', expira_em, usuario }`).
   - **Erros:** `400`, `401` (desafio expirado/inválido, credencial divergente, assinatura/RP ID/UV/signCount inválido), `403` (biometria não habilitada ou usuário/instituição inativos), `429`, `500`.

4. **`DELETE /api/auth/biometria`**
   - **Autenticação:** obrigatória (`Authorization: Bearer <token>`).
   - **Saída `200 OK`:** `{ "biometria_habilitada": false }`.
   - **Erros:** `401`, `500`.

---

### 1.4 Comportamento Passo a Passo (Backend + Frontend)
1. **Habilitação (`PainelEscopoAutenticado.tsx` → `habilitarBiometria`):**
   - Usuário autenticado solicita `POST /auth/biometria/desafio` com `{ finalidade: 'registro' }`.
   - Frontend chama `criarCredencialWebAuthn(desafio)` (`webauthnNavegador.ts`), obtendo `credencial_id`, `chave_publica_spki_b64url` (`getPublicKey()`) e `client_data_json`.
   - Envia para `POST /auth/biometria/registrar`.
   - Salva `{ email, credencial_id, modo_dev }` em `localStorage` e recarrega o perfil.
2. **Login / Desbloqueio (`PaginaLogin.tsx` → `lidarDesbloqueioBiometrico`):**
   - Usa `email` digitado ou `biometriaSalva.email`.
   - Solicita `POST /auth/biometria/desafio` com `{ email, finalidade: 'autenticacao' }`.
   - Chama `assinarDesafioWebAuthn(desafio)` (`navigator.credentials.get` com `allowCredentials` restrito a `credencial_permitida_id`).
   - Envia asserção para `POST /auth/biometria/verificar`, recebe `access_token` e salva em `sessionStorage`.
3. **Desativação (`PainelEscopoAutenticado.tsx` → `desabilitarBiometria`):**
   - Confirma com o usuário, chama `DELETE /auth/biometria`, limpa `localStorage['lighthouse_biometria_dispositivo']` e recarrega o perfil.

---

## Parte 2 — PWA WebApp (Android & iOS com Logo Dinâmica)

### 2.1 Visão Geral e Compatibilidade Mobile
- **Android (Chrome):** instalável via `manifest.webmanifest` dinâmico (`/api/publico/manifest.webmanifest`), `display: "standalone"`, ícones PNG `192x192` e `512x512` (`any` e `maskable`), `theme_color: "#b45309"`, `background_color: "#f8fafc"`, e Service Worker `/sw.js` registrado em produção.
- **iOS (Safari):** instalável via *"Adicionar à Tela de Início"* usando meta tags `apple-mobile-web-app-capable="yes"`, `apple-mobile-web-app-status-bar-style="default"`, `apple-mobile-web-app-title="Lighthouse"` e `<link rel="apple-touch-icon" sizes="180x180" href="/api/publico/icone-pwa/180" />`.
- **Segurança:**
  - Exige **HTTPS** em produção/homologação.
  - **Zero SSRF:** o gerador de ícones (`gerarIconePwaPng`) **nunca** faz `fetch` de URLs externas; só processa arquivos locais já validados em `arquivos_midia` (`publico = TRUE`) dentro de `DIRETORIO_UPLOADS` via `resolverCaminhoSeguro`.
  - Uploads validados por **magic bytes** (`PNG`, `JPG`, `WEBP` até `UPLOAD_MAX_BYTES = 2 MB`; `SVG` bloqueado).
  - Cabeçalhos nas respostas de imagem: `X-Content-Type-Options: nosniff`, `Cross-Origin-Resource-Policy: same-origin`, `Cache-Control: public, max-age=3600`.

---

### 2.2 Dados, Campos e Fontes da Identidade Visual
- **Tabela `configuracoes`** (`chave`, `valor` por `instituicao_id`):
  - `logo_url`: URL pública (`/api/midias/<uuid>` ou `https://...`).
  - `logo_origem`: `'upload'` ou `'url'`.
  - `logo_midia_id`: UUID da mídia em `arquivos_midia` (presente apenas quando `logo_origem === 'upload'`).
  - `nome_exibicao`: nome do sistema (fallback `'Sistema Lighthouse'`).
  - `subtitulo_exibicao`: subtítulo (fallback `'Gestão Ministerial'`).
- **Tabela `arquivos_midia`** (`sql/11_midias_e_identidade_visual.sql`, com RLS por `instituicao_id`):
  - `id`, `instituicao_id`, `categoria IN ('logo_instituicao', 'foto_membro')`, `caminho_relativo` (único), `nome_original`, `mime_type`, `tamanho_bytes` (`1..2097152`), `sha256`, `publico`, `criado_por_usuario_id`, `criado_em`.
  - Storage em disco: `DIRETORIO_UPLOADS` (na VM: `/var/www/lighthouse/uploads`, fora de `releases/`), `client_max_body_size 5m;` no Nginx.
- **Web App Manifest (`/api/publico/manifest.webmanifest`):**
  - `id: "/"`, `name: "<nome_sistema> — <subtitulo_sistema>"`, `short_name` (máx. 16 chars), `description`, `start_url: "/"`, `scope: "/"`, `display: "standalone"`, `background_color: "#f8fafc"`, `theme_color: "#b45309"`, `lang: "pt-BR"`.
  - `icons`:
    - **Com upload interno (`logo_midia_id`):** `/api/publico/icone-pwa/192?v=<id>`, `/api/publico/icone-pwa/512?v=<id>` (`purpose: "any"`) e `/api/publico/icone-pwa/maskable-512?v=<id>` (`purpose: "maskable"`).
    - **Sem logo ou com URL externa:** `/icones/icon-192.png`, `/icones/icon-512.png` (`purpose: "any"`) e `/icones/icon-maskable-512.png` (`purpose: "maskable"`).
- **Processamento de Ícones (`sharp` em `configuracoes.servico.ts`):**
  - Variantes: `180` (iOS `apple-touch-icon`), `192`, `512` (proporção interna `0.8`, padding 10% por lado) e `maskable-512` (proporção interna `0.68`, safe-zone >= 16% por lado).
  - Usa `fit: 'contain'` + `.flatten({ background: '#f8fafc' })` + `.png()` para preservar proporção sem distorção e garantir fundo opaco no iOS.

---

### 2.3 Endpoints, Arquivos Estáticos e Service Worker
- **Rotas Backend (`backend/src/rotas/configuracoes.rotas.ts`):**
  - `GET /api/publico/identidade` (pública): retorna `{ nome_instituicao, nome_sistema, subtitulo_sistema, logo_url }`.
  - `GET /api/publico/manifest.webmanifest` (pública): retorna `application/manifest+json; charset=utf-8`.
  - `GET /api/publico/icone-pwa/:variante` (pública): retorna `200 image/png` quando há `logo_midia_id` válido, ou `302` para `/icones/<fallback>.png`.
  - `GET /api/midias/:id` (`midias.rotas.ts`): serve arquivos de `arquivos_midia`.
  - `PUT /api/configuracoes/identidade` e `POST /api/configuracoes/logo` (autenticadas, `administrador` e `pastor`, com auditoria e remoção da mídia anterior).
- **Arquivos Frontend:**
  - `frontend/public/icones/`: `favicon.svg`, `icon-192.png`, `icon-512.png`, `icon-maskable-512.png`, `apple-touch-icon.png`.
  - `frontend/public/manifest.webmanifest` (fallback estático).
  - `frontend/public/sw.js`:
    - **Cacheia:** apenas `/icones/*` e fallback offline de navegação (`caches.match('/index.html')` quando `fetch` falha).
    - **NUNCA cacheia:** requisições não-`GET`, rotas `/api/*` (auth, membros, financeiro, configurações, mídias, uploads) ou origens externas.
  - `frontend/src/main.tsx`: registra `/sw.js` apenas quando `import.meta.env.PROD && 'serviceWorker' in navigator`.
  - `frontend/src/componentes/LogoSistema.tsx`: exibe `<img>` com `object-fit: contain` e fallback automático (`onError`) para o emblema CSS `.farol-emblema`.

---

### 2.4 Comportamento Passo a Passo e Limitações Reais
1. **Upload de logo:** Administrador/Pastor envia PNG/JPG/WEBP (<= 2 MB) em `POST /api/configuracoes/logo` → salva em `arquivos_midia` (`publico = TRUE`) → atualiza `logo_url`, `logo_origem = 'upload'`, `logo_midia_id` → remove arquivo antigo → `/api/publico/manifest.webmanifest` passa a servir `?v=<novo_id>` e `/api/publico/icone-pwa/*` gera PNGs proporcionais.
2. **URL externa ou remoção:** `PUT /api/configuracoes/identidade` limpa `logo_midia_id` e remove arquivo antigo do disco → `/api/publico/icone-pwa/*` volta a redirecionar (`302`) para os ícones padrão do Lighthouse.
3. **Limitações reais dos navegadores:**
   - **iOS Safari:** o ícone na tela inicial é congelado no momento da instalação; trocar a logo no sistema exige remover o atalho e adicioná-lo novamente.
   - **Android Chrome (WebAPK):** atualiza o ícone automaticamente apenas quando o `manifest.webmanifest` muda (garantido pelo `?v=<logo_midia_id>`), mas a atualização pode levar horas/dias dependendo da política de revalidação do Chrome.

---

## Parte 3 — Guia Prático de Portabilidade para Outro Sistema

1. **Banco de Dados:**
   - Colunas em `usuarios`: `biometria_habilitada`, `credencial_biometria_id`, `biometria_sign_count`, `versao_token`.
   - Tabela `configuracoes` (chave-valor por tenant) e tabela `arquivos_midia` (metadados + `sha256` + `publico`).
2. **Variáveis de Ambiente:**
   - `WEBAUTHN_RP_ID`, `WEBAUTHN_RP_NOME`, `WEBAUTHN_ORIGEM`, `MODO_BIOMETRIA_DEV=false` (em produção), `DIRETORIO_UPLOADS`, `UPLOAD_MAX_BYTES=2097152`.
3. **Dependências Backend:**
   - `jsonwebtoken`, `multer`, `sharp`, `express-rate-limit`, `zod` (e `node:crypto` nativo para WebAuthn e SHA-256).
4. **Endpoints Mínimos:**
   - Biometria: `POST /auth/biometria/desafio`, `POST /auth/biometria/registrar`, `POST /auth/biometria/verificar`, `DELETE /auth/biometria`.
   - PWA/Mídia: `GET /publico/identidade`, `GET /publico/manifest.webmanifest`, `GET /publico/icone-pwa/:variante`, `GET /midias/:id`, `POST /configuracoes/logo`, `PUT /configuracoes/identidade`.
5. **Frontend:**
   - Utilitário WebAuthn (`create`/`get` com `platform` + `userVerification: 'required'`), `index.html` com meta tags iOS + `manifest`, `/sw.js` ignorando `/api/*` e componente de logo com `object-fit: contain` + fallback.
6. **Checklist de Validação:**
   - Testar registro/login/revogação WebAuthn em HTTPS real; validar rejeição de `signCount` repetido e desafio reutilizado.
   - Testar upload PNG/JPG/WEBP (<= 2 MB), rejeição de SVG/`> 2 MB`, `manifest.webmanifest` `200`, `icone-pwa/180` (`200` com logo e `302` sem logo) e instalação no Android Chrome e iOS Safari.

---

## Parte 4 — Plano de Implementação Adaptado ao Repositório (Fases e Tarefas)

### 4.1 Mapeamento Real no Repositório Atual (`Sistema JPSP / Lighthouse`)

| Referência em `nova_funcao.md` | Caminho / Convenção Real neste Repositório |
| --- | --- |
| Prefixo de API (`/api/*`) | `/api/v1/*` (`backend/src/app.ts`) |
| Variáveis de ambiente (`backend/src/configuracao/ambiente.ts`) | `backend/src/config/env.ts` + `.env.example` |
| Migrations (`sql/08...`, `sql/11...`) | `backend/src/database/migrations/019_biometria_webauthn.sql` (após `018_estruturacao_rbac_e_designacoes.sql`) |
| Autenticação / JWT (`rotas/autenticacao.rotas.ts`, `token.servico.ts`) | `backend/src/modules/auth/` (`auth.routes.ts`, `auth.service.ts`, `auth.repository.ts`, `shared/middlewares/auth.middleware.ts`) |
| Auditoria (`logs_auditoria`) | `audit_logs` via `recordAuditLog` (`backend/src/shared/middlewares/audit-log.interceptor.ts`) |
| Branding / Logo (`configuracoes`, `arquivos_midia`) | `presbiterios` (`nome_ministerio`, `logo_url`, migration `009`), `igrejas_locais` (`logo_url`, `cor_primaria`), `backend/src/modules/uploads/uploads.routes.ts` (`backend/uploads/logos/`) |
| Manifesto Público (`/api/publico/manifest.webmanifest`) | `GET /api/v1/public/manifest.webmanifest` e `GET /api/v1/public/manifest` (`backend/src/modules/core/core.routes.ts` / `core.service.ts`) |
| PWA / Service Worker (`frontend/public/sw.js`) | `vite-plugin-pwa` (`strategies: 'injectManifest'`, `frontend/src/sw.ts`, `frontend/vite.config.ts`, `frontend/index.html`) |
| Frontend Login & Admin | `frontend/src/features/auth/LoginPage.tsx`, `frontend/src/contexts/AuthContext.tsx`, `frontend/src/features/core/IgrejasAdminPage.tsx` |

---

### 4.2 Fases e Checklist de Execução

#### Fase 0 — Auditoria do Core/Stack, Mapeamento e Travas de Segurança
- [x] **T0.1:** Leitura integral de `docs/nova_funcao.md`, `docs/00-SDD-CORE-ARQUITETURA.md`, `docs/10-AUDITORIA-PWA-DEPLOY.md`, `README.md` e auditoria do código atual.
- [x] **T0.2:** Mapeamento de rotas `/api/v1/*`, tabelas (`usuarios`, `presbiterios`, `igrejas_locais`, `audit_logs`), uploads locais (`backend/uploads/logos/`) e stack PWA (`vite-plugin-pwa` + `frontend/src/sw.ts`).
- [x] **T0.3:** Inventário do que já existe pronto no sistema (`presbiterios.logo_url`, `PATCH /api/v1/presbiterio/branding`, `POST /api/v1/presbiterio/branding/logo`, `GET /api/v1/public/manifest[.webmanifest]` com `logo_url`, `IgrejasAdminPage.tsx` com URL + Upload e `LoginPage.tsx` com logo dinâmica + fallback).
- [x] **T0.4:** Adicionar e validar variáveis `WEBAUTHN_RP_ID`, `WEBAUTHN_RP_NOME`, `WEBAUTHN_ORIGEM` e `MODO_BIOMETRIA_DEV` em `backend/src/config/env.ts` e `.env.example`, com travas de boot em `NODE_ENV=production` (abortar se `MODO_BIOMETRIA_DEV=true` fora de `development`; exigir `https://` e `WEBAUTHN_RP_ID` não-localhost em produção).
- [x] **T0.5:** Definir plano de atualização documental (`docs/00-DB-SCHEMA-GLOBAL.md`, `docs/00-SDD-CORE-ARQUITETURA.md`, `docs/07-SDD-DASHBOARDS-PWA.md`, `docs/10-AUDITORIA-PWA-DEPLOY.md` e `README.md`).

#### Fase 1 — Banco de Dados e Backend (WebAuthn / Biometria / Passkeys + Ícones PWA Dinâmicos)
- [x] **T1.1:** Criar e aplicar migration `backend/src/database/migrations/019_biometria_webauthn.sql` adicionando `biometria_habilitada`, `credencial_biometria_id` (`UNIQUE`), `biometria_sign_count` e `versao_token` em `usuarios`.
- [x] **T1.2:** Atualizar `auth.middleware.ts`, `auth.service.ts` e `auth.repository.ts` para incluir/validar `versao_token` no JWT e resetar biometria + incrementar `versao_token` em `/auth/change-password` e `/auth/forgot-password`.
- [x] **T1.3:** Implementar `backend/src/modules/auth/biometria.service.ts` (desafios efêmeros com TTL 5 min, uso único, verificação criptográfica WebAuthn `ES256`/`RS256` via `node:crypto`, validação de `rpIdHash`, flags `UP`+`UV`, `signCount` monotônico, modo simulação restrito a `NODE_ENV=development` + `MODO_BIOMETRIA_DEV=true`, e auditoria em `audit_logs`).
- [x] **T1.4:** Expor rotas em `backend/src/modules/auth/auth.routes.ts` com rate limit estrito (`15 req / 15 min` por IP em desafio/verificação): `POST /api/v1/auth/biometria/desafio`, `POST /api/v1/auth/biometria/registrar`, `POST /api/v1/auth/biometria/verificar` (retornando sessão/tokens compatíveis com `AuthContext`) e `DELETE /api/v1/auth/biometria`.
- [x] **T1.5:** Instalar `sharp` no `backend` e implementar `GET /api/v1/public/icone-pwa/:variante` (`180`, `192`, `512`, `maskable-512`) com política **Zero SSRF** (processando apenas arquivos locais em `backend/uploads/logos/`, `fit: 'contain'` + fundo `#f8fafc` + PNG opaco; `302` fallback para `/icons/...` quando sem upload local) e atualizar `getManifest` (`core.service.ts`) para apontar `icons` com cache-busting (`?v=...`) quando houver logo local.

#### Fase 2 — Frontend (Login/Desbloqueio Biométrico + Gestão de Biometria + PWA Android/iOS)
- [x] **T2.1:** Criar utilitário `frontend/src/lib/webauthn.ts` (`criarCredencialWebAuthn`, `assinarDesafioWebAuthn` com `authenticatorAttachment: 'platform'` e `userVerification: 'required'`, além de suporte a `VITE_MODO_BIOMETRIA_DEV` apenas em `import.meta.env.DEV`) e helper de metadados não sensíveis em `localStorage['lighthouse_biometria_dispositivo']`.
- [x] **T2.2:** Integrar desbloqueio biométrico em `frontend/src/features/auth/LoginPage.tsx` e `frontend/src/contexts/AuthContext.tsx` (botão de acesso com digital/biometria, tratamento amigável de cancelamento/erro e fallback transparente para e-mail + senha).
- [x] **T2.3:** Criar controle de habilitação/revogação de biometria para o usuário autenticado (ativar digital neste dispositivo / desativar biometria) integrado a `POST /api/v1/auth/biometria/registrar` e `DELETE /api/v1/auth/biometria`.
- [x] **T2.4:** Atualizar `frontend/index.html` com `<link rel="manifest" href="/api/v1/public/manifest.webmanifest" />`, meta tags iOS (`apple-mobile-web-app-capable`, `apple-mobile-web-app-status-bar-style`, `apple-mobile-web-app-title="Lighthouse"`) e `<link rel="apple-touch-icon" sizes="180x180" href="/api/v1/public/icone-pwa/180" />`.
- [x] **T2.5:** Revisar `frontend/src/sw.ts` garantindo que rotas sensíveis (`/api/v1/auth/*`, `/api/v1/financeiro/*`, `/api/v1/pessoas/*`, `/api/v1/presbiterio/*`, `/api/v1/uploads/*`) nunca sejam cacheadas, preservando apenas precache estático, ícones e fluxos offline existentes.

#### Fase 3 — Testes, Validação Ponta a Ponta, Atualização de `docs/` e `README.md` e Deploy
- [x] **T3.1:** Criar testes automatizados de backend cobrindo WebAuthn (desafio, registro, verificação, rejeição de desafio reutilizado/`signCount` repetido/origem inválida, revogação, reset na troca de senha, `versao_token`, rate limit) e `GET /api/v1/public/icone-pwa/:variante` (`200 image/png` com upload local, `302` sem upload local, bloqueio SSRF).
- [x] **T3.2:** Criar/atualizar testes automatizados de frontend para `LoginPage` (desbloqueio biométrico + fallback) e `BiometriaButton` (gestão de biometria).
- [x] **T3.3:** Rodar bateria completa (`npm run typecheck`, `npm run test:backend`, `npm --workspace=frontend run test`, `npm run build:backend`, `npm run build:frontend`) com 0 erros.
- [x] **T3.4:** Atualizar documentação do projeto: `docs/00-DB-SCHEMA-GLOBAL.md` (migration `019`), `docs/00-SDD-CORE-ARQUITETURA.md` (WebAuthn + `versao_token`), `docs/07-SDD-DASHBOARDS-PWA.md` e `docs/10-AUDITORIA-PWA-DEPLOY.md` (ícones dinâmicos + iOS + SW + deploy HTTPS) e `README.md` (variáveis WebAuthn em produção e seção PWA/Biometria).
- [ ] **T3.5:** Checklist de validação em ambiente HTTPS real (`https://light.iprsm.com.br` em `/var/www/lighthouse`):
  - Confirmar `NODE_ENV=production`, `MODO_BIOMETRIA_DEV=false`, `WEBAUTHN_RP_ID=light.iprsm.com.br` e `WEBAUTHN_ORIGEM=https://light.iprsm.com.br`.
  - Testar cadastro e desbloqueio biométrico (digital / Face ID / Windows Hello) e fallback para e-mail/senha.
  - Testar instalação e atualização do ícone PWA no Android Chrome e iOS Safari (*Adicionar à Tela de Início*).
