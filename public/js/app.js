/**
 * Frontend do Emissor de NFS-e — SPA em JavaScript puro (sem framework/build).
 *
 * Duas telas: Importar Planilha e Histórico.
 */

/* ===================== utils ===================== */

const $ = (sel, raiz = document) => raiz.querySelector(sel);

function el(html) {
  const t = document.createElement('template');
  t.innerHTML = html.trim();
  return t.content.firstElementChild;
}

function escapar(t) {
  return String(t ?? '').replace(/[&<>"']/g, (c) =>
    ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])
  );
}

function formatarData(valor) {
  if (!valor) return '—';
  const m = String(valor).match(/(\d{4})-(\d{2})-(\d{2})[ T](\d{2}):(\d{2})/);
  if (!m) return String(valor);
  const [, a, mes, d, h, min] = m;
  return `${d}/${mes}/${a} ${h}:${min}`;
}

const ROTULO_STATUS = {
  pendente:            'Na fila',
  processando:         'Processando',
  emitida:             'Emitida',
  emitida_aviso:       'Emitida ⚠',
  simulada:            'Simulada',
  erro:                'Erro',
  concluido:           'Concluído',
  concluido_com_erros: 'Concluído com erros',
};
const rotuloStatus = (s) => ROTULO_STATUS[s] ?? s ?? '—';

async function api(url, opts = {}) {
  const resp = await fetch(url, opts);
  let dados = null;
  try { dados = await resp.json(); } catch { /* sem corpo */ }
  return { ok: resp.ok, status: resp.status, dados };
}

/* ===================== estado ===================== */

const estado = { saude: null };

async function carregarSaude() {
  const { ok, dados } = await api('/api/saude');
  if (!ok) return;
  estado.saude = dados;

  const badge = $('#badge-modo');
  badge.textContent = dados.ehSimulacao ? 'MODO SIMULAÇÃO' : 'MODO PRODUÇÃO';
  badge.className = 'badge ' + (dados.ehSimulacao ? 'simulacao' : 'producao');
  $('#rodape-versao').textContent = 'v' + (dados.versao ?? '—');
}

/* ===================== eventos (SSE) ===================== */

const ouvintes = new Set();
function assinarEventos() {
  try {
    const es = new EventSource('/api/eventos');
    const repassar = (tipo) => (ev) => {
      let dados = {};
      try { dados = JSON.parse(ev.data); } catch { /* ignore */ }
      ouvintes.forEach((fn) => { try { fn(tipo, dados); } catch { /* ignore */ } });
    };
    es.addEventListener('nota', repassar('nota'));
    es.addEventListener('lote', repassar('lote'));
  } catch { /* sem SSE */ }
}
function aoEvento(fn) { ouvintes.add(fn); return () => ouvintes.delete(fn); }

/* ===================== router ===================== */

const ROTAS = {
  importar:  { titulo: 'Importar Planilha', render: viewImportar },
  historico: { titulo: 'Histórico',         render: viewHistorico },
};

let limparViewAtual = null;

