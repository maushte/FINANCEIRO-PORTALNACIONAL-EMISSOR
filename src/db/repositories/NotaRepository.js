/**
 * Repositorio de Notas — isola todo o SQL relativo a tabela `notas`.
 *
 * As senhas ja chegam aqui CIFRADAS (campo senha_cripto). Este modulo
 * nao lida com texto puro de senha.
 */

import { obterBanco } from '../index.js';
import { StatusNota } from '../../core/constantes.js';

const COLUNAS_INSERCAO = [
  'lote_id', 'linha', 'perfil', 'nome_cliente', 'cnpj', 'senha_cripto',
  'regime_tributario', 'aliquota_simples',
  'tomador', 'descricao', 'item_ctn', 'valor',
  'data_competencia', 'municipio_prestacao', 'retencao_issqn',
];

export const NotaRepository = {
  /** Insere varias notas em uma unica transacao. Recebe objetos ja validados/cifrados. */
  inserirMuitas(notas) {
    const db = obterBanco();
    const placeholders = COLUNAS_INSERCAO.map(() => '?').join(', ');
    const stmt = db.prepare(
      `INSERT INTO notas (${COLUNAS_INSERCAO.join(', ')}) VALUES (${placeholders})`
    );
    const inserir = db.prepare('BEGIN');
    inserir.run();
    try {
      for (const n of notas) {
        stmt.run(...COLUNAS_INSERCAO.map((col) => n[col] ?? null));
      }
      db.prepare('COMMIT').run();
    } catch (e) {
      db.prepare('ROLLBACK').run();
      throw e;
    }
  },

  buscarPorId(id) {
    return obterBanco().prepare('SELECT * FROM notas WHERE id = ?').get(id);
  },

  listarPorLote(loteId) {
    return obterBanco()
      .prepare('SELECT * FROM notas WHERE lote_id = ? ORDER BY linha')
      .all(loteId);
  },

  /**
   * Reivindica a proxima nota processavel (pendente e fora do tempo de backoff),
   * marcando-a como "processando" atomicamente. Retorna a nota ou undefined.
   */
  reivindicarProxima() {
    const db = obterBanco();
    db.prepare('BEGIN IMMEDIATE').run();
    try {
      const nota = db
        .prepare(
          `SELECT * FROM notas
             WHERE status = ?
               AND (proxima_tentativa_em IS NULL OR proxima_tentativa_em <= datetime('now','localtime'))
             ORDER BY id
             LIMIT 1`
        )
        .get(StatusNota.PENDENTE);

      if (!nota) {
        db.prepare('COMMIT').run();
        return undefined;
      }

      db.prepare(
        `UPDATE notas SET status = ?, tentativas = tentativas + 1,
           atualizado_em = datetime('now','localtime') WHERE id = ?`
      ).run(StatusNota.PROCESSANDO, nota.id);

      db.prepare('COMMIT').run();
      return { ...nota, status: StatusNota.PROCESSANDO, tentativas: nota.tentativas + 1 };
    } catch (e) {
      db.prepare('ROLLBACK').run();
      throw e;
    }
  },

  /** Marca sucesso (emitida ou simulada) com os dados do resultado. */
  marcarConcluida(id, status, resultado = {}) {
    obterBanco()
      .prepare(
        `UPDATE notas SET status = ?, erro_msg = NULL,
           numero_nfse = ?, chave_acesso = ?, pdf_path = ?, xml_path = ?, screenshot_path = ?,
           atualizado_em = datetime('now','localtime')
         WHERE id = ?`
      )
      .run(
        status,
        resultado.numeroNfse ?? null,
        resultado.chaveAcesso ?? null,
        resultado.pdfPath ?? null,
        resultado.xmlPath ?? null,
        resultado.screenshotPath ?? null,
        id
      );
  },

  /**
   * Marca erro. Se `reagendarEmSegundos` for informado, volta a nota para
   * "pendente" e agenda a proxima tentativa (backoff) somando os segundos ao
   * relogio do proprio banco — assim nao ha divergencia de fuso com a consulta
   * de reivindicacao. Sem reagendamento, marca como erro definitivo.
   */
  marcarErro(id, mensagem, { reagendarEmSegundos = null, screenshotPath = null } = {}) {
    const db = obterBanco();
    if (reagendarEmSegundos != null) {
      const modificador = `+${Math.max(0, Math.ceil(reagendarEmSegundos))} seconds`;
      db.prepare(
        `UPDATE notas SET status = ?, erro_msg = ?,
           proxima_tentativa_em = datetime('now','localtime', ?),
           screenshot_path = COALESCE(?, screenshot_path),
           atualizado_em = datetime('now','localtime') WHERE id = ?`
      ).run(StatusNota.PENDENTE, mensagem, modificador, screenshotPath, id);
    } else {
      db.prepare(
        `UPDATE notas SET status = ?, erro_msg = ?,
           screenshot_path = COALESCE(?, screenshot_path),
           atualizado_em = datetime('now','localtime') WHERE id = ?`
      ).run(StatusNota.ERRO, mensagem, screenshotPath, id);
    }
  },

  /**
   * Recoloca uma nota em "erro" de volta na fila (status pendente), zerando
   * tentativas e o agendamento de backoff, para que o worker a reprocesse.
   * Retorna a nota atualizada ou undefined se nao estava em erro.
   */
  reabrirParaRetentar(id) {
    const db = obterBanco();
    const info = db
      .prepare(
        `UPDATE notas SET status = ?, tentativas = 0, erro_msg = NULL,
           proxima_tentativa_em = NULL, atualizado_em = datetime('now','localtime')
         WHERE id = ? AND status = ?`
      )
      .run(StatusNota.PENDENTE, id, StatusNota.ERRO);
    return info.changes > 0 ? this.buscarPorId(id) : undefined;
  },

  /**
   * Recoloca todas as notas em "erro" de um lote de volta na fila.
   * Retorna a quantidade de notas reabertas.
   */
  reabrirErrosDoLote(loteId) {
    const info = obterBanco()
      .prepare(
        `UPDATE notas SET status = ?, tentativas = 0, erro_msg = NULL,
           proxima_tentativa_em = NULL, atualizado_em = datetime('now','localtime')
         WHERE lote_id = ? AND status = ?`
      )
      .run(StatusNota.PENDENTE, loteId, StatusNota.ERRO);
    return info.changes;
  },

  /**
   * Na inicializacao, devolve a "pendente" qualquer nota que ficou presa em
   * "processando" (ex.: o app foi fechado no meio). Garante retomada.
   */
  reabrirProcessando() {
    const info = obterBanco()
      .prepare(
        `UPDATE notas SET status = ?, atualizado_em = datetime('now','localtime')
         WHERE status = ?`
      )
      .run(StatusNota.PENDENTE, StatusNota.PROCESSANDO);
    return info.changes;
  },

  /** Conta notas pendentes (para o worker saber se ha trabalho). */
  contarPendentes() {
    const r = obterBanco()
      .prepare(
        `SELECT COUNT(*) AS n FROM notas
           WHERE status = ?
             AND (proxima_tentativa_em IS NULL OR proxima_tentativa_em <= datetime('now','localtime'))`
      )
      .get(StatusNota.PENDENTE);
    return r.n;
  },
};

export default NotaRepository;
