/**
 * Fonte unica de verdade das colunas da planilha de importacao.
 *
 * Tanto o gerador do modelo (.xlsx) quanto o servico de importacao usam
 * esta lista. Assim, cabecalho, ordem, obrigatoriedade e textos de ajuda
 * ficam definidos em UM lugar so.
 *
 * `chave`      -> nome do campo no banco (tabela notas)
 * `titulo`     -> cabecalho exibido na planilha (o que o fiscal ve)
 * `obrigatorio`-> se a coluna nao pode ficar vazia
 * `tipo`       -> usado pela validacao (texto | cnpj | senha | valor | data)
 * `exemplo`    -> valor de exemplo na linha-modelo
 * `ajuda`      -> explicacao curta (vai para a aba "Instrucoes")
 */
export const COLUNAS = Object.freeze([

  // ── Perfil do escritorio (matriz/filial) ────────────────────────────────────
  {
    chave: 'perfil',
    titulo: 'PERFIL',
    obrigatorio: true,
    tipo: 'texto',
    exemplo: 'Matriz',
    ajuda: 'Identifica o perfil do escritorio (ex.: Matriz, Filial Centro). Organiza o arquivo por escritorio. REGRA: todas as linhas do mesmo PERFIL devem usar o mesmo CNPJ/SENHA (e vice-versa), senao a importacao e rejeitada.',
  },

  // ── Identificacao e acesso ──────────────────────────────────────────────────
  {
    chave: 'nome_cliente',
    titulo: 'CLIENTE',
    obrigatorio: true,
    tipo: 'texto',
    exemplo: 'Empresa Exemplo LTDA',
    ajuda: 'Nome interno do cliente. Apenas identificacao no sistema; nao vai na nota.',
  },
  {
    chave: 'cnpj',
    titulo: 'CNPJ',
    obrigatorio: true,
    tipo: 'cnpj',
    exemplo: '12.345.678/0001-95',
    ajuda: 'CNPJ do prestador usado para login no Portal Nacional. Pode ter pontuacao.',
  },
  {
    chave: 'senha',
    titulo: 'SENHA',
    obrigatorio: true,
    tipo: 'senha',
    exemplo: 'senhaDoPortal',
    ajuda: 'Senha de acesso ao Portal Nacional. Guardada de forma criptografada.',
  },

  // ── Regime tributario ───────────────────────────────────────────────────────
  {
    chave: 'regime_tributario',
    titulo: 'REGIME',
    obrigatorio: true,
    tipo: 'texto',
    exemplo: 'SN',
    ajuda: 'Regime da empresa: SN = Simples Nacional / LP = Lucro Presumido (nao optante). Determina o preenchimento de PIS/COFINS e tributos aproximados no portal.',
  },
  {
    chave: 'aliquota_simples',
    titulo: 'ALIQUOTA_SN',
    obrigatorio: false,
    tipo: 'valor',
    exemplo: '6,00',
    ajuda: 'Aliquota do Simples Nacional em % (ex.: 6,00). Apenas para REGIME=SN. Se vazio usa 6,00 como padrao.',
  },

  // ── Passo 1 — Tomador ───────────────────────────────────────────────────────
  {
    chave: 'tomador',
    titulo: 'TOMADOR',
    obrigatorio: true,
    tipo: 'texto',
    exemplo: '98.765.432/0001-10',
    ajuda: 'CPF ou CNPJ do tomador do servico (quem recebe a nota). O portal pesquisa os dados pelo CNPJ automaticamente.',
  },

  // ── Passo 2 — Servico ───────────────────────────────────────────────────────
  {
    chave: 'municipio_prestacao',
    titulo: 'MUNICIPIO',
    obrigatorio: true,
    tipo: 'texto',
    exemplo: 'São Luís/MA',
    ajuda: 'Municipio onde o servico foi prestado — use o mesmo formato do portal (ex.: Sao Luis/MA). Se vazio, usa o municipio do prestador.',
  },
  {
    chave: 'item_ctn',
    titulo: 'ITEM_CTN',
    obrigatorio: true,
    tipo: 'texto',
    exemplo: '170601',
    ajuda: 'Codigo de Tributacao Nacional do servico — OBRIGATORIO. Use apenas os digitos (ex.: 170601 = Propaganda e publicidade, 010500 = Consultoria). O portal exibe a descricao completa apos busca.',
  },
  {
    chave: 'descricao',
    titulo: 'DESCRICAO',
    obrigatorio: true,
    tipo: 'texto',
    exemplo: 'Servico de consultoria em tecnologia da informacao',
    ajuda: 'Descricao detalhada do servico que vai na nota fiscal.',
  },

  // ── Passo 3 — Valores ───────────────────────────────────────────────────────
  {
    chave: 'valor',
    titulo: 'VALOR',
    obrigatorio: true,
    tipo: 'valor',
    exemplo: '1500,00',
    ajuda: 'Valor do servico em reais. Use virgula como separador decimal (ex.: 1500,00).',
  },
  {
    chave: 'retencao_issqn',
    titulo: 'RETENCAO_ISSQN',
    obrigatorio: true,
    tipo: 'texto',
    exemplo: 'Nao',
    ajuda: 'Ha retencao do ISSQN pelo tomador? Use: Sim ou Nao (padrao). Alguns tomadores (ex.: orgaos publicos) fazem retencao.',
  },

  // ── Competencia ─────────────────────────────────────────────────────────────
  {
    chave: 'data_competencia',
    titulo: 'DATA_COMPETENCIA',
    obrigatorio: false,
    tipo: 'data',
    exemplo: '01/06/2026',
    ajuda: 'Data de competencia da nota (dd/mm/aaaa). Se vazio, usa a data de hoje automaticamente.',
  },
]);

