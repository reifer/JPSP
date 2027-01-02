# 06-UI-UX-FLUXOS: Arquitetura de Navegação, Fluxos Críticos e Padrões Mobile-First

> [!NOTE] Alinhamento Vigente na `main` (Migrations `001`–`025` / Pós-`PR-15`)
> Este documento preserva a especificação fundacional dos fluxos (originalmente redigida com 5 papéis e 13 igrejas). Na `main` consolidada (**Lighthouse Sistema de Gestão Ministerial**, `docs/00-DB-SCHEMA-GLOBAL.md` com **52 tabelas** e `docs/Estruturacao_RBAC.md`), vigoram **4 papéis RBAC** (`ADMIN_GLOBAL`, `ADMIN_LOCAL`, `LIDER_CELULA`, `MEMBRO`) + **2 designações locais** (`FINANCEIRO`, `ESTUDOS`), igrejas locais dinâmicas, `ADMIN_GLOBAL` bloqueado no Financeiro (exceto `/meus-comprovantes`, aberto aos 4 papéis), primitivas acessíveis WCAG 2.1 A/AA (`ModalDialog`, `DrawerDialog`, `ConfirmDeleteModal`, `Tabs`, `FormField`, `Button`, `Badge`), tema `--color-primary-rgb` com contraste >= 4.5:1 e validação contínua via `vitest-axe` + matriz RBAC nos 6 perfis.

A experiência de usuário do Sistema Integrado de Gestão da Juventude do Presbitério organiza os cinco módulos operacionais — **Pessoas**, **Grupos**, **Ensino**, **Financeiro** e **Agenda** — sobre uma arquitetura hierárquica multi-tenant que atende simultaneamente o nível global do presbitério, as 13 igrejas locais, as células e o portal individual do jovem. Este documento consolida o mapa de navegação por perfil, os fluxos transacionais críticos entre camadas e os padrões de interface mobile-first necessários para eliminar gargalos de usabilidade herdados e garantir operação fluida em campo.

---

## 1. Arquitetura de Contexto, Troca de Escopo e Princípios de Navegação

A interface do sistema desacopla a identidade do usuário da sua permissão operacional corrente, refletindo diretamente a separação entre `usuarios` e `usuario_papeis` definida na arquitetura core. Como um mesmo jovem pode acumular múltiplos papéis em escopos distintos — por exemplo, atuar como `MEMBRO` na sua igreja local, exercer a função de `LIDER_CELULA` em uma célula específica e atuar como `TESOUREIRO_LOCAL` ou `PROFESSOR_ENSINO` —, a camada de apresentação exige um mecanismo explícito de seleção de contexto no cabeçalho global (`TenantSwitcher`), além de adaptar dinamicamente menus, botões de escrita e dashboards ao escopo ativo. Embora a arquitetura também contemple papéis complementares como `DIRETORIA_PRESBITERIO` e `PROFESSOR_ENSINO`, o detalhamento a seguir concentra-se nos cinco perfis operacionais principais.

Após a autenticação em `POST /api/v1/auth/login`, o frontend recebe a lista `contextos_disponiveis` contendo as igrejas e papéis vinculados ao usuário e passa a enviar, em toda requisição autenticada, os cabeçalhos `X-Context-Igreja-Id` e `X-Context-Modo` (`PRESBITERIO` ou `LOCAL`). A regra de visibilidade da interface espelha o comportamento do `TenantGuard` no backend:

- **Troca de contexto para `ADMIN_GLOBAL` (Pastor do Presbitério):** O `TenantSwitcher` no cabeçalho exibe a opção **Visão Presbitério** (`X-Context-Modo = PRESBITERIO`) e a lista das 13 igrejas locais cadastradas em `igrejas_locais`. Ao escolher uma igreja específica, a interface aplica a identidade visual daquela juventude (`nome_juventude`, `logo_url` e `cor_primaria`) e passa a enviar o respectivo `X-Context-Igreja-Id`, permitindo suporte e gestão direta naquela unidade.
- **Bloqueio de escopo para perfis locais:** Para `ADMIN_LOCAL`, `TESOUREIRO_LOCAL`, `LIDER_CELULA` e `MEMBRO`, o `TenantSwitcher` exibe apenas a igreja (ou células) às quais o usuário possui vínculo ativo em `usuario_papeis`. Caso o usuário acumule papéis em mais de um escopo dentro da mesma igreja, o seletor permite alternar o papel ativo via `POST /api/v1/auth/switch-context`, registrando a troca em `audit_logs`.
- **Sinalização de recursos híbridos (`escopo`):** Nos módulos **Agenda** e **Ensino**, registros com `escopo = 'PRESBITERIO'` aparecem nas listagens locais com badge identificador de origem global e com ações de edição/exclusão bloqueadas na interface para usuários sem papel de nível `PRESBITERIO`, evitando frustração antes mesmo de uma eventual resposta `403 Forbidden` da API.
- **Unificação de governança sem paywalls:** Diferentemente do sistema legado onde `Histórico de ações` em Pessoas e Financeiro, `Anexos de arquivo` em Campos Adicionais e `Orçamentos Anuais` ficavam ocultos atrás de travas comerciais (Planos Ouro e Diamante), a interface do presbitério expõe trilhas de auditoria, anexos e planejamento orçamentário nativamente aos papéis autorizados.

