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
    ['Carnes Santacruz Alameda I', opciones('PDV Alameda 2 Carnes Santacruz', 'PDV Alameda 1 Carnes Santacruz'), 'PDV Alameda 1 Carnes Santacruz'],
    ['Carnes Santacruz Alameda I', opciones('PDV Alameda II Carnes Santacruz', 'PDV Alameda I Carnes Santacruz'), 'PDV Alameda I Carnes Santacruz'],
    ['Carnes Santacruz Alameda II', opciones('PDV Alameda I Carnes Santacruz', 'PDV Alameda II Carnes Santacruz'), 'PDV Alameda II Carnes Santacruz'],
    ['Carnes Santacruz Alameda II', opciones('PDV Alameda 1 Carnes Santacruz', 'PDV Alameda 2 Carnes Santacruz'), 'PDV Alameda 2 Carnes Santacruz'],
    ['Carnes Santacruz Alameda I', opciones('PDV Alameda 2 Carnes Santacruz'), null],
    ['Carnes Santacruz Alameda', opciones('PDV Alameda 1 Carnes Santacruz', 'PDV Alameda 2 Carnes Santacruz'), null],
    ['', opciones('Alameda'), null],
  ];
  for (const [punto, esquemas, esperado] of casos) {
    assert.equal(servicio.emparejarEsquemaDrivin(punto, esquemas), esperado, punto);
    assert.equal(esquemaParaPunto(punto, esquemas), esperado ?? '', punto);
  }
});

test('los 15 puntos de Run Errands coinciden con sus esquemas reales', () => {
  const nombres = ['La 93', 'La 70', 'La 43', 'Alameda I', 'Alameda II', 'Olaya', 'San Felipe', 'Centro', 'Simon Bolivar', 'La Granja', 'Concord', 'Malambo', 'Cartagena', 'Bucaramanga', 'Pereira'];
  const esquemas = opciones(...nombres.map((nombre) => `PDV ${nombre} Carnes Santacruz`).reverse());
  for (const nombre of nombres) {
    const esperado = `PDV ${nombre} Carnes Santacruz`;
    assert.equal(servicio.emparejarEsquemaDrivin(`Carnes Santacruz ${nombre}`, esquemas), esperado);
    assert.equal(esquemaParaPunto(`Carnes Santacruz ${nombre}`, esquemas), esperado);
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

test('sincroniza cierres realizados después del día de creación del mandado', async (contexto) => {
  contexto.mock.timers.enable({ apis: ['Date'], now: new Date('2026-12-03T15:00:00Z') });
  const instancia = Object.create(RunErrandsService.prototype);
  const diasConsultados = [];
  let cambios = [];
  instancia.pool = { query: async (sql, params) => {
    if (sql.includes('SELECT id, numero_pedido')) return { rows: [{ id: 'pedido-1', numero_pedido: 'TEST-1', dia: '2026-12-01' }] };
    if (sql.includes('UPDATE run_errands_pedidos')) { cambios = JSON.parse(params[0]); return { rows: [] }; }
    throw new Error('Consulta inesperada');
  } };
  instancia.drivinRequest = async (_metodo, ruta) => {
    const dia = new URLSearchParams(ruta.split('?')[1]).get('start_date');
    diasConsultados.push(dia);
    return { status: 200, text: JSON.stringify({ response: dia === '2026-12-03' ? [{ orders: [{ code: 'TEST-1', customer_status: 'approved' }] }] : [] }) };
  };
  const resultado = await instancia.syncDrivin('2026-12-01', '2026-12-03');
  assert.ok(diasConsultados.includes('2026-12-02'));
  assert.ok(diasConsultados.includes('2026-12-03'));
  assert.deepEqual(resultado, { actualizados: 1 });
  assert.equal(cambios[0].estado, 'ENTREGADO');
  diasConsultados.length = 0;
  cambios = [];
  assert.deepEqual(await instancia.syncDrivin('2026-12-01', '2026-12-01'), { actualizados: 1 });
  assert.ok(diasConsultados.includes('2026-12-03'));
  assert.equal(cambios[0].estado, 'ENTREGADO');
});

test('la caché automática vence a los dos minutos y medio', async (contexto) => {
  contexto.mock.timers.enable({ apis: ['Date'], now: new Date('2026-12-03T15:00:00Z') });
  const instancia = Object.create(RunErrandsService.prototype);
  instancia.sincronizacionesAutomaticas = new Map();
  let llamadas = 0;
  instancia.syncDrivin = async () => ({ actualizados: ++llamadas });
  await instancia.syncDrivinAutomatico('2026-12-01', '2026-12-03');
  contexto.mock.timers.tick(149999);
  await instancia.syncDrivinAutomatico('2026-12-01', '2026-12-03');
  assert.equal(llamadas, 1);
  contexto.mock.timers.tick(1);
  await instancia.syncDrivinAutomatico('2026-12-01', '2026-12-03');
  assert.equal(llamadas, 2);
});