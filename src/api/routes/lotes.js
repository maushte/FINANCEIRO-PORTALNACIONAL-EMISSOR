/**
 * Rotas de lotes, importacao e modelo da planilha.
 *
 * Upload: para evitar dependencias de parsing multipart, o frontend envia o
 * .xlsx como corpo binario bruto (Content-Type application/octet-stream) e o
 * nome do lote via querystring (?nome=). O express.raw entrega req.body como
 * Buffer.
 */

import { Router } from 'express';
import ExcelJS from 'exceljs';
import { ImportService } from '../../services/ImportService.js';
import { NotaService } from '../../services/NotaService.js';
import { gerarModeloBuffer } from '../../services/ModeloService.js';
import { LoteRepository } from '../../db/repositories/LoteRepository.js';
import { NotaRepository } from '../../db/repositories/NotaRepository.js';
import { erroPublico } from '../middlewares/errorHandler.js';

const TIPOS_XLSX = [
  'application/octet-stream',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  'application/vnd.ms-excel',
];

/** Remove campos sensiveis/internos de uma nota antes de enviar ao cliente. */
function notaPublica(n) {
  const { senha_cripto, ...resto } = n;
  return resto;
}

export function criarRotasLotes(express) {
  const router = Router();

  // Download do modelo de planilha (gerado em memoria).
  router.get('/modelo', async (req, res, next) => {
    try {
      const buffer = await gerarModeloBuffer();
      res.setHeader(
        'Content-Type',
        'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
      );
      res.setHeader('Content-Disposition', 'attachment; filename="modelo-planilha.xlsx"');
      res.send(buffer);
    } catch (e) {
      next(e);
    }
  });

  // Importacao de uma planilha (corpo binario bruto).
  router.post(
    '/importar',
    express.raw({ type: TIPOS_XLSX, limit: '25mb' }),
    async (req, res, next) => {
      try {
        if (!req.body || !req.body.length) {
          throw erroPublico('Nenhum arquivo recebido. Selecione uma planilha .xlsx.');
        }
        const resultado = await ImportService.importar(req.body, req.query.nome);
        // 422: planilha recebida mas com erros de validacao.
        res.status(resultado.ok ? 201 : 422).json(resultado);
      } catch (e) {
        next(e);
      }
    }
  );

  // Lista de lotes (paginada). ?pagina=1&tamanho=10
  router.get('/', (req, res) => {
    const pagina = Number(req.query.pagina) || 1;
    const tamanho = Number(req.query.tamanho) || 10;
    res.json(LoteRepository.listarPaginado({ pagina, tamanho }));
  });

  // Detalhe de um lote + suas notas.
  router.get('/:id', (req, res, next) => {
    try {
      const id = Number(req.params.id);
      const lote = LoteRepository.buscarPorId(id);
      if (!lote) throw erroPublico('Lote nao encontrado.', 404);
      const notas = NotaRepository.listarPorLote(id).map(notaPublica);
      res.json({ lote, notas });
    } catch (e) {
      next(e);
    }
  });

  // Reprocessa todas as notas com erro de um lote.
  router.post('/:id/retentar', (req, res, next) => {
    try {
      const resultado = NotaService.retentarLote(Number(req.params.id));
      res.json({ ok: true, ...resultado });
    } catch (e) {
      next(e);
    }
  });

  // Download dos resultados do lote como planilha Excel (todas as notas + status).
  router.get('/:id/resultados', async (req, res, next) => {
    try {
      const id = Number(req.params.id);
      const lote = LoteRepository.buscarPorId(id);
      if (!lote) throw erroPublico('Lote nao encontrado.', 404);

      const notas = NotaRepository.listarPorLote(id);

      const wb = new ExcelJS.Workbook();
      const ws = wb.addWorksheet('Resultados');

      // Cabecalho
      ws.addRow(['Linha', 'Perfil', 'Cliente', 'CNPJ', 'Tomador', 'Valor (R$)', 'STATUS', 'Nº NFS-e', 'Chave de Acesso', 'Detalhe do Erro']);
      const linhaHeader = ws.getRow(1);
      linhaHeader.font = { bold: true };
      linhaHeader.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFD9E1F2' } };

      for (const n of notas) {
        // STATUS descritivo: inclui o motivo direto na celula quando e erro.
        let statusTexto;
        if (n.status === 'emitida' || n.status === 'emitida_aviso') {
          statusTexto = n.numero_nfse ? `EMITIDA (Nº ${n.numero_nfse})` : 'EMITIDA';
        } else if (n.status === 'erro') {
          const motivo = n.erro_msg ? String(n.erro_msg).slice(0, 120) : 'Falha desconhecida';
          statusTexto = `ERRO: ${motivo}`;
        } else if (n.status === 'simulada') {
          statusTexto = 'SIMULADA';
        } else if (n.status === 'processando') {
          statusTexto = 'PROCESSANDO';
        } else {
          statusTexto = 'NA FILA';
        }

        const row = ws.addRow([
          n.linha,
          n.perfil || '',
          n.nome_cliente || '',
          n.cnpj || '',
          n.tomador || '',
          n.valor != null ? Number(n.valor).toFixed(2).replace('.', ',') : '',
          statusTexto,
          n.numero_nfse || '',
          n.chave_acesso || '',
          n.erro_msg || '',
        ]);

        // Fundo colorido na celula de STATUS para leitura rapida.
        const celStatus = row.getCell(7);
        if (n.status === 'emitida' || n.status === 'emitida_aviso') {
          celStatus.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFC6EFCE' } };
          celStatus.font = { color: { argb: 'FF375623' } };
        } else if (n.status === 'erro') {
          celStatus.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFFFC7CE' } };
          celStatus.font = { color: { argb: 'FF9C0006' } };
        } else if (n.status === 'simulada') {
          celStatus.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFDDEBF7' } };
          celStatus.font = { color: { argb: 'FF1F3864' } };
        }
      }

      ws.columns = [
        { width: 8 },   // Linha
        { width: 16 },  // Perfil
        { width: 28 },  // Cliente
        { width: 18 },  // CNPJ
        { width: 18 },  // Tomador
        { width: 14 },  // Valor
        { width: 45 },  // STATUS (largo para caber o motivo do erro)
        { width: 14 },  // Nº NFS-e
        { width: 55 },  // Chave de Acesso
        { width: 60 },  // Detalhe do Erro (mensagem completa)
      ];

      const buffer = Buffer.from(await wb.xlsx.writeBuffer());
      const slug = String(lote.nome || `lote-${id}`)
        .replace(/[^\w\s-]/g, '')
        .trim()
        .replace(/\s+/g, '-')
        .slice(0, 40) || `lote-${id}`;

      res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
      res.setHeader('Content-Disposition', `attachment; filename="resultados-${slug}.xlsx"`);
      res.send(buffer);
    } catch (e) {
      next(e);
    }
  });

  return router;
}

export default criarRotasLotes;