---

## 2. Mapa de Navegação (Sitemap) e Dashboard Inicial por Perfil

A visibilidade de módulos e submódulos no menu lateral (*sidebar* no desktop e barra inferior / gaveta no mobile) deriva diretamente da matriz de permissões granulares da arquitetura core. A tabela a seguir sintetiza o acesso por módulo entre os cinco papéis principais, servindo como referência para o roteamento condicional e a renderização de itens de navegação no frontend.

| Módulo / Submódulo | `ADMIN_GLOBAL` | `ADMIN_LOCAL` | `TESOUREIRO_LOCAL` | `LIDER_CELULA` | `MEMBRO` |
| --- | --- | --- | --- | --- | --- |
| **Dashboard Inicial** | Visão Presbitério (13 igrejas) ou Visão Local | Painel da Juventude Local | Painel Financeiro Local | Painel das Células Lideradas | Portal do Jovem |
| **Pessoas — Listagem e Cadastro** | Leitura global + Transferência | CRUD completo da igreja | Somente leitura (vincular entradas) | Lê membros da célula + Cadastra visitante | Edita apenas próprio perfil |
| **Pessoas — Taxonomias, Campos e Relatórios** | Global (`PRESBITERIO`) + Leitura local | CRUD local + Uso de globais | Oculto | Oculto | Aniversariantes (se habilitado) |
| **Pessoas — Histórico (`audit_logs`)** | Leitura global e por igreja | Leitura da própria igreja | Oculto | Oculto | Oculto |
| **Grupos / Células — Gestão e Reuniões** | Leitura global + Métricas | CRUD completo da igreja | Oculto | Edita própria célula + Lança frequência | Visualiza própria célula e cronograma |
| **Grupos — Categorias e Relatórios** | Leitura consolidada (15 relatórios) | CRUD categorias + 15 relatórios | Oculto | Relatórios da própria célula | Oculto |
| **Ensino — Estudos, Escolas e Turmas** | CRUD `PRESBITERIO` + Leitura locais | CRUD `LOCAL` + Inscreve em globais | Oculto | Somente leitura (progresso da célula) | Acessa aulas, materiais e certificados |
| **Ensino — Acompanhamento Pessoal** | Leitura consolidada | CRUD local | Oculto | Acompanha discipulados da célula | Visualiza sua própria jornada |
| **Financeiro — Caixa, Contas e Lançamentos** | CRUD Caixa `PRESBITERIO` + Relatórios | CRUD Caixa `LOCAL` | CRUD Caixa `LOCAL` | Oculto | Apenas próprios comprovantes e inscrições |
| **Financeiro — Orçamentos e Auditoria** | Orçamento `PRESBITERIO` + Visão consolidada | Orçamento `LOCAL` + Auditoria local | Orçamento `LOCAL` + Auditoria local | Oculto | Oculto |
| **Agenda — Calendário, Eventos e Mural** | CRUD `PRESBITERIO` + Leitura locais | CRUD `LOCAL` + Lê globais | Leitura local e global | Lê agenda + Confirma presença da célula | Visualiza agenda + Faz check-in |

### 2.1. Perfil `ADMIN_GLOBAL` (Pastor do Presbitério)

No modo padrão **Visão Presbitério**, o `ADMIN_GLOBAL` opera a partir de uma torre de controle federada alimentada por `GET /api/v1/presbiterio/dashboard`, com capacidade de alternar para qualquer uma das 13 unidades pelo `TenantSwitcher`. A navegação prioriza governança consolidada, criação de recursos compartilhados (`escopo = 'PRESBITERIO'`) e mobilidade de membros entre igrejas.

- **Dashboard Inicial (`Visão Presbitério`):**
  - **KPIs consolidados das 13 igrejas:** Total de jovens ativos no presbitério, quantidade de células ativas vs. inativas (regra dos 30 dias), frequência média nas reuniões, aniversariantes do mês e fila de transferências recentes.
  - **Comparativo entre unidades:** Tabela e ranking operacional das 13 igrejas locais com indicadores de crescimento de células, turmas de ensino em andamento e saúde financeira consolidada (saldo do caixa do presbitério e resumo de receitas/despesas por igreja).
  - **Atalhos globais:** Botões rápidos para transferir jovem entre igrejas, criar evento global do presbitério e publicar trilha/estudo global.
