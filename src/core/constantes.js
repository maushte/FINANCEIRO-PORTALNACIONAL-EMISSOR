/** Estados possiveis de uma nota dentro do pipeline de emissao. */
export const StatusNota = Object.freeze({
  PENDENTE: 'pendente',
  PROCESSANDO: 'processando',
  EMITIDA: 'emitida',
  EMITIDA_AVISO: 'emitida_aviso', // LEGADO: era emitida com download pendente. Build emissor-only nao produz mais este estado; mantido por compatibilidade da interface.
  SIMULADA: 'simulada', // percorreu tudo e parou antes de emitir (modo simulacao)
  ERRO: 'erro',
});

/** Estados possiveis de um lote. */
export const StatusLote = Object.freeze({
  PENDENTE: 'pendente',
  PROCESSANDO: 'processando',
  CONCLUIDO: 'concluido',
  CONCLUIDO_COM_ERROS: 'concluido_com_erros',
});

/** Modos de operacao do robo. */
export const Modo = Object.freeze({
  SIMULACAO: 'simulacao',
  PRODUCAO: 'producao',
});
