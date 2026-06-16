/**
 * Configuracao central da aplicacao.
 *
 * Estrategia de precedencia (do menor para o maior):
 *   1. config/default.json  -> valores base versionados
 *   2. variaveis de ambiente (.env) -> sobrescrevem o que for definido
 *
 * Tudo que e configuravel passa por aqui. Nenhum outro modulo deve ler
 * process.env diretamente nem ter caminhos/URLs "hardcoded".
 */

import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join, resolve } from 'node:path';
import dotenv from 'dotenv';

dotenv.config();

const __dirname = dirname(fileURLToPath(import.meta.url));
// Raiz do projeto = dois niveis acima de src/config
export const RAIZ_PROJETO = resolve(__dirname, '..', '..');

const padroes = JSON.parse(
  readFileSync(join(RAIZ_PROJETO, 'config', 'default.json'), 'utf-8')
);

const selectors = JSON.parse(
  readFileSync(join(RAIZ_PROJETO, 'config', 'portal-selectors.json'), 'utf-8')
);

/** Le um inteiro de env com fallback. */
function intEnv(nome, fallback) {
  const v = process.env[nome];
  if (v === undefined || v === '') return fallback;
  const n = Number.parseInt(v, 10);
  return Number.isNaN(n) ? fallback : n;
}

/** Le um booleano de env ("true"/"false") com fallback. */
function boolEnv(nome, fallback) {
  const v = process.env[nome];
  if (v === undefined || v === '') return fallback;
  return v.toLowerCase() === 'true';
}

/** Converte caminho relativo (do default.json) em absoluto a partir da raiz. */
function abs(caminhoRelativo) {
  return join(RAIZ_PROJETO, caminhoRelativo);
}

const modo = (process.env.MODO ?? padroes.operacao.modo).toLowerCase();
if (modo !== 'simulacao' && modo !== 'producao') {
  throw new Error(`MODO invalido: "${modo}". Use "simulacao" ou "producao".`);
}

export const config = {
  servidor: {
    porta: intEnv('PORTA', padroes.servidor.porta),
    host: padroes.servidor.host,
  },

  operacao: {
    // "simulacao" (padrao) percorre tudo mas NAO emite nota real.
    modo,
    ehSimulacao: modo === 'simulacao',
    // "simulado" (mock, nao toca no portal) ou "portal" (navegador real).
    emissor: (process.env.EMISSOR ?? padroes.operacao.emissor).toLowerCase(),
    concorrencia: intEnv('CONCORRENCIA', padroes.operacao.concorrencia),
    mostrarBrowser: boolEnv('MOSTRAR_BROWSER', padroes.operacao.mostrarBrowser),
  },

  portal: {
    url: process.env.PORTAL_URL ?? padroes.portal.url,
    ambiente: padroes.portal.ambiente,
    selectors,
  },

  fila: padroes.fila,
  timeouts: padroes.timeouts,
  tributacao: padroes.tributacao,
  resiliencia: padroes.resiliencia,

  caminhos: {
    raiz: RAIZ_PROJETO,
    pastaDados: abs(padroes.armazenamento.pastaDados),
    pastaNotas: abs(padroes.armazenamento.pastaNotas),
    pastaErros: abs(padroes.armazenamento.pastaErros),
    pastaAuditoria: abs(padroes.armazenamento.pastaAuditoria),
    // DB_PATH permite isolar o banco (ex.: testes). Sem ele, usa o padrao.
    arquivoBanco: process.env.DB_PATH ? resolve(process.env.DB_PATH) : abs(padroes.armazenamento.arquivoBanco),
    pastaLogs: abs(padroes.armazenamento.pastaLogs),
    arquivoChave: abs(padroes.armazenamento.arquivoChave),
  },

  log: {
    nivel: process.env.NIVEL_LOG ?? padroes.log.nivel,
  },
};

export default config;
