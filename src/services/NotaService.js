/**
 * Servico de notas avulsas e reprocessamento.
 *
 * - `emitirIndividual`: cria um lote de UMA nota a partir de um payload do
 *   formulario (mesmas chaves do NotaSchema). Valida, cifra a senha e enfileira.
 * - `retentarNota` / `retentarLote`: recolocam notas em "erro" de volta na fila
 *   para o worker reprocessar.
 *
 * A montagem do registro persistivel fica em `montarRegistro`, reutilizada pela
 * importacao em lote (ImportService) — fonte unica de verdade do mapeamento
 * nota validada -> linha do banco.
 */

import { NotaSchema } from '../core/schemas.js';
import { criptografar } from '../security/crypto.js';
import { LoteRepository } from '../db/repositories/LoteRepository.js';
import { NotaRepository } from '../db/repositories/NotaRepository.js';
import { erroPublico } from '../api/middlewares/errorHandler.js';
import { logger } from '../utils/logger.js';

const log = logger.child({ modulo: 'nota' });

/**
 * Converte uma nota ja validada (saida do NotaSchema) na linha que vai para a
 * tabela `notas`, cifrando a senha. Fonte unica do mapeamento.
 * @param {object} nota saida do NotaSchema
 * @param {{loteId:number, linha:number}} ctx
 */
export function montarRegistro(nota, { loteId, linha }) {
  return {
    lote_id: loteId,
    linha,
    perfil: nota.perfil,
    nome_cliente: nota.nome_cliente,
    cnpj: nota.cnpj,
    senha_cripto: criptografar(nota.senha),
    regime_tributario: nota.regime_tributario,
    aliquota_simples: nota.aliquota_simples,
    tomador: nota.tomador,
    descricao: nota.descricao,
    item_ctn: nota.item_ctn,
    valor: nota.valor,
    data_competencia: nota.data_competencia,
    municipio_prestacao: nota.municipio_prestacao,
    retencao_issqn: nota.retencao_issqn,
  };
}

export const NotaService = {
  montarRegistro,

  /**
   * Emite (enfileira) uma nota avulsa criando um lote de 1 nota.
   * @param {object} payload chaves do NotaSchema (nome_cliente, cnpj, ...)
   * @param {string} [nomeLote] nome amigavel; default deriva do cliente
   * @returns {{loteId:number, notaId:number}}
   */
  emitirIndividual(payload, nomeLote) {
    const r = NotaSchema.safeParse(payload ?? {});
    if (!r.success) {
      const erros = r.error.issues.map((i) => ({
        campo: i.path[0] ?? '',
        mensagem: i.message,
      }));
      throw erroPublico('Dados invalidos para emissao.', 422, { erros });
    }

    const nota = r.data;
    const nome =
      (nomeLote && String(nomeLote).trim()) ||
      `Avulsa — ${nota.nome_cliente} (${new Date().toLocaleString('pt-BR')})`;

    const lote = LoteRepository.criar(nome, 1);
    NotaRepository.inserirMuitas([montarRegistro(nota, { loteId: lote.id, linha: 1 })]);
    LoteRepository.recalcularContadores(lote.id);

    const notaId = NotaRepository.listarPorLote(lote.id)[0]?.id;
    log.info('Nota avulsa enfileirada (lote #%d, nota #%s).', lote.id, notaId);
    return { loteId: lote.id, notaId };
  },

  /**
   * Recoloca uma nota em "erro" na fila. Lanca erro publico se a nota nao
   * existir ou nao estiver em estado de erro.
   * @returns {{notaId:number, loteId:number}}
   */
  retentarNota(id) {
    const nota = NotaRepository.buscarPorId(id);
    if (!nota) throw erroPublico('Nota nao encontrada.', 404);

    const reaberta = NotaRepository.reabrirParaRetentar(id);
    if (!reaberta) {
      throw erroPublico('Somente notas com erro podem ser reprocessadas.', 409);
    }
    LoteRepository.recalcularContadores(nota.lote_id);
    log.info('Nota #%d reenfileirada para nova tentativa.', id);
    return { notaId: id, loteId: nota.lote_id };
  },

  /**
   * Recoloca todas as notas com erro de um lote na fila.
   * @returns {{loteId:number, reabertas:number}}
   */
  retentarLote(loteId) {
    const lote = LoteRepository.buscarPorId(loteId);
    if (!lote) throw erroPublico('Lote nao encontrado.', 404);

    const reabertas = NotaRepository.reabrirErrosDoLote(loteId);
    LoteRepository.recalcularContadores(loteId);
    log.info('Lote #%d: %d nota(s) reenfileirada(s).', loteId, reabertas);
    return { loteId, reabertas };
  },
};

export default NotaService;