- **Menu Lateral (`Visão Presbitério`):**
  - **Visão Geral:** Dashboard consolidado do presbitério e seletor rápido das 13 igrejas (`GET /api/v1/igrejas`).
  - **Igrejas Locais (Tenants):** Cadastro e gestão das 13 unidades (`nome_igreja`, `nome_juventude`, `slug`, `logo_url`, `cor_primaria`, status ativo) e atribuição de papéis `ADMIN_LOCAL` e `TESOUREIRO_LOCAL`.
  - **Pessoas:** Listagem global filtrável por igreja, fila de transferências (`pessoa_transferencias`), categorias/cargos globais (`escopo = 'PRESBITERIO'`), aniversariantes e relatórios consolidados.
  - **Células:** Visão consolidada das redes de células das 13 igrejas, mapa geográfico global e relatórios de retenção e multiplicação.
  - **Ensino:** Estudos globais (como séries compartilhadas do presbitério), escolas e turmas globais, além de leitura das turmas locais.
  - **Financeiro:** Caixa próprio do Presbitério (contas, transações, categorias, centros de custo, orçamentos e auditoria do presbitério) e painel de relatórios consolidados das 13 igrejas (somente leitura sobre caixas locais).
  - **Agenda:** Calendário unificado do presbitério, gestão de eventos globais (como conferências e acampamentos regionais) e mural de avisos global.
  - **Auditoria Global:** Consulta transversal de `audit_logs` filtrável por igreja, entidade, ação e período.

### 2.2. Perfil `ADMIN_LOCAL` (Líder da Juventude Local)

O `ADMIN_LOCAL` atua exclusivamente dentro da sua `igreja_id` validada pelo `TenantGuard`, com autonomia completa de CRUD sobre todos os cinco módulos locais e acesso de leitura e inscrição aos recursos de `escopo = 'PRESBITERIO'`.

- **Dashboard Inicial (`Igreja Local`):**
  - **Resumo da juventude:** Total de jovens ativos vs. arquivados, cadastros pendentes de revisão vindos das células (`PENDING_REVIEW`), aniversariantes do dia/mês e alertas de evasão (membros com 3 ausências consecutivas em células).
  - **Saúde das células e ensino:** Células ativas vs. células há mais de 21 dias sem lançamento (alerta preventivo antes dos 30 dias), turmas de ensino em andamento e acompanhamentos pessoais atrasados.
  - **Pulso financeiro e agenda:** Saldo atual das contas locais, recebimentos/pagamentos pendentes ou em atraso e próximos eventos locais e do presbitério.
- **Menu Lateral:**
  - **Visão Geral:** Painel da igreja local.
  - **Pessoas:** Listagem geral (`/people/all` com abas `Ativos`, `Arquivados` e fila `Pendentes de Revisão`), Cadastro (`/people/add`), Categorias (`/people/categories`), Campos Adicionais (`/people/extrafields`), Aniversários (`/people/birthday`), Relatórios (`/people/reports`) e Histórico de Ações (`/people/history`).
  - **Grupos / Células:** Listagem em cards (`/groups/all`), Novo Grupo (`/groups/add`), Categorias (`/groups/categories` com as 6 nativas bloqueadas + customizadas) e 15 Relatórios (`/groups/reports`).
  - **Ensino:** Estudos (`/education/studies/all` exibindo estudos locais e do presbitério), Escolas e Turmas (`/education/schools/classes` com ações locais e inscrição em turmas globais) e Acompanhamento Pessoal (`/education/orientations/all`).
  - **Financeiro:** Visão Geral (`/financial/overview`), Transações (`/financial/transactions`), Orçamentos Anuais (`/financial/budgets`), Categorias (`/financial/categories`), Contas (`/financial/accounts`), Centros de Custos (`/financial/costcenters`), Contatos (`/financial/contacts`), Relatórios (`/financial/reports`) e Histórico de Ações (`/financial/history`).
  - **Agenda:** Calendário (`/schedule/calendar` exibindo eventos locais e globais), Eventos com Inscrição (`/schedule/events-v2`) e Mural de Avisos (`/schedule/murals`).
  - **Configurações da Juventude:** Edição de identidade visual da unidade (`PATCH /api/v1/igrejas/:id`) e gestão de papéis locais (`LIDER_CELULA`, `TESOUREIRO_LOCAL`, `PROFESSOR_ENSINO`).

### 2.3. Perfil `TESOUREIRO_LOCAL` (Tesoureiro da Juventude Local)

O `TESOUREIRO_LOCAL` possui interface enxuta e focada em tesouraria, bloqueando módulos pastorais e de células para reduzir ruído operacional e proteger dados sensíveis de membros.

