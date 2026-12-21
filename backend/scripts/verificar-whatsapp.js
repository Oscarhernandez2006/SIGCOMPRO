const assert = require('node:assert/strict');
const path = require('node:path');
const { test } = require('node:test');
require('ts-node').register({ project: path.join(__dirname, '../tsconfig.json'), transpileOnly: true });
const { JwtService } = require('@nestjs/jwt');
const { HttpException } = require('@nestjs/common');
const { WhatsappAuthService } = require('../src/whatsapp/whatsapp-auth.service');
const { WhatsappAuthGuard } = require('../src/whatsapp/whatsapp-auth.guard');
const { WhatsappCatalogoService } = require('../src/whatsapp/whatsapp-catalogo.service');
const { WhatsappClientesService } = require('../src/whatsapp/whatsapp-clientes.service');
const { WhatsappPedidosService } = require('../src/whatsapp/whatsapp-pedidos.service');
const { PedidosService } = require('../src/pedidos/pedidos.service');
const { WhatsappAuthController } = require('../src/whatsapp/whatsapp-auth.controller');
const { WhatsappCatalogoController } = require('../src/whatsapp/whatsapp-catalogo.controller');
const { WhatsappClientesController } = require('../src/whatsapp/whatsapp-clientes.controller');
const { WhatsappPedidosController } = require('../src/whatsapp/whatsapp-pedidos.controller');

function escenario() {
  let clave = 'clave-de-prueba-suficientemente-larga-123456';
  const tokens = new Map();
  const pool = { query: async (sql, params) => {
    if (sql.startsWith('CREATE ')) return { rowCount: 0 };
    if (['BEGIN', 'COMMIT', 'ROLLBACK'].includes(sql)) return { rowCount: 0 };
    if (sql.startsWith('INSERT INTO whatsapp_tokens_renovacion')) { tokens.set(params[0], false); return { rowCount: 1 }; }
    if (sql.includes('UPDATE whatsapp_tokens_renovacion')) {
      if (!tokens.has(params[0]) || tokens.get(params[0])) return { rowCount: 0 };
      tokens.set(params[0], true);
      return { rowCount: 1 };
    }
    throw new Error('Consulta no simulada');
  } };
  pool.connect = async () => ({ query: pool.query, release() {} });
  return { servicio: new WhatsappAuthService(pool, { get: () => clave }, new JwtService()), cambiarClave: (nueva) => { clave = nueva; } };
}

test('emite acceso temporal y renueva una sola vez', async () => {
  const { servicio } = escenario();
  const sesion = await servicio.iniciar('clave-de-prueba-suficientemente-larga-123456');
  servicio.verificarAcceso(sesion.token_acceso);
  const nueva = await servicio.renovar(sesion.token_renovacion);
  servicio.verificarAcceso(nueva.token_acceso);
  await assert.rejects(() => servicio.renovar(sesion.token_renovacion), /ya utilizado/);
  assert.throws(() => servicio.verificarAcceso(sesion.token_renovacion), /inválido/);
});

test('rechaza claves incorrectas y rota tokens al cambiar la clave', async () => {
  const { servicio, cambiarClave } = escenario();
  await assert.rejects(() => servicio.iniciar('incorrecta'), /Credenciales inválidas/);
  const sesion = await servicio.iniciar('clave-de-prueba-suficientemente-larga-123456');
  cambiarClave('otra-clave-de-prueba-suficientemente-larga-987654');
  assert.throws(() => servicio.verificarAcceso(sesion.token_acceso), /inválido/);
  await assert.rejects(() => servicio.renovar(sesion.token_renovacion), /inválido/);
  cambiarClave('corta');
  await assert.rejects(() => servicio.iniciar('corta'), /no configurada/);
});

test('el guard acepta Bearer o X-API-Key y rechaza accesos no autenticados', async () => {
  const { servicio } = escenario();
  const sesion = await servicio.iniciar('clave-de-prueba-suficientemente-larga-123456');
  const guard = new WhatsappAuthGuard(servicio);
  const contexto = (headers) => ({ switchToHttp: () => ({ getRequest: () => ({ header: (nombre) => headers[nombre] }) }) });
  assert.equal(guard.canActivate(contexto({ authorization: `Bearer ${sesion.token_acceso}` })), true);
  assert.equal(guard.canActivate(contexto({ 'x-api-key': 'clave-de-prueba-suficientemente-larga-123456' })), true);
  assert.throws(() => guard.canActivate(contexto({})), /autenticación/);
  assert.throws(() => guard.canActivate(contexto({ authorization: `Bearer ${sesion.token_renovacion}` })), /inválido/);
});

test('la cotización usa precios del punto, convierte libras y no inventa unidades', async () => {
  const consultas = [];
  const pool = { query: async (sql, params) => {
    consultas.push({ sql, params });
    return { rows: [{ id: '1', referencia: '2020', producto: 'Lomo', um: 'KG', precio: '24900', agotado: false }, { id: '2', referencia: '3105', producto: 'Chorizo', um: 'KG', precio: '10000', agotado: false }] };
  } };
  const puntos = { obtener: async () => ({ id: '3', activo: true, lista_precio: 'LISTA-3' }) };
  const catalogo = new WhatsappCatalogoService(pool, puntos, {});
  const resultado = await catalogo.cotizar('3', [{ sku: '2020', cantidad: 3, unidad: 'lb' }, { sku: '3105', cantidad: 6, unidad: 'und' }]);
  assert.equal(resultado.total_aproximado, 37350);
  assert.equal(resultado.items[0].cantidad_kg, 1.5);
  assert.equal(resultado.items[1].calculable, false);
  assert.equal(resultado.items_por_confirmar, 1);
  assert.deepEqual(consultas[0].params, ['LISTA-3', ['2020', '3105']]);
});

