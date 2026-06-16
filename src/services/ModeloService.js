/**
 * Gera a planilha-modelo (.xlsx) que o fiscal preenche.
 *
 * Usa as COLUNAS como fonte unica: cabecalho, linha de exemplo e uma aba
 * "Instrucoes" explicando cada campo. Retorna um Buffer (serve para salvar
 * em disco no script ou para enviar pela rota de download).
 */

import ExcelJS from 'exceljs';
import { COLUNAS, EXEMPLOS } from '../core/colunas-planilha.js';

const AZUL = 'FF1351B4';

export async function gerarModeloBuffer() {
  const wb = new ExcelJS.Workbook();
  wb.creator = 'Emissor de NFS-e';
  wb.created = new Date();

  // --- Aba de dados ---
  const ws = wb.addWorksheet('Notas');
  ws.columns = COLUNAS.map((c) => ({
    header: c.titulo,
    key: c.chave,
    width: Math.max(14, c.titulo.length + 4),
  }));

  const header = ws.getRow(1);
  header.font = { bold: true, color: { argb: 'FFFFFFFF' } };
  header.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: AZUL } };
  header.alignment = { vertical: 'middle', horizontal: 'center' };
  header.height = 22;

  // Linhas de exemplo (a partir da linha 2) — demonstram "varias notas por perfil".
  for (const exemplo of EXEMPLOS) {
    ws.addRow(Object.fromEntries(COLUNAS.map((c) => [c.chave, exemplo[c.chave] ?? ''])));
  }
  for (let r = 2; r <= 1 + EXEMPLOS.length; r++) {
    ws.getRow(r).font = { italic: true, color: { argb: 'FF888888' } };
  }

  // Listas suspensas (data validation) nas colunas de valores fixos.
  const colDe = (chave) => COLUNAS.findIndex((c) => c.chave === chave) + 1;
  const listaValidacao = (formula) => ({
    type: 'list',
    allowBlank: true,
    formulae: [formula],
    showErrorMessage: true,
    errorStyle: 'warning',
    error: 'Use um dos valores da lista.',
  });
  const idxRegime = colDe('regime_tributario');
  const idxRetencao = colDe('retencao_issqn');
  for (let r = 2; r <= 500; r++) {
    if (idxRegime > 0) ws.getCell(r, idxRegime).dataValidation = listaValidacao('"SN,LP"');
    if (idxRetencao > 0) ws.getCell(r, idxRetencao).dataValidation = listaValidacao('"Sim,Nao"');
  }

  ws.views = [{ state: 'frozen', ySplit: 1 }];
  ws.autoFilter = { from: 'A1', to: { row: 1, column: COLUNAS.length } };

  // --- Aba de instrucoes ---
  const wi = wb.addWorksheet('Instrucoes');
  wi.columns = [
    { header: 'COLUNA', key: 'titulo', width: 24 },
    { header: 'OBRIGATORIO', key: 'obrig', width: 14 },
    { header: 'COMO PREENCHER', key: 'ajuda', width: 70 },
  ];
  const hi = wi.getRow(1);
  hi.font = { bold: true, color: { argb: 'FFFFFFFF' } };
  hi.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: AZUL } };

  for (const c of COLUNAS) {
    wi.addRow({ titulo: c.titulo, obrig: c.obrigatorio ? 'Sim' : 'Nao', ajuda: c.ajuda });
  }

  // Bloco "COMO USAR O PERFIL" — reforca o conceito de varias notas por perfil.
  wi.addRow({});
  const tituloPerfil = wi.addRow({ titulo: 'COMO USAR O PERFIL' });
  tituloPerfil.font = { bold: true, color: { argb: AZUL } };
  for (const linha of [
    'Cada linha da aba "Notas" e uma nota fiscal (um tomador/cliente).',
    'Para emitir varias notas no mesmo escritorio, repita PERFIL + CNPJ + SENHA e troque TOMADOR/VALOR.',
    'Todas as linhas com o mesmo PERFIL devem usar o MESMO CNPJ/SENHA — senao a importacao e recusada.',
    'O robo faz UM login por perfil e emite as notas daquele perfil na mesma sessao.',
  ]) {
    wi.addRow({ titulo: `• ${linha}` });
  }

  const buffer = await wb.xlsx.writeBuffer();
  return Buffer.from(buffer);
}

export default { gerarModeloBuffer };