- **Dashboard Inicial:**
  - **Painel financeiro direto (`/financial/overview`):** Os 6 KPIs operacionais (`Recebido hoje`, `Pago hoje`, `A receber hoje`, `A pagar hoje`, `Recebimentos em atraso`, `Pagamentos em atraso`), saldo atual discriminado por conta (como a conta bancária local e caixa físico), atalhos `[+ Receita]` e `[+ Despesa]` e comparativo mensal/anual.
  - **Alertas de fechamento:** Indicador de status do período contábil corrente (aberto vs. fechado) e contagem de lançamentos órfãos ("Sem conta", "Sem categoria" ou "Sem centro de custo") aguardando classificação.
- **Menu Lateral:**
  - **Financeiro:** Acesso integral às 9 rotas operacionais do módulo (`Visão Geral`, `Transações`, `Orçamentos Anuais`, `Categorias`, `Contas`, `Centros de Custos`, `Contatos`, `Relatórios` e `Histórico de Ações`).
  - **Pessoas (Somente Leitura):** Lista simplificada apenas com nome, status e contato básico para vincular dízimos, ofertas e inscrições pagos por membros, sem acesso a anotações privadas, campos adicionais ou histórico de pessoas.
  - **Agenda (Somente Leitura):** Visualização de calendário e eventos pagos da igreja e do presbitério para conciliação de inscrições e centros de custo.

### 2.4. Perfil `LIDER_CELULA` (Líder / Co-Líder de Célula)

O `LIDER_CELULA` tem sua navegação restrita às células onde possui vínculo ativo (`req.allowedCelulaIds`) e desenhada prioritariamente para uso em smartphone durante ou logo após as reuniões semanais.

- **Dashboard Inicial:**
  - **Cartões das células lideradas:** Nome da célula, dia/horário do encontro, contagem de membros ativos, status de atividade (indicador verde se houve reunião nos últimos 21 dias; alerta âmbar entre 21 e 29 dias; alerta vermelho a partir de 30 dias sem reunião).
  - **Ação primária em destaque:** Botão `[Lançar Frequência Agora]` e atalho `[Cadastrar Visitante]`.
  - **Radar pastoral da célula:** Lista de membros da célula com 2 ou mais ausências consecutivas, aniversariantes da semana na célula e próximo estudo indicado para a reunião.
- **Menu Lateral:**
  - **Minha(s) Célula(s):** Gestão interna (`/groups/view/:id` com abas `Participantes`, `Reuniões / Frequência` e `Edição básica da célula`).
  - **Pessoas da Célula:** Listagem dos membros e visitantes vinculados à(s) sua(s) célula(s), com botão de cadastro rápido de visitante (enviado para revisão da igreja local).
  - **Ensino (Somente Leitura):** Acesso aos estudos disponíveis para aplicar na célula e acompanhamento do progresso acadêmico dos alunos que participam da sua célula.
  - **Agenda (Leitura + Confirmação):** Calendário local e do presbitério, mural de avisos e confirmação de presença da célula em eventos.

### 2.5. Perfil `MEMBRO` (Jovem / Portal do Membro)

O `MEMBRO` acessa um portal pessoal de autoatendimento e engajamento, estritamente limitado ao seu próprio `usuario_id` e `pessoa_id`, além de conteúdos públicos/compartilhados da sua igreja e do presbitério.

- **Dashboard Inicial:**
  - **Carteirinha e Status:** Foto, nome, igreja atual, célula vinculada (com dia, horário e endereço do próximo encontro) e mural de avisos da igreja e do presbitério.
  - **Próximos Compromissos:** Eventos com inscrição aberta, botão rápido de `[Fazer Check-in]` (QR Code / código de credenciamento) para eventos confirmados e próximas aulas de ensino.
- **Menu Lateral:**
  - **Início / Mural:** Avisos locais e globais + resumo da semana.
  - **Meu Perfil:** Edição dos próprios dados de contato, endereço, foto e visualização apenas de `anotacoes_publicas` (com `anotacoes_privadas` ocultas por RBAC).
  - **Minha Célula:** Visualização dos dados e cronograma da célula em que participa e seu histórico de presença.
  - **Ensino:** Estudos liberados, aulas das turmas em que está matriculado, progresso no acompanhamento pessoal e download de certificados.
  - **Agenda e Eventos:** Calendário unificado (`PRESBITERIO` + `LOCAL`), inscrição em eventos e carteira de ingressos/QR Code para check-in.
  - **Meus Comprovantes:** Histórico individual de pagamentos de inscrições e contribuições vinculadas ao seu `pessoa_id`.

---

## 3. Fluxos Críticos Passo a Passo (End-to-End)

Cada fluxo crítico atravessa múltiplos módulos e camadas de permissão. A seguir estão especificados os passos exatos de interface, validações de entrada, regras de negócio e efeitos colaterais esperados no backend.

