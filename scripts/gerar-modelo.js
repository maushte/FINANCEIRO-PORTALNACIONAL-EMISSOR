/**
 * Gera o arquivo modelo-planilha.xlsx na raiz do projeto.
 * Uso: npm run modelo
 */

import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { RAIZ_PROJETO } from '../src/config/index.js';
import { gerarModeloBuffer } from '../src/services/ModeloService.js';

const destino = join(RAIZ_PROJETO, 'modelo-planilha.xlsx');
const buffer = await gerarModeloBuffer();
writeFileSync(destino, buffer);
console.log(`Modelo gerado em: ${destino}`);