test('no cotiza puntos sin lista, productos agotados ni cantidades inválidas', async () => {
  const sinLista = new WhatsappCatalogoService({}, { obtener: async () => ({ id: '1', activo: true, lista_precio: null }) }, {});
  await assert.rejects(() => sinLista.cotizar('1', [{ sku: '1', cantidad: 1, unidad: 'kg' }]), (error) => error.getResponse().error.codigo === 'LISTA_PRECIOS_NO_CONFIGURADA');
  const agotado = new WhatsappCatalogoService({ query: async () => ({ rows: [{ referencia: '1', agotado: true }] }) }, { obtener: async () => ({ id: '1', activo: true, lista_precio: 'L1' }) }, {});
  await assert.rejects(() => agotado.cotizar('1', [{ sku: '1', cantidad: 1, unidad: 'kg' }]), (error) => error.getResponse().error.codigo === 'PRODUCTO_NO_DISPONIBLE');
  await assert.rejects(() => agotado.cotizar('1', [{ sku: '1', cantidad: -1, unidad: 'kg' }]), /cantidad positiva/);
});

test('Google Maps resuelve la dirección y escoge el punto activo más cercano', async (contexto) => {
  contexto.mock.method(globalThis, 'fetch', async (url) => {
    const consulta = new URL(url);
    assert.equal(consulta.searchParams.get('components'), 'country:CO');
    assert.equal(consulta.searchParams.get('address'), 'Calle 93 # 15-10, Bogotá, Colombia');
    return { ok: true, json: async () => ({ status: 'OK', results: [{ formatted_address: 'Calle 93 #15-10, Bogotá', geometry: { location_type: 'ROOFTOP', location: { lat: 4.68, lng: -74.05 } } }] }) };
  });
  const puntos = { listar: async () => [
    { id: '1', activo: true, lat: 4.68, lng: -74.052, codigo: 'P1', nombre: 'Cercano', lista_precio: 'L1' },
    { id: '2', activo: true, lat: 4.72, lng: -74.05, codigo: 'P2', nombre: 'Lejano' },
    { id: '3', activo: false, lat: 4.68, lng: -74.05, nombre: 'Inactivo' },
  ] };
  const catalogo = new WhatsappCatalogoService({}, puntos, {}, { get: () => 'clave-simulada' });
  const resultado = await catalogo.resolver('Calle 93 # 15-10', 'Bogotá');
  assert.equal(resultado.coincidencia, 'exacta');
  assert.equal(resultado.punto_venta.punto_venta_id, '1');
  assert.ok(resultado.distancia_km < 1);
});

test('una ubicación imprecisa no asigna un punto', async (contexto) => {
  contexto.mock.method(globalThis, 'fetch', async () => ({ ok: true, json: async () => ({ status: 'OK', results: [{ partial_match: true, geometry: { location_type: 'APPROXIMATE', location: { lat: 4.68, lng: -74.05 } } }] }) }));
  const catalogo = new WhatsappCatalogoService({}, { listar: async () => { throw new Error('No debe asignar'); } }, {}, { get: () => 'clave-simulada' });
  await assert.rejects(() => catalogo.resolver('Calle 93 # 15-10', 'Bogotá'), (error) => error.getResponse().error.codigo === 'DIRECCION_NO_CONFIRMADA');
});

test('sin Maps se asigna la 93 sin inventar coordenadas ni distancia', async () => {
  const puntos = { listar: async () => [
    { id: '2', codigo: '2CS', nombre: 'Otro', activo: true, dom_valor_base: 9000 },
    { id: '1', codigo: '1CS', nombre: 'La 93', activo: true, lista_precio: 'L1', dom_valor_base: 4000, dom_gratis_desde: 225000 },
  ] };
  const catalogo = new WhatsappCatalogoService({}, puntos, {}, { get: () => '' });
  const resultado = await catalogo.resolver('Calle 93 # 15-10', 'Bogotá');
  assert.equal(resultado.punto_venta.punto_venta_id, '1');
  assert.deepEqual(resultado.ubicacion, { lat: null, lng: null });
  assert.equal(resultado.distancia_km, null);
  assert.equal(resultado.coincidencia, 'predeterminada');
  assert.equal(resultado.tarifa_domicilio.valor, 4000);
  assert.deepEqual(resultado.advertencias, ['GOOGLE_MAPS_NO_CONFIGURADO', 'DOMICILIO_POR_CONFIRMAR']);
});

test('sin Maps se rechaza si el punto 93 no está activo o es ambiguo', async () => {
  for (const puntos of [[], [{ id: '1', codigo: '1CS', activo: false }], [{ id: '1', codigo: '1CS', activo: true }, { id: '9', drivin_localidad: 'La 93', activo: true }]]) {
    const catalogo = new WhatsappCatalogoService({}, { listar: async () => puntos }, {}, { get: () => '' });
    await assert.rejects(() => catalogo.resolver('Calle 93 # 15-10', 'Bogotá'), (error) => error.getResponse().error.codigo === 'PUNTO_PREDETERMINADO_NO_DISPONIBLE');
  }
});

