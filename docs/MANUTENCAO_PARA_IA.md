# 🤖 Guia de Manutenção para Agentes de IA

Este documento é escrito **para um agente de IA** (ou desenvolvedor) que vá dar
manutenção neste projeto no futuro, possivelmente **sem o contexto da conversa
original**. Leia-o inteiro antes de propor mudanças. Ele explica **o porquê** das
decisões, os **invariantes que não podem quebrar** e o **playbook** dos problemas
mais prováveis.

Complementa o [Mapa do Projeto](MAPA_DO_PROJETO.md) (que descreve *o que* cada
arquivo faz). Aqui o foco é *como manter sem quebrar*.

---

## 1. Contexto essencial (leia primeiro)

Esta é uma ferramenta **local** que automatiza a emissão de NFS-e no **Portal
Nacional** via **Playwright**. O caso de uso é **alto volume** (escritório
contábil, 500+ notas/mês de honorários). A planilha é a entrada; **uma linha =
uma nota**.

**Decisão de escopo mais importante — build "emissor-only":**
> A ferramenta **APENAS EMITE**. Ela **não baixa** DANFSe (PDF) nem XML, e **não
> trata captcha**. Isso é **intencional**, não um bug. O download no portal passou
> a exigir um **hCaptcha** (Receita Federal) que não é automatizável de forma
> confiável. Como, no caso de uso, o PDF/XML não é necessário na hora, o download
> e todo o tratamento de captcha foram **removidos**. Ao final, captura-se apenas
> **número + chave de acesso** lendo a tela de sucesso.

**Não reintroduza download/captcha sem reavaliar o escopo com o mantenedor.** Se
for reativar, o caminho natural é: já temos a **chave de acesso** capturada →
baixar via portal (resolvendo o hCaptcha) ou via **API Sefin Nacional**
(`GET /nfse/{chave}`), que exige **certificado digital ICP-Brasil (mTLS)**.

---

## 2. Invariantes — NÃO quebre estes

1. **Segurança de credenciais.**
   - Senhas **nunca** em texto puro no banco, em logs ou em respostas da API. São
     cifradas com AES-256-GCM (`src/security/crypto.js`). A chave mestra vive em
     `data/sistema.chave`, **fora do Git**.
   - `notaPublica()` (em `api/routes/*.js`) remove `senha_cripto` antes de
     responder. Mantenha isso em qualquer novo endpoint que devolva notas.

2. **Nada de dados reais no repositório.**
   - `data/`, `logs/`, `.env` e `*.chave` estão no `.gitignore`. **Jamais** os
     versione. Esta cópia do projeto é "0 km" (sem dados). Antes de qualquer
     commit, confirme `git status` limpo dessas pastas.

3. **Idempotência da fila.**
   - Uma nota **emitida nunca é reprocessada**. Após `confirmarEmissao()` ter
     sucesso, falhas na captura de número/chave **não** reiniciam o fluxo (a nota
     permanece `emitida`). Não altere isso — reprocessar emitiria a nota duas vezes.
   - Notas presas em `processando` (app fechado no meio) voltam a `pendente` no
     restart (`reabrirProcessando`).

4. **Importação tudo-ou-nada.**
   - Se **qualquer** linha falhar na validação, **nada é gravado**
     (`ImportService.importar` retorna `{ ok:false, erros }`). Não introduza
     gravação parcial — quebra a previsibilidade para o usuário.

5. **Bijeção PERFIL↔CNPJ.**
   - Um `PERFIL` não pode ter CNPJs diferentes, nem um CNPJ aparecer sob perfis
     diferentes (`validarConsistenciaPerfilCnpj`). É a salvaguarda contra emitir no
     perfil errado. Mantenha.

6. **Dupla trava de produção.**
   - Emitir de verdade exige **`MODO=producao` E `EMISSOR=portal`**. Não crie
     atalhos que emitam com apenas uma das duas.

7. **Sem hardcode de seletores ou tempos.**
   - Seletores → `config/portal-selectors.json`. Tempos/re-tentativas →
     `config/default.json` (`timeouts`, `resiliencia`). Não embuta esses valores no
     código.

---

## 3. Playbook — problemas mais prováveis

### 3.1 🔴 O robô "trava" ou falha sempre em uma etapa (seletor quebrou)

**Causa nº 1 de manutenção.** O Portal Nacional muda o HTML e um seletor deixa de
casar. Sintoma: timeout sempre na mesma etapa; erro do tipo "aguardando elemento".

**Diagnóstico e correção:**
1. Rode com `MOSTRAR_BROWSER=true` e `NIVEL_LOG=debug` no `.env` para ver a tela e
   cada interação.
2. Identifique a etapa pela mensagem/`rotulo` no log (ex.: `passo3.valor`).
3. Rode `npm run calibrar` — abre o portal **sem emitir** e ajuda a mapear o novo
   DOM.
4. Atualize **apenas** o seletor correspondente em
   `config/portal-selectors.json`. Cada chave aceita **string ou lista de
   fallbacks** — adicione o novo seletor mantendo os antigos como fallback quando
   fizer sentido. Prefira `xpath=` para campos críticos e CSS estável (`#id`)
   quando existir.
