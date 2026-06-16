/**
 * Logger central (pino).
 *
 * - Em desenvolvimento imprime colorido e legivel no console.
 * - Sempre grava em arquivo (logs/app.log) para auditoria e diagnostico.
 *
 * Use child loggers para dar contexto, ex.: logger.child({ modulo: 'fila' }).
 */

import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import pino from 'pino';
import { config } from '../config/index.js';

// Garante que a pasta de logs exista antes de abrir o arquivo.
mkdirSync(config.caminhos.pastaLogs, { recursive: true });

const arquivoLog = join(config.caminhos.pastaLogs, 'app.log');

export const logger = pino({
  level: config.log.nivel,
  transport: {
    targets: [
      {
        target: 'pino-pretty',
        level: config.log.nivel,
        options: { colorize: true, translateTime: 'SYS:dd/mm/yyyy HH:MM:ss', ignore: 'pid,hostname' },
      },
      {
        target: 'pino/file',
        level: config.log.nivel,
        options: { destination: arquivoLog, mkdir: true },
      },
    ],
  },
});

export default logger;
