/**
 * Testes de ImportService e NotaService usando um banco SQLite isolado
 * (DB_PATH em arquivo temporario). Os modulos sao importados dinamicamente
 * APOS definir DB_PATH, garantindo que a config leia o caminho de teste.
 */

import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { rmSync } from 'node:fs';
import ExcelJS from 'exceljs';

const dbPath = join(tmpdir(), `emissor-svc-${Date.now()}-${Math.random().toString(36).slice(2)}.db`);
process.env.DB_PATH = dbPath;

let ImportService, NotaService, NotaRepository, LoteRepository, fecharBanco, StatusNota, TITULOS;

beforeAll(async () => {
  ({ TITULOS } = await import('../src/core/colunas-planilha.js'));
  ({ ImportService } = await import('../src/services/ImportService.js'));
  ({ NotaService } = await import('../src/services/NotaService.js'));
  ({ NotaRepository } = await import('../src/db/repositories/NotaRepository.js'));
  ({ LoteRepository } = await import('../src/db/repositories/LoteRepository.js'));
  ({ StatusNota } = await import('../src/core/constantes.js'));
  ({ fecharBanco } = await import('../src/db/index.js'));
});

afterAll(() => {
  fecharBanco?.();
  for (const sufixo of ['', '-wal', '-shm']) {
    try { rmSync(dbPath + sufixo, { force: true }); } catch { /* ignore */ }
  }
});

const VALORES_OK = {
  PERFIL: 'Matriz',
  CLIENTE: 'Empresa X',
  CNPJ: '11.222.333/0001-81',
  SENHA: 'segredo',
  REGIME: 'SN',
  ALIQUOTA_SN: '6,00',
  TOMADOR: '98765432000110',
  MUNICIPIO: 'São Luís/MA',
  ITEM_CTN: '170601',
  DESCRICAO: 'Servico de consultoria',
  VALOR: '1.500,00',
  RETENCAO_ISSQN: 'Nao',
  DATA_COMPETENCIA: '01/06/2026',
};

/** Monta um buffer .xlsx com cabecalho = TITULOS e as linhas informadas. */
async function montarXlsx(linhas) {
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet('Notas');
  ws.addRow(TITULOS);
  for (const valores of linhas) ws.addRow(TITULOS.map((t) => valores[t] ?? ''));
  return Buffer.from(await wb.xlsx.writeBuffer());
}

const PAYLOAD_INDIVIDUAL = {
  perfil: 'Matriz',
  nome_cliente: 'Cliente Avulso',
  cnpj: '11.222.333/0001-81',
  senha: 'segredo',
  regime_tributario: 'SN',
  aliquota_simples: '6,00',
  tomador: '98765432000110',
  municipio_prestacao: 'São Luís/MA',
  item_ctn: '170601',
  descricao: 'Servico avulso',
  valor: '2.000,00',
  retencao_issqn: 'Nao',
  data_competencia: '01/06/2026',
};

