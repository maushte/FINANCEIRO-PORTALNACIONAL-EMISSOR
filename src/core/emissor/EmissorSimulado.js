/**
 * Emissor SIMULADO (mock) — Strategy de emissao usada quando NAO queremos
 * tocar no Portal Nacional.
 *
 * Percorre, de forma ficticia, os 4 passos da emissao completa (Pessoas,
 * Servico, Valores, Emitir) e PARA antes de "clicar em emitir". Nenhuma nota
 * real e gerada. Serve para validar toda a maquinaria da fila (concorrencia,
 * retry, retomada, contadores) sem risco e sem dependencia de rede.
 *
 * Contrato do emissor (mesma assinatura que o emissor real tera na Fase 3):
 *   async emitir(nota) -> { status, numeroNfse?, chaveAcesso?, pdfPath?, xmlPath?, screenshotPath? }
 *   Em caso de falha, lanca um Error (a fila decide retry/backoff).
 */

import { StatusNota } from '../constantes.js';

const PASSOS = ['Pessoas', 'Servico', 'Valores', 'Emitir (parada de seguranca)'];

const dormir = (ms) => new Promise((r) => setTimeout(r, ms));

export class EmissorSimulado {
  /**
   * @param {object} opts
   * @param {number} [opts.atrasoPorPassoMs] atraso ficticio por passo (default 40ms)
   * @param {import('pino').Logger} [opts.logger]
   */
  constructor({ atrasoPorPassoMs = 40, logger } = {}) {
    this.atrasoPorPassoMs = atrasoPorPassoMs;
    this.log = logger;
  }

  get nome() {
    return 'simulado';
  }

  async emitir(nota) {
    for (const passo of PASSOS) {
      await dormir(this.atrasoPorPassoMs);
      this.log?.debug({ notaId: nota.id, passo }, 'Passo simulado');
    }
    // Para aqui: em simulacao NUNCA confirmamos a emissao.
    return { status: StatusNota.SIMULADA };
  }
}

export default EmissorSimulado;