### 3.1. Cadastro de Novo Jovem ou Visitante pela Célula e Aprovação na Igreja Local

Este fluxo substitui o cadastro direto sem validação que gerava duplicidades e dados corrompidos no sistema legado, combinando o acesso em campo do `LIDER_CELULA` com a fila de deduplicação (`PENDING_REVIEW`) gerenciada pelo `ADMIN_LOCAL`.

1. **Abertura do formulário rápido pelo `LIDER_CELULA`:** Na tela da sua célula (`/groups/view/:id`) ou pelo atalho do dashboard mobile, o líder toca em `[Cadastrar Visitante / Novo Jovem]`.
2. **Preenchimento enxuto com guardrails de entrada:** O formulário solicita `Nome`, `Sobrenome`, `Telefone` (com máscara automática E.164), `E-mail` (validação de sintaxe), `Data de nascimento`, `Sexo` (sem valor pré-selecionado — exige escolha explícita ou `Não informado`), `Escolaridade` (padrão `Nenhum`), `Estado civil` (com validação de coerência etária frente à data de nascimento), endereço com autopreenchimento via consulta de CEP (ViaCEP) e checkbox obrigatório de consentimento **LGPD/GDPR** (`lgpd_consent = true`).
3. **Verificação preventiva de duplicidade (*fuzzy matching*):** Antes de finalizar o envio, o backend consulta a base global do presbitério por similaridade de `nome_completo` + `telefone`/`email` ou correspondência exata de `cpf` (caso informado).
   - Se encontrar um cadastro ativo na **mesma igreja**, a interface alerta o líder e oferece `[Vincular pessoa existente à célula]` em vez de criar duplicata.
   - Se encontrar um cadastro ativo em **outra das 13 igrejas**, a interface informa que o jovem já possui registro no presbitério e orienta solicitar transferência ao `ADMIN_LOCAL` / `ADMIN_GLOBAL`, sem expor dados sensíveis da outra igreja.
4. **Criação em estado de revisão (`PENDING_REVIEW`) e vínculo provisório na célula:** Não havendo duplicidade impeditiva, a pessoa é gravada na tabela `pessoas` vinculada à `igreja_id` do líder com status inicial de revisão pendente (ou marcada como `VISITANTE` em staging), e simultaneamente vinculada em `celula_membros` com `funcao = 'VISITANTE'` para que o líder já possa lançar sua presença na reunião do dia.
5. **Notificação e triagem pelo `ADMIN_LOCAL`:** O `ADMIN_LOCAL` visualiza um contador na aba `Pendentes de Revisão` em `/people/all`. Ao abrir o registro, ele revisa possíveis alertas de homônimos, atribui `Categorias` e `Cargos` locais, define o status definitivo (`ATIVO` ou `VISITANTE`) e, se desejar, habilita o acesso ao portal criando o registro 1:1 em `usuarios` com o papel `MEMBRO`.
6. **Auditoria:** Todas as etapas (criação pelo líder, vínculo na célula e aprovação pelo `ADMIN_LOCAL`) gravam eventos em `audit_logs` com `usuario_id`, `igreja_id` e diff dos campos alterados.

### 3.2. Transferência de Jovem Entre Duas das 13 Igrejas do Presbitério

Como `pessoas.cpf` e `usuarios.email_login` são únicos em todo o presbitério, a mudança de congregação de um jovem nunca cria um segundo cadastro. O fluxo preserva integralmente certificados de ensino, histórico de participação e credenciais de login.

1. **Início da solicitação:** O `ADMIN_GLOBAL` (na Visão Presbitério ou na igreja de origem) ou o `ADMIN_LOCAL` da igreja de origem acessa o perfil da pessoa em `/people/:id` e seleciona a ação `[Transferir para outra igreja]`.
2. **Seleção de destino e justificativa:** Um modal exibe a lista das outras 12 igrejas locais (`igrejas_locais` ativas com `id <> igreja_origem_id`) e um campo para registrar o `motivo` da transferência.
3. **Validação de pendências e aceite:**
   - Se executada pelo `ADMIN_GLOBAL`, a transferência tem efeito imediato.
   - Se iniciada pelo `ADMIN_LOCAL` de origem, o fluxo exige confirmação/aceite conforme a regra de governança configurada (aceite do destino ou validação do `ADMIN_GLOBAL`) antes da efetivação.
4. **Execução transacional (`POST /api/v1/pessoas/:pessoaId/transferir`):** Em uma única transação de banco de dados, o backend executa quatro ações atômicas:
   - Atualiza `pessoas.igreja_id` para a `igreja_destino_id`.
   - Insere o registro histórico imutável em `pessoa_transferencias` (`pessoa_id`, `igreja_origem_id`, `igreja_destino_id`, `autorizado_por_usuario_id`, `motivo`, `data_transferencia`).
   - Encerra vínculos de células na igreja de origem em `celula_membros` (`ativo = false`, `data_saida = CURRENT_DATE`), preservando o histórico de presenças anteriores.
   - Atualiza/revoga papéis locais vinculados à igreja anterior em `usuario_papeis` (como `LIDER_CELULA` ou `TESOUREIRO_LOCAL` da origem), mantendo o login único em `usuarios` e o papel `MEMBRO` na nova igreja.
