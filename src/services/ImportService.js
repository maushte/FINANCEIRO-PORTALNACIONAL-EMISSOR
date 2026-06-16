/**
 * Importacao de planilhas (.xlsx) -> lote de notas no banco.
 *
 * Fluxo:
 *   1. Le a planilha (primeira aba) e mapeia os cabecalhos para as colunas
 *      conhecidas (ver core/colunas-planilha.js).
 *   2. Valida cada linha com o NotaSchema (zod). Linhas totalmente vazias
 *      sao ignoradas.
 *   3. Se houver QUALQUER erro de validacao, nada e gravado: devolvemos a
 *      lista de erros (linha + campo + mensagem) para o fiscal corrigir.
 *      Isso evita lotes "pela metade", que confundem e quebram idempotencia.
 *   4. Sem erros: cifra as senhas e insere lote + notas em uma transacao.
 */

import ExcelJS from 'exceljs';
import { COLUNAS, PORTITULO } from '../core/colunas-planilha.js';
import { NotaSchema } from '../core/schemas.js';
import { LoteRepository } from '../db/repositories/LoteRepository.js';
import { NotaRepository } from '../db/repositories/NotaRepository.js';
import { montarRegistro } from './NotaService.js';
import { logger } from '../utils/logger.js';

const log = logger.child({ modulo: 'import' });

/** Extrai um valor primitivo de uma celula do exceljs (lida com richText/formula). */
function valorCelula(celula) {
  const v = celula?.value;
  if (v === null || v === undefined) return '';
  if (v instanceof Date) return v;
  if (typeof v === 'object') {
    if ('text' in v) return v.text; // hyperlink/richText simples
    if ('result' in v) return v.result; // formula
    if (Array.isArray(v.richText)) return v.richText.map((p) => p.text).join('');
    return '';
  }
  return v;
}

/**
 * Le o buffer .xlsx e retorna { titulos, linhas }.
 * `linhas` = array de { linhaPlanilha, dados } onde dados e keyed por chave de coluna.
 */
/**
 * Valida a consistencia PERFIL<->CNPJ entre as linhas validas (bijecao):
 *   - todas as linhas de um mesmo PERFIL devem usar o mesmo CNPJ;
 *   - um mesmo CNPJ nao pode aparecer sob PERFIs diferentes.
 * Evita emitir no perfil errado por engano de credencial. Compara o PERFIL de
 * forma case-insensitive (trim + minusculas); o CNPJ ja chega so com digitos.
 * @param {Array<{linhaPlanilha:number, nota:object}>} validas
 * @returns {Array<{linha:number, campo:string, mensagem:string}>}
 */
function validarConsistenciaPerfilCnpj(validas) {
  const cnpjsPorPerfil = new Map(); // perfilKey -> Set(cnpj)
  const perfisPorCnpj = new Map(); // cnpj -> Set(perfilLabel)
  const linhasPorPerfil = new Map(); // perfilKey -> [linha]
  const linhasPorCnpj = new Map(); // cnpj -> [linha]

  for (const { linhaPlanilha, nota } of validas) {
    const perfilKey = String(nota.perfil ?? '').trim().toLowerCase();
    const cnpj = String(nota.cnpj ?? '');
    if (!perfilKey || !cnpj) continue;

    if (!cnpjsPorPerfil.has(perfilKey)) cnpjsPorPerfil.set(perfilKey, new Set());
    cnpjsPorPerfil.get(perfilKey).add(cnpj);
    if (!perfisPorCnpj.has(cnpj)) perfisPorCnpj.set(cnpj, new Set());
    perfisPorCnpj.get(cnpj).add(String(nota.perfil).trim());

    if (!linhasPorPerfil.has(perfilKey)) linhasPorPerfil.set(perfilKey, []);
    linhasPorPerfil.get(perfilKey).push(linhaPlanilha);
    if (!linhasPorCnpj.has(cnpj)) linhasPorCnpj.set(cnpj, []);
    linhasPorCnpj.get(cnpj).push(linhaPlanilha);
  }

  const erros = [];
  for (const [perfilKey, cnpjs] of cnpjsPorPerfil) {
    if (cnpjs.size > 1) {
      for (const linha of linhasPorPerfil.get(perfilKey)) {
        erros.push({
          linha,
          campo: 'perfil',
          mensagem: `PERFIL "${perfilKey}" aparece com mais de um CNPJ (${[...cnpjs].join(', ')}). Use o mesmo CNPJ em todas as linhas do perfil.`,
        });
      }
    }
  }
  for (const [cnpj, perfis] of perfisPorCnpj) {
    if (perfis.size > 1) {
      for (const linha of linhasPorCnpj.get(cnpj)) {
        erros.push({
          linha,
          campo: 'perfil',
          mensagem: `CNPJ ${cnpj} aparece em mais de um PERFIL (${[...perfis].join(', ')}). Cada CNPJ deve ter um unico PERFIL.`,
        });
      }
    }
  }
  return erros;
}