test('búsqueda de cliente normaliza teléfono y no inventa datos ausentes', async () => {
  const cliente = { id: '42', nit_cedula: '12345', nombre: 'Cliente', telefono: '3001234567', correo: null, direccion: null, activo: true };
  const pool = { query: async (sql, params) => {
    if (sql.includes('regexp_replace')) { assert.equal(params[0], '3001234567'); return { rows: [cliente] }; }
    if (sql.includes('FROM whatsapp_direcciones')) return { rows: [] };
    if (sql.includes('SELECT direccion_principal_id')) return { rows: [] };
    if (sql.includes('FROM clientes c LEFT JOIN whatsapp_direcciones')) return { rows: [] };
    if (sql.includes('FROM pedidos')) { assert.match(sql, /data->'whatsapp'->>'canal_origen' = 'whatsapp_ia'/); return { rows: [] }; }
    throw new Error('Consulta no simulada');
  } };
  const resultado = await new WhatsappClientesService(pool).buscar('+57 300 123 4567');
  assert.equal(resultado.existe, true);
  assert.equal(resultado.cliente.telefono_whatsapp, '+573001234567');
  assert.deepEqual(resultado.cliente.datos_faltantes, ['email', 'direccion']);
  assert.equal(resultado.cliente.tipo_documento, null);
});

test('la búsqueda no asigna un teléfono duplicado a un cliente arbitrario', async () => {
  const clientes = new WhatsappClientesService({ query: async () => ({ rows: [{ id: '1' }, { id: '2' }] }) });
  await assert.rejects(() => clientes.buscar('+573001234567'), (error) => error.getStatus() === 409 && error.getResponse().error.codigo === 'CLIENTE_AMBIGUO');
  await assert.rejects(() => clientes.buscar('123'), /celular colombiano/);
});

test('crear cliente confirma ficha, metadatos y dirección en una sola transacción', async () => {
  const operaciones = [];
  const conexion = { query: async (sql, params) => {
    operaciones.push({ sql, params });
    if (sql.includes('SELECT id::text AS id FROM clientes WHERE nit_cedula')) return { rows: [] };
    if (sql.includes('SELECT c.id::text AS id FROM clientes c')) return { rows: [] };
    if (sql.includes('INSERT INTO clientes')) return { rows: [{ id: '42' }] };
    return { rows: [], rowCount: 1 };
  }, release: () => operaciones.push({ sql: 'RELEASE' }) };
  const catalogo = { resolver: async () => ({ ubicacion: { lat: 4.68, lng: -74.05 }, punto_venta: { punto_venta_id: '3', nombre: 'Punto 3' } }) };
  const clientes = new WhatsappClientesService({ connect: async () => conexion }, catalogo);
  const resultado = await clientes.crear({ telefono_whatsapp: '+573001234567', tipo_documento: 'CC', numero_documento: '12345', nombres: 'Cliente',
    direccion: { direccion: 'Calle 93 # 15-10', barrio: 'Centro', ciudad: 'Bogotá', alias: 'Casa', telefono_recibe: '3001234567' } });
  assert.equal(resultado.cliente_id, '42');
  assert.equal(resultado.direccion.punto_venta.punto_venta_id, '3');
  assert.equal(operaciones.filter((operacion) => operacion.sql === 'COMMIT').length, 1);
  assert.ok(operaciones.some((operacion) => operacion.sql.includes('INSERT INTO whatsapp_direcciones') && operacion.params[2] === 'Casa' && operacion.params[7] === '3001234567'));
  assert.equal(operaciones.at(-1).sql, 'RELEASE');
});

test('un documento duplicado revierte la creación sin escribir el cliente', async () => {
  const operaciones = [];
  const conexion = { query: async (sql) => {
    operaciones.push(sql);
    if (sql.includes('SELECT id::text AS id FROM clientes WHERE nit_cedula')) return { rows: [{ id: '9' }] };
    return { rows: [] };
  }, release() {} };
  const clientes = new WhatsappClientesService({ connect: async () => conexion }, { resolver: async () => ({ ubicacion: { lat: 4, lng: -74 }, punto_venta: { nombre: 'Punto' } }) });
  await assert.rejects(() => clientes.crear({ telefono_whatsapp: '+573001234567', tipo_documento: 'CC', numero_documento: '12345', nombres: 'Cliente', direccion: { direccion: 'Calle 1 # 2-3', ciudad: 'Bogotá' } }),
    (error) => error.getResponse().error.codigo === 'DOCUMENTO_YA_REGISTRADO');
  assert.ok(operaciones.includes('ROLLBACK'));
  assert.ok(!operaciones.some((sql) => sql.includes('INSERT INTO clientes')));
});

test('una dirección adicional se guarda con el punto resuelto y el cliente correcto', async () => {
  const operaciones = [];
  const conexion = { query: async (sql, params) => { operaciones.push({ sql, params }); return { rowCount: 1, rows: [] }; }, release() {} };
  const pool = { query: async () => ({ rows: [{ id: '42', activo: true }] }), connect: async () => conexion };
  const catalogo = { resolver: async () => ({ ubicacion: { lat: 4.68, lng: -74.05 }, coincidencia: 'exacta', punto_venta: { punto_venta_id: '3', nombre: 'Punto 3' } }) };
  const servicio = new WhatsappClientesService(pool, catalogo);
  const resultado = await servicio.crearDireccion('42', { direccion: 'Calle 93 # 15-10', barrio: 'Centro', ciudad: 'Bogotá', es_principal: true });
  assert.equal(resultado.punto_venta.punto_venta_id, '3');
  const insert = operaciones.find((operacion) => operacion.sql.includes('INSERT INTO whatsapp_direcciones'));
  assert.equal(insert.params[1], '42');
  assert.equal(insert.params[9], '3');
  assert.ok(operaciones.some((operacion) => operacion.sql.includes('direccion_principal_id')));
  assert.ok(operaciones.some((operacion) => operacion.sql === 'COMMIT'));
});