5. **Reflexo imediato na interface:** O jovem deixa de aparecer nas listagens ativas da igreja de origem e passa a constar no rol da igreja de destino com todo o seu histórico de cursos/certificados do módulo **Ensino** intacto. O evento `TRANSFER` é gravado em `audit_logs`.

### 3.3. Criação de Evento ou Curso Global pelo Pastor do Presbitério e Inscrição Local

Este fluxo resolve a publicação de recursos compartilhados (`escopo = 'PRESBITERIO'`) e sua consumação pelas 13 igrejas locais nos módulos **Agenda** e **Ensino**, eliminando a fragmentação entre eventos v1/v2 e a desconexão entre estudos e turmas.

1. **Seleção do contexto global:** O `ADMIN_GLOBAL` confirma no `TenantSwitcher` que está operando em **Visão Presbitério** (`X-Context-Modo = PRESBITERIO`).
2. **Criação do recurso global:**
   - **Caso Agenda (`/schedule/events-v2` ou `/schedule/calendar`):** O pastor clica em `[Criar evento]` (ou `[Duplicar]` a partir de uma edição anterior, como *Peniel*), define título, data/hora de início e término (com suporte a regra `RRULE` RFC 5545 no calendário para atividades recorrentes), local, `capacity_limit`, se é gratuito ou `Pago` (habilitando PIX, Cartão ou Boleto e vinculando ao centro de custos do caixa do presbitério) e publica alterando o status de `Rascunho` (`DRAFT`) para `Publicado` (`PUBLISHED`), com `escopo = 'PRESBITERIO'`.
   - **Caso Ensino (`/education/schools/classes` ou `/education/studies/all`):** O pastor cria uma Escola/Turma global (status `Preparando turma` -> `Em andamento`, com turno/horário e descrição) ou publica um novo Estudo em série (como as temporadas *Lighthouse*), gravado com `escopo = 'PRESBITERIO'`.
3. **Propagação automática para as 13 igrejas:** Sem necessidade de replicar cadastros, qualquer consulta nas 13 igrejas locais executa a cláusula híbrida `WHERE (escopo = 'PRESBITERIO') OR (escopo = 'LOCAL' AND igreja_id = :tenantIgrejaId)`. O evento ou curso global passa a aparecer no calendário, na lista de eventos e no catálogo de ensino de todos os `ADMIN_LOCAL`, `LIDER_CELULA` e `MEMBRO`, identificado com a tag **Presbitério**.
4. **Inscrição pelos jovens ou líderes locais:**
   - **Autoinscrição pelo `MEMBRO`:** O jovem abre o evento/curso no seu portal, confirma os dados pré-preenchidos do seu perfil único (`pessoas`), seleciona a forma de pagamento (se `Pago`) e gera sua inscrição (`event_registrations`) ou matrícula (`education_class_enrollments`).
   - **Inscrição em lote pelo `ADMIN_LOCAL`:** O líder da juventude local seleciona múltiplos jovens da sua igreja e realiza a inscrição/matrícula coletiva na turma ou evento global.
5. **Confirmação financeira e emissão de credencial:** Para eventos pagos, a confirmação do pagamento (PIX/Cartão/Boleto) cria o lançamento de receita no caixa de `escopo = 'PRESBITERIO'` e muda `registration_status` de `PENDING` para `CONFIRMED`, liberando o `checkin_code` (QR Code) no aplicativo do jovem.
6. **Acompanhamento consolidado:** O `ADMIN_GLOBAL` visualiza em tempo real o total de inscritos/matriculados segmentado por igreja local, respeitando `capacity_limit`.

### 3.4. Fechamento Financeiro Local vs. Visualização Consolidada do Presbitério

Este fluxo garante autonomia de tesouraria para cada uma das 13 igrejas, corrige vulnerabilidades do modelo legado (como exclusão física de transações e falta de saldo inicial) e entrega ao `ADMIN_GLOBAL` uma visão consolidada sem risco de vazamento entre igrejas.

1. **Operação diária na igreja local (`TESOUREIRO_LOCAL` ou `ADMIN_LOCAL`):**
   - Na abertura de uma nova conta em `/financial/accounts`, o tesoureiro informa o `Saldo Inicial` estruturado com data de corte (eliminando lançamentos artificiais de despesa de ajuste).
   - Durante o mês, registra receitas, despesas (com suporte a rateio por categoria e centro de custo em múltiplos itens e importação OFX/CSV para conciliação) e transferências entre contas locais (que geram automaticamente o par espelho `TRANSFER_OUT` e `TRANSFER_IN`).
   - Nenhuma transação efetivada é apagada fisicamente (`DELETE`); correções utilizam lançamentos de estorno vinculados, preservando a trilha em `audit_logs`.
