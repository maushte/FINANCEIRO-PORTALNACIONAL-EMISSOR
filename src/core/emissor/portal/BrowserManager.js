/**
 * Gerencia o navegador (Playwright) e as sessoes logadas por CNPJ.
 *
 * - Um unico browser Chromium e compartilhado.
 * - Cada CNPJ tem seu proprio contexto/aba logada, reaproveitado entre notas
 *   do mesmo cliente (evita relogar a cada nota).
 * - Cada sessao tem uma "fila" interna (corrente de promessas) para serializar
 *   o uso da mesma aba: notas do MESMO cliente nao se atropelam, enquanto
 *   clientes diferentes rodam em paralelo (respeitando a concorrencia do worker).
 */

import { chromium } from 'playwright';
import { LoginPage } from './LoginPage.js';
import { loc } from './seletores.js';

export class BrowserManager {
  constructor({ config, logger }) {
    this.config = config;
    this.log = logger.child({ modulo: 'browser' });
    this.browser = null;
    this.sessoes = new Map(); // cnpj -> { context, page, fila: Promise }
  }

  async _garantirBrowser() {
    if (this.browser) return this.browser;
    this.browser = await chromium.launch({
      headless: !this.config.operacao.mostrarBrowser,
    });
    this.log.info('Navegador iniciado (headless=%s).', !this.config.operacao.mostrarBrowser);
    return this.browser;
  }

  async _criarSessao(cnpj, senha) {
    const browser = await this._garantirBrowser();
    const context = await browser.newContext({ acceptDownloads: true });
    context.setDefaultTimeout(this.config.timeouts.acaoMs);
    context.setDefaultNavigationTimeout(this.config.timeouts.navegacaoMs);
    const page = await context.newPage();

    const login = new LoginPage(page, this.config, this.log);
    await login.entrar(cnpj, senha);
    this.log.info({ cnpj }, 'Sessao logada criada.');

    return { context, page, fila: Promise.resolve() };
  }

  /**
   * Garante que a aba ainda esta logada ANTES de cada tarefa. A sessao e
   * reaproveitada entre notas (1 login por CNPJ), mas o portal pode derrubar a
   * sessao por inatividade no meio de um lote longo. Se o indicador de sessao
   * (link "Sair", presente na navbar autenticada) nao estiver na pagina, refaz
   * o login na MESMA aba — sem abrir novo navegador. Para a 1a nota do CNPJ o
   * indicador ja esta presente (acabou de logar) -> no-op, sem login duplicado.
   */
  async _garantirLogado(page, cnpj, senha) {
    const sel = this.config.portal.selectors.login.indicadorLogado;
    try {
      await loc(page, sel, { rotulo: 'login.indicadorLogado' })
        .first()
        .waitFor({ state: 'attached', timeout: 3000 });
      return; // sessao ainda viva
    } catch {
      /* indicador ausente -> sessao expirou/foi derrubada: refaz login abaixo */
    }
    this.log.warn({ cnpj }, 'Sessao do portal expirou; refazendo login na mesma aba.');
    await new LoginPage(page, this.config, this.log).entrar(cnpj, senha);
  }

  /**
   * Executa `tarefa(page)` numa sessao logada para o CNPJ, serializando o uso
   * da aba. Cria/loga a sessao na primeira vez e revalida o login a cada tarefa.
   * @param {string} cnpj
   * @param {string} senha
   * @param {(page: import('playwright').Page) => Promise<any>} tarefa
   */
  async comSessao(cnpj, senha, tarefa) {
    let sessao = this.sessoes.get(cnpj);
    if (!sessao) {
      sessao = await this._criarSessao(cnpj, senha);
      this.sessoes.set(cnpj, sessao);
    }

    // Encadeia a tarefa na fila da sessao para serializar o acesso a aba.
    // Antes de cada tarefa, garante que a sessao continua logada (re-login
    // transparente se o portal a tiver derrubado).
    const resultado = sessao.fila.then(async () => {
      await this._garantirLogado(sessao.page, cnpj, senha);
      return tarefa(sessao.page);
    });
    // A fila continua mesmo que a tarefa falhe (nao quebra a corrente).
    sessao.fila = resultado.catch(() => {});
    return resultado;
  }

  /** Fecha tudo. Chamado no shutdown. */
  async fechar() {
    for (const [cnpj, sessao] of this.sessoes) {
      try {
        await sessao.context.close();
      } catch (e) {
        this.log.warn({ cnpj, err: e }, 'Falha ao fechar sessao.');
      }
    }
    this.sessoes.clear();
    if (this.browser) {
      await this.browser.close();
      this.browser = null;
      this.log.info('Navegador encerrado.');
    }
  }
}

export default BrowserManager;