async function lerPlanilha(buffer) {
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(buffer);
  const ws = wb.worksheets[0];
  if (!ws) throw Object.assign(new Error('Planilha sem abas.'), { publico: true, status: 400 });

  // Mapeia coluna do Excel -> definicao de coluna, a partir do cabecalho (linha 1).
  const header = ws.getRow(1);
  const colPorIndice = {};
  const titulosEncontrados = [];
  header.eachCell((celula, col) => {
    const titulo = String(valorCelula(celula)).trim();
    titulosEncontrados.push(titulo);
    const def = PORTITULO[titulo];
    if (def) colPorIndice[col] = def;
  });

  // Confere se ao menos as colunas obrigatorias existem.
  const obrigatorias = COLUNAS.filter((c) => c.obrigatorio).map((c) => c.titulo);
  const faltando = obrigatorias.filter((t) => !titulosEncontrados.includes(t));
  if (faltando.length) {
    throw Object.assign(
      new Error(`Cabecalhos obrigatorios ausentes: ${faltando.join(', ')}. Use a planilha modelo.`),
      { publico: true, status: 400 }
    );
  }

  const linhas = [];
  ws.eachRow((row, numero) => {
    if (numero === 1) return; // cabecalho
    const dados = {};
    let vazia = true;
    for (const [col, def] of Object.entries(colPorIndice)) {
      const valor = valorCelula(row.getCell(Number(col)));
      if (valor !== '' && valor !== null && valor !== undefined) vazia = false;
      dados[def.chave] = valor;
    }
    if (!vazia) linhas.push({ linhaPlanilha: numero, dados });
  });

  return { titulos: titulosEncontrados, linhas };
}

export const ImportService = {
  lerPlanilha,

  /**
   * Importa um buffer .xlsx criando um lote.
   * @returns {{ok: boolean, loteId?: number, total?: number, erros: Array}}
   */
  async importar(buffer, nomeLote) {
    const { linhas } = await lerPlanilha(buffer);

    if (linhas.length === 0) {
      throw Object.assign(new Error('A planilha nao contem nenhuma linha de dados.'), {
        publico: true,
        status: 400,
      });
    }

    const validas = [];
    const erros = [];

    for (const { linhaPlanilha, dados } of linhas) {
      const r = NotaSchema.safeParse(dados);
      if (r.success) {
        validas.push({ linhaPlanilha, nota: r.data });
      } else {
        for (const issue of r.error.issues) {
          erros.push({
            linha: linhaPlanilha,
            campo: issue.path[0] ?? '',
            mensagem: issue.message,
          });
        }
      }
    }

    // Consistencia entre linhas: PERFIL<->CNPJ deve ser uma bijecao.
    if (erros.length === 0) {
      erros.push(...validarConsistenciaPerfilCnpj(validas));
    }

    // Politica: qualquer erro -> nao grava nada.
    if (erros.length) {
      log.warn('Importacao rejeitada: %d erro(s) em %d linha(s).', erros.length, linhas.length);
      return { ok: false, total: linhas.length, validas: validas.length, erros };
    }

    // Tudo valido: cria o lote e insere as notas (senha cifrada).
    const nome = (nomeLote && String(nomeLote).trim()) || `Lote ${new Date().toLocaleString('pt-BR')}`;
    const lote = LoteRepository.criar(nome, validas.length);

    const registros = validas.map(({ linhaPlanilha, nota }) =>
      montarRegistro(nota, { loteId: lote.id, linha: linhaPlanilha })
    );

    NotaRepository.inserirMuitas(registros);
    LoteRepository.recalcularContadores(lote.id);

    log.info('Lote #%d criado com %d nota(s).', lote.id, registros.length);
    return { ok: true, loteId: lote.id, total: registros.length, erros: [] };
  },
};

export default ImportService;
