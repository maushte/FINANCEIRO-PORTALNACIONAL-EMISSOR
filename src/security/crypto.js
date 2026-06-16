/**
 * Criptografia das credenciais dos clientes (senhas do portal).
 *
 * As senhas NUNCA sao gravadas em texto puro. Usamos AES-256-GCM, que
 * fornece confidencialidade + autenticidade (deteccao de adulteracao).
 *
 * A chave mestra de 32 bytes e gerada uma unica vez e guardada em
 * data/sistema.chave (fora do controle de versao). Como o sistema roda
 * localmente na maquina do proprio fiscal, esse arquivo local e a
 * fronteira de seguranca aceitavel para este cenario.
 */

import { existsSync, readFileSync, writeFileSync, mkdirSync, chmodSync } from 'node:fs';
import { dirname } from 'node:path';
import { randomBytes, createCipheriv, createDecipheriv } from 'node:crypto';
import { config } from '../config/index.js';

const ALGORITMO = 'aes-256-gcm';
const TAM_IV = 12; // 96 bits, recomendado para GCM
const SEPARADOR = ':';

let chaveCache = null;

/** Carrega a chave mestra, criando-a no primeiro uso. */
function obterChave() {
  if (chaveCache) return chaveCache;

  const caminho = config.caminhos.arquivoChave;
  if (existsSync(caminho)) {
    chaveCache = Buffer.from(readFileSync(caminho, 'utf-8').trim(), 'hex');
    if (chaveCache.length !== 32) {
      throw new Error('Arquivo de chave invalido (esperado 32 bytes em hex).');
    }
    return chaveCache;
  }

  // Primeiro uso: gera e persiste uma nova chave.
  mkdirSync(dirname(caminho), { recursive: true });
  chaveCache = randomBytes(32);
  writeFileSync(caminho, chaveCache.toString('hex'), { mode: 0o600 });
  try {
    chmodSync(caminho, 0o600); // melhor esforco em sistemas que respeitam permissoes
  } catch {
    /* Windows ignora chmod; aceitavel para uso local */
  }
  return chaveCache;
}

/**
 * Cifra um texto. Retorna "iv:tag:dadosCifrados" em hex.
 * @param {string} textoPuro
 * @returns {string}
 */
export function criptografar(textoPuro) {
  if (textoPuro == null) return '';
  const iv = randomBytes(TAM_IV);
  const cipher = createCipheriv(ALGORITMO, obterChave(), iv);
  const cifrado = Buffer.concat([cipher.update(String(textoPuro), 'utf-8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return [iv.toString('hex'), tag.toString('hex'), cifrado.toString('hex')].join(SEPARADOR);
}

/**
 * Decifra um texto produzido por {@link criptografar}.
 * @param {string} textoCifrado
 * @returns {string}
 */
export function descriptografar(textoCifrado) {
  if (!textoCifrado) return '';
  const partes = textoCifrado.split(SEPARADOR);
  if (partes.length !== 3) {
    throw new Error('Formato de texto cifrado invalido.');
  }
  const [ivHex, tagHex, dadosHex] = partes;
  const decipher = createDecipheriv(ALGORITMO, obterChave(), Buffer.from(ivHex, 'hex'));
  decipher.setAuthTag(Buffer.from(tagHex, 'hex'));
  const puro = Buffer.concat([
    decipher.update(Buffer.from(dadosHex, 'hex')),
    decipher.final(),
  ]);
  return puro.toString('utf-8');
}

export default { criptografar, descriptografar };
