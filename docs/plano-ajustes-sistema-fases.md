# Documento de Ajustes e Evolução do Sistema — Backlog por Funcionalidades e Fases

**Projeto:** Sistema de Gestão de Pessoas, Grupos, Reuniões e Ensino (Referência: GAAJ)  
**Data:** 13 de dezembro de 2026  
**Fluxo de Promoção Obrigatório:** `dev` -> `hom` -> `prd`  

---

## 1. Visão Geral e Diretrizes Transversais

Este documento consolida o levantamento funcional realizado a partir das telas de referência e das definições específicas de negócio do sistema, organizado por **funcionalidades** e estruturado em **fases executáveis com quebra em tarefas técnicas e de produto**.

### Regras Inegociáveis de Arquitetura e Dados
* **Chave Primária Auto-Incremental (`id`):** Todas as entidades principais (`Pessoa`, `CategoriaPessoa`, `Grupo`, `CategoriaGrupo`, `Reuniao`, `Estudo`) e tabelas associativas devem utilizar chave primária numérica auto-incremental (`id`).
  * *Decisão Arquitetural Adotada (Opção A):* Para preservar a integridade das 13+ Foreign Keys e do núcleo multi-tenant em `UUID` (`00-DB-SCHEMA-GLOBAL.md`), mantém-se `id UUID PRIMARY KEY` internamente e adiciona-se `codigo BIGSERIAL NOT NULL UNIQUE` como identificador numérico auto-incremental de negócio nas entidades evoluídas (`pessoas`, `pessoa_categorias`, `celulas`, `celula_categorias`, `celula_membros`, `celula_reunioes`, `celula_reuniao_visitantes`, `ensino_estudo_categorias`, `ensino_estudos`).
* **CPF Não Obrigatório e Não Chave Única:** O CPF **nunca** deve atuar como `PRIMARY KEY` nem possuir restrição de unicidade obrigatória no banco de dados. Documentos (`documento_1`, `documento_2`) devem ser campos opcionais (`nullable`), validados apenas quando preenchidos.
* **Preservação das Anotações em Reunião:** No módulo de **Reuniões**, **somente o comportamento atual de anotações permanece exatamente como está hoje no sistema**.
* **Pipeline de Entrega:** Toda alteração deve passar obrigatoriamente pela esteira `dev` -> `hom` -> `prd`, com validação funcional e de integridade de banco em cada etapa antes da promoção.

---

## 2. Especificação por Funcionalidade

### F1. Cadastro e Gestão de Pessoas
* **Identificação:** Criação de registro com `id` auto-incremental. Documentos (`documento_1`, `documento_2`) opcionais e sem bloqueio de cadastro por ausência de CPF.
* **Dados Base:** Foto (upload/recorte opcional), Nome (`obrigatório`), Sobrenome (`obrigatório`), Senha (opcional, apenas quando houver acesso ao portal), Data de nascimento, Sexo, Escolaridade, Estado civil, Contatos (`telefone_1`, `telefone_2`, `email`), Endereço completo e Aceite de consentimento LGPD/GDPR (`obrigatório`).
* **Regra Condicional — Estado Civil (`Casado(a)`):**
  * Ao selecionar `Estado civil = Casado(a)`, exibir dinamicamente os campos:
    * `Nome do cônjuge` (texto)
    * `Cônjuge é convertido?` (booleano / Sim ou Não)
    * *(Opcional)* Vínculo com registro de `Pessoa` existente na base.
  * Ao alterar de `Casado(a)` para outro estado civil, ocultar os campos condicionais e aplicar regra definida de limpeza/preservação.
* **Regra Condicional — Batismo (`Batizado = Sim`):**
  * Ao marcar `Batizado = Sim`, exibir dinamicamente os campos específicos de batismo (ex.: `Data do batismo` e, opcionalmente, `Igreja/Local do batismo`).
  * Validar coerência cronológica quando `Data de conversão` e `Data do batismo` estiverem preenchidas (`data_batismo >= data_conversao`).
* **Anotações da Pessoa:** Exibir aviso explícito informando quando as anotações puderem ser visualizadas pela própria pessoa.

