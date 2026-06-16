/**
 * Emissor REAL (Strategy) — dirige o navegador no Portal Nacional via Playwright.
 *
 * GUARDA DE SEGURANCA: em modo "simulacao" (padrao), percorre os 4 passos e
 * PARA na tela de revisao, ANTES de clicar em "Emitir NFS-e". Nenhuma nota real
 * e gerada. So em modo "producao" o botao final e acionado.
 *
 * Implementa o mesmo contrato do EmissorSimulado:
 *   async emitir(nota) -> { status, numeroNfse?, chaveAcesso?, screenshotPath?, auditoriaPath? }
 *   EMISSOR-ONLY: emite e captura numero/chave; NAO baixa DANFSe/XML.
 */

import { join } from 'node:path';
import { mkdirSync } from 'node:fs';
import { StatusNota } from '../constantes.js';
import { EmissaoCompleta } from './portal/EmissaoCompleta.js';
import { AuditoriaEmissao } from './portal/AuditoriaEmissao.js';

export class EmissorPortal {
  constructor({ browserManager, config, logger }) {
    this.browser = browserManager;
    this.config = config;
    this.ehSimulacao = config.operacao.ehSimulacao;
    this.log = logger.child({ modulo: 'emissor-portal' });
  }

  get nome() {
    return this.ehSimulacao ? 'portal-simulacao' : 'portal-producao';
  }

  async emitir(nota) {
    if (!nota.cnpj || !nota.senha) {
      throw new Error('Nota sem CNPJ/senha para login no portal.');
    }

    return this.browser.comSessao(nota.cnpj, nota.senha, async (page) => {
      const fluxo = new EmissaoCompleta(page, this.config, this.log);
      const auditoria = new AuditoriaEmissao(this.config, this.log);
      const prefixo = this._prefixoArquivo(nota);
      mkdirSync(this.config.caminhos.pastaNotas, { recursive: true });
      mkdirSync(this.config.caminhos.pastaErros, { recursive: true });

      // Passos rotulados: em caso de falha, sabemos exatamente em qual etapa
      // parou e capturamos um screenshot de diagnostico naquele ponto.
      const passos = [
        ['abertura', () => fluxo.abrir()],
        ['passo1-pessoas', () => fluxo.passo1Pessoas(nota)],
        ['passo2-servico', () => fluxo.passo2Servico(nota)],
        ['passo3-valores', () => fluxo.passo3Valores(nota)],
        ['resumo', () => fluxo.aguardarResumo()],
      ];

      for (const [rotulo, acao] of passos) {
        try {
          await acao();
        } catch (erro) {
          const caminhoErro = join(this.config.caminhos.pastaErros, `${prefixo}_erro_${rotulo}.png`);
          await fluxo.screenshot(caminhoErro).catch(() => {});
          this.log.error(
            { notaId: nota.id, passo: rotulo, screenshot: caminhoErro },
            'Falha no passo "%s": %s',
            rotulo,
            erro?.message
          );
          const e = new Error(`Falha no passo "${rotulo}": ${erro?.message ?? 'erro desconhecido'}`);
          e.passo = rotulo;
          e.screenshotPath = caminhoErro;
          throw e;
        }
      }

      // AUDITORIA da tela de resumo (sempre — vale para simulacao e producao).
      let auditoriaPath = null;
      try {
        const { jsonPath } = await auditoria.registrar({
          page,
          nota,
          prefixo,
          extras: { municipioPrestador: fluxo.capturado.municipioPrestador },
        });
        auditoriaPath = jsonPath;
      } catch (erro) {
        this.log.warn({ notaId: nota.id, erro: erro?.message }, 'Falha ao registrar auditoria do resumo.');
      }

      const screenshotPath = join(this.config.caminhos.pastaNotas, `${prefixo}.png`);
      await fluxo.screenshot(screenshotPath).catch(() => {});

      if (this.ehSimulacao) {
        // PARADA DE SEGURANCA: nao clica em "Prosseguir"; nenhuma NF e gerada.
        this.log.info({ notaId: nota.id }, 'Simulacao: parou antes de Prosseguir.');
        return { status: StatusNota.SIMULADA, screenshotPath, auditoriaPath };
      }

      // PRODUCAO: confirma (valida mensagem de sucesso).
      await fluxo.confirmarEmissao();

      // A partir daqui a nota ESTA EMITIDA no portal. A captura de numero/chave
      // NAO deve propagar erro ao worker — isso causaria re-emissao da nota.
      let resultado = {};
      try {
        resultado = await fluxo.coletarResultado();
      } catch (erroColeta) {
        this.log.warn(
          { notaId: nota.id, erro: erroColeta?.message },
          'Nota emitida com sucesso; falha ao capturar numero/chave (segue como EMITIDA).'
        );
      }

      // EMISSOR-ONLY: sem downloads, toda emissao confirmada e EMITIDA.
      return { status: StatusNota.EMITIDA, screenshotPath, auditoriaPath, ...resultado };
    });
  }

  /** Nome-base de arquivo: cliente + linha (evita colisao no lote). */
  _prefixoArquivo(nota) {
    const slug =
      String(nota.nome_cliente ?? 'cliente')
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '') // remove acentos
        .replace(/[^a-zA-Z0-9]+/g, '-')
        .replace(/^-+|-+$/g, '')
        .slice(0, 40) || 'cliente';
    return `${slug}_lote${nota.lote_id}_l${nota.linha}`;
  }
}

export default EmissorPortal;