2. **Conferência e fechamento mensal local (`/financial/transactions` e `/financial/budgets`):**
   - Ao final do mês, o `TESOUREIRO_LOCAL` filtra lançamentos pendentes (`PENDING`), classifica eventuais itens sem conta/categoria/centro de custo e concilia o saldo bancário real com o painel de **Saldo atual**.
   - Se houver orçamento anual aprovado (regime `Caixa` ou `Competência`, nos estados `Rascunho`, `Aprovado`, `Encerrado` ou `Cancelado`), confere os desvios de receita e despesa em `R$`.
   - O `TESOUREIRO_LOCAL` ou `ADMIN_LOCAL` aciona **[Fechar Período Mensal]**, alterando o status da competência para `CLOSED`. A partir desse momento, a interface bloqueia edições, inclusões ou estornos retroativos naquele mês fechado para aquela `igreja_id`.
3. **Consolidação para o `ADMIN_GLOBAL` (Visão Presbitério):**
   - Ao selecionar **Visão Presbitério**, o Pastor Global acessa o **Caixa do Presbitério** (transações próprias de `escopo = 'PRESBITERIO'`, como inscrições de eventos regionais ou repasses) e o **Painel Financeiro Consolidado das 13 Igrejas**.
   - Os relatórios consolidados agregam totais de receitas, despesas, saldo atual e execução orçamentária por unidade (`igreja_id`) e status de fechamento mensal (`Aberto` vs. `Fechado`), sem permitir que um `ADMIN_LOCAL` ou `TESOUREIRO_LOCAL` visualize sequer os totais das outras 12 unidades.
   - Caso o Pastor Global precise auditar um lançamento específico de uma igreja, ele seleciona a unidade no `TenantSwitcher` (passando a enviar `X-Context-Igreja-Id`) e consulta o histórico de ações nativo (`/financial/history`) daquela igreja.

---

## 4. Padrões de Interface, Correções de Usabilidade e Design Mobile-First

A análise das telas legadas evidenciou diversos pontos de fricção operacional que comprometem a qualidade dos dados e inviabilizam o uso fluido em smartphones. A nova interface adota padrões obrigatórios para corrigir esses gargalos estruturais e priorizar o uso em campo por líderes e jovens.

### 4.1. Correção de Gargalos de Usabilidade Herdados

Os formulários e painéis do sistema devem aplicar guardrails preventivos desde a camada de UI, impedindo que erros de preenchimento ou inconsistências visuais cheguem ao banco de dados. A tabela a seguir mapeia cada falha identificada nas fontes para o padrão obrigatório na nova interface.

| Gargalo Identificado nas Fontes | Módulo de Origem | Padrão Obrigatório na Nova Interface |
| --- | --- | --- |
| Valor padrão `Masculino` pré-selecionado em `Sexo` gerando distorção na base | Pessoas / Grupos | Remover pré-seleção silenciosa; iniciar campo vazio exigindo escolha explícita ou opção `Não informado`. |
| Valores padrão silenciosos `terça-feira`, `Masculino` e `Noite` no cadastro de grupos | Grupos | Exigir seleção explícita de dia da semana, perfil e horário real (hora/minuto, além do turno). |
| Quatro `<select>` planos carregando 100% da tabela `Pessoas` para `Líder 1..4` | Grupos | Substituir por componente de autocomplete assíncrono paginado (`GET /api/v1/people?q=...&role=leader`) com seleção dinâmica de papéis (`LIDER`, `CO_LIDER`, `ANFITRIAO`). |
| Campo de cônjuge em texto livre (`spouse_name`) e ausência de validação de e-mail/telefone | Pessoas | Substituir por seletor relacional (`pessoa_vinculos_familiares`), máscara E.164 para telefone, autopreenchimento de endereço via ViaCEP e validação sintática de e-mail/CPF. |
| Campo `Anotações` único visível ao próprio membro | Pessoas | Separar visualmente em duas abas/campos: **Anotações Públicas** (visíveis ao titular) e **Anotações Pastorais/Privadas** (restritas por RBAC). |
| Inconsistência entre `Perfil` (formulário) e `Sexo` (filtro) e botão `[+ Criar turma]` duplicado | Grupos / Ensino | Unificar nomenclatura para **Perfil do Grupo** e renomear ação em Acompanhamento Pessoal para `[+ Criar Jornada / Mentoria]`. |
| Símbolo monetário `US$ 0,00` na tela de Orçamentos Anuais | Financeiro | Padronizar a exibição monetária em Reais (`R$`) em todo o módulo, eliminando falhas de localização. |
| Fragmentação entre Eventos `Nova versão` e `Versão antiga` e mural sem agendamento | Agenda | Unificar motor único de eventos e adicionar campos de publicação/expiração automática no Mural de Avisos. |

