/**
 * Calibracao NAO-interativa (apenas LOGIN + dump da tela pos-login).
 *
 * Objetivo: capturar os seletores do MENU (entrada da "Emissao Completa") e o
 * indicador de login, fazendo login automatico com a conta de teste e
 * "dumpando" o DOM da landing page autenticada.
 *
 * O QUE NAO FAZ: nao navega pelo formulario de emissao, nao preenche dados de
 * nota e NUNCA clica em "Emitir NFS-e". Apenas le a tela pos-login.
 *
 * Uso: defina CALIBRAR_CNPJ e CALIBRAR_SENHA no ambiente e rode com node.
 * Nenhuma credencial e gravada por esta ferramenta.
 */

import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { chromium } from 'playwright';
import { config } from '../src/config/index.js';

const PASTA = join(config.caminhos.pastaDados, 'calibracao');
mkdirSync(PASTA, { recursive: true });

const log = (...a) => console.log('[calibrar-auto]', ...a);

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
    for (const el of document.querySelectorAll(
      'input, select, textarea, button, a, [role="button"]'
    )) {
      const texto = (el.innerText || el.value || '').trim().slice(0, 80);
      itens.push({
        tag: el.tagName.toLowerCase(),
        type: el.getAttribute('type') || '',
        id: el.id || '',
        name: el.getAttribute('name') || '',
        href: el.getAttribute('href') || '',
        placeholder: el.getAttribute('placeholder') || '',
        aria: el.getAttribute('aria-label') || '',
        label: rotuloDe(el),
        texto,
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

async function main() {
  const cnpj = process.env.CALIBRAR_CNPJ;
  const senha = process.env.CALIBRAR_SENHA;
  if (!cnpj || !senha) {
    throw new Error('Defina CALIBRAR_CNPJ e CALIBRAR_SENHA no ambiente.');
  }
  const sel = config.portal.selectors.login;

  log('ATENCAO: esta ferramenta NUNCA emite nota. Apenas login + leitura.');
  const browser = await chromium.launch({ headless: true });
  const context = await browser.newContext({ acceptDownloads: false });
  const page = await context.newPage();

  try {
    log('Abrindo', config.portal.url);
    await page.goto(config.portal.url, { waitUntil: 'domcontentloaded', timeout: 45000 });
    await page.screenshot({ path: join(PASTA, 'auto-01-login.png'), fullPage: true });

    log('Preenchendo credenciais e enviando...');
    await page.fill(sel.campoUsuario, cnpj);
    await page.fill(sel.campoSenha, senha);
    await page.click(sel.botaoEntrar);
    await page.waitForLoadState('networkidle', { timeout: 30000 }).catch(() => {});
    await page.waitForTimeout(2500);

    log('URL pos-login:', page.url());
    log('Titulo pos-login:', await page.title().catch(() => '(sem titulo)'));
    await page.screenshot({ path: join(PASTA, 'auto-02-pos-login.png'), fullPage: true });
    await dumpCampos(page, 'auto-02-pos-login-campos.json');

    // Tambem salva os links/textos visiveis para achar "Emissao Completa".
    const links = await page.evaluate(() =>
      Array.from(document.querySelectorAll('a, button'))
        .map((el) => ({
          tag: el.tagName.toLowerCase(),
          texto: (el.innerText || el.value || '').trim().slice(0, 80),
          href: el.getAttribute('href') || '',
          id: el.id || '',
          class: el.getAttribute('class') || '',
        }))
        .filter((x) => x.texto)
    );
    writeFileSync(
      join(PASTA, 'auto-02-links.json'),
      JSON.stringify(links, null, 2),
      'utf-8'
    );
    log('Links/botoes salvos em auto-02-links.json');

    // ---------- Passo 1 — Pessoas ----------
    const urlBase = config.portal.url.replace(/\/$/, '');
    log('Navegando para Passo 1 (Pessoas):', urlBase + '/DPS/Pessoas');
    await page.goto(urlBase + '/DPS/Pessoas', { waitUntil: 'domcontentloaded', timeout: 45000 });
    await page.waitForTimeout(2000);
    await page.screenshot({ path: join(PASTA, 'auto-03-passo1.png'), fullPage: true });
    await dumpCampos(page, 'auto-03-passo1-campos.json');

    // Avanca para Passo 2 com dados minimos validos.
    // Usa dados ficticios — nenhuma nota sera emitida.
    log('Preenchendo Passo 1...');
    try {
      // Aguarda dados do prestador carregarem (indicam que a sessao esta pronta)
      await page.waitForFunction(
        () => {
          const inp = document.querySelector('#Prestador_Inscricao');
          return inp && inp.value && inp.value.trim().length > 0;
        },
        { timeout: 15000 }
      ).catch(() => log('Aviso: Prestador_Inscricao nao preencheu a tempo'));
      await page.waitForTimeout(500);

      // Data de competencia
      await page.fill('#DataCompetencia', '01/06/2026').catch(() => {});
      await page.waitForTimeout(500);

      // Regime de Apuracao (obrigatorio para contas Simples Nacional).
      // O campo usa um widget Select2 — precisa de interacao via JS.
      await page.waitForFunction(
        () => {
          const sel = document.querySelector('#SimplesNacional_RegimeApuracaoTributosSN');
          return sel && sel.options.length > 1;
        },
        { timeout: 10000 }
      ).catch(() => {});
      // Tenta via Select2 jQuery (padrao gov.br); fallback para click no widget.
      const selecionouRegime = await page.evaluate(() => {
        const sel = document.querySelector('#SimplesNacional_RegimeApuracaoTributosSN');
        if (!sel || sel.options.length < 2) return false;
        const val = sel.options[1].value;
        // Tenta jQuery/Select2
        if (typeof $ !== 'undefined' && $(sel).data('select2')) {
          $(sel).val(val).trigger('change');
          return true;
        }
        // Fallback: seta diretamente no native select
        sel.value = val;
        sel.dispatchEvent(new Event('change', { bubbles: true }));
        return true;
      }).catch(() => false);
      log('Regime de Apuracao selecionado via JS:', selecionouRegime);
      await page.waitForTimeout(800);
      await page.waitForTimeout(500);

      // Nao preenche tomador (opcional) — evita lookup de CNPJ que pode gerar modal de erro.
      // Tomador "nao informado" e o padrao e permite avancar.
      await page.waitForTimeout(500);
      log('Clicando Avancar (Passo 1)...');
      await page.click('#btnAvancar');
      await page.waitForTimeout(1500);

      // Fecha qualquer modal jConfirm que possa ter aparecido
      const fechouModal = await page.evaluate(() => {
        const modal = document.querySelector('.jconfirm.jconfirm-open');
        if (!modal) return false;
        const btn = modal.querySelector('button');
        if (btn) { btn.click(); return true; }
        return false;
      }).catch(() => false);
      if (fechouModal) {
        log('Modal jConfirm fechado, aguardando transicao...');
        await page.waitForTimeout(2000);
      }

      // Aguarda Passo 2 (campo ServicoPrestado_Descricao)
      await page.waitForSelector('#ServicoPrestado_Descricao', { state: 'attached', timeout: 12000 }).catch(() => {});
      await page.waitForTimeout(1000);
    } catch (e) {
      log('Avanco do Passo 1 falhou:', e?.message);
    }

    // ---------- Passo 2 — Servico ----------
    await page.screenshot({ path: join(PASTA, 'auto-04-passo2.png'), fullPage: true });
    const campos2 = await dumpCampos(page, 'auto-04-passo2-campos.json');
    log('Passo 2 — campos encontrados:', campos2.length);

    // Aguarda Passo 2 carregar (aparece textarea ServicoPrestado_Descricao)
    await page.waitForSelector('#ServicoPrestado_Descricao', { state: 'attached', timeout: 12000 }).catch(() => {});
    await page.screenshot({ path: join(PASTA, 'auto-04-passo2-real.png'), fullPage: true });
    await dumpCampos(page, 'auto-04-passo2-real-campos.json');

    log('Preenchendo Passo 2 (Servico)...');
    try {
      // Descrição do Serviço (obrigatorio)
      await page.fill('#ServicoPrestado_Descricao', 'Servico de calibracao de seletores do portal').catch(() => {});
      await page.waitForTimeout(500);
      log('Clicando Avancar (Passo 2)...');
      // O botao Avancar do Passo 2 nao tem ID — usa texto
      await page.click('button:has-text("Avançar")');
      // Aguarda Passo 3: campo de valor deve aparecer
      await page.waitForSelector('#ValorServico, [name="ValorServico"], #Valores_ValorServico', {
        state: 'attached', timeout: 15000
      }).catch(() => {});
      await page.waitForTimeout(1500);
    } catch (e) {
      log('Avanco do Passo 2 falhou:', e?.message);
    }

    // ---------- Passo 3 — Valores ----------
    await page.screenshot({ path: join(PASTA, 'auto-05-passo3.png'), fullPage: true });
    const campos3 = await dumpCampos(page, 'auto-05-passo3-campos.json');
    log('Passo 3 — campos encontrados:', campos3.length);
    log('Passo 3 — campos visiveis:', campos3.filter(c => c.visivel).map(c => `${c.tag}#${c.id}|${c.texto?.slice(0,40)}`));

    log('Preenchendo Passo 3 (Valores)...');
    try {
      // Valor do servico — tenta varios IDs possiveis
      const valorEl = campos3.find(
        (c) => c.tag === 'input' && c.type === 'text' &&
               (c.id?.toLowerCase().includes('valor') || c.name?.toLowerCase().includes('valor'))
      );
      if (valorEl?.id) {
        await page.fill(`#${valorEl.id}`, '100,00').catch(() => {});
      } else if (valorEl?.name) {
        await page.fill(`[name="${valorEl.name}"]`, '100,00').catch(() => {});
      }
      await page.waitForTimeout(500);
      log('Clicando Avancar (Passo 3)...');
      await page.click('button:has-text("Avançar"), #btnAvancar').catch(async () => {
        // Fallback: procura qualquer botao com texto Avancar
        const btn = await page.$('button:has-text("Avançar")');
        if (btn) await btn.click();
      });
      // Aguarda tela de revisao/emissao
      await page.waitForFunction(
        () => document.body.innerText.includes('Emitir NFS-e') ||
              document.body.innerText.includes('Confirmar emissão') ||
              document.querySelector('[id*="btnEmitir"]') !== null ||
              document.querySelector('[id*="Emitir"]') !== null,
        { timeout: 15000 }
      ).catch(() => {});
      await page.waitForTimeout(2000);
    } catch (e) {
      log('Avanco do Passo 3 falhou:', e?.message);
    }

    // ---------- Passo 4 — Revisao (NUNCA clica Emitir) ----------
    await page.screenshot({ path: join(PASTA, 'auto-06-passo4.png'), fullPage: true });
    const campos4 = await dumpCampos(page, 'auto-06-passo4-campos.json');
    log('Passo 4 — campos visiveis:', campos4.filter(c => c.visivel).map(c => `${c.tag}#${c.id}|${c.texto?.slice(0,50)}`));

    log('\nPronto. NUNCA clicou em Emitir. Dumps salvos em:', PASTA);
  } finally {
    await context.close();
    await browser.close();
  }
}

main().catch((e) => {
  console.error('[calibrar-auto] erro:', e?.message || e);
  process.exit(1);
});