function rotaAtual() {
  const chave = (location.hash.replace(/^#\//, '') || 'importar').split('/')[0];
  return ROTAS[chave] ? chave : 'importar';
}

async function navegar() {
  if (limparViewAtual) { limparViewAtual(); limparViewAtual = null; }

  const chave = rotaAtual();
  const rota = ROTAS[chave];

  $('#titulo-pagina').textContent = rota.titulo;
  document.querySelectorAll('#menu a').forEach((a) =>
    a.classList.toggle('ativo', a.dataset.rota === chave)
  );

  const view = $('#view');
  view.innerHTML = '';
  limparViewAtual = (await rota.render(view)) || null;
}

/* ===================== view: Importar Planilha ===================== */

async function viewImportar(view) {
  const card = el(`
    <section class="cartao">
      <h3>Importar planilha</h3>
      <p class="texto-leve sub">Preencha a planilha modelo com os dados das notas e envie aqui.
        Todas as linhas são validadas antes de criar o lote — se houver qualquer erro, nada é importado.</p>
      <div class="acoes" style="margin-bottom:16px">
        <a class="botao secundario" href="/api/lotes/modelo">Baixar planilha modelo</a>
      </div>
      <form id="form-upload" class="form" style="max-width:520px">
        <label class="campo">
          <span>Nome do lote (opcional)</span>
          <input type="text" id="nome-lote" placeholder="Ex.: Notas junho/2026" />
        </label>
        <label class="campo">
          <span>Planilha (.xlsx) <span class="obrig">*</span></span>
          <input type="file" id="arquivo" accept=".xlsx" required />
        </label>
        <div class="acoes">
          <button type="submit" class="botao" id="btn-importar">Importar</button>
        </div>
        <p class="aviso" id="msg-upload"></p>
      </form>
      <div id="erros-upload" hidden style="margin-top:16px">
        <p style="color:var(--vermelho);font-weight:600;margin:0 0 8px">
          Corrija os itens abaixo e envie novamente:
        </p>
        <table class="tabela">
          <thead><tr><th>Linha</th><th>Campo</th><th>Problema</th></tr></thead>
          <tbody id="erros-corpo"></tbody>
        </table>
      </div>
    </section>`);
  view.append(card);

  const form       = $('#form-upload', view);
  const msg        = $('#msg-upload', view);
  const blocoErros = $('#erros-upload', view);
  const corpoErros = $('#erros-corpo', view);
  const btn        = $('#btn-importar', view);

  form.addEventListener('submit', async (ev) => {
    ev.preventDefault();
    const arquivo = $('#arquivo', view).files[0];
    const nome    = $('#nome-lote', view).value.trim();
    if (!arquivo) return;

    msg.textContent   = 'Enviando e validando…';
    msg.className     = 'aviso';
    blocoErros.hidden = true;
    corpoErros.innerHTML = '';
    btn.disabled = true;

    try {
      const url = '/api/lotes/importar' + (nome ? '?nome=' + encodeURIComponent(nome) : '');
      const { status, dados } = await api(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/octet-stream' },
        body: arquivo,
      });

      if (status === 201 && dados?.ok) {
        msg.innerHTML = `Lote #${dados.loteId} criado com ${dados.total} nota(s). `
          + `<a class="link" href="#/historico">Ver no histórico →</a>`;
        msg.className = 'aviso ok';
        form.reset();
      } else if (status === 422 && dados?.erros) {
        msg.textContent = `${dados.erros.length} problema(s) encontrado(s). Nada foi importado.`;
        msg.className   = 'aviso falha';
        corpoErros.innerHTML = dados.erros
          .map((er) => `<tr><td>${er.linha}</td><td>${escapar(er.campo)}</td><td>${escapar(er.mensagem)}</td></tr>`)
          .join('');
        blocoErros.hidden = false;
      } else {
        msg.textContent = dados?.mensagem || 'Erro ao importar.';
        msg.className   = 'aviso falha';
      }
    } catch {
      msg.textContent = 'Falha de comunicação com o servidor.';
      msg.className   = 'aviso falha';
    } finally {
      btn.disabled = false;
    }
  });
}

/* ===================== view: Histórico ===================== */

async function viewHistorico(view) {
  let pagina = 1;
  const tamanho = 10;
  const abertos = new Set();

  const card = el(`
    <section class="cartao">
      <h3>Lotes importados</h3>
      <table class="tabela">
        <thead><tr>
          <th>#</th><th>Nome</th><th>Criado em</th><th>Status</th>
          <th>Total</th><th>Emitidas</th><th>Erros</th><th>Ações</th>
        </tr></thead>
        <tbody id="lotes-corpo">
          <tr><td colspan="8" class="texto-leve">Carregando…</td></tr>
        </tbody>
      </table>
      <div class="paginacao" id="paginacao"></div>
    </section>`);
  view.append(card);

  const corpo       = $('#lotes-corpo', view);
  const paginacaoEl = $('#paginacao', view);

  async function carregar() {
    const { ok, dados } = await api(`/api/lotes?pagina=${pagina}&tamanho=${tamanho}`);
    if (!ok || !dados) {
      corpo.innerHTML = '<tr><td colspan="8" class="falha">Falha ao carregar lotes.</td></tr>';
      return;
    }
    const itens = dados.itens ?? [];
    if (itens.length === 0) {
      corpo.innerHTML    = '<tr><td colspan="8" class="texto-leve">Nenhum lote ainda.</td></tr>';
      paginacaoEl.innerHTML = '';
      return;
    }

    corpo.innerHTML = '';
    for (const l of itens) {
      const acoes = [
        `<a class="link" href="/api/lotes/${l.id}/resultados">Resultados</a>`,
        l.erros > 0 ? `<a class="link" data-retentar-lote="${l.id}">Retentar erros</a>` : '',
      ].filter(Boolean).join(' · ');

      const tr = el(`<tr class="clicavel" data-lote="${l.id}">
        <td>${l.id}</td>
        <td>${escapar(l.nome)}</td>
        <td>${formatarData(l.criado_em)}</td>
        <td><span class="tag tag-${escapar(l.status)}">${rotuloStatus(l.status)}</span></td>
        <td>${l.total}</td><td>${l.emitidas}</td><td>${l.erros}</td>
        <td>${acoes}</td>
      </tr>`);
      corpo.append(tr);

      const trDet = el(`<tr class="detalhe-linha" data-detalhe="${l.id}" hidden>
        <td colspan="8"><div class="detalhe-conteudo">…</div></td>
      </tr>`);
      corpo.append(trDet);

      tr.addEventListener('click', (ev) => {
        if (ev.target.closest('[data-retentar-lote]') || ev.target.closest('a[href]')) return;
        if (abertos.has(l.id)) {
          abertos.delete(l.id);
          trDet.hidden = true;
        } else {
          abertos.add(l.id);
          trDet.hidden = false;
          carregarDetalhe(l.id, $('.detalhe-conteudo', trDet));
        }
      });

      const linkRetLote = tr.querySelector('[data-retentar-lote]');
      if (linkRetLote) {
        linkRetLote.addEventListener('click', async (ev) => {
          ev.stopPropagation();
          await api(`/api/lotes/${l.id}/retentar`, { method: 'POST' });
          carregar();
        });
      }

      if (abertos.has(l.id)) {
        trDet.hidden = false;
        carregarDetalhe(l.id, $('.detalhe-conteudo', trDet));
      }
    }

    paginacaoEl.innerHTML = '';
    if (dados.paginas > 1) {
      const prev = el(`<button class="botao secundario pequeno" ${pagina <= 1 ? 'disabled' : ''}>← Anterior</button>`);
      const prox = el(`<button class="botao secundario pequeno" ${pagina >= dados.paginas ? 'disabled' : ''}>Próxima →</button>`);
      prev.addEventListener('click', () => { if (pagina > 1) { pagina--; carregar(); } });
      prox.addEventListener('click', () => { if (pagina < dados.paginas) { pagina++; carregar(); } });
      paginacaoEl.append(
        prev,
        el(`<span class="texto-leve">Página ${dados.pagina} de ${dados.paginas}</span>`),
        prox
      );
    }
  }

  async function carregarDetalhe(loteId, alvo) {
    alvo.innerHTML = '<span class="texto-leve">Carregando notas…</span>';
    const { ok, dados } = await api(`/api/lotes/${loteId}`);
    if (!ok || !dados) { alvo.innerHTML = '<span class="falha">Falha ao carregar.</span>'; return; }

    const linhas = (dados.notas ?? []).map((n) => {
      const acoes = [];
      if (n.screenshot_path)
        acoes.push(`<a class="link" href="/api/notas/${n.id}/arquivo/png" target="_blank">Tela</a>`);
      if (n.status === 'erro')
        acoes.push(`<a class="link" data-retentar-nota="${n.id}">Retentar</a>`);
      return `<tr>
        <td>${n.linha}</td>
        <td>${escapar(n.perfil || '—')}</td>
        <td>${escapar(n.nome_cliente)}</td>
        <td>${escapar(n.cnpj)}</td>
        <td><span class="tag tag-${escapar(n.status)}">${rotuloStatus(n.status)}</span></td>
        <td>${n.numero_nfse ? escapar(n.numero_nfse) : '—'}</td>
        <td>${n.erro_msg ? escapar(n.erro_msg) : '—'}</td>
        <td>${acoes.join(' · ') || '—'}</td>
      </tr>`;
    }).join('');

    alvo.innerHTML = `
      <div style="margin-bottom:10px">
        <a class="botao secundario pequeno" href="/api/lotes/${loteId}/resultados">
          Baixar resultados (.xlsx)
        </a>
      </div>
      <table class="tabela">
        <thead><tr>
          <th>Linha</th><th>Perfil</th><th>Cliente</th><th>CNPJ</th>
          <th>Status</th><th>Nº NFS-e</th><th>Mensagem de erro</th><th>Ações</th>
        </tr></thead>
        <tbody>${linhas || '<tr><td colspan="8" class="texto-leve">Sem notas.</td></tr>'}</tbody>
      </table>`;

    alvo.querySelectorAll('[data-retentar-nota]').forEach((a) =>
      a.addEventListener('click', async (ev) => {
        ev.preventDefault();
        await api(`/api/notas/${a.dataset.retentarNota}/retentar`, { method: 'POST' });
        carregarDetalhe(loteId, alvo);
      })
    );
  }

  await carregar();

  let t = null;
  const cancelar = aoEvento(() => { clearTimeout(t); t = setTimeout(carregar, 500); });
  return () => { clearTimeout(t); cancelar(); };
}

/* ===================== inicializacao ===================== */

window.addEventListener('hashchange', navegar);

(async function iniciar() {
  await carregarSaude();
  assinarEventos();
  // Redireciona rotas inexistentes (ex.: #/dashboard, #/nova) para importar.
  const chave = location.hash.replace(/^#\//, '').split('/')[0];
  if (!location.hash || !ROTAS[chave]) location.hash = '#/importar';
  navegar();
})();
