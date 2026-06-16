import { describe, it, expect } from 'vitest';
import { apenasDigitos, cnpjValido, parseValor, normalizarData } from '../src/utils/validacao.js';

describe('apenasDigitos', () => {
  it('remove pontuacao', () => {
    expect(apenasDigitos('12.345.678/0001-95')).toBe('12345678000195');
  });
  it('lida com nulo', () => {
    expect(apenasDigitos(null)).toBe('');
  });
});

describe('cnpjValido', () => {
  it('aceita CNPJ valido com e sem pontuacao', () => {
    expect(cnpjValido('11.222.333/0001-81')).toBe(true);
    expect(cnpjValido('11222333000181')).toBe(true);
  });
  it('rejeita DV incorreto', () => {
    expect(cnpjValido('11.222.333/0001-00')).toBe(false);
  });
  it('rejeita tamanho errado e digitos repetidos', () => {
    expect(cnpjValido('123')).toBe(false);
    expect(cnpjValido('00000000000000')).toBe(false);
  });
});

describe('parseValor', () => {
  it('interpreta formato BR e numerico', () => {
    expect(parseValor('1.500,00')).toBe(1500);
    expect(parseValor('1234,56')).toBe(1234.56);
    expect(parseValor('1234.56')).toBe(1234.56);
    expect(parseValor('R$ 10,00')).toBe(10);
    expect(parseValor(250)).toBe(250);
  });
  it('retorna NaN para invalido/vazio', () => {
    expect(Number.isNaN(parseValor('abc'))).toBe(true);
    expect(Number.isNaN(parseValor(''))).toBe(true);
  });
});

describe('normalizarData', () => {
  it('converte dd/mm/aaaa para ISO', () => {
    expect(normalizarData('01/06/2026')).toBe('2026-06-01');
  });
  it('aceita ISO e Date', () => {
    expect(normalizarData('2026-06-01')).toBe('2026-06-01');
    expect(normalizarData(new Date(Date.UTC(2026, 5, 1)))).toBe('2026-06-01');
  });
  it('vazio -> null; invalido -> undefined', () => {
    expect(normalizarData('')).toBe(null);
    expect(normalizarData('32/13/2026')).toBe(undefined);
    expect(normalizarData('xx/yy/zzzz')).toBe(undefined);
  });
});