test('una dirección sin ubicación precisa queda guardada y el error informa su identificador', async () => {
  const operaciones = [];
  const conexion = { query: async (sql, params) => { operaciones.push({ sql, params }); return { rowCount: 1, rows: [] }; }, release() {} };
  const pool = { query: async () => ({ rows: [{ id: '42', activo: true }] }), connect: async () => conexion };
  const servicio = new WhatsappClientesService(pool, { resolver: async () => { throw new HttpException('Sin resultado', 422); } });
  await assert.rejects(() => servicio.crearDireccion('42', { direccion: 'Calle 93 # 15-10', ciudad: 'Bogotá' }), (error) => {
    assert.equal(error.getStatus(), 422);
    assert.equal(error.getResponse().error.detalles.direccion_guardada, true);
    assert.ok(error.getResponse().error.detalles.direccion_id);
    return true;
  });
  assert.ok(operaciones.some((operacion) => operacion.sql === 'COMMIT'));
});

test('no se puede editar ni borrar la dirección de otro cliente', async () => {
  const pool = { query: async (sql) => {
    if (sql.includes('FROM clientes c')) return { rows: [{ id: '42', activo: true, direccion: null }] };
    if (sql.includes('FROM whatsapp_direcciones')) return { rows: [] };
    if (sql.includes('SELECT direccion_principal_id')) return { rows: [] };
    throw new Error('Consulta inesperada');
  } };
  const servicio = new WhatsappClientesService(pool, {});
  await assert.rejects(() => servicio.actualizarDireccion('42', 'direccion-ajena', { indicaciones: 'Puerta lateral' }), /Dirección no encontrada/);
  await assert.rejects(() => servicio.desactivarDireccion('42', 'direccion-ajena'), /Dirección no encontrada/);
});

test('productos por kilo solicitan peso y no aceptan una cantidad en unidades', async () => {
  const pool = { query: async () => ({ rows: [{ id: '2', referencia: '3105', producto: 'Chorizo', um: 'KG', precio: '10000', agotado: false }] }) };
  const catalogo = new WhatsappCatalogoService(pool, { obtener: async () => ({ id: '3', activo: true, lista_precio: 'L3' }) }, {});
  const resultado = await catalogo.cotizar('3', [{ sku: '3105', cantidad: 6, unidad: 'und' }]);
  assert.equal(resultado.items[0].cantidad, 6);
  assert.equal(resultado.items[0].calculable, false);
  assert.match(resultado.items[0].motivo, /solicita la cantidad en kilogramos/);
  assert.equal(resultado.items[0].subtotal_aprox, null);
  assert.equal(resultado.total_aproximado, 0);
  assert.equal(resultado.items_por_confirmar, 1);
  await assert.rejects(() => catalogo.cotizar('3', [{ sku: '3105', cantidad: 6, unidad: 'und', peso_aproximado_kg: 1.5 }]), /Cada producto necesita/);
});

test('crea el pedido en proceso con kilos, tarifa y precios del punto', async () => {
  let guardado;
  const pedidos = { guardar: async (pedido) => { guardado = pedido; return { ...pedido, comanda: '3CS00000001' }; } };
  const clientes = { datosParaPedido: async () => ({ cliente: { id: '42', nit_cedula: '123', nombre: 'Cliente', activo: true },
    direccion: { direccion: 'Calle 1', ciudad: 'Bogotá', telefono_recibe: '3005556677', nombre_recibe: 'Persona receptora' }, ubicacion: { ubicacion: { lat: 4.68, lng: -74.05 },
      punto_venta: { punto_venta_id: '3', codigo: 'P3', nombre: 'Punto', lista_precios_id: 'L3' },
      tarifa_domicilio: { valor: 5000, gratis_desde: 0, gratis_margen: 0 } } }) };
  const catalogo = { cotizar: async () => ({ items: [{ sku: '2020', nombre: 'Lomo', cantidad: 3, unidad: 'lb', cantidad_kg: 1.5, precio_unitario: 10000, subtotal_aprox: 15000, calculable: true }], items_por_confirmar: 0, total_aproximado: 15000 }) };
  const servicio = new WhatsappPedidosService(pedidos, clientes, catalogo);
  const resultado = await servicio.crear({ cliente_id: '42', direccion_id: 'base-42', items: [{ sku: '2020', cantidad: 3, unidad: 'lb' }], metodo_pago: 'Efectivo', punto_venta_id: '4' });
  assert.equal(guardado.estado, 'En proceso');
  assert.equal(guardado.carrito[0].cantidad, 1.5);
  assert.equal(guardado.carrito[0].producto.precio, 10000);
  assert.equal(guardado.cliente.telefono, '3005556677');
  assert.match(guardado.observacion, /Persona receptora/);
  assert.equal(guardado.valorDomicilio, 5000);
  assert.equal(resultado.total_aproximado, 20000);
  assert.deepEqual(resultado.advertencias, ['PUNTO_ASIGNADO_SEGUN_DIRECCION']);
});