### F2. Categorias de Pessoas
* **Gestão de Categorias:** CRUD completo com `id` auto-incremental, `nome` (`obrigatório`, único) e `descricao` (`opcional`), exibindo na listagem a contagem de pessoas vinculadas (`Visualizar N pessoas`).
* **Vínculo N:N:** Permitir que uma pessoa pertença a múltiplas categorias simultaneamente (`pessoa_categoria`), facilitando filtros e segmentações.
* **Integridade na Exclusão:** Definir regra segura ao tentar excluir uma categoria com pessoas vinculadas (bloquear exclusão enquanto houver vínculos ativos ou exigir confirmação explícita de desvinculação).

### F3. Aba de Grupos (Listagem em Cards com Imagem)
* **Visualização em Cards:** Exibir os grupos em grid de cards contendo:
  * Imagem/capa do grupo (com fallback padrão quando não houver upload).
  * Nome do grupo e badge(s) de categoria.
  * Perfil de público (`Masculino`, `Feminino`, `Ambos`).
  * Dia da semana e turno/horário de encontro.
  * Resumo de liderança e quantidade de membros.
* **Filtros Combinados:** Barra de filtros funcional por `Pesquisar` (nome), `Categorias`, `Sexo/Perfil`, `Dia da semana` e `Horário`.
* **Categorias de Grupo:** CRUD de categorias próprias para grupos, evitando o estado `Sem categorias`.
* **Estados de Interface:** Implementar skeleton loading durante carregamento e estado vazio orientativo (`Resultados: 0`) com atalho direto para `+ Adicionar grupo`.

### F4. Detalhes do Grupo
* **Bloco de Identidade e Liderança:** Capa/banner, avatar do grupo, título e lista dinâmica de líderes (modelada via relacionamento com papel `LIDER`, eliminando dependência de slots fixos vazios como `Líder 3`, `Líder 4`).
* **Gestão de Membros (`Pessoas`):** Listagem com busca rápida, contagem total, botão `+ Adicionar` membro e ação de remoção individual.
* **Ficha de Informações:** Exibição limpa de `Data de abertura`, `Dia da semana/horário`, `Perfil`, `Categorias`, `Grupo de origem` e `Endereço` (tratando campos parciais para não exibir vírgulas soltas como `, São Paulo`).
* **Histórico de Reuniões e Métricas de Presença:**
  * Tabela cronológica de reuniões (`Data`, `Participantes`, `Visitantes`).
  * Painel analítico `Presentes nas últimas reuniões` com filtro de período, gráfico evolutivo e totalizadores (`PARTICIPANTES`, `VISITANTES`, `TOTAL`).
* **Blocos Complementares:** `Localização` (com fallback limpo quando sem coordenadas/endereço), `Anotações do grupo` com salvamento dedicado e `Grupos filhos` (hierarquia).

### F5. Criação e Registro de Reuniões
* **Anotações Mantidas Como Hoje:** **Não alterar** a estrutura, o comportamento nem o armazenamento atual das anotações da reunião no sistema.
* **Demais Campos da Reunião:** Suportar `data_reuniao` (`obrigatória`), `assunto` (`opcional`), `valor_total` (`numérico, padrão 0.00`, com descrição clara de finalidade), lista de presença individual dos membros do grupo e registro de `Visitantes` (`+ Adicionar visitante`).
* **Cálculo de Totais:** Consolidar automaticamente a contagem de `Participantes` e `Visitantes` a partir dos registros da reunião para alimentar o histórico e o painel do grupo.

### F6. Ensino / Estudos (Temas das Reuniões)
* **Listagem e Gestão (`Estudos`):** Tela de repositório de temas/temporadas utilizados nas reuniões com contador de resultados, paginação (`20`, `50`, `100`, `200`), seletor de visibilidade de `Colunas`, ordenação e ações `Editar` e `Excluir`.
* **Estrutura de Dados do Estudo:** `id` auto-incremental, `nome/título` (`obrigatório`), `categoria_estudo` (`opcional`, garantindo uso consistente para não manter coluna vazia sem propósito), `temporada/série` (`opcional`), `data_referencia` (`opcional`) e `criado_em`.
* **Integração Leve com Reuniões:** Permitir vincular opcionalmente um `estudo_id` à reunião sem interferir na regra de preservação das anotações da reunião.

