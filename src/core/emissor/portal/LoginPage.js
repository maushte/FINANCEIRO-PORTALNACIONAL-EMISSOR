/**
 * Page Object do login no Portal Nacional NFS-e (CNPJ + senha).
 * O usuario informou que NAO ha captcha, entao o fluxo e direto.
 */

import { loc } from './seletores.js';

export class LoginPage {
  constructor(page, config, logger) {
    this.page = page;
    this.config = config;
    this.log = logger?.child({ modulo: 'login' }) || console;
    this.sel = config.portal.selectors.login;
  }

  async entrar(cnpj, senha) {
    // Configuravel via config.resiliencia, com defaults que preservam o
    // comportamento anterior (10 tentativas, 3s entre elas).
    const maxTentativas = this.config.resiliencia?.maxTentativasLogin ?? 10;
    const delayEntreTentativas = this.config.resiliencia?.delayReloadMs ?? 3000;

    for (let tentativa = 1; tentativa <= maxTentativas; tentativa++) {
      try {
        this.log.info({ tentativa, maxTentativas }, 'Tentando acessar o portal...');
        await this._tentarLogin(cnpj, senha);
        this.log.info({ tentativa }, 'Login realizado com sucesso!');
        return;
      } catch (erro) {
        if (tentativa === maxTentativas) {
          this.log.error({ tentativa }, 'Esgotadas todas as tentativas de login.');
          throw erro;
        }
        this.log.warn(
          { tentativa, erro: erro.message },
          `Falha no login (tentativa ${tentativa}/${maxTentativas}). Recarregando e tentando em ${delayEntreTentativas / 1000}s...`
        );
        await this.page.waitForTimeout(delayEntreTentativas);
        // Recarrega antes da proxima tentativa para recuperar de telas instaveis/erro.
        await this.page
          .reload({ waitUntil: 'domcontentloaded', timeout: this.config.timeouts.navegacaoMs })
          .catch(() => {});
      }
    }
  }

  async _tentarLogin(cnpj, senha) {
    const { url } = this.config.portal;

    // 1. Acessa a página do portal
    this.log.debug('Acessando página do portal...');
    await this.page.goto(url, {
      waitUntil: 'domcontentloaded',
      timeout: this.config.timeouts.navegacaoMs
    });

    // 2. Verifica se os campos de login existem
    this.log.debug('Verificando campos de login...');
    try {
      await loc(this.page, this.sel.campoUsuario, { rotulo: 'login.campoUsuario' }).waitFor({
        state: 'attached',
        timeout: 10000
      });
    } catch (erro) {
      this.log.warn('Campos de login não encontrados. Página pode estar fora do ar.');
      throw new Error('Campos de login não encontrados na página');
    }

    // 3. Preenche os campos
    this.log.debug('Preenchendo campos de login...');
    await loc(this.page, this.sel.campoUsuario, { rotulo: 'login.campoUsuario' }).fill(cnpj);
    await loc(this.page, this.sel.campoSenha, { rotulo: 'login.campoSenha' }).fill(senha);

    // 4. Clica no botão de entrar e aguarda navegação
    this.log.debug('Clicando no botão Entrar...');
    await Promise.all([
      this.page.waitForNavigation({
        waitUntil: 'domcontentloaded',
        timeout: this.config.timeouts.navegacaoMs
      }),
      loc(this.page, this.sel.botaoEntrar, { rotulo: 'login.botaoEntrar' }).click()
    ]);

    // 5. Aguarda o indicador de sessão logada
    this.log.debug('Aguardando sessão logada...');
    await loc(this.page, this.sel.indicadorLogado, { rotulo: 'login.indicadorLogado' }).waitFor({
      state: 'attached',
      timeout: this.config.timeouts.navegacaoMs
    });
  }
}

export default LoginPage;
