/**
 * Barramento de eventos da aplicacao (singleton).
 *
 * O worker publica o progresso aqui; a camada web (SSE) assina e repassa ao
 * navegador em tempo real. Desacopla quem produz de quem consome.
 *
 * Eventos:
 *   'nota'  -> { id, loteId, status, erro? }       (uma nota mudou de estado)
 *   'lote'  -> { id, status, total, emitidas, erros } (contadores do lote)
 */

import { EventEmitter } from 'node:events';

export const barramento = new EventEmitter();
// Varias abas/telas podem assinar; evita warning de limite de listeners.
barramento.setMaxListeners(50);

export default barramento;
