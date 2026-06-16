/**
 * Camada de acesso ao banco (SQLite embutido do Node — node:sqlite).
 *
 * Escolhemos o SQLite nativo do Node para evitar dependencias com
 * compilacao nativa (node-gyp), o que torna a instalacao em maquinas
 * de usuarios leigos muito mais confiavel.
 *
 * Expoe uma unica conexao (singleton) e roda as migrations no boot.
 */

import { DatabaseSync } from 'node:sqlite';
import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { config } from '../config/index.js';
import { logger } from '../utils/logger.js';

const log = logger.child({ modulo: 'db' });

let db = null;

/** Retorna a conexao unica, abrindo-a e migrando na primeira chamada. */
export function obterBanco() {
  if (db) return db;

  mkdirSync(dirname(config.caminhos.arquivoBanco), { recursive: true });
  db = new DatabaseSync(config.caminhos.arquivoBanco);

  // PRAGMAs: WAL melhora concorrencia leitura/escrita; foreign_keys liga FKs.
  db.exec('PRAGMA journal_mode = WAL;');
  db.exec('PRAGMA foreign_keys = ON;');

  migrar(db);
  log.info('Banco de dados pronto em %s', config.caminhos.arquivoBanco);
  return db;
}

/**
 * Migrations idempotentes. Mantemos simples (CREATE TABLE IF NOT EXISTS)
 * porque o schema ainda esta em evolucao inicial.
 */
function migrar(banco) {
  banco.exec(`
    CREATE TABLE IF NOT EXISTS lotes (
      id           INTEGER PRIMARY KEY AUTOINCREMENT,
      nome         TEXT NOT NULL,
      criado_em    TEXT NOT NULL DEFAULT (datetime('now','localtime')),
      status       TEXT NOT NULL DEFAULT 'pendente',
      total        INTEGER NOT NULL DEFAULT 0,
      emitidas     INTEGER NOT NULL DEFAULT 0,
      erros        INTEGER NOT NULL DEFAULT 0
    );

    CREATE TABLE IF NOT EXISTS notas (
      id                   INTEGER PRIMARY KEY AUTOINCREMENT,
      lote_id              INTEGER NOT NULL REFERENCES lotes(id) ON DELETE CASCADE,
      linha                INTEGER NOT NULL,

      -- Perfil do escritorio (matriz/filial) — rotulo de organizacao
      perfil               TEXT,

      -- Dados do cliente / credenciais
      nome_cliente         TEXT NOT NULL,
      cnpj                 TEXT NOT NULL,
      senha_cripto         TEXT NOT NULL,

      -- Regime tributario
      regime_tributario    TEXT,
      aliquota_simples     REAL,

      -- Dados da nota
      tomador              TEXT,
      descricao            TEXT,
      item_ctn             TEXT,
      valor                REAL,
      data_competencia     TEXT,
      municipio_prestacao  TEXT,
      retencao_issqn       TEXT,

      -- Controle de processamento
      status               TEXT NOT NULL DEFAULT 'pendente',
      tentativas           INTEGER NOT NULL DEFAULT 0,
      proxima_tentativa_em TEXT,
      erro_msg             TEXT,

      -- Resultado da emissao
      numero_nfse          TEXT,
      chave_acesso         TEXT,
      pdf_path             TEXT,
      xml_path             TEXT,
      screenshot_path      TEXT,

      atualizado_em        TEXT NOT NULL DEFAULT (datetime('now','localtime'))
    );

    CREATE INDEX IF NOT EXISTS idx_notas_lote   ON notas(lote_id);
    CREATE INDEX IF NOT EXISTS idx_notas_status ON notas(status);
    CREATE INDEX IF NOT EXISTS idx_notas_cnpj   ON notas(cnpj);
  `);

  // Migracoes incrementais idempotentes: bancos criados antes de uma mudanca
  // de schema nao ganham colunas novas via CREATE TABLE IF NOT EXISTS, entao
  // garantimos as colunas necessarias aqui sem perder dados existentes.
  garantirColunas(banco, 'notas', {
    regime_tributario: 'TEXT',
    aliquota_simples: 'REAL',
    perfil: 'TEXT',
  });
}

/**
 * Garante que `tabela` possua as colunas indicadas (nome -> tipo SQL).
 * Adiciona apenas as ausentes via ALTER TABLE. Operacao idempotente.
 */
function garantirColunas(banco, tabela, colunas) {
  const existentes = new Set(
    banco.prepare(`PRAGMA table_info(${tabela})`).all().map((c) => c.name)
  );
  for (const [nome, tipo] of Object.entries(colunas)) {
    if (!existentes.has(nome)) {
      banco.exec(`ALTER TABLE ${tabela} ADD COLUMN ${nome} ${tipo}`);
      log.info('Migracao: coluna %s.%s adicionada.', tabela, nome);
    }
  }
}

/** Fecha a conexao (usado em testes e shutdown). */
export function fecharBanco() {
  if (db) {
    db.close();
    db = null;
  }
}

export default { obterBanco, fecharBanco };
