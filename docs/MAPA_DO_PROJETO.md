# 🗺️ Mapa do Projeto — Emissor de NFS-e Portal Nacional

Guia mestre da arquitetura, para **desenvolvedores e agentes de IA**. Descreve a
função de cada arquivo, os fluxos críticos e onde mexer com segurança. Para
orientações de manutenção de longo prazo, veja
[`MANUTENCAO_PARA_IA.md`](MANUTENCAO_PARA_IA.md).

---

## 🏗️ Visão geral

**Emissor automático de NFS-e** que opera via automação de browser (Playwright)
no Portal Nacional. Arquitetura baseada em **Strategy**, **Repository** e
**Producer-Consumer** (fila persistente).

> **Build emissor-only:** o sistema **emite** a nota e captura **número + chave**
> lendo a tela de sucesso. **Não** baixa DANFSe/XML e **não** trata captcha (o
> hCaptcha só ocorria no download, que foi removido).

### Tecnologias-chave
- **Node.js 22+** (ES Modules) — runtime.
- **Playwright** (Chromium) — automação de navegador.
- **SQLite** nativo (`node:sqlite`) — persistência embutida, sem servidor.
- **Express** — API REST + SSE (eventos em tempo real).
- **ExcelJS** — leitura/geração de planilhas.
- **Zod** — validação de dados.
- **Pino** — logging estruturado.

---

## 📂 Estrutura de diretórios

```
.
├── INICIAR.bat                 Launcher Windows (duplo clique)
├── .env.example                Modelo de configuração (sem segredos)
├── package.json                Dependências e scripts
├── config/
│   ├── default.json            Parâmetros base (timeouts, fila, resiliência, tributação)
│   └── portal-selectors.json   Seletores CSS/XPath do portal (a "alma" da automação)
├── public/                     Interface web (HTML + CSS + JS puro, sem build)
│   ├── index.html
│   ├── css/style.css
│   └── js/app.js
├── scripts/
│   ├── iniciar.ps1             Bootstrap: instala Node/deps/Chromium, cria .env, sobe o app
│   ├── gerar-modelo.js         Gera a planilha modelo (npm run modelo)
│   ├── calibrar-seletores.js   Abre o portal para mapear seletores (não emite)
│   └── calibrar-auto.js        Calibração automatizada auxiliar
├── exemplos/
│   └── modelo-planilha.xlsx    Planilha modelo de exemplo (sem dados reais)
├── docs/                       Esta documentação
└── src/                        Código-fonte (detalhado abaixo)
```

### 1. ⚙️ Configuração e inicialização
- **`config/default.json`** — parâmetros operacionais. Blocos: `servidor`,
  `operacao`, `portal`, `fila`, `timeouts`, `resiliencia`, `tributacao`,
  `armazenamento`, `log`. **Nunca contém segredos.**
- **`config/portal-selectors.json`** — todos os seletores do portal, **fora do
  código**, para manutenção rápida quando o site muda. Cada seletor aceita uma
  string ou uma **lista de fallbacks**.
- **`.env`** (criado na 1ª execução a partir do `.env.example`) — `MODO`,
  `EMISSOR`, `PORTA`, `CONCORRENCIA`, `MOSTRAR_BROWSER`, `NIVEL_LOG`.
- **`src/config/index.js`** — mescla `default.json` + `.env`, aplica precedência,
  expõe `RAIZ_PROJETO` e o objeto `config`.

### 2. 🤖 Núcleo de automação (`src/core/`)
- **`emissor/index.js`** — fábrica que escolhe a estratégia (Simulado vs. Portal).
- **`emissor/EmissorSimulado.js`** — mock; percorre o fluxo sem tocar no portal.
- **`emissor/EmissorPortal.js`** — orquestrador da automação real (Login → Passo 1
  → 2 → 3 → Resumo → emite → captura número/chave).
- **`emissor/portal/BrowserManager.js`** — gerencia instâncias do Playwright.
  **Reusa a sessão por CNPJ** (1 login por perfil, serializado por uma fila de
  promessas) e faz **re-login transparente** (`_garantirLogado`) se o portal
  derrubar a sessão no meio do lote.
- **`emissor/portal/LoginPage.js`** — login com **retry-com-reload** configurável
  (`config.resiliencia`).
- **`emissor/portal/EmissaoCompleta.js`** — coração da automação: preenche os 4
  passos. Lida com widgets *Chosen* e *Select2 (AJAX)*; usa **XPath com fallback**.
  Inclui: recuperação de **páginas 403/instáveis** ao abrir (`_aguardarPasso1OuRecuperar`),
  **dedução/redução resiliente** (`_deducaoReducaoOpcional` — pula instantaneamente
  se o radio já está marcado "Não" ou se o município não permite redução), e
  **captura de número + chave** por leitura da tela (`coletarResultado` /
  `_extrairChaveDaPagina`).
- **`emissor/portal/interacoes.js`** — camada resiliente (aguardar → agir →
  confirmar) com timeout adaptativo e fallback sequencial. Aplica uma **pausa de
  estabilidade** (`pausaInteligente`) antes de cada ação.
- **`emissor/portal/seletores.js`** — traduz strings do JSON em Locators do
  Playwright (`loc`, `locadores`, `calibrado`, `listaSeletores`).
