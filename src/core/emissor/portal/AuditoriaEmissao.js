/**
 * AUDITORIA da emissao.
 *
 * Na tela de RESUMO (antes do clique final em "Prosseguir"), extrai os dados
 * estruturados exibidos pelo portal e grava um registro para rastreabilidade:
 *   - 1 arquivo JSON por nota (canonico, detalhado) em config.caminhos.pastaAuditoria
 *   - 1 linha em auditoria.csv (consolidado, para abrir em planilha)
 *
 * Fica em pasta SEPARADA dos PDFs/XML. Nao tira screenshot — guarda dados.
 *
 * Observacao: a extracao do DOM e heuristica (cobre dl/dt-dd, .form-group e
 * tabelas). Sera refinada quando o HTML real da tela de resumo for fornecido.
 */

import { mkdirSync, writeFileSync, appendFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';

/** Escapa um campo para CSV (aspas, virgula, quebra de linha). */
function csvCampo(v) {
  const s = v == null ? '' : String(v);
  return /[",\n;]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

/**
 * Varre o DOM da tela de resumo coletando pares rotulo->valor em estruturas
 * comuns de telas ASP.NET MVC. Roda no contexto do browser.
 */
function extrairResumoDOM() {
  const dados = {};
  const limpa = (s) => String(s || '').replace(/\s+/g, ' ').trim();
  const guarda = (k, v) => {
    const chave = limpa(k).replace(/[:*]+$/, '').trim();
    const valor = limpa(v);
    if (chave && valor && !(chave in dados)) dados[chave] = valor;
  };

  // 1) Listas de definicao <dl><dt>rotulo</dt><dd>valor</dd>
  document.querySelectorAll('dl').forEach((dl) => {
    const dts = dl.querySelectorAll('dt');
    const dds = dl.querySelectorAll('dd');
    dts.forEach((dt, i) => guarda(dt.textContent, dds[i]?.textContent));
  });

  // 2) Bootstrap .form-group: <label>rotulo</label> + valor estatico
  document.querySelectorAll('.form-group, .form-line, .row').forEach((g) => {
    const lab = g.querySelector('label, .control-label, strong');
    const val = g.querySelector('.form-control-static, .form-control, input, .valor, span:not(:has(*))');
    if (lab && val) {
      const v = val.tagName === 'INPUT' ? val.value : val.textContent;
      guarda(lab.textContent, v);
    }
  });

  // 3) Tabelas <th>rotulo</th><td>valor</td>
  document.querySelectorAll('table tr').forEach((tr) => {
    const th = tr.querySelector('th');
    const td = tr.querySelector('td');
    if (th && td) guarda(th.textContent, td.textContent);
  });

  return dados;
}

export class AuditoriaEmissao {
  constructor(config, logger) {
    this.config = config;
    this.pasta = config.caminhos.pastaAuditoria;
    this.log = logger?.child?.({ modulo: 'auditoria' }) ?? logger ?? console;
  }

  /**
   * Captura e persiste o registro de auditoria da tela de resumo.
   * @param {object} p
   * @param {import('playwright').Page} p.page
   * @param {object} p.nota
   * @param {string} p.prefixo  nome-base do arquivo (mesmo dos PDFs)
   * @param {object} [p.extras] dados capturados no fluxo (ex.: municipioPrestador)
   * @returns {Promise<{jsonPath: string, registro: object}>}
   */
  async registrar({ page, nota, prefixo, extras = {} }) {
    const resumoPortal = await page.evaluate(extrairResumoDOM).catch((e) => {
      this.log.warn?.({ erro: e?.message }, 'Falha ao extrair resumo do DOM; seguindo com dados internos.');
      return {};
    });

    const registro = {
      capturadoEm: new Date().toISOString(),
      momento: 'resumo',
      modo: this.config.operacao.modo,
      lote: { id: nota.lote_id, linha: nota.linha },
      nota: {
        id: nota.id,
        cliente: nota.nome_cliente,
        cnpjPrestador: nota.cnpj,
        regimeTributario: nota.regime_tributario,
        tomador: nota.tomador,
        municipioPrestacao: nota.municipio_prestacao || extras.municipioPrestador || null,
        municipioPrestador: extras.municipioPrestador ?? null,
        itemCtn: nota.item_ctn,
        descricao: nota.descricao,
        valor: nota.valor,
        retencaoIssqn: nota.retencao_issqn,
        aliquotaSimples: nota.aliquota_simples,
        dataCompetencia: nota.data_competencia,
      },
      resumoPortal,
    };

    mkdirSync(this.pasta, { recursive: true });
    const jsonPath = join(this.pasta, `${prefixo}.json`);
    writeFileSync(jsonPath, JSON.stringify(registro, null, 2), 'utf-8');

    this._anexarCsv(registro);

    this.log.info?.({ notaId: nota.id, jsonPath }, 'Auditoria do resumo registrada.');
    return { jsonPath, registro };
  }

  /** Anexa uma linha ao CSV consolidado (cria cabecalho na primeira vez). */
  _anexarCsv(registro) {
    const csvPath = join(this.pasta, 'auditoria.csv');
    const colunas = [
      ['capturadoEm', registro.capturadoEm],
      ['loteId', registro.lote.id],
      ['notaId', registro.nota.id],
      ['cliente', registro.nota.cliente],
      ['cnpjPrestador', registro.nota.cnpjPrestador],
      ['regime', registro.nota.regimeTributario],
      ['tomador', registro.nota.tomador],
      ['municipioPrestacao', registro.nota.municipioPrestacao],
      ['itemCtn', registro.nota.itemCtn],
      ['valor', registro.nota.valor],
      ['retencaoIssqn', registro.nota.retencaoIssqn],
    ];
    try {
      if (!existsSync(csvPath)) {
        appendFileSync(csvPath, colunas.map(([k]) => csvCampo(k)).join(';') + '\n', 'utf-8');
      }
      appendFileSync(csvPath, colunas.map(([, v]) => csvCampo(v)).join(';') + '\n', 'utf-8');
    } catch (e) {
      this.log.warn?.({ erro: e?.message }, 'Falha ao anexar linha no auditoria.csv.');
    }
  }
}

export default AuditoriaEmissao;
