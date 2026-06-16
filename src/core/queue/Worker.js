/**
 * Worker da fila de emissao (padrao Producer-Consumer).
 *
 * Responsabilidades:
 *   - Reivindicar notas pendentes do banco de forma atomica (ate `concorrencia`
 *     em paralelo).
 *   - Delegar a emissao ao `emissor` (Strategy) injetado.
 *   - Em sucesso: gravar resultado e recalcular contadores do lote.
 *   - Em falha: reagendar com backoff enquanto houver tentativas; senao,
 *     marcar erro definitivo.
 *   - Quando nao ha trabalho imediato, dormir um curto intervalo e voltar a
 *     verificar (novas importacoes ou notas saindo do backoff).
 *
 * A reivindicacao usa a conexao SQLite sincrona (atomica); apenas a emissao em
 * si e assincrona, o que permite paralelizar com seguranca.
 */

import { StatusNota, StatusLote } from '../constantes.js';
import { calcularBackoffMs } from './backoff.js';
import { NotaRepository } from '../../db/repositories/NotaRepository.js';
import { LoteRepository } from '../../db/repositories/LoteRepository.js';
import { descriptografar } from '../../security/crypto.js';
import { barramento } from '../eventos.js';

const dormir = (ms) => new Promise((r) => setTimeout(r, ms));

export class Worker {
  /**
   * @param {object} opts
   * @param {object} opts.emissor estrategia com `async emitir(nota)`
   * @param {object} opts.config configuracao da aplicacao
   * @param {import('pino').Logger} opts.logger
   */
  constructor({ emissor, config, logger }) {
    this.emissor = emissor;
    this.fila = config.fila;
    this.concorrencia = Math.max(1, config.operacao.concorrencia);
    this.intervaloOciosoMs = config.fila.intervaloOciosoMs ?? 1500;
    this.log = logger.child({ modulo: 'worker' });

    this.ativo = false;
    this.emAndamento = new Set();
    this._loopPromise = null;

    // Rastreamento de tempo e relatorio por lote.
    this._lotesIniciados = new Map();  // loteId -> timestamp de inicio (ms)
    this._lotesRelatados = new Set();  // loteIds ja reportados (evita duplicacao)
  }

  /** Inicia o laco de processamento (nao bloqueante). */
  iniciar() {
    if (this.ativo) return;
    this.ativo = true;
    this.log.info(
      'Worker iniciado (concorrencia=%d, emissor=%s).',
      this.concorrencia,
      this.emissor.nome ?? 'desconhecido'
    );
    this._loopPromise = this._loop();
  }

  /** Sinaliza parada e aguarda as emissoes em andamento concluirem. */
  async parar() {
    if (!this.ativo) return;
    this.ativo = false;
    await Promise.allSettled(this.emAndamento);
    await this._loopPromise;
    this.log.info('Worker encerrado.');
  }

  async _loop() {
    while (this.ativo) {
      // Preenche os slots livres reivindicando notas prontas.
      let reivindicou = false;
      while (this.ativo && this.emAndamento.size < this.concorrencia) {
        const nota = NotaRepository.reivindicarProxima();
        if (!nota) break;
        reivindicou = true;
        const p = this._processar(nota).finally(() => this.emAndamento.delete(p));
        this.emAndamento.add(p);
      }

      if (this.emAndamento.size > 0) {
        // Espera ao menos uma emissao terminar para liberar slot.
        await Promise.race(this.emAndamento);
      } else if (!reivindicou) {
        // Nada pronto agora (fila vazia ou tudo em backoff): ocioso.
        await dormir(this.intervaloOciosoMs);
      }
    }
  }

