/**
 * Shim de teste para `node:sqlite`.
 *
 * O Vite 5 (usado pelo Vitest) nao reconhece `node:sqlite` como builtin e tenta
 * transforma-lo, falhando. Em testes, apontamos um alias `node:sqlite` -> este
 * arquivo, que carrega o modulo nativo via createRequire em TEMPO DE EXECUCAO
 * (string nao analisada estaticamente pelo bundler). O codigo de producao
 * continua importando `node:sqlite` diretamente, sem alteracao.
 */
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
export const { DatabaseSync } = require('node:sqlite');
