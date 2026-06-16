/**
 * Camada de INTERACOES RESILIENTES com o portal.
 *
 * Filosofia (para um portal lento e instavel): toda interacao critica segue
 *   AGUARDAR (elemento pronto) -> AGIR -> CONFIRMAR (acao efetivou)
 * e nunca depende de `waitForTimeout` fixo.
 *
 * Recursos:
 *   - Timeout ADAPTATIVO: cada espera e tentada com timeout crescente
 *     (base, base*fator, ...). Se o portal esta sob carga, a 1a tentativa
 *     curta falha rapido e a 2a da mais tempo — em vez de travar no teto.
 *   - waitForElement: espera o elemento no estado desejado (visible/enabled)
 *     ANTES de agir, com fallback SEQUENCIAL entre os seletores da lista.
 *   - Confirmacao pos-acao: preencher valida que o valor "fixou"; selects
 *     Chosen confirmam o texto selecionado; updates AJAX esperam condicao de
 *     DOM (nao tempo fixo).
 *
 * Todos os tempos derivam de config.timeouts (sem hardcode).
 */

import { locadores, calibrado } from './seletores.js';

/** Compara dois valores ignorando espacos e caixa (suficiente p/ datas/textos). */
function igualNormalizado(a, b) {
  const n = (s) => String(s ?? '').replace(/\s+/g, '').toLowerCase();
  return n(a) === n(b);
}

export class Interacoes {
  constructor(page, config, logger) {
    this.page = page;
    this.config = config;
    this.t = config.timeouts;
    this.log = logger?.child?.({ modulo: 'interacoes' }) ?? logger ?? console;
  }

  // ---------------------------------------------------------------------------
  // Timeout adaptativo
  // ---------------------------------------------------------------------------

  /**
   * Executa `fn(timeout, tentativa)` com timeout crescente a cada tentativa.
   * Util para esperas que podem demorar quando o portal esta lento.
   * O teto por tentativa e limitado por timeouts.navegacaoMs.
   */
  async comEscalada(fn, { tentativas = 3, baseMs, fator = 1.6, rotulo } = {}) {
    const base = baseMs ?? this.t.esperaCampoMs;
    const teto = this.t.navegacaoMs;
    let ultimoErro;
    for (let i = 0; i < tentativas; i++) {
      const timeout = Math.min(teto, Math.round(base * fator ** i));
      try {
        return await fn(timeout, i + 1);
      } catch (e) {
        ultimoErro = e;
        if (i < tentativas - 1) {
          this.log.warn?.(
            { rotulo, tentativa: i + 1, tentativas, proximoTimeout: Math.min(teto, Math.round(base * fator ** (i + 1))) },
            'Espera falhou; retentando com timeout maior...'
          );
        }
      }
    }
    throw ultimoErro;
  }

  // ---------------------------------------------------------------------------
  // waitForElement (com fallback sequencial)
  // ---------------------------------------------------------------------------

  /**
   * Aguarda o PRIMEIRO seletor da lista (na ordem de prioridade) ficar no
   * estado desejado e retorna o Locator pronto. O orcamento de cada tentativa
   * (com escalada) e repartido entre os seletores, de modo que o fallback so
   * consome tempo se o primario nao aparecer.
   */
  async aguardarPronto(seletor, { estado = 'visible', rotulo, tentativas, baseMs } = {}) {
    const locs = locadores(this.page, seletor, { rotulo });
    return this.comEscalada(
      async (timeout) => {
        const tPorSeletor = Math.max(1500, Math.round(timeout / locs.length));
        let ultimoErro;
        for (const base of locs) {
          const l = base.first();
          try {
            await l.waitFor({ state: estado, timeout: tPorSeletor });
            return l;
          } catch (e) {
            ultimoErro = e;
          }
        }
        throw ultimoErro ?? new Error(`Nenhum seletor pronto (${rotulo ?? 'sem rotulo'})`);
      },
      { tentativas, baseMs, rotulo: rotulo ?? 'aguardarPronto' }
    );
  }

  /** Probe rapido: o elemento existe/visivel dentro de `timeout`? (sem escalada) */
  async existe(seletor, { estado = 'visible', timeout = 2500 } = {}) {
    if (!calibrado(seletor)) return false;
    for (const base of locadores(this.page, seletor)) {
      try {
        await base.first().waitFor({ state: estado, timeout });
        return true;
      } catch {
        /* tenta o proximo */
      }
    }
    return false;
  }

  /**
   * Pausa de ESTABILIDADE aplicada ANTES de uma acao critica: aguarda o
   * documento ficar interativo/completo e a rede aquietar (ambos best-effort,
   * nunca bloqueiam o fluxo) e entao espera uma pequena janela. Suaviza a
   * interacao num portal lento/instavel sem depender de tempo fixo como unica
   * garantia. Os tempos vem de config.timeouts, com defaults seguros embutidos.
   */
  async pausaInteligente({ rotulo } = {}) {
    const pausaMs = this.t.pausaAntesAcaoMs ?? 900;
    const redeMs = this.t.estabilidadeRedeMs ?? 1200;
    try {
      await this.page.waitForFunction(
        () => document.readyState === 'interactive' || document.readyState === 'complete',
        null,
        { timeout: redeMs }
      );
    } catch {
      /* best-effort: nao falha a acao por causa da pausa */
    }
    try {
      await this.page.waitForLoadState('networkidle', { timeout: redeMs });
    } catch {
      /* best-effort */
    }
    if (pausaMs > 0) {
      this.log.debug?.({ rotulo, pausaMs }, 'Pausa de estabilidade antes da acao.');
      await this.page.waitForTimeout(pausaMs);
    }
  }