5. Não toque no código de fluxo se só o seletor mudou.

### 3.2 ⏱️ Lentidão / "trava por alguns segundos" antes de uma ação

A camada `interacoes.js` aplica uma **pausa de estabilidade** (`pausaInteligente`)
e timeouts adaptativos para suportar um portal lento. Se estiver lento demais,
ajuste em `config/default.json` → `timeouts` (`pausaAntesAcaoMs`,
`estabilidadeRedeMs`) **sem** mexer no código.

> **Caso histórico (resolvido):** a etapa de **dedução/redução** travava ~6s mesmo
> quando o portal já vinha com "Não" marcado. `_deducaoReducaoOpcional`
> (`EmissaoCompleta.js`) agora: (a) usa probe curto; (b) **verifica via
> `input[name="ISSQN.HaDeducaoReducao"][value="0"]` se já está `checked`** e, se
> sim, **pula o clique** (sem pausa); (c) se o radio nem aparece, detecta a
> mensagem de "município não permite redução" e segue. Preserve essa lógica de
> "pular quando já está no estado desejado" — é o padrão para evitar latência.

### 3.3 📉 Muitas notas falham de uma vez

Geralmente instabilidade do portal. A fila já reagenda com **backoff exponencial**
(`config.fila`). Oriente reduzir `CONCORRENCIA` (ex.: `1`). Não desabilite o
backoff.

### 3.4 🔑 Sessão expira no meio de um lote longo

`BrowserManager._garantirLogado` verifica o indicador de sessão
(`login.indicadorLogado`) antes de cada nota e **refaz o login na mesma aba** se
caiu — sem abrir novo navegador. Se o portal mudar o indicador de "logado",
atualize esse seletor.

### 3.5 🧾 "Expected string, received number" na importação

O Excel entrega números como `number`. O helper `texto` em `schemas.js` usa
`z.any().transform(String)` justamente para tolerar isso. Se reaparecer, verifique
se algum campo novo no schema usou `z.string()` em vez de `texto`.

---

## 4. Como adicionar uma coluna na planilha (receita completa)

A ordem importa para não quebrar a conexão entre as camadas:
1. **`src/core/colunas-planilha.js`** — adicione em `COLUNAS` (e em `EXEMPLOS`).
   É a **fonte única**: `TITULOS`, `PORTITULO`, o gerador de modelo e o formulário
   derivam daqui.
2. **`src/core/schemas.js`** — adicione o campo no `.object()`, a regra no
   `superRefine` (se obrigatório/validado) e a saída no `.transform()`.
3. **`src/db/index.js`** — adicione a coluna no `CREATE TABLE notas` **e** no
   `garantirColunas(...)` (migração para bancos já existentes).
4. **`src/db/repositories/NotaRepository.js`** — inclua a coluna em
   `COLUNAS_INSERCAO`.
5. **`src/services/NotaService.js`** — inclua o campo em `montarRegistro`.
6. **`src/core/emissor/portal/EmissaoCompleta.js`** — use o campo no passo certo,
   se ele afeta o preenchimento no portal.
7. **`public/js/app.js`** — exiba o campo no formulário/lista se necessário.
8. **`tests/`** — atualize os fixtures e adicione um teste.

---

## 5. Disciplina de testes

- Rode **`npm test`** antes de qualquer commit. São testes **Vitest** que usam um
  **SQLite isolado** por execução (`DB_PATH` temporário) e **mocks** — **não**
  dependem do portal real nem da rede.
- Ao mudar schema/serviço/rota, atualize os fixtures (eles incluem `PERFIL`,
  `ITEM_CTN` etc.).
- Não escreva testes que abram o portal real.

---

## 6. Notas de legado / pegadinhas

- **`StatusNota.EMITIDA_AVISO`** ("emitida, download pendente") é **legado**.
  Na build emissor-only **não é mais produzido**; a constante e referências de UI
  permanecem só por compatibilidade. Não construa lógica nova em cima dele.
- **Captura da chave** (`_extrairChaveDaPagina`) procura **50 dígitos** (`/\d{50}/`)
  em: URL → href de links → texto do resumo → campo dedicado. Se o portal mudar o
  formato, ajuste a ordem/regex aqui.
- **Não** reintroduza a dependência `archiver` nem rota de ZIP: foram removidas por
  serem código morto (a build não gera arquivos para zipar).
- **`tributacao`** em `default.json` guarda os padrões do Passo 3 (alíquota SN,
  ISSQN retido, percentuais LP). Ajustes fiscais vão aqui, não no código.

---

## 7. Antes de entregar uma mudança (checklist)

- [ ] `npm test` verde.
- [ ] Nenhum seletor/tempo novo hardcoded no código (foi para o JSON/config?).
- [ ] Nenhuma senha em log/resposta; `data/`, `logs/`, `.env`, `*.chave` fora do Git.
- [ ] Invariantes da seção 2 preservados.
- [ ] Documentação atualizada (este guia + Mapa do Projeto) se o comportamento mudou.
- [ ] Testado em **MODO=simulacao** antes de sugerir produção.

---

*Escrito para que um agente futuro consiga manter o projeto com segurança,
entendendo não só o código, mas as razões por trás de cada restrição.*
