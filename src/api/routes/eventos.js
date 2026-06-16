/**
 * Stream de eventos em tempo real via SSE (Server-Sent Events).
 *
 * O navegador abre EventSource('/api/eventos') e recebe atualizacoes de
 * progresso (nota/lote) conforme o worker processa. SSE e mais simples que
 * WebSocket e suficiente para fluxo servidor -> cliente.
 */

import { Router } from 'express';
import { barramento } from '../../core/eventos.js';

export function criarRotasEventos() {
  const router = Router();

  router.get('/', (req, res) => {
    res.writeHead(200, {
      'Content-Type': 'text/event-stream',
      'Cache-Control': 'no-cache',
      Connection: 'keep-alive',
    });
    res.write('retry: 3000\n\n');

    const enviar = (tipo) => (dados) => {
      res.write(`event: ${tipo}\n`);
      res.write(`data: ${JSON.stringify(dados)}\n\n`);
    };
    const onNota = enviar('nota');
    const onLote = enviar('lote');

    barramento.on('nota', onNota);
    barramento.on('lote', onLote);

    // Mantem a conexao viva atraves de proxies (comentario SSE a cada 25s).
    const ping = setInterval(() => res.write(': ping\n\n'), 25000);

    req.on('close', () => {
      clearInterval(ping);
      barramento.off('nota', onNota);
      barramento.off('lote', onLote);
    });
  });

  return router;
}

export default criarRotasEventos;