test('no guarda un pedido con productos por kilo solicitados en unidades', async () => {
  const pedidos = { guardar: async () => { throw new Error('No debe guardar'); } };
  const clientes = { datosParaPedido: async () => ({ ubicacion: { punto_venta: { punto_venta_id: '3' } } }) };
  const catalogo = { cotizar: async () => ({ items: [{ sku: '2020', calculable: false, motivo: 'Solicita el peso en kilogramos.' }], items_por_confirmar: 1 }) };
  const servicio = new WhatsappPedidosService(pedidos, clientes, catalogo);
  await assert.rejects(() => servicio.crear({ cliente_id: '42', direccion_id: 'base-42', items: [{ sku: '2020', cantidad: 3, unidad: 'und' }], metodo_pago: 'Efectivo' }), (error) => error.getResponse().error.codigo === 'ITEMS_POR_CONFIRMAR');
});

test('solo actualiza método de pago/notas y protege las ediciones concurrentes', async () => {
  let opciones;
  const data = { id: 'pedido-1', estado: 'En proceso', pago: 'Efectivo', observacion: '', punto: { id: '3' }, whatsapp: { cliente_id: '42', items: [] } };
  const pool = { query: async () => ({ rows: [{ data: structuredClone(data), version: '2026-01-01 10:00:00+00' }] }) };
  const pedidos = { guardar: async (_pedido, _usuario, opcionesGuardado) => { opciones = opcionesGuardado; } };
  const servicio = new WhatsappPedidosService(pedidos, {}, {}, pool);
  await servicio.actualizar('pedido-1', { metodo_pago: 'Transferencia', notas_cliente: 'Llamar antes' });
  assert.equal(opciones.versionEsperada, '2026-01-01 10:00:00+00');
  await assert.rejects(() => servicio.actualizar('pedido-1', { estado: 'confirmado' }), /Solo se pueden actualizar/);
});

test('la lista y el detalle se limitan a pedidos de WhatsApp', async () => {
  const consultas = [];
  const pool = { query: async (sql, params) => {
    consultas.push({ sql, params });
    if (sql.includes('COUNT(*) OVER()')) return { rows: [{ data: { id: 'pedido-1', comanda: '3CS1', fecha: 'hoy', estado: 'En proceso', punto: { codigo: 'P3' }, total: 2500 }, total: '1' }] };
    return { rows: [{ data: { id: 'pedido-1', estado: 'En proceso', whatsapp: { cliente_id: '42', items: [] }, trazabilidad: [] }, version: 'v1' }] };
  } };
  const servicio = new WhatsappPedidosService({}, {}, {}, pool);
  assert.equal((await servicio.listar({ cliente_id: '42', limite: '10' })).total, 1);
  assert.match(consultas[0].sql, /data->'whatsapp'->>'canal_origen' = 'whatsapp_ia'/);
  assert.equal(consultas[0].params[0], '42');
  assert.equal((await servicio.obtener('pedido-1')).pedido_id, 'pedido-1');
  await assert.rejects(() => servicio.listar({ otro_filtro: 'x' }), /Filtro no admitido/);
});

test('rechaza la cancelación de un pedido que ya avanzó', async () => {
  const pool = { query: async () => ({ rows: [{ data: { id: 'pedido-1', estado: 'Facturado', whatsapp: {} }, version: 'v1' }] }) };
  const servicio = new WhatsappPedidosService({}, {}, {}, pool);
  await assert.rejects(() => servicio.cancelar('pedido-1', { motivo: 'Cambio de opinión' }), (error) => error.getStatus() === 422 && error.getResponse().error.codigo === 'PEDIDO_NO_EDITABLE');
});

