/**
 * Testes de integracao da API HTTP. Sobe apenas o app Express (criarApp) —
 * SEM iniciar o worker — sobre um banco isolado, e exercita os endpoints
 * via fetch real. O worker nao roda, entao as notas permanecem "pendente".
 */

import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { rmSync } from 'node:fs';

const dbPath = join(tmpdir(), `emissor-api-${Date.now()}-${Math.random().toString(36).slice(2)}.db`);
process.env.DB_PATH = dbPath;

let servidor, base, fecharBanco;

const PAYLOAD = {
  perfil: 'Matriz',
  nome_cliente: 'Cliente API',
  cnpj: '11.222.333/0001-81',
  senha: 'segredo',
  regime_tributario: 'SN',
  aliquota_simples: '6,00',
  tomador: '98765432000110',
  municipio_prestacao: 'São Luís/MA',
  item_ctn: '170601',
  descricao: 'Servico via API',
  valor: '1.500,00',
  retencao_issqn: 'Nao',
  data_competencia: '01/06/2026',
};

beforeAll(async () => {
  const { criarApp } = await import('../src/server.js');
  ({ fecharBanco } = await import('../src/db/index.js'));
  const app = criarApp();
  await new Promise((resolve) => {
    servidor = app.listen(0, '127.0.0.1', resolve);
  });
  const { port } = servidor.address();
  base = `http://127.0.0.1:${port}`;
});

afterAll(async () => {
  await new Promise((r) => servidor.close(r));
  fecharBanco?.();
  for (const sufixo of ['', '-wal', '-shm']) {
    try { rmSync(dbPath + sufixo, { force: true }); } catch { /* ignore */ }
  }
});

const get = (rota) => fetch(base + rota);
const postJson = (rota, corpo) =>
  fetch(base + rota, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(corpo),
  });

describe('GET /api/saude', () => {
  it('responde com o modo de operacao', async () => {
    const r = await get('/api/saude');
    expect(r.status).toBe(200);
    const dados = await r.json();
    expect(dados.ok).toBe(true);
    expect(['simulacao', 'producao']).toContain(dados.modo);
  });
});

describe('GET /api/colunas', () => {
  it('expoe a definicao das colunas para o formulario', async () => {
    const r = await get('/api/colunas');
    expect(r.status).toBe(200);
    const cols = await r.json();
    expect(Array.isArray(cols)).toBe(true);
    const chaves = cols.map((c) => c.chave);
    expect(chaves).toContain('perfil');
    expect(chaves).toContain('regime_tributario');
    expect(chaves).toContain('valor');
    // nao deve vazar campos obsoletos
    expect(chaves).not.toContain('cnae');
  });
});

describe('POST /api/notas (emissao individual)', () => {
  it('cria a nota e retorna 201 com loteId/notaId', async () => {
    const r = await postJson('/api/notas', PAYLOAD);
    expect(r.status).toBe(201);
    const dados = await r.json();
    expect(dados.ok).toBe(true);
    expect(dados.loteId).toBeTypeOf('number');
    expect(dados.notaId).toBeTypeOf('number');

    // a nota e consultavel e nao expoe a senha cifrada
    const det = await (await get(`/api/notas/${dados.notaId}`)).json();
    expect(det.nome_cliente).toBe('Cliente API');
    expect(det.senha_cripto).toBeUndefined();
    expect(det.status).toBe('pendente');
  });

  it('retorna 422 com erros por campo quando invalido', async () => {
    const r = await postJson('/api/notas', { ...PAYLOAD, cnpj: '1', valor: '0' });
    expect(r.status).toBe(422);
    const dados = await r.json();
    expect(dados.erro).toBe(true);
    expect(Array.isArray(dados.erros)).toBe(true);
    expect(dados.erros.map((e) => e.campo)).toContain('cnpj');
  });
});

describe('GET /api/lotes (paginacao)', () => {
  it('devolve estrutura paginada', async () => {
    await postJson('/api/notas', PAYLOAD); // garante ao menos 1 lote
    const r = await get('/api/lotes?pagina=1&tamanho=5');
    expect(r.status).toBe(200);
    const dados = await r.json();
    expect(Array.isArray(dados.itens)).toBe(true);
    expect(dados.pagina).toBe(1);
    expect(dados.tamanho).toBe(5);
    expect(dados.total).toBeGreaterThanOrEqual(1);
  });
});

describe('retry endpoints', () => {
  it('POST /api/notas/:id/retentar recusa nota pendente (409)', async () => {
    const { notaId } = await (await postJson('/api/notas', PAYLOAD)).json();
    const r = await fetch(`${base}/api/notas/${notaId}/retentar`, { method: 'POST' });
    expect(r.status).toBe(409);
  });

  it('POST /api/lotes/:id/retentar responde ok mesmo sem erros', async () => {
    const { loteId } = await (await postJson('/api/notas', PAYLOAD)).json();
    const r = await fetch(`${base}/api/lotes/${loteId}/retentar`, { method: 'POST' });
    expect(r.status).toBe(200);
    const dados = await r.json();
    expect(dados.ok).toBe(true);
    expect(dados.reabertas).toBe(0);
  });
});
