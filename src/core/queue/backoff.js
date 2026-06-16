/**
 * Calcula o atraso (backoff exponencial) antes da proxima tentativa.
 *
 * tentativa 1 -> inicial
 * tentativa 2 -> inicial * fator
 * tentativa 3 -> inicial * fator^2 ... limitado por backoffMaxMs.
 *
 * @param {number} tentativas numero de tentativas ja feitas (>=1)
 * @param {{backoffInicialMs:number, backoffFatorMultiplicador:number, backoffMaxMs:number}} fila
 * @returns {number} atraso em milissegundos
 */
export function calcularBackoffMs(tentativas, fila) {
  const expoente = Math.max(0, tentativas - 1);
  const bruto = fila.backoffInicialMs * Math.pow(fila.backoffFatorMultiplicador, expoente);
  return Math.min(bruto, fila.backoffMaxMs);
}

export default calcularBackoffMs;
