/**
 * Page Object da "Emissao Completa" (DPS) — os 4 passos do Portal Nacional:
 *   1. Pessoas  — competencia, prestador (captura municipio), regime, tomador
 *   2. Servico  — municipio de prestacao, CTN, ISSQN(nao), descricao
 *   3. Valores  — valor, retencao ISSQN, tributacao federal (SN ou LP)
 *   4. Resumo   — tela de revisao -> auditoria -> Prosseguir (emite) -> captura numero/chave
 *
 * RESILIENCIA: toda interacao critica passa pela camada `Interacoes`
 * (AGUARDAR elemento pronto -> AGIR -> CONFIRMAR), com timeout ADAPTATIVO e
 * fallback SEQUENCIAL entre os seletores. Nada de `waitForTimeout` fixo.
 *
 * SEGURANCA: `confirmarEmissao()` (clica em "Prosseguir") so deve ser chamado
 * em PRODUCAO. Em simulacao, o orquestrador percorre ate o resumo e PARA.
 *
 * EMISSOR-ONLY: nao ha download de DANFSe/XML. Apos emitir, capturamos apenas o
 * numero e a chave de acesso por LEITURA da tela (sem captcha de download).
 */

import { calibrado, listaSeletores } from './seletores.js';
import { Interacoes } from './interacoes.js';

export class EmissaoCompleta {
  constructor(page, config, logger) {
    this.page = page;
    this.config = config;
    this.t = config.timeouts;
    this.sel = config.portal.selectors;
    this.log = logger?.child?.({ modulo: 'emissao-completa' }) ?? logger ?? console;
    this.ix = new Interacoes(page, config, this.log);
    // Dados capturados em runtime (usados adiante no fluxo / na auditoria).
    this.capturado = { municipioPrestador: null };
  }

  // ---------------------------------------------------------------------------
  // Helpers privados (utilitarios puros)
  // ---------------------------------------------------------------------------