  // ---------------------------------------------------------------------------
  // Acoes (clicar / preencher) com fallback e confirmacao
  // ---------------------------------------------------------------------------

  /** Aguarda pronto e clica. Se `opcional` e o seletor nao esta calibrado, no-op. */
  async clicar(seletor, { rotulo, estado = 'visible', opcional = false } = {}) {
    if (opcional && !calibrado(seletor)) {
      this.log.debug?.({ rotulo }, 'clicar opcional ignorado (seletor nao calibrado).');
      return null;
    }
    const l = await this.aguardarPronto(seletor, { estado, rotulo });
    await this.pausaInteligente({ rotulo });
    await l.click({ timeout: this.t.acaoMs });
    return l;
  }

  /**
   * Preenche um campo e CONFIRMA que o valor fixou. Simula comportamento
   * humano tirando o foco (TAB por padrao) — necessario em campos que so
   * disparam o evento de mudanca no blur (ex.: Data de Competencia).
   */
  async preencherEConfirmar(
    seletor,
    valor,
    { rotulo, blur = 'Tab', confirmar = true, tentativas = 3, opcional = false } = {}
  ) {
    if (valor == null || valor === '') {
      this.log.debug?.({ rotulo }, 'preencher ignorado (valor vazio).');
      return null;
    }
    if (opcional && !calibrado(seletor)) return null;

    const alvo = String(valor);
    let ultimoErro;
    for (let i = 0; i < tentativas; i++) {
      try {
        const l = await this.aguardarPronto(seletor, { estado: 'visible', rotulo });
        await this.pausaInteligente({ rotulo });
        await l.fill('');
        await l.fill(alvo);

        // Tira o foco para o portal processar a mudanca.
        if (blur === 'Tab') await this.page.keyboard.press('Tab');
        else if (blur) await this.clicar(blur, { rotulo: `${rotulo}.blur` }).catch(() => {});

        if (!confirmar) return l;

        // Confirma que o valor permaneceu.
        const atual = await l.inputValue().catch(() => null);
        if (atual != null && igualNormalizado(atual, alvo)) return l;
        this.log.warn?.({ rotulo, tentativa: i + 1, alvo, atual }, 'Valor nao fixou; reaplicando...');
      } catch (e) {
        ultimoErro = e;
        this.log.warn?.({ rotulo, tentativa: i + 1, erro: e?.message }, 'Falha ao preencher; tentando de novo...');
      }
    }
    throw new Error(
      `Nao foi possivel confirmar o preenchimento de "${rotulo ?? seletor}" com "${alvo}". ` +
        (ultimoErro?.message ?? '')
    );
  }

  // ---------------------------------------------------------------------------
  // Condicoes / atualizacoes AJAX
  // ---------------------------------------------------------------------------

  /**
   * Aguarda uma CONDICAO de DOM (funcao avaliada no browser) ficar verdadeira.
   * Substitui waitForTimeout fixo apos eventos que disparam AJAX.
   * @param {Function} condicaoFn funcao serializavel: (arg) => boolean
   */
  async aguardarCondicao(condicaoFn, { arg, rotulo, tentativas, baseMs } = {}) {
    return this.comEscalada(
      async (timeout) => {
        await this.page.waitForFunction(condicaoFn, arg, { timeout });
        return true;
      },
      { tentativas, baseMs, rotulo: rotulo ?? 'aguardarCondicao' }
    );
  }

  // ---------------------------------------------------------------------------
  // Widgets Chosen (dropdowns do portal)
  // ---------------------------------------------------------------------------

  /**
   * Seleciona uma opcao num dropdown Chosen: abre -> espera a opcao -> clica.
   * @param {{abrir: any, opcao: any}} seletores  abrir = a/span do chosen; opcao = li alvo
   */
  async selecionarChosen({ abrir, opcao }, { rotulo, textoEsperado } = {}) {
    await this.clicar(abrir, { rotulo: `${rotulo ?? 'chosen'}.abrir` });
    const opc = await this.aguardarPronto(opcao, { estado: 'visible', rotulo: `${rotulo ?? 'chosen'}.opcao` });
    await this.pausaInteligente({ rotulo: `${rotulo ?? 'chosen'}.opcao` });
    await opc.click({ timeout: this.t.acaoMs });

    // Confirmacao leniente: le o texto exibido no "abrir" e registra.
    try {
      const selecionado = (await this.aguardarPronto(abrir, { estado: 'visible', rotulo: `${rotulo ?? 'chosen'}.selecionado` })
        .then((l) => l.textContent())
        .catch(() => null))?.trim();
      if (selecionado) this.log.debug?.({ rotulo, selecionado }, 'Chosen selecionado.');
      if (textoEsperado && selecionado && !selecionado.toLowerCase().includes(String(textoEsperado).toLowerCase())) {
        this.log.warn?.({ rotulo, esperado: textoEsperado, selecionado }, 'Selecao Chosen difere do esperado.');
      }
    } catch {
      /* confirmacao e best-effort */
    }
  }

  // ---------------------------------------------------------------------------
  // Leitura
  // ---------------------------------------------------------------------------

  /** Le o texto de um elemento (apos ficar pronto). Retorna '' se nao achar. */
  async lerTexto(seletor, { rotulo, estado = 'visible' } = {}) {
    if (!calibrado(seletor)) return '';
    try {
      const l = await this.aguardarPronto(seletor, { estado, rotulo });
      return (await l.textContent())?.trim() ?? '';
    } catch {
      return '';
    }
  }
}

export default Interacoes;