describe('ImportService.importar', () => {
  it('importa planilha valida e persiste os campos novos do schema', async () => {
    const buffer = await montarXlsx([VALORES_OK]);
    const r = await ImportService.importar(buffer, 'Lote Teste');

    expect(r.ok).toBe(true);
    expect(r.total).toBe(1);

    const notas = NotaRepository.listarPorLote(r.loteId);
    expect(notas).toHaveLength(1);
    const n = notas[0];
    expect(n.perfil).toBe('Matriz');
    expect(n.regime_tributario).toBe('SN');
    expect(n.aliquota_simples).toBe(6);
    expect(n.cnpj).toBe('11222333000181');
    expect(n.valor).toBe(1500);
    expect(n.municipio_prestacao).toBe('São Luís/MA');
    expect(n.retencao_issqn).toBe('Nao');
    expect(n.senha_cripto).toBeTruthy();
    // a senha nunca e persistida em texto puro
    expect(n.senha_cripto).not.toContain('segredo');
    expect(n.status).toBe(StatusNota.PENDENTE);
  });

  it('rejeita a planilha inteira quando ha linha invalida (nada e gravado)', async () => {
    const invalida = { ...VALORES_OK, CNPJ: '111', VALOR: 'abc' };
    const buffer = await montarXlsx([invalida]);
    const r = await ImportService.importar(buffer, 'Lote Invalido');

    expect(r.ok).toBe(false);
    expect(r.loteId).toBeUndefined();
    expect(r.erros.length).toBeGreaterThan(0);
    const campos = r.erros.map((e) => e.campo);
    expect(campos).toContain('cnpj');
    expect(campos).toContain('valor');
  });

  it('rejeita quando o mesmo PERFIL aparece com CNPJs diferentes', async () => {
    const linha1 = { ...VALORES_OK, PERFIL: 'Matriz', CNPJ: '11.222.333/0001-81' };
    const linha2 = { ...VALORES_OK, PERFIL: 'Matriz', CNPJ: '11.444.777/0001-61' };
    const buffer = await montarXlsx([linha1, linha2]);
    const r = await ImportService.importar(buffer, 'Lote Perfil Inconsistente');

    expect(r.ok).toBe(false);
    expect(r.loteId).toBeUndefined();
    expect(r.erros.map((e) => e.campo)).toContain('perfil');
  });

  it('rejeita quando o mesmo CNPJ aparece sob PERFIs diferentes', async () => {
    const linha1 = { ...VALORES_OK, PERFIL: 'Matriz', CNPJ: '11.222.333/0001-81' };
    const linha2 = { ...VALORES_OK, PERFIL: 'Filial Centro', CNPJ: '11.222.333/0001-81' };
    const buffer = await montarXlsx([linha1, linha2]);
    const r = await ImportService.importar(buffer, 'Lote CNPJ Ambiguo');

    expect(r.ok).toBe(false);
    expect(r.erros.map((e) => e.campo)).toContain('perfil');
  });
});

describe('NotaService.emitirIndividual', () => {
  it('cria um lote de 1 nota a partir do formulario', () => {
    const { loteId, notaId } = NotaService.emitirIndividual(PAYLOAD_INDIVIDUAL);
    expect(loteId).toBeTypeOf('number');
    expect(notaId).toBeTypeOf('number');

    const lote = LoteRepository.buscarPorId(loteId);
    expect(lote.total).toBe(1);

    const nota = NotaRepository.buscarPorId(notaId);
    expect(nota.nome_cliente).toBe('Cliente Avulso');
    expect(nota.regime_tributario).toBe('SN');
    expect(nota.status).toBe(StatusNota.PENDENTE);
  });

  it('lanca erro publico 422 com lista de campos quando invalido', () => {
    try {
      NotaService.emitirIndividual({ ...PAYLOAD_INDIVIDUAL, cnpj: '111', valor: '0' });
      throw new Error('deveria ter lancado');
    } catch (e) {
      expect(e.publico).toBe(true);
      expect(e.status).toBe(422);
      expect(Array.isArray(e.erros)).toBe(true);
      const campos = e.erros.map((x) => x.campo);
      expect(campos).toContain('cnpj');
      expect(campos).toContain('valor');
    }
  });
});

describe('NotaService retry', () => {
  it('retentarNota recoloca uma nota em erro na fila', () => {
    const { notaId } = NotaService.emitirIndividual(PAYLOAD_INDIVIDUAL);
    NotaRepository.marcarErro(notaId, 'falha simulada');
    expect(NotaRepository.buscarPorId(notaId).status).toBe(StatusNota.ERRO);

    const r = NotaService.retentarNota(notaId);
    expect(r.notaId).toBe(notaId);
    const nota = NotaRepository.buscarPorId(notaId);
    expect(nota.status).toBe(StatusNota.PENDENTE);
    expect(nota.tentativas).toBe(0);
    expect(nota.erro_msg).toBeNull();
  });

  it('retentarNota recusa nota que nao esta em erro (409)', () => {
    const { notaId } = NotaService.emitirIndividual(PAYLOAD_INDIVIDUAL);
    try {
      NotaService.retentarNota(notaId); // ainda pendente
      throw new Error('deveria ter lancado');
    } catch (e) {
      expect(e.status).toBe(409);
    }
  });

  it('retentarLote reabre todas as notas com erro do lote', () => {
    const { loteId, notaId } = NotaService.emitirIndividual(PAYLOAD_INDIVIDUAL);
    NotaRepository.marcarErro(notaId, 'falha');
    const r = NotaService.retentarLote(loteId);
    expect(r.reabertas).toBe(1);
    expect(NotaRepository.buscarPorId(notaId).status).toBe(StatusNota.PENDENTE);
  });
});