  /** Extrai o id de um seletor (#id ou xpath com @id='...'); null se nao houver. */
  _idDe(seletor) {
    for (const s of listaSeletores(seletor)) {
      const css = s.match(/^#([\w-]+)$/);
      if (css) return css[1];
      const xp = s.match(/@id=['"]([\w-]+)['"]/);
      if (xp) return xp[1];
    }
    return null;
  }

  /** Converte ISO (aaaa-mm-dd) para dd/mm/aaaa, formato do portal. */
  _dataBr(iso) {
    if (!iso) return '';
    const [a, m, d] = String(iso).split('-');
    return a && m && d ? `${d}/${m}/${a}` : '';
  }

  /** Data de hoje no formato dd/mm/aaaa. */
  _dataHoje() {
    const hoje = new Date();
    const d = String(hoje.getDate()).padStart(2, '0');
    const m = String(hoje.getMonth() + 1).padStart(2, '0');
    return `${d}/${m}/${hoje.getFullYear()}`;
  }

  /** Numero -> string BR (virgula decimal). '' se nulo. */
  _numBr(v) {
    return v != null && v !== '' ? Number(v).toFixed(2).replace('.', ',') : '';
  }

  /** Fecha o modal de confirmacao jConfirm que o portal abre apos "Avancar". */
  async _fecharModalConfirmacao() {
    await this.page
      .evaluate(() => {
        const modal = document.querySelector('.jconfirm.jconfirm-open');
        if (modal) {
          const btn = modal.querySelector('button');
          if (btn) btn.click();
        }
      })
      .catch(() => {});
  }

  /** Captura screenshot da tela atual (diagnostico / registro final). */
  async screenshot(caminho) {
    await this.page.screenshot({ path: caminho, fullPage: true });
  }

  // ---------------------------------------------------------------------------
  // Navegacao — menu PRIMARIO, URL como FALLBACK (a pedido do usuario)
  // ---------------------------------------------------------------------------

  async abrir() {
    const maxTentativas = this.config.resiliencia?.maxTentativasNavegacao ?? 3;
    const delayMs = this.config.resiliencia?.delayReloadMs ?? 4000;
    this.log.info?.('Abrindo Emissao Completa (menu primario)...');

    let ultimoErro;
    for (let tentativa = 1; tentativa <= maxTentativas; tentativa++) {
      try {
        await this._tentarAbrirEmissao();
        this.log.info?.('Emissao Completa carregada.');
        return;
      } catch (erro) {
        ultimoErro = erro;
        if (tentativa === maxTentativas) break;
        this.log.warn?.(
          { tentativa, maxTentativas, erro: erro?.message },
          'Falha ao abrir emissao; recarregando e tentando novamente...'
        );
        await this.page.waitForTimeout(delayMs);
        await this.page
          .reload({ waitUntil: 'domcontentloaded', timeout: this.t.navegacaoMs })
          .catch(() => {});
      }
    }
    throw ultimoErro ?? new Error('Nao foi possivel abrir a Emissao Completa.');
  }

  /** Uma tentativa de abrir a emissao: menu primario, URL como fallback. */
  async _tentarAbrirEmissao() {
    try {
      await this.ix.clicar(this.sel.menu.botaoMenuNovaNfse, { rotulo: 'menu.novaNfse' });
      await this.ix.clicar(this.sel.menu.botaoEmissaoCompleta, { rotulo: 'menu.emissaoCompleta' });
      await this.page.waitForLoadState('domcontentloaded', { timeout: this.t.navegacaoMs });
    } catch (erro) {
      this.log.warn?.({ erro: erro?.message }, 'Menu falhou; usando fallback por URL.');
      const base = this.config.portal.url.replace(/\/$/, '');
      await this.page.goto(`${base}/DPS/Pessoas`, {
        waitUntil: 'domcontentloaded',
        timeout: this.t.navegacaoMs,
      });
    }
    // Confirma que chegamos ao Passo 1, recuperando de paginas 403/erro do portal.
    await this._aguardarPasso1OuRecuperar();
  }

  /** Detecta paginas de bloqueio/erro do portal (403, Forbidden, server error). */
  async _paginaBloqueada() {
    try {
      const info = await this.page.evaluate(() => ({
        url: window.location.href,
        titulo: document.title || '',
        texto: (document.body?.innerText || '').slice(0, 1200),
      }));
      const alvo = `${info.url}\n${info.titulo}\n${info.texto}`.toLowerCase();
      return (
        alvo.includes('403') ||
        alvo.includes('forbidden') ||
        alvo.includes('access is denied') ||
        alvo.includes('server error')
      );
    } catch {
      return false;
    }
  }

  /** Recarrega a tela de emissao (reload; fallback para goto /DPS/Pessoas). */
  async _recarregarEmissao({ motivo, tentativa }) {
    this.log.warn?.(
      { motivo, tentativa, url: this.page.url() },
      'Pagina de emissao instavel; atualizando.'
    );
    const base = this.config.portal.url.replace(/\/$/, '');
    await this.page
      .reload({ waitUntil: 'domcontentloaded', timeout: this.t.reloadCurtoMs ?? 12000 })
      .catch(async () => {
        await this.page.goto(`${base}/DPS/Pessoas`, {
          waitUntil: 'domcontentloaded',
          timeout: this.t.reloadCurtoMs ?? 12000,
        });
      });
  }

  /** Aguarda o Passo 1 ficar pronto, recuperando de 403/instabilidade do portal. */
  async _aguardarPasso1OuRecuperar() {
    const tentativas = this.config.resiliencia?.maxRefresh403 ?? 2;
    const baseMs = this.t.passoProntoMs ?? 10000;
    let ultimoErro;
    for (let tentativa = 0; tentativa <= tentativas; tentativa++) {
      if (await this._paginaBloqueada()) {
        if (tentativa === tentativas) break;
        await this._recarregarEmissao({ motivo: '403', tentativa: tentativa + 1 });
        continue;
      }
      try {
        return await this.ix.aguardarPronto(this.sel.passo1Pessoas.dataCompetencia, {
          estado: 'visible',
          rotulo: 'passo1.pronto',
          tentativas: 1,
          baseMs,
        });
      } catch (erro) {
        ultimoErro = erro;
        if (tentativa === tentativas) break;
        await this._recarregarEmissao({ motivo: 'passo1.nao_pronto', tentativa: tentativa + 1 });
      }
    }
    throw ultimoErro ?? new Error('Nao foi possivel abrir a emissao completa apos atualizar a pagina.');
  }

  // ---------------------------------------------------------------------------
  // Passo 1 — Pessoas
  // ---------------------------------------------------------------------------

  async passo1Pessoas(nota) {
    this.log.info?.('Passo 1: Pessoas');
    const p = this.sel.passo1Pessoas;

    // --- DATA DE COMPETENCIA (exige blur p/ disparar AJAX do prestador) ---
    const dataComp = nota.data_competencia ? this._dataBr(nota.data_competencia) : this._dataHoje();
    await this.ix.preencherEConfirmar(p.dataCompetencia, dataComp, {
      rotulo: 'passo1.dataCompetencia',
      blur: 'Tab',
      confirmar: true,
    });

    // Aguarda os dados do prestador carregarem (confirma sessao + AJAX concluido).
    const idPrest = this._idDe(p.prestadorInscricao);
    if (idPrest) {
      await this.ix
        .aguardarCondicao(
          (id) => {
            const e = document.getElementById(id);
            return !!(e && e.value && String(e.value).trim());
          },
          { arg: idPrest, rotulo: 'passo1.prestadorCarregado' }
        )
        .catch(() => this.log.warn?.('Dados do prestador podem nao ter carregado.'));
    }

    // --- CAPTURA o municipio do prestador (varia por CNPJ; usado no Passo 2) ---
    this.capturado.municipioPrestador = await this.ix.lerTexto(p.prestadorMunicipioChosen, {
      rotulo: 'passo1.municipioPrestador',
    });
    if (this.capturado.municipioPrestador) {
      this.log.info?.(
        { municipio: this.capturado.municipioPrestador },
        'Municipio do prestador capturado.'
      );
    }

    // --- REGIME DE APURACAO (SN agora; LP guardado por calibrado()) ---
    await this._passo1Regime(nota, p);

    // --- TOMADOR (Brasil + CNPJ + busca) ---
    if (nota.tomador) {
      await this._passo1Tomador(nota, p);
    }

    // --- AVANCAR -> fecha modal -> (Passo 2 sera aguardado no proprio passo2) ---
    await this.ix.clicar(p.botaoAvancar, { rotulo: 'passo1.avancar' });
    await this._fecharModalConfirmacao();
  }

  /** Regime de apuracao: SN (Chosen) ou LP (pendente — guardado por calibrado()). */
  async _passo1Regime(nota, p) {
    const ehSN = (nota.regime_tributario || 'SN').toUpperCase() === 'SN';
    if (ehSN) {
      // O painel do regime SN so aparece quando o prestador e optante.
      const temPainel = await this.ix.existe(p.painelRegimeSN, { estado: 'visible', timeout: 3000 });
      if (!temPainel) {
        this.log.debug?.('Painel Regime SN nao visivel; etapa ignorada.');
        return;
      }
      await this.ix.selecionarChosen(
        { abrir: p.regimeApuracaoSN_chosen_abrir, opcao: p.regimeApuracaoSN_chosen_opcao1 },
        { rotulo: 'passo1.regimeSN' }
      );
      return;
    }
    // Lucro Presumido — seletores ainda nao informados pelo usuario.
    if (calibrado(p.regimeApuracaoLP_chosen_abrir) && calibrado(p.regimeApuracaoLP_chosen_opcao)) {
      await this.ix.selecionarChosen(
        { abrir: p.regimeApuracaoLP_chosen_abrir, opcao: p.regimeApuracaoLP_chosen_opcao },
        { rotulo: 'passo1.regimeLP' }
      );
    } else {
      this.log.info?.('Regime LP no Passo 1: seletores pendentes — etapa ignorada.');
    }
  }

  /** Seleciona Brasil, preenche CNPJ do tomador, busca e aguarda validacao. */
  async _passo1Tomador(nota, p) {
    await this.ix.clicar(p.tomadorOpcaoBrasil, { rotulo: 'passo1.tomadorBrasil' });

    await this.ix.preencherEConfirmar(p.tomadorCpfCnpj, nota.tomador, {
      rotulo: 'passo1.tomadorCpfCnpj',
      blur: false,
      confirmar: true,
    });

    await this.ix
      .clicar(p.botaoBuscarTomador, { rotulo: 'passo1.buscarTomador' })
      .catch(async () => {
        this.log.warn?.('Botao buscar tomador indisponivel; usando TAB.');
        await this.page.keyboard.press('Tab');
      });

    // Aguarda o portal preencher o Nome/Razao Social (validacao implicita do CNPJ).
    const idNome = this._idDe(p.tomadorNome);
    if (idNome) {
      await this.ix
        .aguardarCondicao(
          (id) => {
            const e = document.getElementById(id);
            return !!(e && e.value && String(e.value).trim());
          },
          { arg: idNome, rotulo: 'passo1.tomadorValidado' }
        )
        .catch(() =>
          this.log.warn?.('Tomador_Nome nao preenchido — CNPJ pode ser invalido ou portal lento.')
        );
    }
  }

  // ---------------------------------------------------------------------------
  // Passo 2 — Servico
  // ---------------------------------------------------------------------------

  async passo2Servico(nota) {
    this.log.info?.('Passo 2: Servico');
    const p = this.sel.passo2Servico;

    // Gate: confirma que o Passo 2 renderizou.
    await this.ix.aguardarPronto(p.municipioPrestacao, { estado: 'visible', rotulo: 'passo2.pronto' });

    // Municipio de prestacao: planilha tem prioridade; senao, o do prestador.
    const municipio =
      nota.municipio_prestacao && String(nota.municipio_prestacao).trim()
        ? String(nota.municipio_prestacao).trim()
        : this.capturado.municipioPrestador;
    if (municipio) {
      await this._select2Buscar(p.municipioPrestacao, p.municipioPrestacaoNativo, municipio, 'municipioPrestacao');
    } else {
      this.log.warn?.('Sem municipio de prestacao (planilha vazia e prestador nao capturado).');
    }

    // CTN: digitar os digitos (ex.: "170601"); o portal exibe "17.06.01 - ...".
    if (nota.item_ctn) {
      await this._select2Buscar(
        p.codigoTributacaoNacional,
        p.codigoTributacaoNacionalNativo,
        nota.item_ctn,
        'codigoTributacaoNacional'
      );
    }

    // Imunidade/exportacao/nao-incidencia do ISSQN: sempre NAO.
    await this.ix.clicar(p.tributacaoIssqnNao, { rotulo: 'passo2.issqnNao' });

    // Descricao (texto livre — nao confirma por inputValue).
    await this.ix.preencherEConfirmar(p.descricaoServico, nota.descricao, {
      rotulo: 'passo2.descricao',
      blur: false,
      confirmar: false,
    });

    await this.ix.clicar(p.botaoAvancar, { rotulo: 'passo2.avancar' });
    await this.ix.aguardarPronto(this.sel.passo3Valores.valorServico, {
      estado: 'visible',
      rotulo: 'passo3.pronto',
    });
  }

  /**
   * Preenche um campo Select2 AJAX (municipio / CTN) de forma robusta:
   *   1. Fast-path: API nativa (se as opcoes ja estao carregadas).
   *   2. Widget: abre -> digita consulta PARCIAL -> aguarda AJAX -> casa
   *      (exata > prefixo > contem) contra o valor desejado.
   * Normalizacao: minusculas, sem acentos, sem pontos/espacos/barras/hifens.
   * OBS: matching sera refinado quando o HTML real do municipio for fornecido.
   */
  async _select2Buscar(abrirSel, nativoSel, valor, rotulo) {
    const valorStr = String(valor ?? '').trim();
    if (!valorStr || !calibrado(abrirSel)) return;

    // 1) Fast-path: API nativa.
    const nativeId = this._idDe(nativoSel);
    if (nativeId) {
      const ok = await this.page
        .evaluate(
          ({ id, valor }) => {
            const sel = document.getElementById(id);
            if (!sel || !sel.options || sel.options.length === 0) return false;
            const norm = (s) =>
              String(s)
                .toLowerCase()
                .normalize('NFD')
                .replace(/[̀-ͯ]/g, '')
                .replace(/[.\s/\\-]/g, '');
            const alvo = norm(valor);
            const opt =
              Array.from(sel.options).find((o) => norm(o.value) === alvo || norm(o.text) === alvo) ||
              Array.from(sel.options).find((o) => norm(o.text).startsWith(alvo)) ||
              Array.from(sel.options).find((o) => norm(o.text).includes(alvo));
            if (!opt) return false;
            sel.value = opt.value;
            sel.dispatchEvent(new Event('change', { bubbles: true }));
            if (typeof window.$ !== 'undefined' && window.$(sel).data('select2')) {
              window.$(sel).trigger('change.select2');
            }
            return true;
          },
          { id: nativeId, valor: valorStr }
        )
        .catch(() => false);
      if (ok) {
        this.log.debug?.({ rotulo }, 'Select2 resolvido via API nativa.');
        return;
      }
    }

    // 2) Interacao no widget.
    await this.ix.clicar(abrirSel, { rotulo: `${rotulo}.abrir` });
    const campo = await this.ix.aguardarPronto(this.sel.passo2Servico.buscaSelect2, {
      estado: 'visible',
      rotulo: `${rotulo}.busca`,
    });

    // Busca PARCIAL: o portal as vezes nao acha pelo nome completo ("Cidade/UF").
    const consulta = valorStr.split(/[/\-]/)[0].trim() || valorStr;
    await campo.fill(consulta);

    await this.ix.aguardarCondicao(
      () => {
        if (document.querySelector('.select2-results__option.loading-results')) return false;
        const opts = document.querySelectorAll(
          '.select2-results__option:not(.loading-results):not([aria-disabled="true"])'
        );
        return opts.length > 0;
      },
      { rotulo: `${rotulo}.resultados` }
    );

    const estrategia = await this.page.evaluate(
      ({ valor, consulta }) => {
        const norm = (s) =>
          String(s)
            .toLowerCase()
            .normalize('NFD')
            .replace(/[̀-ͯ]/g, '')
            .replace(/[.\s/\\-]/g, '');
        const alvo = norm(valor);
        const alvoConsulta = norm(consulta);
        const opcoes = Array.from(
          document.querySelectorAll(
            '.select2-results__option:not(.loading-results):not([aria-disabled="true"])'
          )
        );
        const escolher = (el, tag) => {
          if (!el) return null;
          el.scrollIntoView({ block: 'nearest' });
          ['mousedown', 'mouseup', 'click'].forEach((t) =>
            el.dispatchEvent(new MouseEvent(t, { bubbles: true }))
          );
          return tag;
        };
        return (
          escolher(
            opcoes.find((o) => norm(o.textContent) === alvo),
            'exata'
          ) ||
          escolher(
            opcoes.find((o) => norm(o.textContent).startsWith(alvo)),
            'prefixo'
          ) ||
          escolher(
            opcoes.find((o) => norm(o.textContent).includes(alvo)),
            'contem'
          ) ||
          escolher(
            opcoes.find((o) => norm(o.textContent).includes(alvoConsulta)),
            'consulta'
          ) ||
          null
        );
      },
      { valor: valorStr, consulta }
    );

    if (!estrategia) {
      throw new Error(`Select2 (${rotulo}): nenhuma opcao correspondeu a "${valorStr}".`);
    }
    this.log.debug?.({ rotulo, estrategia }, 'Select2 opcao selecionada.');
  }

  // ---------------------------------------------------------------------------
  // Passo 3 — Valores
  // ---------------------------------------------------------------------------

  async passo3Valores(nota) {
    this.log.info?.('Passo 3: Valores');
    const p = this.sel.passo3Valores;
    await this.ix.aguardarPronto(p.valorServico, { estado: 'visible', rotulo: 'passo3.pronto' });

    // Valor do servico (reformatacao monetaria do portal e cosmetica -> nao confirma).
    await this.ix.preencherEConfirmar(p.valorServico, this._numBr(nota.valor), {
      rotulo: 'passo3.valor',
      blur: 'Tab',
      confirmar: false,
    });

    await this._retencaoIssqn(nota, p);

    // Deducao/Reducao da BC do ISSQN — padrao Nao, mas RESILIENTE: alguns
    // municipios nao exibem o campo (nao permitem reducao). Nesse caso seguimos.
    await this._deducaoReducaoOpcional(p);

    const ehSN = (nota.regime_tributario || 'SN').toUpperCase() === 'SN';
    if (ehSN) await this._passo3SN(nota, p);
    else await this._passo3LP(nota, p);

    await this.ix.clicar(p.botaoAvancar, { rotulo: 'passo3.avancar' });
  }

  /**
   * Deducao/Reducao da BC do ISSQN. Padrao: Nao. Tratada como OPCIONAL e
   * resiliente: se o radio nao aparecer (municipio nao permite reducao), detecta
   * a mensagem conhecida do portal e segue para a Tributacao Federal sem falhar.
   * Se ja estiver marcado como Nao (padrao do portal para o CNPJ), ignora o clique
   * para nao adicionar latencia desnecessaria.
   */
  async _deducaoReducaoOpcional(p) {
    const rotulo = 'passo3.deducaoReducao';
    // Timeout curto por seletor: se o campo nao aparecer rapidamente, o municipio
    // provavelmente nao permite deducao e seguimos sem esperar o timeout longo.
    const temOpcaoNao = await this.ix.existe(p.deducaoReducaoNao, { estado: 'visible', timeout: 600 });

    if (!temOpcaoNao) {
      const texto = await this.page.locator('body').innerText({ timeout: 1500 }).catch(() => '');
      const normalizado = String(texto)
        .toLowerCase()
        .normalize('NFD')
        .replace(/[̀-ͯ]/g, '');
      const reducaoBloqueada =
        normalizado.includes('nao permite nenhum tipo de reducao') ||
        normalizado.includes('nao permite nenhum tipo de deducao') ||
        normalizado.includes('reducao da base de calculo do issqn');

      if (reducaoBloqueada) {
        this.log.info?.(
          { rotulo, motivo: 'municipio_nao_permite_reducao' },
          'Deducao/reducao nao exibida pelo portal; seguindo para Tributacao Federal.'
        );
      } else {
        this.log.warn?.(
          { rotulo },
          'Opcao de deducao/reducao nao apareceu e nenhuma mensagem conhecida foi localizada; seguindo.'
        );
      }
      return;
    }

    // Radio visivel: verifica se ja esta marcado como Nao antes de clicar.
    // Quando o portal ja preenche o padrao, evitamos o clicar() e sua pausaInteligente.
    const jaEhNao = await this.page
      .evaluate(() => {
        const el = document.querySelector('input[name="ISSQN.HaDeducaoReducao"][value="0"]');
        return el ? el.checked : false;
      })
      .catch(() => false);

    if (jaEhNao) {
      this.log.debug?.({ rotulo }, 'Deducao/reducao ja marcada como Nao pelo portal; etapa ignorada.');
      return;
    }

    try {
      await this.ix.clicar(p.deducaoReducaoNao, { rotulo: `${rotulo}.nao` });
      this.log.info?.({ rotulo, acao: 'marcou_nao' }, 'Deducao/reducao marcada como Nao.');
    } catch (erro) {
      this.log.warn?.(
        { rotulo, erro: erro?.message },
        'Nao foi possivel marcar deducao/reducao; seguindo (etapa opcional).'
      );
    }
  }

  /** Retencao do ISSQN pelo tomador (Sim/Nao vem da planilha). */
  async _retencaoIssqn(nota, p) {
    const retido = String(nota.retencao_issqn || '').trim().toLowerCase().startsWith('s');
    if (!retido) {
      await this.ix.clicar(p.retencaoIssqnNao, { rotulo: 'passo3.retencaoNao' });
      return;
    }
    await this.ix.clicar(p.retencaoIssqnSim, { rotulo: 'passo3.retencaoSim' });
    await this.ix
      .clicar(p.retencaoTomador, { rotulo: 'passo3.retencaoTomador' })
      .catch((e) => this.log.warn?.({ erro: e?.message }, 'Retentor (Tomador) nao selecionado.'));

    const aliq = this.config.tributacao?.issqnRetido?.aliquota;
    if (aliq != null && calibrado(p.issqnAliquotaInformada)) {
      await this.ix.preencherEConfirmar(p.issqnAliquotaInformada, this._numBr(aliq), {
        rotulo: 'passo3.issqnAliquota',
        blur: 'Tab',
        confirmar: false,
      });
    }
  }

  /** Tributacao federal — Simples Nacional. */
  async _passo3SN(nota, p) {
    await this.ix.selecionarChosen(
      { abrir: p.situacaoTributariaPisCofins_abrir, opcao: p.situacaoTributariaPisCofins_opcaoSN },
      { rotulo: 'passo3.pisCofinsSituacaoSN' }
    );
    await this.ix.selecionarChosen(
      { abrir: p.tipoRetencaoPisCofins_abrir, opcao: p.tipoRetencaoPisCofins_opcaoNaoRetidos },
      { rotulo: 'passo3.pisCofinsTipoRetencao' }
    );
    await this.ix.clicar(p.radioInformarAliquotaSN, { rotulo: 'passo3.informarAliquotaSN' });

    const aliq =
      nota.aliquota_simples != null ? nota.aliquota_simples : this.config.tributacao?.aliquotaSimplesPadrao;
    await this.ix.preencherEConfirmar(p.aliquotaSimples, this._numBr(aliq), {
      rotulo: 'passo3.aliquotaSimples',
      blur: 'Tab',
      confirmar: false,
    });
  }

  /** Tributacao federal — Lucro Presumido (percentuais do Valor Aproximado). */
  async _passo3LP(nota, p) {
    await this.ix.selecionarChosen(
      { abrir: p.situacaoTributariaPisCofins_abrir, opcao: p.situacaoTributariaPisCofins_opcaoLP },
      { rotulo: 'passo3.pisCofinsSituacaoLP' }
    );
    await this.ix.selecionarChosen(
      { abrir: p.tipoRetencaoPisCofins_abrir, opcao: p.tipoRetencaoPisCofins_opcaoNaoRetidos },
      { rotulo: 'passo3.pisCofinsTipoRetencao' }
    );
    await this.ix.clicar(p.radioConfigurarPercentuais, { rotulo: 'passo3.configurarPercentuais' });

    const lp = this.config.tributacao?.lucroPresumido ?? {};
    if (lp.percentualFederal != null) {
      await this.ix.preencherEConfirmar(p.percentualFederal, this._numBr(lp.percentualFederal), {
        rotulo: 'passo3.percFederal',
        blur: 'Tab',
        confirmar: false,
      });
    }
    if (lp.percentualEstadual != null) {
      await this.ix.preencherEConfirmar(p.percentualEstadual, this._numBr(lp.percentualEstadual), {
        rotulo: 'passo3.percEstadual',
        blur: 'Tab',
        confirmar: false,
      });
    }
    if (lp.percentualMunicipal != null) {
      await this.ix.preencherEConfirmar(p.percentualMunicipal, this._numBr(lp.percentualMunicipal), {
        rotulo: 'passo3.percMunicipal',
        blur: 'Tab',
        confirmar: false,
      });
    }
  }

  // ---------------------------------------------------------------------------
  // Passo 4 — Resumo / Emissao / Downloads
  // ---------------------------------------------------------------------------

  /** Aguarda a tela de resumo (presenca do btnProsseguir). NAO emite. */
  async aguardarResumo() {
    this.log.info?.('Aguardando tela de Resumo (Passo 4)...');
    await this.ix.aguardarPronto(this.sel.passo4Resumo.telaResumo, {
      estado: 'visible',
      rotulo: 'resumo.tela',
    });
  }

  /**
   * PRODUCAO somente: clica em "Prosseguir" e VALIDA a mensagem de sucesso.
   * A ausencia da mensagem e tratada como FALHA (lanca erro).
   */
  async confirmarEmissao() {
    const r = this.sel.passo4Resumo;
    this.log.info?.('Emitindo (producao): clicando em Prosseguir...');
    await this.ix.clicar(r.botaoProsseguir, { rotulo: 'resumo.prosseguir' });

    try {
      await this.ix.aguardarPronto(r.mensagemSucesso, { estado: 'visible', rotulo: 'resumo.sucesso' });
    } catch {
      throw new Error('Emissao nao confirmada: mensagem de sucesso nao apareceu apos Prosseguir.');
    }
    this.log.info?.('Emissao confirmada: mensagem de sucesso detectada.');
  }

  /**
   * PRODUCAO: le o numero da NFS-e e a chave de acesso (50 digitos) por LEITURA
   * da tela de sucesso. EMISSOR-ONLY: NAO baixa DANFSe/XML (sem captcha). Nunca
   * lanca — a nota ja esta emitida; se a leitura falhar, retorna o que conseguiu.
   */
  async coletarResultado() {
    this.log.info?.('Coletando numero e chave da NFS-e emitida...');
    const r = this.sel.passo4Resumo;
    const out = {
      numeroNfse: await this._lerCampo(r.numeroNfse),
      chaveAcesso: await this._extrairChaveDaPagina(),
    };
    this.log.info?.(
      { numeroNfse: out.numeroNfse, temChave: !!out.chaveAcesso },
      'Resultado capturado (emissor-only, sem download).'
    );
    return out;
  }

  /** Le textContent (ou value) de um campo, sem travar se ele nao existir. */
  async _lerCampo(seletor) {
    if (!calibrado(seletor)) return null;
    if (!(await this.ix.existe(seletor, { estado: 'attached', timeout: 4000 }))) return null;
    try {
      const l = await this.ix.aguardarPronto(seletor, { estado: 'attached', rotulo: 'resumo.lerCampo' });
      const txt = (await l.textContent().catch(() => '')) || '';
      if (txt.trim()) return txt.trim();
      const val = await l.inputValue().catch(() => '');
      return val && val.trim() ? val.trim() : null;
    } catch {
      return null;
    }
  }

  /**
   * Extrai a chave de acesso (50 digitos) de fontes resilientes, em ordem:
   * URL -> href dos links de visualizacao -> texto do resumo -> campo dedicado.
   * Retorna a primeira que casar, ou null.
   */
  async _extrairChaveDaPagina() {
    const RE_CHAVE = /\d{50}/;
    const r = this.sel.passo4Resumo;

    const daUrl = this._chaveAcessoDaUrl();
    if (daUrl) return daUrl;

    for (const sel of listaSeletores(r.linksComChave)) {
      try {
        const href = await this.page.locator(sel).first().getAttribute('href', { timeout: 3000 });
        const m = href?.match(RE_CHAVE);
        if (m) return m[0];
      } catch {
        /* tenta a proxima fonte */
      }
    }

    for (const sel of listaSeletores(r.chaveAcessoTexto)) {
      try {
        const textos = await this.page.locator(sel).allTextContents();
        for (const t of textos) {
          const m = t.match(RE_CHAVE);
          if (m) return m[0];
        }
      } catch {
        /* tenta a proxima fonte */
      }
    }

    const doDom = await this._lerCampo(r.chaveAcesso);
    const m = doDom?.match(RE_CHAVE);
    return m ? m[0] : null;
  }

  /** Chave de acesso embutida na URL apos emitir (segmento de 50 digitos). */
  _chaveAcessoDaUrl() {
    const match = this.page.url().match(/\/(\d{50})(?:[/?#]|$)/);
    return match?.[1] ?? null;
  }
}

export default EmissaoCompleta;