---

## 3. Plano de Execução por Fases e Quebra em Tarefas

---

### Fase 1 — Fundação de Dados, Pessoas e Categorias de Pessoas
**Objetivo:** Garantir a integridade do modelo base de `Pessoa` (sem CPF obrigatório/único), implementar os campos condicionais de estado civil e batismo, e disponibilizar o módulo de `Categorias de Pessoas`.

#### Tarefas Técnicas e Funcionais — Fase 1
- [x] **T1.1 — Modelagem e Migração de `Pessoa`:** *(Concluída em `dev` — migration `010`)*
  - Criar/ajustar tabela `pessoas` com `id` auto-incremental como `PRIMARY KEY` (`id UUID PRIMARY KEY` preservado + `codigo BIGSERIAL NOT NULL UNIQUE`).
  - Remover qualquer `UNIQUE` constraint ou obrigatoriedade de `cpf` / `documento_1` / `documento_2`.
  - Adicionar colunas condicionais: `nome_conjuge`, `conjuge_convertido`, `conjuge_pessoa_id` (opcional), `batizado`, `data_batismo`, `local_batismo` (opcional).
- [x] **T1.2 — Modelagem e Migração de `Categorias de Pessoas`:** *(Concluída em `dev` — migration `011`)*
  - Criar tabela `categorias_pessoas` (`pessoa_categorias` com `id UUID PRIMARY KEY` + `codigo BIGSERIAL`, `nome`, `descricao`, `created_at`, `updated_at`).
  - Criar tabela associativa `pessoa_categorias` (`pessoa_categoria_vinculos` com `pessoa_id`, `categoria_id`) com chave composta e índices.
- [x] **T1.3 — Regras de Validação no Backend (API de Pessoas):** *(Concluída em `dev`)*
  - Validar obrigatoriedade apenas de `nome`, `sobrenome` e aceite LGPD/GDPR no cadastro.
  - Implementar validação condicional: exigir/aceitar `nome_conjuge` e `conjuge_convertido` somente quando `estado_civil == 'CASADO'`; limpar ou ignorar dados inconsistentes caso o estado civil mude.
  - Implementar validação condicional: exibir/aceitar `data_batismo` quando `batizado == true` e validar `data_batismo >= data_conversao` quando ambas existirem.
  - Validar formato de documento apenas quando o campo estiver preenchido.
- [x] **T1.4 — Endpoints CRUD de Categorias de Pessoas:** *(Concluída em `dev`)*
  - Implementar rotas de criação, listagem (retornando contagem de pessoas vinculadas), edição e exclusão com verificação de vínculos ativos (`409 CATEGORY_IN_USE` + `?desvincular=true`).
- [x] **T1.5 — Frontend do Formulário de Pessoa e Tela de Categorias:** *(Concluída em `dev`)*
  - Atualizar formulário de criação/edição de `Pessoa` com exibição dinâmica dos blocos de **Cônjuge** e **Batismo**.
  - Manter aviso de privacidade no campo `Anotações`.
  - Construir tela de gestão de `Categorias de Pessoas` com modal/formulário de cadastro e contador de pessoas (`Visualizar N pessoas`).
- [ ] **T1.6 — Testes e Promoção da Fase 1 (`dev` -> `hom` -> `prd`):** *(Validado em `dev`; promoção `hom` -> `prd` pendente da ativação desses ambientes)*
  - Testar cadastro de pessoa sem CPF, pessoa casada (convertido vs. não convertido), pessoa batizada vs. não batizada e vínculo múltiplo de categorias.
  - Promover pacote para `hom`, validar e promover para `prd`.

---

### Fase 2 — Categorias de Grupos e Aba de Grupos em Cards com Imagem
**Objetivo:** Estruturar o catálogo visual de grupos em cards com foto/capa, categorias de grupo e filtros combinados.