- **`emissor/portal/AuditoriaEmissao.js`** — registra trilha de auditoria da tela
  de revisão (antes de emitir) em `data/auditoria/`.
- **`queue/Worker.js`** — consumidor da fila. Reivindica notas atomicamente, emite
  via Strategy, grava resultado, recalcula contadores e **imprime no console um
  relatório ao concluir o lote** (duração, emitidas, erros com motivo).
- **`queue/backoff.js`** — cálculo do backoff exponencial.
- **`constantes.js`** — máquinas de estado (`StatusNota`, `StatusLote`, `Modo`).
- **`schemas.js`** — validação Zod das linhas da planilha (`NotaSchema`).
- **`colunas-planilha.js`** — **fonte única** das colunas (`COLUNAS`, `TITULOS`,
  `PORTITULO`, `EXEMPLOS`). Inclui a coluna `PERFIL`.
- **`eventos.js`** — barramento de eventos (EventEmitter) para o SSE.

### 3. 📊 Dados e persistência (`src/db/` e `src/services/`)
- **`db/index.js`** — abre o SQLite, cria as tabelas e faz **migração incremental**
  idempotente (`garantirColunas`).
- **`db/repositories/LoteRepository.js`** — SQL da tabela `lotes` (criar, listar
  paginado, `recalcularContadores`).
- **`db/repositories/NotaRepository.js`** — SQL da tabela `notas` (inserir em lote,
  reivindicar próxima, marcar concluída/erro, retentar).
- **`services/ImportService.js`** — lê e valida a planilha; aplica a política
  **tudo-ou-nada** e a checagem de **bijeção PERFIL↔CNPJ**.
- **`services/NotaService.js`** — regras de emissão individual (formulário avulso)
  e re-enfileiramento; `montarRegistro`.
- **`services/ModeloService.js`** — gera o buffer da planilha modelo (com listas
  suspensas e instruções).

### 4. 🚀 API e servidor (`src/api/` e `src/server.js`)
- **`api/routes/lotes.js`** — importar planilha, listar/detalhar lotes, baixar
  **modelo** e baixar **resultados (.xlsx)** com status e motivo de erro.
- **`api/routes/notas.js`** — emissão avulsa, detalhe, retentar, download de
  arquivo de screenshot (PNG) quando existir.
- **`api/routes/eventos.js`** — stream SSE para atualização em tempo real.
- **`api/middlewares/errorHandler.js`** — tratamento centralizado (`erroPublico`).
- **`server.js`** — ponto de entrada; sobe o Express e o **Worker da fila**;
  exporta `criarApp` (usado nos testes).

### 5. 🔐 Segurança e utilidades
- **`security/crypto.js`** — AES-256-GCM (`criptografar`/`descriptografar`); chave
  mestra em `data/sistema.chave` (gerada localmente).
- **`utils/logger.js`** — Pino (arquivo + console).
- **`utils/validacao.js`** — `cnpjValido`, `parseValor`, `normalizarData`,
  `apenasDigitos`.

### 6. 🧪 Testes (`tests/`)
- `schemas.test.js`, `services.test.js`, `api.test.js`, `validacao.test.js`,
  `backoff.test.js` — Vitest, com banco SQLite isolado por execução (`DB_PATH`).
- `shims/node-sqlite.mjs` — shim para o módulo nativo nos testes.

---

## 🔄 Fluxo de emissão (ponta a ponta)

1. **Importação** — `ImportService` lê a planilha, valida cada linha (`NotaSchema`)
   e a consistência PERFIL↔CNPJ. Se tudo ok, cifra senhas e grava lote + notas.
2. **Enfileiramento** — as notas entram como `pendente`.
3. **Consumo** — `Worker` reivindica a próxima nota atomicamente (respeitando a
   `CONCORRENCIA`).
4. **Automação** — `EmissorPortal` usa `BrowserManager` (sessão por CNPJ) e
   executa `EmissaoCompleta`:
   - **MODO=simulacao** → percorre tudo e **para antes** de emitir (`simulada`).
   - **MODO=producao** → confirma a emissão e **captura número + chave**
     (`emitida`).
5. **Resultado** — `Worker` grava o resultado, recalcula o lote e, ao concluir,
   **imprime o relatório no console**. A UI atualiza via SSE. O usuário baixa o
   **relatório em Excel** (`/api/lotes/:id/resultados`).
6. **Falhas** — re-tentativa com **backoff exponencial**; esgotadas as tentativas,
   a nota fica `erro` (retentável manualmente). **Nota já emitida nunca é
   reprocessada.**

---

## 🧭 Onde mexer (resumo)

| Quero… | Edite… |
|---|---|
| Corrigir um seletor que quebrou | `config/portal-selectors.json` (use `npm run calibrar`) |
| Ajustar tempos / re-tentativas | `config/default.json` → `timeouts` e `resiliencia` |
| Adicionar uma coluna na planilha | `colunas-planilha.js` → `schemas.js` → `db/index.js` → `EmissaoCompleta.js` |
| Mudar padrões de tributação | `config/default.json` → `tributacao` |
| Alterar o fluxo de preenchimento | `EmissaoCompleta.js` |

---

*Mapa atualizado para o release público (emissor-only). Captura de número+chave,
coluna PERFIL, relatório de console e exportação de resultados em Excel inclusos.*