  async _processar(nota) {
    // Registra o inicio do lote na primeira nota processada.
    if (!this._lotesIniciados.has(nota.lote_id)) {
      this._lotesIniciados.set(nota.lote_id, Date.now());
    }

    try {
      const senha = nota.senha_cripto ? descriptografar(nota.senha_cripto) : '';
      const dados = { ...nota, senha };

      const resultado = await this.emissor.emitir(dados);
      const status = resultado.status ?? StatusNota.EMITIDA;
      NotaRepository.marcarConcluida(nota.id, status, resultado);
      this.log.info({ notaId: nota.id, loteId: nota.lote_id }, 'Nota concluida (%s).', status);
      barramento.emit('nota', { id: nota.id, loteId: nota.lote_id, status });
    } catch (erro) {
      this._tratarFalha(nota, erro);
    } finally {
      const lote = LoteRepository.recalcularContadores(nota.lote_id);
      if (lote) {
        barramento.emit('lote', {
          id: lote.id,
          status: lote.status,
          total: lote.total,
          emitidas: lote.emitidas,
          erros: lote.erros,
        });
        const finalizado =
          lote.status === StatusLote.CONCLUIDO || lote.status === StatusLote.CONCLUIDO_COM_ERROS;
        if (finalizado && !this._lotesRelatados.has(lote.id)) {
          this._lotesRelatados.add(lote.id);
          this._imprimirRelatorio(lote);
        }
      }
    }
  }

  /** Imprime no console um relatorio legivel ao concluir o lote. */
  _imprimirRelatorio(lote) {
    const inicioMs = this._lotesIniciados.get(lote.id) ?? Date.now();
    const duracaoMs = Date.now() - inicioMs;
    const duracaoStr = duracaoMs < 60_000
      ? `${Math.ceil(duracaoMs / 1000)}s`
      : `${Math.floor(duracaoMs / 60_000)}m ${Math.ceil((duracaoMs % 60_000) / 1000)}s`;

    const notas = NotaRepository.listarPorLote(lote.id);
    const comErro = notas.filter((n) => n.status === StatusNota.ERRO);
    const emitidas = notas.filter(
      (n) => n.status === StatusNota.EMITIDA || n.status === StatusNota.EMITIDA_AVISO
    );

    const linha = '━'.repeat(56);
    const linhas = [
      '',
      linha,
      ` RELATORIO DE EMISSAO — Lote #${lote.id} "${lote.nome ?? ''}"`,
      linha,
      ` Duracao ......: ${duracaoStr}`,
      ` Total ........: ${lote.total} nota(s)`,
      ` Emitidas .....: ${emitidas.length}`,
      ` Erros ........: ${comErro.length}`,
    ];

    if (comErro.length > 0) {
      linhas.push(linha);
      linhas.push(' ERROS:');
      for (const n of comErro) {
        linhas.push(`  Linha ${n.linha} — ${n.nome_cliente ?? n.cnpj ?? '?'}`);
        if (n.erro_msg) {
          linhas.push(`  Motivo: ${String(n.erro_msg).slice(0, 200)}`);
        }
        linhas.push('');
      }
    }

    linhas.push(linha);
    linhas.push('');

    process.stdout.write(linhas.join('\n') + '\n');
  }

  _tratarFalha(nota, erro) {
    const mensagem = erro?.message ? String(erro.message).slice(0, 500) : 'Falha desconhecida';
    const screenshotPath = erro?.screenshotPath ?? null;
    const podeReagendar = nota.tentativas < this.fila.maxTentativas;

    if (podeReagendar) {
      const atrasoMs = calcularBackoffMs(nota.tentativas, this.fila);
      NotaRepository.marcarErro(nota.id, mensagem, { reagendarEmSegundos: atrasoMs / 1000, screenshotPath });
      this.log.warn(
        { notaId: nota.id, tentativas: nota.tentativas },
        'Falha; reagendada em %ds: %s',
        Math.ceil(atrasoMs / 1000),
        mensagem
      );
      barramento.emit('nota', { id: nota.id, loteId: nota.lote_id, status: StatusNota.PENDENTE, erro: mensagem });
    } else {
      NotaRepository.marcarErro(nota.id, mensagem, { screenshotPath });
      this.log.error(
        { notaId: nota.id, tentativas: nota.tentativas },
        'Falha definitiva (sem mais tentativas): %s',
        mensagem
      );
      barramento.emit('nota', { id: nota.id, loteId: nota.lote_id, status: StatusNota.ERRO, erro: mensagem });
    }
  }
}

export default Worker;
