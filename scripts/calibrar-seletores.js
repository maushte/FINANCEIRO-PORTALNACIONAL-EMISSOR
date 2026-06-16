/**
 * Ferramenta de calibracao de seletores do Portal Nacional.
 *
 * O que faz (e o que NAO faz):
 *   - Abre o navegador VISIVEL e navega ate o portal.
 *   - Faz "dump" dos campos de formulario de cada tela (id, name, tipo, label,
 *     placeholder, texto de botoes) para arquivos em data/calibracao/.
 *     Esse material e usado para PREENCHER config/portal-selectors.json.
 *   - Tira screenshots de cada etapa.
 *   - NUNCA clica no botao final "Emitir NFS-e". Esta ferramenta apenas inspeciona.
 *
 * Uso:
 *   1. Em .env: defina CALIBRAR_CNPJ e CALIBRAR_SENHA (conta de teste) e
 *      MOSTRAR_BROWSER=true.
 *   2. npm run calibrar
 *   3. Se os seletores de login ainda nao estiverem no JSON, o login e manual:
 *      o script aguarda voce logar na janela e pressionar ENTER no terminal.
 *
 * Nenhuma credencial e gravada por esta ferramenta; ela so le do .env.
 */

import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { createInterface } from 'node:readline/promises';
import { chromium } from 'playwright';
import { config } from '../src/config/index.js';
import { calibrado, loc } from '../src/core/emissor/portal/seletores.js';

const PASTA = join(config.caminhos.pastaDados, 'calibracao');
mkdirSync(PASTA, { recursive: true });

const log = (...a) => console.log('[calibrar]', ...a);

async function pausar(msg) {
  const rl = createInterface({ input: process.stdin, output: process.stdout });
  await rl.question(`\n>>> ${msg}\n    Pressione ENTER para continuar...`);
  rl.close();
}

/** Coleta os campos interativos da pagina (para descobrir seletores). */
async function dumpCampos(page, nomeArquivo) {
  const campos = await page.evaluate(() => {
    const rotuloDe = (el) => {
      if (el.id) {
        const lab = document.querySelector(`label[for="${el.id}"]`);
        if (lab) return lab.innerText.trim();
      }
      const pai = el.closest('label');
      return pai ? pai.innerText.trim() : '';
    };
    const itens = [];
    for (const el of document.querySelectorAll('input, select, textarea, button, a[role="button"]')) {
      itens.push({
        tag: el.tagName.toLowerCase(),
        type: el.getAttribute('type') || '',
        id: el.id || '',
        name: el.getAttribute('name') || '',
        placeholder: el.getAttribute('placeholder') || '',
        aria: el.getAttribute('aria-label') || '',
        label: rotuloDe(el),
        texto: (el.innerText || el.value || '').trim().slice(0, 60),
        visivel: !!(el.offsetParent || el.getClientRects().length),
      });
    }
    return itens;
  });
  const destino = join(PASTA, nomeArquivo);
  writeFileSync(destino, JSON.stringify(campos, null, 2), 'utf-8');
  log(`Campos salvos em ${destino} (${campos.length} elementos).`);
  return campos;
}

async function screenshot(page, nome) {
  const destino = join(PASTA, nome);
  await page.screenshot({ path: destino, fullPage: true });
  log(`Screenshot: ${destino}`);
}

async function tentarLogin(page) {
  const sel = config.portal.selectors.login;
  const cnpj = process.env.CALIBRAR_CNPJ;
  const senha = process.env.CALIBRAR_SENHA;

  const podeAutomatico =
    calibrado(sel.campoUsuario) && calibrado(sel.campoSenha) && calibrado(sel.botaoEntrar) && cnpj && senha;

  if (podeAutomatico) {
    log('Tentando login automatico com seletores calibrados...');
    await loc(page, sel.campoUsuario).fill(cnpj);
    await loc(page, sel.campoSenha).fill(senha);
    await loc(page, sel.botaoEntrar).click();
    await page.waitForLoadState('networkidle').catch(() => {});
  } else {
    await pausar(
      'Faca o LOGIN manualmente na janela do navegador que abriu.\n' +
        '    (seletores de login ainda nao calibrados ou credenciais ausentes no .env)'
    );
  }
}

async function main() {
  log('Modo de operacao:', config.operacao.modo, '| ATENCAO: esta ferramenta NUNCA emite nota.');
  const browser = await chromium.launch({ headless: false });
  const context = await browser.newContext({ acceptDownloads: true });
  const page = await context.newPage();

  try {
    log('Abrindo', config.portal.url);
    await page.goto(config.portal.url, { waitUntil: 'domcontentloaded' });
    await screenshot(page, '01-login.png');
    await dumpCampos(page, '01-login-campos.json');

    await tentarLogin(page);
    await screenshot(page, '02-pos-login.png');
    await dumpCampos(page, '02-pos-login-campos.json');

    await pausar(
      'Navegue ate a tela de EMISSAO COMPLETA (passo 1 - Pessoas) na janela.\n' +
        '    NAO conclua nenhuma emissao. Quando a tela estiver aberta, volte aqui.'
    );
    await screenshot(page, '03-passo1.png');
    await dumpCampos(page, '03-passo1-campos.json');

    log('\nPronto. Use os arquivos *-campos.json em', PASTA);
    log('para preencher config/portal-selectors.json (id->"#id", name->"[name=\'x\']", label->"label=Texto").');
    await pausar('Encerrar e fechar o navegador?');
  } finally {
    await context.close();
    await browser.close();
  }
}

main().catch((e) => {
  console.error('[calibrar] erro:', e);
  process.exit(1);
});