test('las 20 rutas HTTP responden y las 18 de negocio requieren autenticación', async () => {
  const { Module, ValidationPipe } = require('@nestjs/common');
  const { NestFactory } = require('@nestjs/core');
  const { servicio: auth } = escenario();
  const simulado = () => new Proxy({}, { get: (_target, propiedad) => propiedad === 'then' ? undefined : (...args) => ({ metodo: propiedad, args }) });
  class ModuloPrueba {}
  Module({ controllers: [WhatsappAuthController, WhatsappCatalogoController, WhatsappClientesController, WhatsappPedidosController],
    providers: [{ provide: WhatsappAuthService, useValue: auth }, WhatsappAuthGuard,
      { provide: WhatsappCatalogoService, useValue: simulado() }, { provide: WhatsappClientesService, useValue: simulado() },
      { provide: WhatsappPedidosService, useValue: simulado() }] })(ModuloPrueba);
  const app = await NestFactory.create(ModuloPrueba, { logger: false });
  app.setGlobalPrefix('api');
  app.useGlobalPipes(new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true }));
  await app.listen(0, '127.0.0.1');
  const base = `http://127.0.0.1:${app.getHttpServer().address().port}/api/whatsapp/v1`;
  const clave = 'clave-de-prueba-suficientemente-larga-123456';
  const llamada = (ruta, metodo, cuerpo, cabeceras = {}) => fetch(base + ruta, { method: metodo, headers: { 'content-type': 'application/json', ...cabeceras }, ...(cuerpo === undefined ? {} : { body: JSON.stringify(cuerpo) }) });
  try {
    const token = await llamada('/auth/token', 'POST', undefined, { 'x-api-key': clave });
    assert.equal(token.status, 200);
    const sesion = await token.json();
    const refresco = await llamada('/auth/refresh', 'POST', { token_renovacion: sesion.token_renovacion });
    assert.equal(refresco.status, 200);
    assert.equal((await llamada('/auth/refresh', 'POST', { token_renovacion: sesion.token_renovacion })).status, 401);
    const rutas = [
      ['GET', '/clientes?telefono=3001234567', undefined, 'buscar', 200],
      ['GET', '/clientes/42', undefined, 'obtener', 200],
      ['POST', '/clientes', { nombres: 'Cliente' }, 'crear', 201],
      ['PATCH', '/clientes/42', { email: 'cliente@example.com' }, 'actualizarCliente', 200],
      ['GET', '/clientes/42/direcciones', undefined, 'listarDirecciones', 200],
      ['POST', '/clientes/42/direcciones', { direccion: 'Calle 1' }, 'crearDireccion', 201],
      ['PATCH', '/clientes/42/direcciones/d1', { alias: 'Casa' }, 'actualizarDireccion', 200],
      ['DELETE', '/clientes/42/direcciones/d1', undefined, 'desactivarDireccion', 200],
      ['GET', '/puntos-venta', undefined, 'listarPuntos', 200],
      ['GET', '/puntos-venta/resolver?direccion=Calle%201&ciudad=Bogota', undefined, 'resolver', 200],
      ['GET', '/productos?punto_venta_id=3', undefined, 'buscarProductos', 200],
      ['POST', '/cotizaciones', { punto_venta_id: '3', items: [] }, 'cotizar', 200],
      ['POST', '/pedidos', { cliente_id: '42' }, 'crear', 201],
      ['GET', '/pedidos?cliente_id=42', undefined, 'listar', 200],
      ['GET', '/pedidos/p1', undefined, 'obtener', 200],
      ['PATCH', '/pedidos/p1', { metodo_pago: 'Efectivo' }, 'actualizar', 200],
      ['PUT', '/pedidos/p1/items', { items: [] }, 'reemplazarItems', 200],
      ['POST', '/pedidos/p1/cancelar', { motivo: 'Cambio' }, 'cancelar', 200],
    ];
    for (const [metodo, ruta, cuerpo, esperado, estado] of rutas) {
      const sinCredenciales = await llamada(ruta, metodo, cuerpo);
      assert.equal(sinCredenciales.status, 401, `${metodo} ${ruta} sin credenciales`);
      const respuesta = await llamada(ruta, metodo, cuerpo, { authorization: `Bearer ${sesion.token_acceso}` });
      assert.equal(respuesta.status, estado, `${metodo} ${ruta}`);
      assert.equal((await respuesta.json()).metodo, esperado, `${metodo} ${ruta}`);
    }
  } finally { await app.close(); }
});

test('incluye direcciones alternas existentes del cliente', async () => {
  const pool = { query: async (sql) => {
    if (sql.includes('FROM clientes c LEFT JOIN whatsapp_clientes_meta')) return { rows: [{ id: '42', nit_cedula: '12345', direccion: 'Calle 1', ciudad: 'Bogotá', activo: true }] };
    if (sql.includes('FROM whatsapp_direcciones')) return { rows: [] };
    if (sql.includes('SELECT direccion_principal_id')) return { rows: [] };
    if (sql.includes('FROM clientes c LEFT JOIN whatsapp_direcciones')) return { rows: [{ id: '43', direccion: 'Carrera 2', ciudad: 'Bogotá', referencia: 'Casa' }] };
    throw new Error('Consulta inesperada');
  } };
  const resultado = await new WhatsappClientesService(pool, {}).listarDirecciones('42');
  assert.deepEqual(resultado.direcciones.map((direccion) => direccion.direccion_id), ['cliente:42', 'cliente:43']);
  assert.equal(resultado.direcciones[1].direccion, 'Carrera 2');
});

test('lista todos los puntos y conserva su estado activo', async () => {
  const catalogo = new WhatsappCatalogoService({}, { listar: async () => [
    { id: '1', nombre: 'Activo', activo: true }, { id: '2', nombre: 'Inactivo', activo: false },
  ] }, {});
  const resultado = await catalogo.listarPuntos();
  assert.deepEqual(resultado.puntos_venta.map((punto) => [punto.punto_venta_id, punto.activo]), [['1', true], ['2', false]]);
});

test('las operaciones sobre pedidos internos devuelven 404 y no los modifican', async () => {
  const consultas = [];
  const pool = { query: async (sql) => { consultas.push(sql); return { rows: [] }; } };
  const servicio = new WhatsappPedidosService({ guardar: async () => assert.fail('No debe guardar') }, {}, {}, pool);
  for (const operacion of [
    () => servicio.obtener('pedido-interno'),
    () => servicio.actualizar('pedido-interno', { notas_cliente: 'Cambio' }),
    () => servicio.reemplazarItems('pedido-interno', { items: [] }),
    () => servicio.cancelar('pedido-interno', { motivo: 'Cambio' }),
  ]) await assert.rejects(operacion, (error) => error.getStatus() === 404);
  assert.equal(consultas.length, 4);
  assert.ok(consultas.every((sql) => sql.includes("data->'whatsapp'->>'canal_origen' = 'whatsapp_ia'")));
});

test('el detalle refleja los productos actuales del pedido y no una copia antigua', async () => {
  const pool = { query: async () => ({ rows: [{ data: { id: 'p1', carrito: [{ cantidad: 2, producto: { referencia: '2020', producto: 'Lomo', um: 'KG', precio: 12000 } }], whatsapp: { items: [{ cantidad: 1 }] } }, meta: { facturaValor: 25000 }, version: 'v1' }] }) };
  const resultado = await new WhatsappPedidosService({}, {}, {}, pool).obtener('p1');
  assert.equal(resultado.items[0].cantidad_kg, 2);
  assert.equal(resultado.items[0].subtotal_aprox, 24000);
  assert.equal(resultado.total_final, 25000);
});

