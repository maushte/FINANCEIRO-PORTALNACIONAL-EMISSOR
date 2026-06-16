/**
 * Rotas de nota individual — download de arquivo (PDF / XML / screenshot).
 */

import { existsSync } from 'node:fs';
import { basename } from 'node:path';
import { Router } from 'express';
import { NotaRepository } from '../../db/repositories/NotaRepository.js';
import { NotaService } from '../../services/NotaService.js';
import { erroPublico } from '../middlewares/errorHandler.js';

const CAMPO_ARQUIVO = { pdf: 'pdf_path', xml: 'xml_path', png: 'screenshot_path' };

/** Remove campos sensiveis/internos antes de devolver ao cliente. */
function notaPublica(n) {
  if (!n) return n;
  const { senha_cripto, ...resto } = n;
  return resto;
}

export function criarRotasNotas() {
  const router = Router();

  // Emissao avulsa (formulario individual). Cria um lote de 1 nota.
  router.post('/', (req, res, next) => {
    try {
      const { nomeLote, ...payload } = req.body ?? {};
      const resultado = NotaService.emitirIndividual(payload, nomeLote);
      res.status(201).json({ ok: true, ...resultado });
    } catch (e) {
      next(e);
    }
  });

  // Reprocessa uma nota que terminou em erro.
  router.post('/:id/retentar', (req, res, next) => {
    try {
      const resultado = NotaService.retentarNota(Number(req.params.id));
      res.json({ ok: true, ...resultado });
    } catch (e) {
      next(e);
    }
  });

  // Detalhe de uma nota (sem dados sensiveis).
  router.get('/:id', (req, res, next) => {
    try {
      const nota = NotaRepository.buscarPorId(Number(req.params.id));
      if (!nota) throw erroPublico('Nota nao encontrada.', 404);
      res.json(notaPublica(nota));
    } catch (e) {
      next(e);
    }
  });

  router.get('/:id/arquivo/:tipo', (req, res, next) => {
    try {
      const tipo = req.params.tipo;
      const campo = CAMPO_ARQUIVO[tipo];
      if (!campo) throw erroPublico('Tipo de arquivo invalido (use pdf, xml ou png).');

      const nota = NotaRepository.buscarPorId(Number(req.params.id));
      if (!nota) throw erroPublico('Nota nao encontrada.', 404);

      const caminho = nota[campo];
      if (!caminho || !existsSync(caminho)) {
        throw erroPublico('Arquivo ainda nao disponivel para esta nota.', 404);
      }
      res.download(caminho, basename(caminho));
    } catch (e) {
      next(e);
    }
  });

  return router;
}

export default criarRotasNotas;
