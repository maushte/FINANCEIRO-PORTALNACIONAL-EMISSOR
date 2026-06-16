/**
 * Tratamento centralizado de erros da API.
 * Loga o erro completo e devolve uma resposta JSON enxuta ao cliente.
 */

import { logger } from '../../utils/logger.js';

const log = logger.child({ modulo: 'api' });

// eslint-disable-next-line no-unused-vars -- assinatura de 4 args e exigida pelo Express
export function errorHandler(err, req, res, next) {
  const status = err.status ?? 500;
  log.error({ err, rota: req.originalUrl }, 'Erro na requisicao');
  const corpo = {
    erro: true,
    mensagem: err.publico ? err.message : 'Ocorreu um erro ao processar a requisicao.',
  };
  // Erros de validacao por campo (ex.: emissao individual) acompanham a resposta.
  if (err.publico && Array.isArray(err.erros)) corpo.erros = err.erros;
  res.status(status).json(corpo);
}

/**
 * Helper para criar erros com mensagem exibivel ao usuario.
 * @param {string} mensagem
 * @param {number} [status=400]
 * @param {{erros?: Array}} [extra] dados adicionais (ex.: erros por campo)
 */
export function erroPublico(mensagem, status = 400, extra = {}) {
  const e = new Error(mensagem);
  e.publico = true;
  e.status = status;
  if (Array.isArray(extra.erros)) e.erros = extra.erros;
  return e;
}

export default errorHandler;
