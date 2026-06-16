/**
 * Fabrica de emissores (Strategy).
 *
 * Seleciona a estrategia conforme config.operacao.emissor:
 *   - "simulado" (padrao): mock que NAO toca no portal — ideal para validar a
 *     fila e a importacao sem rede e sem risco.
 *   - "portal": dirige o navegador real (Playwright). Ainda assim, o modo de
 *     operacao (simulacao/producao) controla a GUARDA: em "simulacao" o robo
 *     percorre os passos e PARA antes de emitir.
 *
 * Dupla protecao: para emitir nota real e preciso EMISSOR=portal E MODO=producao.
 */

import { EmissorSimulado } from './EmissorSimulado.js';
import { EmissorPortal } from './EmissorPortal.js';
import { BrowserManager } from './portal/BrowserManager.js';

export function criarEmissor({ config, logger }) {
  if (config.operacao.emissor === 'portal') {
    const browserManager = new BrowserManager({ config, logger });
    const emissor = new EmissorPortal({ browserManager, config, logger });
    emissor.encerrar = () => browserManager.fechar();
    return emissor;
  }
  return new EmissorSimulado({ logger });
}

export default criarEmissor;
