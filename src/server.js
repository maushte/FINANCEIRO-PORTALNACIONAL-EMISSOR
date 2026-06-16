/**
 * Ponto de entrada da aplicacao.
 *
 * Responsabilidades:
 *   - Preparar pastas de dados e abrir o banco (rodando migrations).
 *   - Subir o servidor web (Express) que serve a interface e a API.
 *   - (Fases futuras) iniciar o worker da fila de emissao.
 *
 * O servidor escuta apenas em 127.0.0.1 (localhost) por seguranca:
 * o sistema guarda credenciais de clientes e nao deve ficar exposto na rede.
 */

import { mkdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import express from 'express';

import { config } from './config/index.js';
import { logger } from './utils/logger.js';
import { COLUNAS } from './core/colunas-planilha.js';
import { obterBanco } from './db/index.js';
import { NotaRepository } from './db/repositories/NotaRepository.js';
import { criarEmissor } from './core/emissor/index.js';
import { Worker } from './core/queue/Worker.js';
import { criarRotasLotes } from './api/routes/lotes.js';
import { criarRotasNotas } from './api/routes/notas.js';
import { criarRotasEventos } from './api/routes/eventos.js';
import { errorHandler } from './api/middlewares/errorHandler.js';

const __dirname = dirname(fileURLToPath(import.meta.url));
const log = logger.child({ modulo: 'server' });

/** Cria as pastas de runtime (data/, data/notas, logs/). */
function prepararPastas() {
  mkdirSync(config.caminhos.pastaDados, { recursive: true });
  mkdirSync(config.caminhos.pastaNotas, { recursive: true });
  mkdirSync(config.caminhos.pastaLogs, { recursive: true });
}

/** Monta o app Express. Separado para facilitar testes. */
export function criarApp() {
  const app = express();
  app.use(express.json({ limit: '5mb' }));

  // Health check / status do sistema.
  app.get('/api/saude', (req, res) => {
    res.json({
      ok: true,
      modo: config.operacao.modo,
      ehSimulacao: config.operacao.ehSimulacao,
      concorrencia: config.operacao.concorrencia,
      versao: process.env.npm_package_version ?? '0.1.0',
    });
  });

  // Definicao das colunas/campos (fonte unica) — usada pelo formulario avulso.
  app.get('/api/colunas', (req, res) => {
    res.json(
      COLUNAS.map(({ chave, titulo, obrigatorio, tipo, exemplo, ajuda }) => ({
        chave,
        titulo,
        obrigatorio,
        tipo,
        exemplo,
        ajuda,
      }))
    );
  });

  // Lotes, importacao de planilha, modelo e ZIP.
  app.use('/api/lotes', criarRotasLotes(express));
  // Download de arquivos por nota.
  app.use('/api/notas', criarRotasNotas());
  // Progresso em tempo real (SSE).
  app.use('/api/eventos', criarRotasEventos());

  // Frontend estatico.
  app.use(express.static(join(__dirname, '..', 'public')));

  app.use(errorHandler);
  return app;
}

/** Inicializa banco, retomada de pendencias e sobe o servidor. */
export function iniciar() {
  prepararPastas();
  obterBanco();

  // Retomada: notas que ficaram "processando" de uma execucao anterior
  // voltam para "pendente" e serao reprocessadas.
  const reabertas = NotaRepository.reabrirProcessando();
  if (reabertas > 0) {
    log.warn('Retomada: %d nota(s) reaberta(s) para reprocessamento.', reabertas);
  }

  // Worker da fila de emissao (consome notas pendentes em segundo plano).
  const emissor = criarEmissor({ config, logger });
  const worker = new Worker({ emissor, config, logger });
  worker.iniciar();

  const app = criarApp();
  const { porta, host } = config.servidor;

  const servidor = app.listen(porta, host, () => {
    log.info('========================================================');
    log.info('  Emissor de NFS-e iniciado');
    log.info('  Modo......: %s%s', config.operacao.modo, config.operacao.ehSimulacao ? '  (NAO emite notas reais)' : '  *** EMITE NOTAS REAIS ***');
    log.info('  Acesse....: http://localhost:%d', porta);
    log.info('========================================================');
  });

  // Encerramento gracioso: para de aceitar conexoes, aguarda o worker
  // terminar as emissoes em andamento e fecha o processo.
  let encerrando = false;
  const encerrar = async () => {
    if (encerrando) return;
    encerrando = true;
    log.info('Encerrando...');
    servidor.close();
    await worker.parar();
    await emissor.encerrar?.();
    process.exit(0);
  };
  process.on('SIGINT', encerrar);
  process.on('SIGTERM', encerrar);

  return { servidor, worker };
}

// Executa apenas quando chamado diretamente (nao em testes que importam criarApp).
if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  iniciar();
}