#### Tarefas Técnicas e Funcionais — Fase 2
- [x] **T2.1 — Modelagem de `Grupos` e `Categorias de Grupos`:** *(Concluída em `dev` — migration `012`)*
  - Criar tabelas `categorias_grupos` (`id` auto-incremental, `nome`, `descricao`) e `grupos` (`id` auto-incremental, `nome`, `descricao`, `capa_url`, `avatar_url`, `perfil_sexo`, `dia_semana`, `turno_horario`, `data_abertura`, `grupo_pai_id`, `endereco_*`).
  - Criar tabela associativa `grupo_categorias` (`grupo_id`, `categoria_id`).
- [x] **T2.2 — Upload e Fallback de Imagens de Grupo:** *(Concluída em `dev`)*
  - Configurar upload/armazenamento de imagem de capa e avatar do grupo com redimensionamento/recorte básico.
  - Definir imagem padrão (fallback) para grupos sem capa cadastrada.
- [x] **T2.3 — API de Listagem e Filtros de Grupos:** *(Concluída em `dev`)*
  - Implementar endpoint `GET /grupos` com suporte a filtros combinados: `search` (texto), `categoria_id`, `perfil_sexo`, `dia_semana` e `horario`.
  - Retornar na resposta os dados resumidos necessários para o card (capa, título, categorias, dia/horário, líderes e total de membros).
- [x] **T2.4 — Frontend da Aba de Grupos (Cards + Barra Lateral de Filtros):** *(Concluída em `dev`)*
  - Construir layout em grid de cards com imagem, badges de categoria, dia/horário e indicadores de membros/líderes.
  - Construir sidebar de filtros (`Pesquisar`, `Categorias`, `Sexo`, `Dia da semana`, `Horário`) com limpeza rápida de filtros.
  - Implementar skeleton loading e estado vazio (`Resultados: 0`) com CTA para `+ Adicionar grupo`.
- [x] **T2.5 — CRUD de Criação/Edição de Grupo e Categorias de Grupo:** *(Concluída em `dev`)*
  - Implementar formulário de criação/edição de grupo e tela de gerenciamento de categorias de grupo.
- [ ] **T2.6 — Testes e Promoção da Fase 2 (`dev` -> `hom` -> `prd`):** *(Validado em `dev`; promoção `hom` -> `prd` pendente da ativação desses ambientes)*
  - Validar criação de grupos com e sem imagem, aplicação de múltiplos filtros e responsividade dos cards.
  - Promover para `hom`, homologar e publicar em `prd`.

---

### Fase 3 — Detalhes do Grupo, Gestão de Membros e Reuniões
**Objetivo:** Entregar a visão completa interna do grupo (`Detalhes do Grupo`), vinculação dinâmica de líderes/membros, métricas de presença e registro de reuniões (preservando as anotações da reunião como estão hoje).

#### Tarefas Técnicas e Funcionais — Fase 3
- [x] **T3.1 — Modelagem de Participação no Grupo (`Líderes` e `Membros`):** *(Concluída em `dev` — migration `013`)*
  - Criar tabela `grupo_membros` (`id` auto-incremental, `grupo_id`, `pessoa_id`, `papel` [`LIDER` | `MEMBRO`], `data_entrada`, `ativo`).
  - Garantir suporte a múltiplos líderes sem limite artificial de slots vazios.
- [x] **T3.2 — Modelagem de `Reuniões`, Presença e Visitantes (Preservando Anotações):** *(Concluída em `dev` — migration `014`)*
  - Criar/ajustar tabela `reunioes` (`id` auto-incremental, `grupo_id`, `data_reuniao`, `assunto`, `valor_total`) **mantendo intacta a estrutura/lógica atual de anotações da reunião**.
  - Criar tabela `reuniao_presencas` (`id` auto-incremental, `reuniao_id`, `pessoa_id`, `presente`).
  - Criar tabela `reuniao_visitantes` (`id` auto-incremental, `reuniao_id`, `nome`, `contato`, `pessoa_id` opcional).
- [x] **T3.3 — API de Detalhes do Grupo e Métricas de Presença:** *(Concluída em `dev`)*
  - Implementar endpoint consolidado para carregar identidade do grupo, líderes, lista de membros, ficha de informações, grupos filhos e histórico de reuniões.
  - Implementar endpoint de métricas por intervalo de datas (`data_inicio` a `data_fim`) retornando série temporal e totais de `PARTICIPANTES`, `VISITANTES` e `TOTAL`.