test('la renovación revierte la transacción si no se puede guardar el token nuevo', async () => {
  const operaciones = [];
  const pool = { query: async () => ({ rowCount: 1 }), connect: async () => ({ query: async (sql) => {
    operaciones.push(sql.split(' ')[0]);
    if (sql.startsWith('UPDATE whatsapp_tokens')) return { rowCount: 1 };
    if (sql.startsWith('INSERT INTO whatsapp_tokens')) throw new Error('Fallo simulado');
    return { rowCount: 0 };
  }, release: () => operaciones.push('RELEASE') }) };
  const auth = new WhatsappAuthService(pool, { get: () => 'clave-de-prueba-suficientemente-larga-123456' }, new JwtService());
  const sesion = await auth.iniciar('clave-de-prueba-suficientemente-larga-123456');
  await assert.rejects(() => auth.renovar(sesion.token_renovacion), /Fallo simulado/);
  assert.deepEqual(operaciones, ['BEGIN', 'UPDATE', 'INSERT', 'ROLLBACK', 'RELEASE']);
});

test('una dirección alterna se edita en su ficha y se desactiva solo para WhatsApp', async () => {
  const operaciones = [];
  const conexion = { query: async (sql, params) => { operaciones.push({ sql, params }); return { rowCount: 1, rows: [] }; }, release() {} };
  const pool = { connect: async () => conexion, query: async (sql) => {
    if (sql.includes('FROM clientes c LEFT JOIN whatsapp_clientes_meta')) return { rows: [{ id: '42', nit_cedula: '12345', direccion: 'Calle 1', ciudad: 'Bogotá', activo: true }] };
    if (sql.includes('FROM whatsapp_direcciones')) return { rows: [] };
    if (sql.includes('SELECT direccion_principal_id')) return { rows: [] };
    if (sql.includes('FROM clientes c LEFT JOIN whatsapp_direcciones')) return { rows: [{ id: '43', direccion: 'Carrera 2', ciudad: 'Bogotá', referencia: null }] };
    throw new Error('Consulta inesperada');
  } };
  const servicio = new WhatsappClientesService(pool, {});
  await servicio.actualizarDireccion('42', 'cliente:43', { indicaciones: 'Puerta lateral' });
  const actualizacion = operaciones.find((operacion) => operacion.sql.includes('UPDATE clientes SET direccion'));
  assert.equal(actualizacion.params[0], '43');
  assert.equal(actualizacion.params[13], '42');
  await servicio.desactivarDireccion('42', 'cliente:43');
  assert.ok(operaciones.some((operacion) => operacion.sql.includes('INSERT INTO whatsapp_direcciones') && operacion.sql.includes('activa = false')));
  assert.ok(!operaciones.some((operacion) => /UPDATE clientes SET activo/i.test(operacion.sql)));
});

test('el servicio central conserva el origen del bot e impide asignarlo a pedidos internos', async () => {
  let anterior;
  let guardado;
  const conexion = { query: async (sql, params) => {
    if (sql.includes('SELECT consecutivo, data, meta')) return { rowCount: 1, rows: [{ consecutivo: 1, data: anterior, meta: {}, version: 'v1' }] };
    if (sql.includes('INSERT INTO pedidos')) { guardado = JSON.parse(params[6]); return { rowCount: 1 }; }
    return { rowCount: 1, rows: [] };
  }, release() {} };
  const servicio = new PedidosService({ connect: async () => conexion }, {}, {}, {}, {});
  const base = { id: 'pedido-1', fecha: '2026-12-21T12:00:00Z', estado: 'En proceso', carrito: [] };
  anterior = { ...base, whatsapp: { canal_origen: 'whatsapp_ia', cliente_id: '42' } };
  await servicio.guardar({ ...base });
  assert.equal(guardado.whatsapp.canal_origen, 'whatsapp_ia');
  anterior = { ...base };
  await servicio.guardar({ ...base, whatsapp: { canal_origen: 'whatsapp_ia' } });
  assert.equal(guardado.whatsapp, undefined);
  await assert.rejects(() => servicio.guardar({ ...base, whatsapp: { canal_origen: 'whatsapp_ia' } }, undefined, { integracionWhatsapp: true }), (error) => error.getStatus() === 403);
});

test('el refresco conserva dirección y teléfono de recepción de pedidos del bot', async () => {
  const pool = { query: async () => ({ rows: [{ nit_cedula: '123', nombre: 'Cliente', direccion: 'Dirección principal', telefono: '3000000000' }] }) };
  const servicio = new PedidosService(pool, {}, {}, {}, {});
  const pedidos = [
    { cliente: { nit_cedula: '123', direccion: 'Dirección alterna', telefono: '3111111111' }, whatsapp: { canal_origen: 'whatsapp_ia' } },
    { cliente: { nit_cedula: '123', direccion: 'Anterior', telefono: '3222222222' } },
  ];
  await servicio.refrescarClientes(pedidos);
  assert.equal(pedidos[0].cliente.direccion, 'Dirección alterna');
  assert.equal(pedidos[0].cliente.telefono, '3111111111');
  assert.equal(pedidos[1].cliente.direccion, 'Dirección principal');
  assert.equal(pedidos[1].cliente.telefono, '3000000000');
});

