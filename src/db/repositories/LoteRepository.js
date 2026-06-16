/**
 * Repositorio de Lotes — isola todo o SQL relativo a tabela `lotes`.
 * O restante do sistema fala com lotes apenas por estes metodos.
 */

import { obterBanco } from '../index.js';
import { StatusLote } from '../../core/constantes.js';

export const LoteRepository = {
  /** Cria um lote e retorna o registro criado. */
  criar(nome, total = 0) {
    const db = obterBanco();
    const info = db
      .prepare('INSERT INTO lotes (nome, total, status) VALUES (?, ?, ?)')
      .run(nome, total, StatusLote.PENDENTE);
    return this.buscarPorId(Number(info.lastInsertRowid));
  },

  buscarPorId(id) {
    return obterBanco().prepare('SELECT * FROM lotes WHERE id = ?').get(id);
  },

  listar() {
    return obterBanco().prepare('SELECT * FROM lotes ORDER BY id DESC').all();
  },

  /**
   * Lista lotes paginados (mais recentes primeiro).
   * @param {{pagina?:number, tamanho?:number}} opts pagina inicia em 1
   * @returns {{itens:Array, total:number, pagina:number, tamanho:number, paginas:number}}
   */
  listarPaginado({ pagina = 1, tamanho = 10 } = {}) {
    const db = obterBanco();
    const tam = Math.min(100, Math.max(1, Math.trunc(tamanho) || 10));
    const pag = Math.max(1, Math.trunc(pagina) || 1);
    const total = db.prepare('SELECT COUNT(*) AS n FROM lotes').get().n;
    const itens = db
      .prepare('SELECT * FROM lotes ORDER BY id DESC LIMIT ? OFFSET ?')
      .all(tam, (pag - 1) * tam);
    return { itens, total, pagina: pag, tamanho: tam, paginas: Math.max(1, Math.ceil(total / tam)) };
  },

  atualizarStatus(id, status) {
    obterBanco().prepare('UPDATE lotes SET status = ? WHERE id = ?').run(status, id);
  },

  /**
   * Recalcula contadores (emitidas/erros) a partir das notas e define o
   * status do lote de acordo com o progresso.
   */
  recalcularContadores(id) {
    const db = obterBanco();
    const c = db
      .prepare(
        `SELECT
           COUNT(*) AS total,
           SUM(CASE WHEN status IN ('emitida','emitida_aviso','simulada') THEN 1 ELSE 0 END) AS emitidas,
           SUM(CASE WHEN status = 'erro' THEN 1 ELSE 0 END) AS erros,
           SUM(CASE WHEN status IN ('pendente','processando') THEN 1 ELSE 0 END) AS abertas
         FROM notas WHERE lote_id = ?`
      )
      .get(id);

    let status;
    if (c.abertas > 0) {
      status = c.emitidas > 0 || c.erros > 0 ? StatusLote.PROCESSANDO : StatusLote.PENDENTE;
    } else {
      status = c.erros > 0 ? StatusLote.CONCLUIDO_COM_ERROS : StatusLote.CONCLUIDO;
    }

    db.prepare(
      'UPDATE lotes SET emitidas = ?, erros = ?, total = ?, status = ? WHERE id = ?'
    ).run(c.emitidas ?? 0, c.erros ?? 0, c.total ?? 0, status, id);

    return this.buscarPorId(id);
  },
};

export default LoteRepository;
