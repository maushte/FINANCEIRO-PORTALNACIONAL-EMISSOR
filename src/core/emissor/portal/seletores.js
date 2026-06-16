/**
 * Resolve seletores (vindos de config/portal-selectors.json) em Locators do
 * Playwright. Cada seletor pode ser:
 *
 *   - uma STRING:        "#DataCompetencia"
 *   - uma LISTA (ordem de prioridade): ["xpath=//*[@id='x']", "#x"]
 *
 * Formatos de cada string (deixam o JSON legivel e resiliente):
 *   "label=CPF / CNPJ"        -> page.getByLabel('CPF / CNPJ')
 *   "placeholder=Senha"       -> page.getByPlaceholder('Senha')
 *   "text=Avancar"            -> page.getByText('Avancar')
 *   "role=button:Avancar"     -> page.getByRole('button', { name: 'Avancar' })
 *   "xpath=//..." | "#id ..." -> page.locator(<css/xpath>)
 *
 * Duas formas de consumir a lista:
 *   loc()       -> UM Locator. Para listas, encadeia .or() (casa qualquer um
 *                  dos seletores). Ideal para ESPERAS/leituras.
 *   locadores() -> ARRAY de Locators, na ordem de prioridade. Ideal para ACOES
 *                  com FALLBACK SEQUENCIAL (tenta o primario; se nao der, o
 *                  proximo). Necessario quando primario e fallback casam
 *                  elementos diferentes que coexistem na pagina (ex.: o <i> do
 *                  radio estilizado e o <input> nativo) — caso em que .or()
 *                  violaria o modo strict.
 */

/** Normaliza string|lista em um array de strings limpas (preserva a ordem). */
export function listaSeletores(seletor) {
  const arr = Array.isArray(seletor) ? seletor : [seletor];
  return arr
    .filter((s) => typeof s === 'string' && s.trim())
    .map((s) => s.trim());
}

/** Resolve UMA string de seletor no Locator correspondente. */
function resolverUm(page, s) {
  if (s.startsWith('label=')) return page.getByLabel(s.slice(6).trim());
  if (s.startsWith('placeholder=')) return page.getByPlaceholder(s.slice(12).trim());
  if (s.startsWith('text=')) return page.getByText(s.slice(5).trim());
  if (s.startsWith('role=')) {
    const corpo = s.slice(5).trim();
    const [role, nome] = corpo.split(':');
    return nome
      ? page.getByRole(role.trim(), { name: nome.trim() })
      : page.getByRole(role.trim());
  }
  // "xpath=..." e CSS sao aceitos diretamente por page.locator()
  return page.locator(s);
}

function erroNaoCalibrado(rotulo) {
  return new Error(
    `Seletor nao calibrado${rotulo ? ` ("${rotulo}")` : ''}. ` +
      'Rode "npm run calibrar" e preencha config/portal-selectors.json.'
  );
}

/**
 * Retorna UM Locator. Para listas, encadeia .or() (casa qualquer um dos
 * seletores). Use para waitFor()/leituras. Para acoes com fallback de
 * elementos coexistentes, prefira locadores().
 */
export function loc(page, seletor, { rotulo } = {}) {
  const lista = listaSeletores(seletor);
  if (!lista.length) throw erroNaoCalibrado(rotulo);
  let locator = resolverUm(page, lista[0]);
  for (let i = 1; i < lista.length; i++) {
    locator = locator.or(resolverUm(page, lista[i]));
  }
  return locator;
}

/**
 * Retorna um ARRAY de Locators na ordem de prioridade (primario -> fallbacks).
 * Os helpers de interacao percorrem essa lista para tentar a acao no primeiro
 * seletor que estiver pronto.
 */
export function locadores(page, seletor, { rotulo } = {}) {
  const lista = listaSeletores(seletor);
  if (!lista.length) throw erroNaoCalibrado(rotulo);
  return lista.map((s) => resolverUm(page, s));
}

/** Verifica se um seletor esta preenchido (string nao-vazia ou lista com item). */
export function calibrado(seletor) {
  return listaSeletores(seletor).length > 0;
}

export default { loc, locadores, listaSeletores, calibrado };
