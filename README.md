# Emissor de NFS-e em Lote — Portal Nacional

Ferramenta **local** que automatiza a emissão de NFS-e em lote no
[Portal Nacional NFS-e](https://www.nfse.gov.br/EmissorNacional) a partir de uma
planilha Excel. Pensada para quem precisa emitir **muitas notas do mesmo tipo** —
por exemplo, **escritórios de contabilidade** que emitem mensalmente a nota de
**honorários** de cada cliente. No cenário que originou o projeto, são emitidas
**mais de 500 notas por mês**, tarefa inviável de fazer manualmente.

A aplicação roda na própria máquina do operador (`localhost`), sem hospedagem e
sem expor credenciais na rede.

> ### ⚠️ Esta versão APENAS EMITE a nota
> Ela percorre o portal, preenche os 4 passos e **emite** a NFS-e, capturando ao
> final o **número** e a **chave de acesso** de cada nota (lendo a tela de
> sucesso). **O download do DANFSe (PDF) e do XML está desabilitado.**
>
> **Por quê?** O download dos documentos no Portal Nacional passou a exigir a
> resolução de um **hCaptcha** (proteção implementada pela Receita Federal), que
> não é possível automatizar de forma confiável. Como, no caso de uso original
> (honorários contábeis), **não há necessidade do PDF/XML na hora** — apenas
> emitir já resolve —, a função de download foi **removida**. Ela pode ser
> **reativada no futuro**: tendo a chave de acesso (que o sistema já captura), o
> download é um passo isolado. Veja [Limitações](#limitações-conhecidas).

---

## Sumário

- [O que ela faz](#o-que-ela-faz)
- [Requisitos](#requisitos)
- [Instalação e primeiro uso](#instalação-e-primeiro-uso)
- [A planilha](#a-planilha)
- [Modos de operação (segurança)](#modos-de-operação-segurança)
- [Como funciona (arquitetura)](#como-funciona-arquitetura)
- [Comandos](#comandos)
- [Limitações conhecidas](#limitações-conhecidas)
- [Privacidade e segurança](#privacidade-e-segurança)
- [Contribuições](#contribuições)
- [Créditos](#créditos)
- [Licença (AGPL-3.0)](#licença)

---

## O que ela faz

1. Você preenche uma **planilha modelo** (uma linha = uma nota) com os dados dos
   clientes/tomadores.
2. Importa a planilha pela interface web local.
3. O robô faz **login no portal**, percorre os passos de emissão e **emite** cada
   nota, em lote, com fila resiliente (re-tentativas automáticas em caso de
   instabilidade do portal).
4. Ao final, cada nota fica registrada com **número** e **chave de acesso**, e
   você pode **baixar um relatório em Excel** com o status de tudo (emitidas e
   erros, com o motivo detalhado de cada falha).

Suporta **múltiplos perfis** num único arquivo (ex.: Matriz + Filiais): basta
identificar cada bloco de linhas com a coluna `PERFIL`. O robô faz **um login por
perfil** e emite todas as notas daquele perfil na mesma sessão.

---

## Requisitos

- **Windows 10/11** (o launcher `INICIAR.bat` cuida do resto)
- **Node.js 22+** — instalado automaticamente pelo launcher (via `winget`), ou
  manualmente em [nodejs.org](https://nodejs.org)
- Acesso ao [Portal Nacional NFS-e](https://www.nfse.gov.br/EmissorNacional) com
  **CNPJ e senha** (não exige certificado digital)

---

## Instalação e primeiro uso

A aplicação é **autônoma**: copie a pasta para qualquer computador Windows e o
launcher instala sozinho o que faltar.

1. **Dê um duplo clique em `INICIAR.bat`.**
   Na primeira execução ele:
   - verifica e instala o **Node.js** (se necessário, via `winget`);
   - instala as **dependências** do projeto (`npm install`);
   - baixa o **navegador Chromium** usado pela automação;
   - cria o arquivo de configuração **`.env`** a partir do `.env.example`.
2. O navegador abre automaticamente em **`http://localhost:3000`**.
3. Clique em **Baixar planilha modelo**, preencha e clique em **Importar**.
4. Acompanhe o andamento na tela (atualiza em tempo real). Ao terminar, baixe o
   **relatório de resultados** em Excel.

> A aplicação **começa em modo simulação** (não emite nada de verdade). Para
> emitir notas reais é preciso uma mudança explícita no `.env` — veja
> [Modos de operação](#modos-de-operação-segurança).

### Instalação manual (desenvolvedores)

```bash
npm install            # dependências + Chromium (via postinstall)
copy .env.example .env # cria a configuração local (Windows)
npm start              # sobe o servidor em http://localhost:3000
npm test               # roda a suíte de testes (vitest)
```

---

## A planilha

Use sempre a planilha modelo (botão na tela, `npm run modelo`, ou o exemplo em
[`exemplos/modelo-planilha.xlsx`](exemplos/modelo-planilha.xlsx)). **Uma linha =
uma nota.**

| Coluna | Obrigatório | Descrição |
|---|:---:|---|
| `PERFIL` | ✅ | Perfil do escritório (ex.: `Matriz`, `Filial Centro`). Organiza o arquivo. **Todas as linhas do mesmo PERFIL devem usar o mesmo CNPJ/SENHA.** |
| `CLIENTE` | ✅ | Nome interno do cliente (não vai na nota) |
| `CNPJ` | ✅ | Login no portal; validado pelos dígitos verificadores |
| `SENHA` | ✅ | Senha do portal — armazenada **criptografada** (AES-256-GCM) |
| `REGIME` | ✅ | `SN` = Simples Nacional · `LP` = Lucro Presumido |
| `ALIQUOTA_SN` | — | Alíquota do Simples em % (ex.: `6,00`); padrão `6,00` |
| `TOMADOR` | ✅ | CPF ou CNPJ de quem recebe a nota |
| `MUNICIPIO` | ✅ | Município da prestação (ex.: `São Luís/MA`) |
| `ITEM_CTN` | ✅ | Código de Tributação Nacional (ex.: `170601`) |
| `DESCRICAO` | ✅ | Descrição do serviço |
| `VALOR` | ✅ | Valor em reais com vírgula decimal (ex.: `1.500,00`) |
| `RETENCAO_ISSQN` | ✅ | `Sim` ou `Não` |
| `DATA_COMPETENCIA` | — | `dd/mm/aaaa`; em branco usa a data atual |

> **Validação tudo-ou-nada:** se **qualquer** linha tiver erro, **nada é
> importado**. O sistema lista linha/campo/problema para você corrigir e reenviar
> — sem lotes pela metade. Há ainda uma checagem de consistência: a importação é
> **rejeitada** se um `PERFIL` aparecer com CNPJs diferentes (ou um CNPJ sob
> perfis diferentes), evitando emitir no perfil errado.

---

## Modos de operação (segurança)

Todas as variáveis ficam no arquivo `.env` (criado na primeira execução):

| Variável | Valores | Padrão | Efeito |
|---|---|---|---|
| `MODO` | `simulacao` / `producao` | `simulacao` | `producao` permite emitir nota real |
| `EMISSOR` | `simulado` / `portal` | `simulado` | `portal` abre o navegador no Portal Nacional |
| `CONCORRENCIA` | número | `2` | Notas processadas em paralelo |
| `PORTA` | número | `3000` | Porta do servidor local |
| `MOSTRAR_BROWSER` | `true` / `false` | `false` | `true` exibe o navegador (útil para depurar) |
| `NIVEL_LOG` | `trace`…`error` | `info` | Verbosidade do log em `logs/app.log` |

> **Dupla proteção.** Para emitir uma nota real é necessário **`EMISSOR=portal` E
> `MODO=producao`** ao mesmo tempo. Com `EMISSOR=simulado`, o portal nem é aberto.
> Com `MODO=simulacao`, o robô percorre todos os passos e **para antes** de clicar
> em "Emitir NFS-e". **Teste sempre em simulação primeiro.**

---

## Como funciona (arquitetura)

**Stack:** Node.js 22+ (ES Modules), Express, SQLite nativo (`node:sqlite`),
Playwright (Chromium), ExcelJS, Zod, Pino. Sem dependências de compilação nativa.

- **Strategy** — emissor simulado (mock) vs. portal (Playwright real).
- **Repository** — acesso a dados isolado em `LoteRepository` / `NotaRepository`.
- **Producer-Consumer** — fila persistente no SQLite; o Worker consome notas em
  paralelo, com **backoff exponencial** em caso de falha.
- **Seletores externalizados** — todos os seletores do portal ficam em
  `config/portal-selectors.json`, fora do código, para manutenção rápida quando o
  site do governo muda.

Para o detalhamento completo de cada arquivo e fluxo, veja
[`docs/MAPA_DO_PROJETO.md`](docs/MAPA_DO_PROJETO.md). Para orientações de manutenção
voltadas a **agentes de IA**, veja
[`docs/MANUTENCAO_PARA_IA.md`](docs/MANUTENCAO_PARA_IA.md). Para o passo a passo do
**usuário final**, veja [`docs/MANUAL_DO_USUARIO.md`](docs/MANUAL_DO_USUARIO.md).

---

## Comandos

| Comando | O que faz |
|---|---|
| `npm start` | Sobe o servidor + worker |
| `npm run dev` | Igual, com `--watch` (reinicia ao salvar) |
| `npm test` | Executa os testes (Vitest) |
| `npm run modelo` | Gera `modelo-planilha.xlsx` |
| `npm run calibrar` | Abre o portal para mapear seletores (não emite) |

---

## Limitações conhecidas

- **Apenas emite — não baixa DANFSe/XML.** O download foi removido por causa do
  **hCaptcha** que a Receita Federal passou a exigir nessa etapa. A nota é emitida
  e número/chave são registrados; obter os documentos depende de reativar o
  download (ou usar a API oficial Sefin, que exige certificado digital ICP-Brasil
  / mTLS). **Tendo a chave de acesso — já capturada —, reativar o download é um
  passo isolado.**
- **Seletores podem quebrar** se o Portal Nacional mudar o layout. Use
  `npm run calibrar` para remapear; ajuste `config/portal-selectors.json`.
- **Uso local individual.** Não foi projetada para deploy multiusuário ou servidor
  público.
- **Windows-first.** O launcher `INICIAR.bat` é específico de Windows. Em outros
  sistemas, rode os comandos `npm` manualmente.

---

## Privacidade e segurança

- O servidor escuta **apenas em `127.0.0.1`** — não fica acessível na rede local.
- As senhas dos clientes são **criptografadas** com AES-256-GCM. A chave mestra
  fica em `data/sistema.chave` (gerada localmente, **fora do controle de versão**).
  A API **nunca** devolve senhas.
- As pastas `data/`, `logs/` e o arquivo `.env` são **ignorados pelo Git** — seus
  dados de clientes nunca vão para o repositório.

> **Atenção ao publicar:** nunca versione `data/`, `logs/`, `.env` ou `*.chave`.
> O `.gitignore` já protege contra isso. Esta cópia do projeto é "0 km": não
> contém nenhum dado real.

---

## Contribuições

Este projeto está **aberto a contribuições** da comunidade. 🙌

Sinta-se à vontade para abrir **issues** (bugs, ideias, dúvidas) e **pull
requests**. Algumas frentes onde a ajuda é especialmente bem-vinda:

- **Reativar o download** de DANFSe/XML (estratégia para o hCaptcha, ou via API
  Sefin com certificado).
- **Calibração de seletores** para municípios/cenários diferentes.
- **Suporte a outros sistemas operacionais** (launcher Linux/macOS).
- **Cobertura de testes** e melhorias de resiliência.

Antes de um PR grande, abra uma issue para alinharmos a abordagem. Rode
`npm test` antes de enviar.

---

## Créditos

Desenvolvido por **Matheus V Campos**.

Produzido com assistência da **IA Claude** (Anthropic), utilizando o **Claude
Code** como ambiente de desenvolvimento assistido — design da arquitetura,
implementação dos módulos, diagnóstico de bugs e documentação.

---

## Licença

Distribuído sob a licença **GNU AGPL-3.0** — veja o arquivo [`LICENSE`](LICENSE).

A AGPL-3.0 garante que o software permaneça livre: você pode usar, copiar,
modificar e distribuir, inclusive comercialmente, **mas qualquer versão
modificada que seja disponibilizada pela rede também deve ter seu código-fonte
publicado sob a mesma licença**. Isso protege a comunidade: melhorias feitas por
terceiros voltam para todos.

O software é fornecido "como está", sem garantias.
