import { defineConfig } from 'vitest/config';
import { fileURLToPath } from 'node:url';

/**
 * Configuracao do Vitest.
 *
 * O modulo nativo `node:sqlite` (experimental) ainda nao consta na lista de
 * builtins do Vite 5: o transform remove o prefixo `node:` e tenta resolver
 * "sqlite" como pacote npm, falhando. Em vez de tentar externalizar (varias
 * abordagens falharam porque o Vite ainda chama loadAndTransform), apontamos
 * um alias `node:sqlite` -> shim de teste, que carrega o modulo nativo via
 * createRequire em TEMPO DE EXECUCAO (string nao analisada estaticamente pelo
 * bundler). O codigo de producao continua importando `node:sqlite` direto.
 */
export default defineConfig({
  resolve: {
    alias: {
      'node:sqlite': fileURLToPath(
        new URL('./tests/shims/node-sqlite.mjs', import.meta.url)
      ),
    },
  },
});
