/**
 * Validadores e normalizadores reaproveitaveis.
 *
 * Mantemos estas funcoes puras (sem dependencia de banco/IO) para que sejam
 * faceis de testar isoladamente.
 */

/** Remove tudo que nao for digito. */
export function apenasDigitos(valor) {
  return String(valor ?? '').replace(/\D+/g, '');
}

/** Valida CNPJ pelos digitos verificadores. Aceita com ou sem pontuacao. */
export function cnpjValido(entrada) {
  const cnpj = apenasDigitos(entrada);
  if (cnpj.length !== 14) return false;
  if (/^(\d)\1{13}$/.test(cnpj)) return false; // todos iguais

  const calcularDv = (base) => {
    // Pesos do algoritmo oficial do CNPJ (12 ou 13 posicoes).
    const pesos = base.length === 12
      ? [5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2]
      : [6, 5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2];
    const soma = base
      .split('')
      .reduce((acc, dig, i) => acc + Number(dig) * pesos[i], 0);
    const resto = soma % 11;
    return resto < 2 ? 0 : 11 - resto;
  };

  const dv1 = calcularDv(cnpj.slice(0, 12));
  const dv2 = calcularDv(cnpj.slice(0, 12) + dv1);
  return cnpj.endsWith(`${dv1}${dv2}`);
}

/**
 * Converte um valor monetario em numero (float).
 * Aceita: number (vindo do Excel), "1.234,56", "1234,56", "1234.56", "R$ 10,00".
 * Retorna NaN se nao for possivel interpretar.
 */
export function parseValor(entrada) {
  if (entrada === null || entrada === undefined || entrada === '') return NaN;
  if (typeof entrada === 'number') return entrada;

  let txt = String(entrada).trim().replace(/[R$\s]/gi, '');
  const temVirgula = txt.includes(',');
  const temPonto = txt.includes('.');

  if (temVirgula && temPonto) {
    // Formato BR "1.234,56": ponto e milhar, virgula e decimal.
    txt = txt.replace(/\./g, '').replace(',', '.');
  } else if (temVirgula) {
    // Apenas virgula -> decimal BR.
    txt = txt.replace(',', '.');
  }
  // Apenas ponto (ou nenhum): ja esta no formato de numero.

  const n = Number(txt);
  return Number.isFinite(n) ? n : NaN;
}

/**
 * Normaliza uma data de competencia para ISO "aaaa-mm-dd".
 * Aceita: Date (do Excel), "dd/mm/aaaa", "aaaa-mm-dd".
 * Retorna null se vazio; lanca/retorna undefined se invalido (tratado por quem chama).
 */
export function normalizarData(entrada) {
  if (entrada === null || entrada === undefined || entrada === '') return null;

  if (entrada instanceof Date && !Number.isNaN(entrada.getTime())) {
    return entrada.toISOString().slice(0, 10);
  }

  const txt = String(entrada).trim();

  // dd/mm/aaaa
  const br = txt.match(/^(\d{2})\/(\d{2})\/(\d{4})$/);
  if (br) {
    const [, d, m, a] = br;
    return validarDataIso(`${a}-${m}-${d}`);
  }

  // aaaa-mm-dd
  const iso = txt.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (iso) return validarDataIso(txt);

  return undefined; // formato nao reconhecido
}

/** Confere se uma string aaaa-mm-dd corresponde a uma data real. */
function validarDataIso(s) {
  const [a, m, d] = s.split('-').map(Number);
  const dt = new Date(Date.UTC(a, m - 1, d));
  const ok =
    dt.getUTCFullYear() === a && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d;
  return ok ? s : undefined;
}

export default { apenasDigitos, cnpjValido, parseValor, normalizarData };