test('reemplaza productos y cancela el pedido del bot con la versión consultada', async () => {
  let data = { id: 'pedido-1', estado: 'En proceso', punto: { id: '3' }, carrito: [], total: 0,
    whatsapp: { canal_origen: 'whatsapp_ia', tarifa_domicilio: { valor: 5000, gratis_desde: 20000, gratis_margen: 0 } } };
  const pool = { query: async () => ({ rows: [{ data: structuredClone(data), meta: {}, version: 'v1' }] }) };
  const pedidos = { guardar: async (actualizado, _usuario, opciones) => {
    assert.equal(opciones.versionEsperada, 'v1');
    assert.equal(opciones.integracionWhatsapp, true);
    data = structuredClone(actualizado);
  } };
  const catalogo = { cotizar: async () => ({ items: [{ sku: '2020', nombre: 'Lomo', cantidad: 2, unidad: 'kg', cantidad_kg: 2, precio_unitario: 12000, calculable: true }], items_por_confirmar: 0, total_aproximado: 24000 }) };
  const servicio = new WhatsappPedidosService(pedidos, {}, catalogo, pool);
  const actualizado = await servicio.reemplazarItems('pedido-1', { items: [{ sku: '2020', cantidad: 2, unidad: 'kg' }] });
  assert.equal(actualizado.total_aproximado, 24000);
  assert.equal(data.valorDomicilio, 0);
  assert.equal(actualizado.items[0].cantidad_kg, 2);
  assert.deepEqual(await servicio.cancelar('pedido-1', { motivo: 'Cambio', cancelado_por: 'cliente' }), { pedido_id: 'pedido-1', estado: 'cancelado' });
  assert.equal(data.anulado, true);
  assert.equal(data.motivo, 'Cambio');
});

test('productos se buscan en la lista configurada del punto', async () => {
  let listaBuscada;
  const puntos = { obtener: async () => ({ id: '3', activo: true, lista_precio: 'L3' }) };
  const productos = { listar: async (lista, consulta) => {
    listaBuscada = [lista, consulta];
    return [{ id: '1', referencia: '2020', producto: 'Lomo', um: 'KG', precio: 12000, agotado: false }];
  } };
  const resultado = await new WhatsappCatalogoService({}, puntos, productos).buscarProductos('3', 'Lomo', '5');
  assert.deepEqual(listaBuscada, ['L3', 'Lomo']);
  assert.equal(resultado.productos[0].precio, 12000);
  assert.equal(resultado.productos[0].disponible_en_punto, true);
});

test('el pedido sin Maps conserva la advertencia y no inventa coordenadas', async () => {
  const catalogo = new WhatsappCatalogoService({}, { listar: async () => [{ id: '1', codigo: '1CS', nombre: 'La 93', activo: true, lista_precio: 'L1', dom_valor_base: 4000 }] }, {}, { get: () => '' });
  const ubicacion = await catalogo.resolver('Calle 93 # 15-10', 'Bogotá');
  const clientes = { datosParaPedido: async () => ({ cliente: { id: '42', nit_cedula: '123', nombre: 'Cliente' }, direccion: { direccion: 'Calle 93 # 15-10', ciudad: 'Bogotá' }, ubicacion }) };
  const precios = { cotizar: async () => ({ items: [{ sku: '2020', nombre: 'Lomo', cantidad: 1, unidad: 'kg', cantidad_kg: 1, precio_unitario: 10000, calculable: true }], items_por_confirmar: 0, total_aproximado: 10000 }) };
  let guardado;
  const servicio = new WhatsappPedidosService({ guardar: async (pedido) => { guardado = pedido; return pedido; } }, clientes, precios);
  const resultado = await servicio.crear({ cliente_id: '42', direccion_id: 'cliente:42', metodo_pago: 'Efectivo', items: [{ sku: '2020', cantidad: 1, unidad: 'kg' }] });
  assert.equal(guardado.cliente.lat, null);
  assert.equal(guardado.cliente.lng, null);
  assert.match(guardado.observacion, /domicilio por confirmar/);
  assert.deepEqual(resultado.advertencias, ['GOOGLE_MAPS_NO_CONFIGURADO', 'DOMICILIO_POR_CONFIRMAR']);
});

test('una nueva dirección comunica que se asignó la 93 por defecto', async () => {
  const conexion = { query: async () => ({ rowCount: 1, rows: [] }), release() {} };
  const pool = { query: async () => ({ rows: [{ id: '42', activo: true }] }), connect: async () => conexion };
  const catalogo = new WhatsappCatalogoService({}, { listar: async () => [{ id: '1', codigo: '1CS', nombre: 'La 93', activo: true }] }, {}, { get: () => '' });
  const servicio = new WhatsappClientesService(pool, catalogo);
  const resultado = await servicio.crearDireccion('42', { direccion: 'Calle 93 # 15-10', ciudad: 'Bogotá' });
  assert.equal(resultado.coincidencia, 'predeterminada');
  assert.deepEqual(resultado.advertencias, ['GOOGLE_MAPS_NO_CONFIGURADO', 'DOMICILIO_POR_CONFIRMAR']);
});

test('sin Maps identifica la 93 por su nombre cuando no tiene código', async () => {
  const catalogo = new WhatsappCatalogoService({}, { listar: async () => [{ id: '1', nombre: 'PDV Carnes Santacruz La 93', activo: true }] }, {}, { get: () => '' });
  assert.equal((await catalogo.resolver('Calle 93 # 15-10', 'Bogotá')).punto_venta.punto_venta_id, '1');
});