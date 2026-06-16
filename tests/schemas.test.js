import { describe, it, expect } from 'vitest';
import { NotaSchema } from '../src/core/schemas.js';

const baseSN = {
  perfil: 'Matriz',
  nome_cliente: 'Empresa X',
  cnpj: '11.222.333/0001-81',
  senha: 'segredo',
  regime_tributario: 'SN',
  aliquota_simples: '6,00',
  tomador: '98765432000110',
  municipio_prestacao: 'São Luís/MA',
  item_ctn: '170601',
  descricao: 'Servico de consultoria',
  valor: '1.500,00',
  retencao_issqn: 'Nao',
  data_competencia: '01/06/2026',
};

const baseLP = {
  ...baseSN,
  regime_tributario: 'LP',
  aliquota_simples: '',
};

describe('NotaSchema', () => {
  it('valida e normaliza nota SN correta', () => {
    const r = NotaSchema.safeParse(baseSN);
    expect(r.success).toBe(true);
    expect(r.data.cnpj).toBe('11222333000181');       // so digitos
    expect(r.data.valor).toBe(1500);
    expect(r.data.data_competencia).toBe('2026-06-01');
    expect(r.data.regime_tributario).toBe('SN');
    expect(r.data.aliquota_simples).toBe(6);
    expect(r.data.item_ctn).toBe('170601');
    expect(r.data.municipio_prestacao).toBe('São Luís/MA');
    expect(r.data.retencao_issqn).toBe('Nao');
  });

  it('valida nota LP (aliquota_simples vazia = null)', () => {
    const r = NotaSchema.safeParse(baseLP);
    expect(r.success).toBe(true);
    expect(r.data.regime_tributario).toBe('LP');
    expect(r.data.aliquota_simples).toBe(null);
  });

  it('aceita regime em minusculo (normaliza para maiusculo)', () => {
    const r = NotaSchema.safeParse({ ...baseSN, regime_tributario: 'sn' });
    expect(r.success).toBe(true);
    expect(r.data.regime_tributario).toBe('SN');
  });

  it('acumula erros de campos obrigatorios e formatos', () => {
    const r = NotaSchema.safeParse({
      ...baseSN,
      perfil: '',
      nome_cliente: '',
      cnpj: '111',
      regime_tributario: 'INVALIDO',
      municipio_prestacao: '',
      item_ctn: '',
      retencao_issqn: '',
      valor: 'abc',
    });
    expect(r.success).toBe(false);
    const campos = r.error.issues.map((i) => i.path[0]);
    expect(campos).toContain('perfil');
    expect(campos).toContain('nome_cliente');
    expect(campos).toContain('cnpj');
    expect(campos).toContain('regime_tributario');
    expect(campos).toContain('municipio_prestacao');
    expect(campos).toContain('item_ctn');
    expect(campos).toContain('retencao_issqn');
    expect(campos).toContain('valor');
  });

  it('rejeita valor zero ou negativo', () => {
    expect(NotaSchema.safeParse({ ...baseSN, valor: '0' }).success).toBe(false);
    expect(NotaSchema.safeParse({ ...baseSN, valor: '-5' }).success).toBe(false);
  });

  it('aceita data de competencia vazia (preenchida como hoje na automacao)', () => {
    const r = NotaSchema.safeParse({ ...baseSN, data_competencia: '' });
    expect(r.success).toBe(true);
    expect(r.data.data_competencia).toBe(null);
  });
});