- [x] **T3.4 — API de Criação/Edição de Reunião:** *(Concluída em `dev`)*
  - Implementar salvamento transacional da reunião com lista de presença dos membros e visitantes, calculando automaticamente os totais e **mantendo o fluxo atual de anotações sem alterações**.
- [x] **T3.5 — Frontend da Tela `Detalhes do Grupo`:** *(Concluída em `dev`)*
  - Construir bloco superior em 3 colunas: Identidade/Liderança, Lista de `Pessoas` (com busca, `+ Adicionar` e remoção) e Ficha `Informações` (com formatação segura de endereço parcial sem vírgula inicial).
  - Construir bloco inferior: tabela de `Reuniões`, painel `Presentes nas últimas reuniões` (filtro de período + gráfico + cards de resumo), `Localização`, `Anotações do grupo` e `Grupos filhos`.
- [x] **T3.6 — Frontend do Modal `Adicionar / Editar Reunião`:** *(Concluída em `dev`)*
  - Construir modal com `Data da reunião`, `Assunto`, `Valor total`, checklist de presença dos membros do grupo, seção `Visitantes` com `+ Adicionar visitante` e **manter o componente/comportamento atual de anotações**.
- [ ] **T3.7 — Testes e Promoção da Fase 3 (`dev` -> `hom` -> `prd`):** *(Validado em `dev`; promoção `hom` -> `prd` pendente da ativação desses ambientes)*
  - Validar adição/remoção de líderes e membros, criação de reunião com marcação de presença e visitantes, atualização automática dos gráficos/totais e integridade das anotações existentes.
  - Promover para `hom`, validar e publicar em `prd`.

---

### Fase 4 — Módulo de Ensino / Estudos e Refinamentos Finais
**Objetivo:** Disponibilizar o cadastro e gestão de temas/temporadas das reuniões (`Estudos`), conectar opcionalmente às reuniões e realizar o polimento geral do sistema.

#### Tarefas Técnicas e Funcionais — Fase 4
- [x] **T4.1 — Modelagem de `Estudos` e `Categorias de Estudos`:** *(Concluída em `dev` — migration `015`)*
  - Criar tabela `estudos` (`id` auto-incremental, `nome`, `categoria_id` opcional, `temporada_serie` opcional, `data_referencia` opcional, `conteudo_resumo` opcional, `created_at`, `updated_at`).
  - Criar tabela `categorias_estudos` (`id` auto-incremental, `nome`, `descricao`) para dar utilidade real à coluna `Categoria`.
  - *(Opcional)* Adicionar FK `estudo_id` (nullable) em `reunioes`.
- [x] **T4.2 — API CRUD de Estudos:** *(Concluída em `dev`)*
  - Implementar listagem paginada (`20`, `50`, `100`, `200` itens por página), ordenação por `nome`, `categoria` e `created_at`, busca textual, criação, edição e exclusão.
- [x] **T4.3 — Frontend da Tela `Estudos`:** *(Concluída em `dev`)*
  - Construir tabela com contador `Resultados: N`, botão `+ Adicionar estudo`, seletor de itens por página, controle dinâmico de visibilidade de `Colunas`, ordenação nas colunas e ações `Editar` e `Excluir`.
  - Construir formulário/modal de criação e edição de estudo.
- [x] **T4.4 — Revisão Geral de Usabilidade e Consistência:** *(Concluída em `dev`)*
  - Revisar todos os estados vazios, mensagens de erro, máscaras de data/moeda, permissões de acesso e responsividade entre `Pessoas`, `Grupos`, `Reuniões` e `Ensino`.
- [ ] **T4.5 — Homologação Final e Deploy em Produção (`dev` -> `hom` -> `prd`):** *(Regressão completa validada em `dev`; promoção `hom` -> `prd` pendente da ativação desses ambientes)*
  - Executar bateria completa de regressão ponta a ponta nos 4 módulos.
  - Promover para `hom`, obter aceite final e concluir deploy em `prd`.

---

## 4. Resumo de Controle por Fase

