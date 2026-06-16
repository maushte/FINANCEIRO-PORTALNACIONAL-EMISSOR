/**
 * Schemas de validacao (zod) para os dados importados da planilha.
 *
 * A entrada e um objeto "cru" com chaves = campos do banco (ja mapeados a
 * partir dos cabecalhos). A saida e um objeto normalizado e pronto para
 * persistir (exceto a senha, que sera cifrada no servico).
 */

import { z } from 'zod';
import { cnpjValido, parseValor, normalizarData, apenasDigitos } from '../utils/validacao.js';

const texto = z
  .any()
  .transform((v) => (v === undefined || v === null ? '' : String(v).trim()));

/** Regimes aceitos (case-insensitive). */
const REGIMES_VALIDOS = ['SN', 'LP'];

export const NotaSchema = z
  .object({
    perfil: texto,
    nome_cliente: texto,
    cnpj: texto,
    senha: texto,
    regime_tributario: texto,
    aliquota_simples: z.any(),
    tomador: texto,
    municipio_prestacao: texto,
    item_ctn: texto,
    descricao: texto,
    valor: z.any(),
    retencao_issqn: texto,
    data_competencia: z.any(),
  })
  .superRefine((dados, ctx) => {
    if (!dados.perfil)
      ctx.addIssue({ code: 'custom', path: ['perfil'], message: 'PERFIL e obrigatorio (ex.: Matriz, Filial Centro)' });

    if (!dados.nome_cliente)
      ctx.addIssue({ code: 'custom', path: ['nome_cliente'], message: 'CLIENTE e obrigatorio' });

    if (!dados.cnpj)
      ctx.addIssue({ code: 'custom', path: ['cnpj'], message: 'CNPJ e obrigatorio' });
    else if (!cnpjValido(dados.cnpj))
      ctx.addIssue({ code: 'custom', path: ['cnpj'], message: 'CNPJ invalido (verifique os digitos)' });

    if (!dados.senha)
      ctx.addIssue({ code: 'custom', path: ['senha'], message: 'SENHA e obrigatoria' });

    const regime = (dados.regime_tributario || '').toUpperCase();
    if (!regime)
      ctx.addIssue({ code: 'custom', path: ['regime_tributario'], message: 'REGIME e obrigatorio (SN ou LP)' });
    else if (!REGIMES_VALIDOS.includes(regime))
      ctx.addIssue({ code: 'custom', path: ['regime_tributario'], message: `REGIME invalido: "${dados.regime_tributario}". Use SN ou LP` });

    if (!dados.tomador)
      ctx.addIssue({ code: 'custom', path: ['tomador'], message: 'TOMADOR e obrigatorio' });

    if (!dados.municipio_prestacao)
      ctx.addIssue({ code: 'custom', path: ['municipio_prestacao'], message: 'MUNICIPIO e obrigatorio (ex.: Sao Luis/MA)' });

    if (!dados.retencao_issqn)
      ctx.addIssue({ code: 'custom', path: ['retencao_issqn'], message: 'RETENCAO_ISSQN e obrigatorio (Sim ou Nao)' });

    if (!dados.item_ctn)
      ctx.addIssue({ code: 'custom', path: ['item_ctn'], message: 'ITEM_CTN (Codigo de Tributacao Nacional) e obrigatorio' });

    if (!dados.descricao)
      ctx.addIssue({ code: 'custom', path: ['descricao'], message: 'DESCRICAO e obrigatoria' });

    const valor = parseValor(dados.valor);
    if (Number.isNaN(valor))
      ctx.addIssue({ code: 'custom', path: ['valor'], message: 'VALOR invalido (ex.: 1500,00)' });
    else if (valor <= 0)
      ctx.addIssue({ code: 'custom', path: ['valor'], message: 'VALOR deve ser maior que zero' });

    // Aliquota SN: se informada, deve ser numerica e positiva
    if (dados.aliquota_simples != null && dados.aliquota_simples !== '') {
      const aliq = parseValor(dados.aliquota_simples);
      if (Number.isNaN(aliq) || aliq <= 0)
        ctx.addIssue({ code: 'custom', path: ['aliquota_simples'], message: 'ALIQUOTA_SN invalida (ex.: 6,00)' });
    }

    const data = normalizarData(dados.data_competencia);
    if (data === undefined)
      ctx.addIssue({ code: 'custom', path: ['data_competencia'], message: 'DATA_COMPETENCIA invalida (use dd/mm/aaaa)' });
  })
  .transform((dados) => {
    const aliqRaw = parseValor(dados.aliquota_simples);
    return {
      perfil: dados.perfil,
      nome_cliente: dados.nome_cliente,
      cnpj: apenasDigitos(dados.cnpj),
      senha: dados.senha,
      regime_tributario: (dados.regime_tributario || 'SN').toUpperCase(),
      aliquota_simples: Number.isFinite(aliqRaw) && aliqRaw > 0 ? aliqRaw : null,
      tomador: dados.tomador,
      municipio_prestacao: dados.municipio_prestacao || null,
      item_ctn: dados.item_ctn || null,
      descricao: dados.descricao,
      valor: parseValor(dados.valor),
      retencao_issqn: dados.retencao_issqn || null,
      data_competencia: normalizarData(dados.data_competencia),
    };
  });

export default { NotaSchema };
