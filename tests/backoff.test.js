import { describe, it, expect } from 'vitest';
import { calcularBackoffMs } from '../src/core/queue/backoff.js';

const fila = { backoffInicialMs: 5000, backoffFatorMultiplicador: 2, backoffMaxMs: 60000 };

describe('calcularBackoffMs', () => {
  it('cresce exponencialmente a partir da 1a tentativa', () => {
    expect(calcularBackoffMs(1, fila)).toBe(5000);
    expect(calcularBackoffMs(2, fila)).toBe(10000);
    expect(calcularBackoffMs(3, fila)).toBe(20000);
    expect(calcularBackoffMs(4, fila)).toBe(40000);
  });
  it('respeita o teto', () => {
    expect(calcularBackoffMs(10, fila)).toBe(60000);
  });
});