| Fase | Escopo Principal | Entregáveis-Chave | Ambiente Alvo |
| :--- | :--- | :--- | :--- |
| **Fase 1** | Pessoas & Categorias de Pessoas | `id` auto-incremental, CPF não único/opcional, regras condicionais (Casado/Batizado), CRUD Categorias | Concluída em `dev` (`hom`/`prd` pendentes) |
| **Fase 2** | Aba de Grupos & Categorias de Grupos | Cards com capa/imagem, fallback, filtros combinados, CRUD de Grupos e Categorias | Concluída em `dev` (`hom`/`prd` pendentes) |
| **Fase 3** | Detalhes do Grupo & Reuniões | Liderança dinâmica, membros, métricas de presença, modal de Reunião (**anotações mantidas como hoje**) | Concluída em `dev` (`hom`/`prd` pendentes) |
| **Fase 4** | Ensino / Estudos & Polimento | CRUD de Estudos/Temas, paginação, seletor de colunas, integração opcional e regressão final | Concluída em `dev` (`hom`/`prd` pendentes) |

---

## 5. Alinhamento Documental e Prontidão (`dev`)

- **Auditoria integral da pasta `docs/`:** todos os 14 documentos foram revisados e confrontados com o código e o banco PostgreSQL do ambiente `dev` (migrations `001` a `015`).
- **Schema Global (`00-DB-SCHEMA-GLOBAL.md`):** sincronizado 1:1 com as migrations `001`–`015` (incluindo `002`–`009` anteriormente implícitas apenas nos scripts SQL e Seção 5 atualizada para igrejas dinâmicas, CPF opcional sem `UNIQUE` e bloqueio financeiro do `ADMIN_GLOBAL`).
- **SDDs históricos (`00-SDD-CORE-ARQUITETURA.md` a `04-SDD-FINANCEIRO.md`):** receberam bloco de vigência em `dev` preservando o histórico técnico original.
- **Reuniões — Lista de presença iniciando desmarcada (`dev`):** ajustado `CelulaChamadaDrawer.tsx` para iniciar todos os checkboxes de presença desmarcados (`false`, `Participantes: 0`) ao criar uma nova reunião, contabilizando apenas ao marcar cada checkbox e preservando os presentes salvos na edição (anotações de reunião intactas).
- **Reuniões — Remoção de "Lançar Frequência", Avaliação Estruturada (0–10) + Observações e Obrigatoriedade Conjunta (`dev`):**
  - Removido o botão `Lançar Frequência` do cabeçalho de `CelulaDetailPage.tsx`, centralizando o fluxo na seção `Reuniões`.
  - Aplicada migration `016_reunioes_avaliacoes_e_observacoes.sql` com as 14 colunas em `celula_reunioes` (`Recepção`, `Quebra-gelo`, `Música`, `Mensagem`, `Comunhão` com descritivo + nota inteira `0..10`, `Avaliação do Grupo`, `Avaliação do Líder`, `Nota Geral` e `Observações`).
  - Validação rigorosa no frontend (`CelulaChamadaDrawer.tsx`, tratando reuniões históricas na edição) e no backend (`CreateReuniaoCelulaSchema`) exigindo todos os 14 campos preenchidos + ao menos 1 presença marcada ao salvar, mantendo anotações de reunião 100% intactas.
- **Ensino / Estudos — `Texto bíblico` separado e planejamento opcional de datas/grupos (`dev`):**
  - Aplicada migration `017_ensino_estudos_texto_biblico_datas_grupos.sql` adicionando `texto_biblico VARCHAR(255)`, `datas_planejadas DATE[] NOT NULL DEFAULT '{}'` em `ensino_estudos` e a tabela associativa `ensino_estudo_grupos(estudo_id, celula_id)`.
  - `EstudosPage.tsx` e API de Estudos (`POST/PATCH /api/v1/ensino/estudos`) passaram a suportar `texto_biblico` opcional, múltiplas `datas_planejadas` opcionais, vínculo opcional a `grupo_ids` (validado contra `403 CROSS_TENANT_FORBIDDEN`) e preparação idempotente de reuniões quando `gerar_reunioes = true`, preservando estudos pontuais simples e reuniões sem estudo.
- **Status:** pronto para receber o próximo ciclo de alterações em `dev` (`hom` e `prd` seguem pendentes de ativação).
