const assert = require('node:assert/strict');
const path = require('node:path');
const { test } = require('node:test');
require('ts-node').register({ project: path.join(__dirname, '../tsconfig.json'), transpileOnly: true });
const { RunErrandsService } = require('../src/run-errands/run-errands.service');
const { esquemaParaPunto } = require('../../frontend/src/lib/runErrandsApi');

const servicio = Object.create(RunErrandsService.prototype);
const opciones = (...nombres) => nombres.map((name, indice) => ({ code: String(indice), name }));

test('frontend y backend seleccionan el esquema correcto sin confundir puntos', () => {
  const casos = [
    ['Alameda 1', opciones('Alameda 2', 'Ruta Alameda 1', 'Alameda 10'), 'Ruta Alameda 1'],
    ['Alameda 2', opciones('Alameda 1', 'Ruta Alameda 2'), 'Ruta Alameda 2'],
    ['Alameda 1', opciones('Alameda 2', 'Alameda 10'), null],
    ['Alameda', opciones('Alameda 1', 'Alameda 2'), null],
    ['Alameda', opciones('Alameda Norte', 'Alameda Sur'), null],
    ['Alameda', opciones('Alameda Norte', 'ALAMEDA'), 'ALAMEDA'],
    ['Olaya', opciones('Ruta Oláya'), 'Ruta Oláya'],
    ['Alameda 1', opciones('Alameda 11'), null],
    ['', opciones('Alameda'), null],
  ];
  for (const [punto, esquemas, esperado] of casos) {
    assert.equal(servicio.emparejarEsquemaDrivin(punto, esquemas), esperado, punto);
    assert.equal(esquemaParaPunto(punto, esquemas), esperado ?? '', punto);
  }
});

test('sincronización automática comparte peticiones y respeta el intervalo', async () => {
  const instancia = Object.create(RunErrandsService.prototype);
  instancia.sincronizacionesAutomaticas = new Map();
  let llamadas = 0;
  let resolver;
  instancia.syncDrivin = () => { llamadas++; return new Promise((resolve) => { resolver = resolve; }); };
  const primera = instancia.syncDrivinAutomatico('2026-12-01', '2026-12-02');
  const segunda = instancia.syncDrivinAutomatico('2026-12-01', '2026-12-02');
  assert.equal(llamadas, 1);
  resolver({ actualizados: 2 });
  assert.deepEqual(await primera, { actualizados: 2 });
  assert.deepEqual(await segunda, { actualizados: 2 });
  assert.deepEqual(await instancia.syncDrivinAutomatico('2026-12-01', '2026-12-02'), { actualizados: 2 });
  assert.equal(llamadas, 1);
  instancia.sincronizacionesAutomaticas.get('2026-12-01:2026-12-02').hasta = 0;
  const siguiente = instancia.syncDrivinAutomatico('2026-12-01', '2026-12-02');
  assert.equal(llamadas, 2);
  resolver({ actualizados: 1 });
  await siguiente;
});

test('sincronización automática permite reintentar errores y rechaza periodos inválidos', async () => {
  const instancia = Object.create(RunErrandsService.prototype);
  instancia.sincronizacionesAutomaticas = new Map();
  let llamadas = 0;
  instancia.syncDrivin = async () => { llamadas++; if (llamadas === 1) throw new Error('Drivin no disponible'); return { actualizados: 1 }; };
  await assert.rejects(() => instancia.syncDrivinAutomatico('2026-12-01', '2026-12-02'), /Drivin no disponible/);
  assert.deepEqual(await instancia.syncDrivinAutomatico('2026-12-01', '2026-12-02'), { actualizados: 1 });
  for (const [desde, hasta] of [['2026-11-01', '2026-12-02'], ['2026-12-02', '2026-12-01'], ['2026-02-30', '2026-03-01'], [undefined, '2026-12-01']]) {
    await assert.rejects(() => instancia.syncDrivinAutomatico(desde, hasta), /periodo válido/);
  }
});