/**
 * Linhas de exemplo da planilha-modelo (keyed por `chave`). Demonstram o padrao
 * "varias notas por perfil": dois clientes no perfil Matriz (mesmo CNPJ/SENHA,
 * tomadores/valores diferentes) e um cliente numa Filial (outro CNPJ/SENHA).
 * Sao apenas exemplos — os CNPJs servem de ilustracao do formato.
 */
export const EXEMPLOS = Object.freeze([
  {
    perfil: 'Matriz',
    nome_cliente: 'Cliente A LTDA',
    cnpj: '12.345.678/0001-95',
    senha: 'senhaDaMatriz',
    regime_tributario: 'SN',
    aliquota_simples: '6,00',
    tomador: '11.222.333/0001-81',
    municipio_prestacao: 'São Luís/MA',
    item_ctn: '170601',
    descricao: 'Honorarios contabeis - competencia 06/2026',
    valor: '900,00',
    retencao_issqn: 'Nao',
    data_competencia: '01/06/2026',
  },
  {
    perfil: 'Matriz',
    nome_cliente: 'Cliente B ME',
    cnpj: '12.345.678/0001-95',
    senha: 'senhaDaMatriz',
    regime_tributario: 'SN',
    aliquota_simples: '6,00',
    tomador: '44.555.666/0001-72',
    municipio_prestacao: 'São Luís/MA',
    item_ctn: '170601',
    descricao: 'Honorarios contabeis - competencia 06/2026',
    valor: '750,00',
    retencao_issqn: 'Nao',
    data_competencia: '01/06/2026',
  },
  {
    perfil: 'Filial Centro',
    nome_cliente: 'Cliente C SA',
    cnpj: '12.345.678/0002-76',
    senha: 'senhaDaFilial',
    regime_tributario: 'LP',
    aliquota_simples: '',
    tomador: '77.888.999/0001-63',
    municipio_prestacao: 'São Luís/MA',
    item_ctn: '170601',
    descricao: 'Honorarios contabeis - competencia 06/2026',
    valor: '1.200,00',
    retencao_issqn: 'Nao',
    data_competencia: '01/06/2026',
  },
]);

/** Cabecalhos na ordem da planilha. */
export const TITULOS = COLUNAS.map((c) => c.titulo);

/** Mapa titulo->coluna para resolver cabecalhos lidos do arquivo. */
export const PORTITULO = Object.freeze(
  Object.fromEntries(COLUNAS.map((c) => [c.titulo, c]))
);

export default COLUNAS;