### 4.2. Experiência Mobile-First para Líderes de Célula (Frequência em Campo)

Em smartphones, a jornada do `LIDER_CELULA` é otimizada para ser concluída com uma mão e em menos de um minuto ao término da reunião da célula.

- **Botão flutuante e fluxo em três passos:** Dentro de `/groups/view/:id`, a ação `[Lançar Frequência]` fixa-se na base da tela (*sticky bottom bar*). O líder confirma a data da reunião (pré-preenchida com a data atual), opcionalmente vincula o estudo aplicado na semana (integração direta com **Ensino**) e avança para a lista de chamada.
- **Lista de chamada por toque único (*tap-to-toggle*):** Os membros vinculados em `celula_membros` aparecem em cartões compactos com foto, nome e um botão de alternância `Presente / Ausente` com área de toque ampla e espaçada. Não há tabelas horizontais com rolagem lateral.
- **Contagem separada de visitantes e cadastro rápido:** Logo abaixo da lista de membros, um bloco dedicado permite incrementar o contador rápido de visitantes ou tocar em `[+ Novo Visitante]` para abrir o formulário enxuto em *bottom sheet* sem sair da tela de chamada.
- **Feedback imediato de retenção:** Ao salvar a reunião, o sistema atualiza automaticamente `last_meeting_at` (mantendo a célula como **Ativa** dentro da janela de 30 dias) e sinaliza com badge discreto qualquer membro que atingiu **3 ausências consecutivas**, sugerindo contato pastoral.

### 4.3. Experiência Mobile-First para Membros e Check-in Offline-First (PWA)

Para o `MEMBRO`, o sistema opera como Progressive Web App (PWA) instalável na tela inicial do celular, priorizando acesso rápido a ingressos, agenda e estudos mesmo em locais com conectividade precária.

- **Carteira de Check-in e QR Code Offline-First:** Eventos como *Peniel* frequentemente ocorrem em sítios ou acampamentos com sinal de internet instável. Assim que uma inscrição (`event_registrations`) é confirmada, o frontend armazena o `checkin_code` e os dados do ingresso localmente em **IndexedDB**. O jovem exibe o QR Code instantaneamente no celular mesmo sem rede.
- **Leitura de Check-in em Fila Local:** Quando um operador local (`ADMIN_LOCAL` ou `LIDER_CELULA` credenciado) lê o QR Code no aplicativo durante o evento sem internet, o registro de check-in é salvo na fila offline do IndexedDB com timestamp local e sincronizado automaticamente com o servidor assim que a conexão for restabelecida.
- **Agenda Unificada e Assinatura `.ics`:** Na visão mobile da Agenda, o calendário prioriza os modos `Lista semanal` e `Lista mensal` (evitando grades mensais espremidas em telas estreitas) e oferece assinatura de feed `.ics` por categoria para integração direta com Google Calendar ou Apple Calendar.

### 4.4. Adaptação Responsiva de Tabelas Densas, Filtros e Ações em Lote

As telas administrativas de **Pessoas** (até 22 colunas ordenáveis e paginação de 10 a 1.000 registros) e **Financeiro** (seleção em lote e filtros combinados) exigem regras explícitas de responsividade para manter produtividade no desktop e legibilidade no mobile.

- **Transformação Tabela-para-Card em telas estreitas:** No desktop, mantêm-se as tabelas ordenáveis com seletor dinâmico de colunas (`[Colunas ▼]`) e exportação (CSV/XLSX/PDF). Em viewports mobile, cada linha converte-se em um cartão empilhado exibindo no máximo 3 a 4 atributos principais (como Foto, Nome, Status e Ação rápida em Pessoas; ou Data, Descrição, Valor e Status em Transações), ocultando colunas secundárias sob um toque de expansão.
- **Painéis de Filtros em *Drawer* / *Bottom Sheet*:** Os painéis laterais fixos de filtros combinados (presentes em `/people/all`, `/groups/all` e `/financial/transactions`) recolhem-se para um botão `[Filtros (N ativos)]` no topo da tela mobile, abrindo uma gaveta sobreposta com chips removíveis para os filtros aplicados.
- **Barra Contextual de Ações em Lote:** Quando o usuário marca múltiplos registros em `/people/all` ou `/financial/transactions` (como aprovar cadastros pendentes, inscrever jovens em eventos globais ou conciliar transações), uma barra flutuante inferior exibe a contagem de itens selecionados e os botões de ação permitidos para o papel ativo no contexto corrente.
