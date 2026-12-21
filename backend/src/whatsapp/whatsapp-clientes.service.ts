import { BadRequestException, HttpException, Inject, Injectable, NotFoundException, OnModuleInit } from '@nestjs/common';
import { Pool } from 'pg';
import { PG_POOL } from '../database/database.module';
import { isEmail } from 'class-validator';
import { randomUUID } from 'node:crypto';
import { WhatsappCatalogoService } from './whatsapp-catalogo.service';

interface ClienteExterno {
  id: string;
  nit_cedula: string | null;
  nombre: string | null;
  apellidos: string | null;
  direccion: string | null;
  referencia: string | null;
  barrio: string | null;
  ciudad: string | null;
  telefono: string | null;
  correo: string | null;
  punto_venta: string | null;
  activo: boolean;
  horeca: boolean;
  fundacion: boolean;
  no_confiable: boolean;
  tipo_documento: string | null;
  telefono_whatsapp: string | null;
  razon_social: string | null;
  metodo_pago_preferido: string | null;
  contacto_nombres: string | null;
  contacto_apellidos: string | null;
}

function telefonoColombiano(valor: unknown): string {
  if (typeof valor !== 'string' || valor.length > 30 || !/^[+\d\s().-]+$/.test(valor)) throw new BadRequestException('El teléfono no es válido.');
  let digitos = valor.replace(/\D/g, '');
  if (digitos.length === 12 && digitos.startsWith('57')) digitos = digitos.slice(2);
  if (!/^3\d{9}$/.test(digitos)) throw new BadRequestException('Indica un celular colombiano de diez dígitos.');
  return digitos;
}

interface DireccionEntrada {
  alias?: string;
  direccion?: string;
  barrio?: string;
  ciudad?: string;
  indicaciones?: string;
  telefono_recibe?: string | null;
  nombre_recibe?: string | null;
  es_principal?: boolean;
}

interface ClienteEntrada {
  telefono_whatsapp?: string;
  tipo_documento?: string;
  numero_documento?: string;
  nombres?: string;
  apellidos?: string;
  razon_social?: string | null;
  email?: string | null;
  metodo_pago_preferido?: string | null;
  direccion?: DireccionEntrada;
  origen?: string;
  conversacion_id?: string | number;
}

interface ClienteActualizacion {
  nombres?: string;
  apellidos?: string | null;
  razon_social?: string | null;
  email?: string | null;
  metodo_pago_preferido?: string | null;
  direccion_principal_id?: string;
}

function textoOpcional(valor: unknown, maximo: number, nombre: string): string | null {
  if (valor == null || valor === '') return null;
  if (typeof valor !== 'string' || valor.trim().length > maximo) throw new BadRequestException(`${nombre} no es válido.`);
  return valor.trim() || null;
}

function direccionValida(datos: DireccionEntrada | undefined): asserts datos is DireccionEntrada & { direccion: string; ciudad: string } {
  if (!datos || typeof datos !== 'object' || Array.isArray(datos) || typeof datos.direccion !== 'string' || datos.direccion.trim().length < 5 || datos.direccion.length > 255 || typeof datos.ciudad !== 'string' || !datos.ciudad.trim() || datos.ciudad.length > 120) throw new BadRequestException('La dirección y ciudad son obligatorias.');
  textoOpcional(datos.alias, 120, 'El alias');
  textoOpcional(datos.barrio, 120, 'El barrio');
  textoOpcional(datos.indicaciones, 255, 'Las indicaciones');
  textoOpcional(datos.telefono_recibe, 40, 'El teléfono de recepción');
  textoOpcional(datos.nombre_recibe, 255, 'El nombre de recepción');
  if (datos.es_principal !== undefined && typeof datos.es_principal !== 'boolean') throw new BadRequestException('es_principal debe ser booleano.');
}

@Injectable()
export class WhatsappClientesService implements OnModuleInit {
  constructor(@Inject(PG_POOL) private readonly pool: Pool, private readonly catalogo: WhatsappCatalogoService) {}

  async onModuleInit() {
    await this.pool.query(`CREATE TABLE IF NOT EXISTS whatsapp_clientes_meta (
      cliente_id text PRIMARY KEY, tipo_documento text, telefono_whatsapp text UNIQUE,
      razon_social text, metodo_pago_preferido text, direccion_principal_id text,
      contacto_nombres text, contacto_apellidos text, origen text, conversacion_id text,
      direccion_base_activa boolean NOT NULL DEFAULT true
    )`);
    await this.pool.query('ALTER TABLE whatsapp_clientes_meta ADD COLUMN IF NOT EXISTS direccion_base_activa boolean NOT NULL DEFAULT true');
    await this.pool.query(`CREATE TABLE IF NOT EXISTS whatsapp_direcciones (
      id text PRIMARY KEY, cliente_id text NOT NULL, alias text, direccion text NOT NULL,
      barrio text, ciudad text NOT NULL, indicaciones text, telefono_recibe text, nombre_recibe text,
      punto_venta_id text, lat double precision, lng double precision, activa boolean NOT NULL DEFAULT true,
      ultimo_uso timestamptz, creado_en timestamptz NOT NULL DEFAULT now()
    )`);
    await this.pool.query('CREATE INDEX IF NOT EXISTS whatsapp_direcciones_cliente_idx ON whatsapp_direcciones(cliente_id)');
  }

  private seleccion = `SELECT c.id::text AS id, c.nit_cedula, c.nombre, c.apellidos, c.direccion, c.referencia,
    c.barrio, c.ciudad, c.telefono, c.correo, c.punto_venta, c.activo, c.horeca, c.fundacion, c.no_confiable,
    m.tipo_documento, m.telefono_whatsapp, m.razon_social, m.metodo_pago_preferido, m.contacto_nombres, m.contacto_apellidos
    FROM clientes c LEFT JOIN whatsapp_clientes_meta m ON m.cliente_id = c.id::text`;

  async buscar(telefono: unknown, tipo: unknown, documento: unknown) {
    const porTelefono = telefono !== undefined && telefono !== '';
    const porDocumento = tipo !== undefined || documento !== undefined;
    if (porTelefono === porDocumento) throw new BadRequestException('Indica teléfono o tipo y número de documento.');
    let rows: ClienteExterno[];
    if (porTelefono) {
      const celular = telefonoColombiano(telefono);
      const resultado = await this.pool.query<ClienteExterno>(`${this.seleccion}
        WHERE m.telefono_whatsapp = $1 OR regexp_replace(COALESCE(c.telefono, ''), '[^0-9]', '', 'g') = ANY($2::text[])
        ORDER BY c.activo DESC, c.id LIMIT 3`, [celular, [celular, `57${celular}`]]);
      rows = resultado.rows;
    } else {
      if (typeof tipo !== 'string' || !/^[A-Za-z]{2,20}$/.test(tipo.trim()) || typeof documento !== 'string' || !documento.trim() || documento.length > 40) throw new BadRequestException('El tipo y número de documento son obligatorios.');
      const resultado = await this.pool.query<ClienteExterno>(`${this.seleccion}
        WHERE c.nit_cedula = $1 AND (m.tipo_documento IS NULL OR m.tipo_documento = $2) ORDER BY c.id LIMIT 2`, [documento.trim(), tipo.trim().toUpperCase()]);
      rows = resultado.rows;
    }
    if (rows.length > 1) throw new HttpException({ error: { codigo: 'CLIENTE_AMBIGUO', mensaje: 'Hay más de un cliente con esos datos; busca por documento o solicita revisión.', detalles: { cliente_ids: rows.map((row) => row.id) } } }, 409);
    if (!rows.length) return { existe: false, cliente: null };
    return { existe: true, cliente: await this.formatear(rows[0], false) };
  }

  private async cliente(id: string): Promise<ClienteExterno> {
    if (typeof id !== 'string' || !id.trim() || id.length > 100) throw new BadRequestException('Identificador de cliente inválido.');
    const resultado = await this.pool.query<ClienteExterno>(`${this.seleccion} WHERE c.id::text = $1 LIMIT 1`, [id]);
    if (!resultado.rows[0]) throw new NotFoundException('Cliente no encontrado.');
    return resultado.rows[0];
  }

  private async direccionesCliente(cliente: ClienteExterno) {
    const resultado = await this.pool.query<{ id: string; alias: string | null; direccion: string; barrio: string | null; ciudad: string; indicaciones: string | null; telefono_recibe: string | null; nombre_recibe: string | null; punto_venta_id: string | null; punto_codigo: string | null; punto_nombre: string | null; ultimo_uso: string | null }>(
      `SELECT d.id, d.alias, d.direccion, d.barrio, d.ciudad, d.indicaciones, d.telefono_recibe, d.nombre_recibe,
              d.punto_venta_id, p.codigo AS punto_codigo, p.nombre AS punto_nombre, d.ultimo_uso
         FROM whatsapp_direcciones d LEFT JOIN puntos_venta p ON p.id::text = d.punto_venta_id AND p.activo = true
        WHERE d.cliente_id = $1 AND d.activa = true ORDER BY d.creado_en`, [cliente.id],
    );
    const principal = await this.pool.query<{ direccion_principal_id: string | null; direccion_base_activa: boolean }>('SELECT direccion_principal_id, direccion_base_activa FROM whatsapp_clientes_meta WHERE cliente_id = $1', [cliente.id]);
    const baseActiva = principal.rows[0]?.direccion_base_activa !== false;
    const principalId = principal.rows[0]?.direccion_principal_id ?? (baseActiva ? `cliente:${cliente.id}` : null);
    const metaBase = resultado.rows.find((direccion) => direccion.id === `cliente:${cliente.id}`);
    const base = cliente.direccion && baseActiva ? [{ direccion_id: `cliente:${cliente.id}`, alias: metaBase?.alias ?? 'Principal', direccion: cliente.direccion,
      barrio: cliente.barrio, ciudad: cliente.ciudad, indicaciones: cliente.referencia, telefono_recibe: metaBase?.telefono_recibe ?? null,
      nombre_recibe: metaBase?.nombre_recibe ?? null, es_principal: principalId === `cliente:${cliente.id}`,
      punto_venta: metaBase?.punto_nombre ? { punto_venta_id: metaBase.punto_venta_id, codigo: metaBase.punto_codigo, nombre: metaBase.punto_nombre } : null,
      ultimo_uso: metaBase?.ultimo_uso ?? null }] : [];
    const alternas = cliente.nit_cedula ? await this.pool.query<{ id: string; direccion: string; barrio: string | null; ciudad: string | null; referencia: string | null; telefono: string | null; punto_venta_id: string | null; punto_codigo: string | null; punto_nombre: string | null; alias: string | null; telefono_recibe: string | null; nombre_recibe: string | null; ultimo_uso: string | null }>(
      `SELECT c.id::text AS id, c.direccion, c.barrio, c.ciudad, c.referencia, c.telefono,
              p.id::text AS punto_venta_id, p.codigo AS punto_codigo, p.nombre AS punto_nombre,
              d.alias, d.telefono_recibe, d.nombre_recibe, d.ultimo_uso
         FROM clientes c LEFT JOIN whatsapp_direcciones d ON d.id = 'cliente:' || c.id::text AND d.cliente_id = $1
         LEFT JOIN puntos_venta p ON p.nombre = c.punto_venta AND p.activo = true
        WHERE left(c.nit_cedula, length($2) + 1) = $2 || '-'
          AND substr(c.nit_cedula, length($2) + 2) ~ '^[0-9]+$'
          AND c.activo = true AND c.direccion IS NOT NULL AND COALESCE(d.activa, true)
        ORDER BY c.id`, [cliente.id, cliente.nit_cedula.trim()],
    ) : { rows: [] };
    const idsAlternas = new Set(alternas.rows.map((direccion) => `cliente:${direccion.id}`));
    return [...base, ...alternas.rows.map((direccion) => ({ direccion_id: `cliente:${direccion.id}`, alias: direccion.alias ?? 'Alterna',
      direccion: direccion.direccion, barrio: direccion.barrio, ciudad: direccion.ciudad, indicaciones: direccion.referencia,
      telefono_recibe: direccion.telefono_recibe ?? direccion.telefono, nombre_recibe: direccion.nombre_recibe,
      es_principal: principalId === `cliente:${direccion.id}`,
      punto_venta: direccion.punto_nombre ? { punto_venta_id: direccion.punto_venta_id, codigo: direccion.punto_codigo, nombre: direccion.punto_nombre } : null,
      ultimo_uso: direccion.ultimo_uso })), ...resultado.rows.filter((direccion) => direccion.id !== `cliente:${cliente.id}` && !idsAlternas.has(direccion.id) && !direccion.id.startsWith('cliente:')).map((direccion) => ({ direccion_id: direccion.id, alias: direccion.alias,
      direccion: direccion.direccion, barrio: direccion.barrio, ciudad: direccion.ciudad, indicaciones: direccion.indicaciones,
      telefono_recibe: direccion.telefono_recibe, nombre_recibe: direccion.nombre_recibe, es_principal: principalId === direccion.id,
      punto_venta: direccion.punto_nombre ? { punto_venta_id: direccion.punto_venta_id, codigo: direccion.punto_codigo, nombre: direccion.punto_nombre } : null,
      ultimo_uso: direccion.ultimo_uso }))];
  }

  private async formatear(cliente: ClienteExterno, incluirDirecciones: boolean) {
    const direcciones = await this.direccionesCliente(cliente);
    const ultimo = await this.pool.query<{ id: string; comanda: string | null; fecha: string | null; estado: string | null }>(
      `SELECT id, data->>'comanda' AS comanda, fecha, estado FROM pedidos
        WHERE jsonb_typeof(data->'whatsapp') = 'object' AND data->'whatsapp'->>'canal_origen' = 'whatsapp_ia'
          AND data->'whatsapp'->>'cliente_id' = $1
        ORDER BY fecha DESC NULLS LAST LIMIT 1`, [cliente.id],
    );
    const celular = cliente.telefono_whatsapp ?? cliente.telefono?.replace(/\D/g, '') ?? null;
    const faltantes = [!cliente.correo && 'email', !cliente.nit_cedula && 'numero_documento', !direcciones.length && 'direccion'].filter(Boolean);
    return { cliente_id: cliente.id, telefono_whatsapp: celular ? (celular.startsWith('57') && celular.length === 12 ? `+${celular}` : `+57${celular}`) : null,
      tipo_documento: cliente.tipo_documento ?? null, numero_documento: cliente.nit_cedula, nombres: cliente.contacto_nombres ?? cliente.nombre,
      apellidos: cliente.contacto_apellidos ?? cliente.apellidos, razon_social: cliente.razon_social ?? null, email: cliente.correo,
      metodo_pago_preferido: cliente.metodo_pago_preferido, activo: cliente.activo,
      direccion_principal: direcciones.find((direccion) => direccion.es_principal) ?? null,
      total_direcciones: direcciones.length, ultimo_pedido: ultimo.rows[0] ? { pedido_id: ultimo.rows[0].id, numero: ultimo.rows[0].comanda, fecha: ultimo.rows[0].fecha, estado: ultimo.rows[0].estado } : null,
      datos_faltantes: faltantes, ...(incluirDirecciones ? { direcciones } : {}) };
  }

  async obtener(id: string) { return this.formatear(await this.cliente(id), true); }

  async listarDirecciones(id: string) {
    const cliente = await this.cliente(id);
    return { cliente_id: cliente.id, direcciones: await this.direccionesCliente(cliente) };
  }

  async datosParaPedido(id: string, direccionId: string) {
    const cliente = await this.cliente(id);
    if (!cliente.activo) throw new HttpException({ error: { codigo: 'CLIENTE_INACTIVO', mensaje: 'El cliente está inactivo.' } }, 422);
    if (cliente.no_confiable) throw new HttpException({ error: { codigo: 'CLIENTE_NO_CONFIABLE', mensaje: 'Este cliente requiere revisión antes de crear un pedido.' } }, 422);
    const direccion = (await this.direccionesCliente(cliente)).find((item) => item.direccion_id === direccionId);
    if (!direccion) throw new NotFoundException('Dirección no encontrada para el cliente.');
    if (!direccion.ciudad) throw new HttpException({ error: { codigo: 'DIRECCION_INCOMPLETA', mensaje: 'La dirección necesita una ciudad para asignar el punto.' } }, 422);
    const ubicacion = await this.catalogo.resolver(direccion.direccion, direccion.ciudad);
    return { cliente, direccion, ubicacion };
  }

  async actualizarCliente(id: string, datos: ClienteActualizacion) {
    if (!datos || typeof datos !== 'object' || Array.isArray(datos)) throw new BadRequestException('Datos de cliente inválidos.');
    const campos = Object.keys(datos);
    const permitidos = ['nombres', 'apellidos', 'razon_social', 'email', 'metodo_pago_preferido', 'direccion_principal_id'];
    if (!campos.length || campos.some((campo) => !permitidos.includes(campo))) throw new BadRequestException('Hay campos no permitidos o no se indicó ningún cambio.');
    const previo = await this.cliente(id);
    if (!previo.activo) throw new HttpException({ error: { codigo: 'CLIENTE_INACTIVO', mensaje: 'El cliente está inactivo.' } }, 422);
    const nombres = datos.nombres === undefined ? undefined : textoOpcional(datos.nombres, 255, 'El nombre');
    const apellidos = datos.apellidos === undefined ? undefined : textoOpcional(datos.apellidos, 255, 'Los apellidos');
    const razon = datos.razon_social === undefined ? undefined : textoOpcional(datos.razon_social, 255, 'La razón social');
    const correo = datos.email === undefined ? undefined : textoOpcional(datos.email, 120, 'El correo');
    if (correo && !isEmail(correo)) throw new BadRequestException('El correo no es válido.');
    if (nombres === null && !razon && !previo.razon_social) throw new BadRequestException('El nombre es obligatorio.');
    const metodo = datos.metodo_pago_preferido === undefined ? undefined : textoOpcional(datos.metodo_pago_preferido, 80, 'El método de pago');
    if (datos.direccion_principal_id !== undefined) {
      if (typeof datos.direccion_principal_id !== 'string' || !(await this.direccionesCliente(previo)).some((direccion) => direccion.direccion_id === datos.direccion_principal_id)) throw new NotFoundException('Dirección no encontrada para el cliente.');
    }
    const conexion = await this.pool.connect();
    try {
      await conexion.query('BEGIN');
      const sets: string[] = [];
      const valores: unknown[] = [];
      const cambiar = (columna: string, valor: unknown) => { valores.push(valor); sets.push(`${columna} = $${valores.length}`); };
      if (razon !== undefined && razon !== null) cambiar('nombre', razon);
      else if (nombres !== undefined && !(razon ?? previo.razon_social)) cambiar('nombre', nombres);
      if (apellidos !== undefined && !(razon ?? previo.razon_social)) cambiar('apellidos', apellidos);
      if (correo !== undefined) cambiar('correo', correo);
      if (sets.length) {
        valores.push(id);
        const resultado = await conexion.query(`UPDATE clientes SET ${sets.join(', ')} WHERE id::text = $${valores.length}`, valores);
        if (!resultado.rowCount) throw new NotFoundException('Cliente no encontrado.');
      }
      await conexion.query('INSERT INTO whatsapp_clientes_meta(cliente_id) VALUES ($1) ON CONFLICT(cliente_id) DO NOTHING', [id]);
      const metaSets: string[] = [];
      const metaValores: unknown[] = [];
      const cambiarMeta = (columna: string, valor: unknown) => { metaValores.push(valor); metaSets.push(`${columna} = $${metaValores.length}`); };
      if (nombres !== undefined) cambiarMeta('contacto_nombres', nombres);
      if (apellidos !== undefined) cambiarMeta('contacto_apellidos', apellidos);
      if (razon !== undefined) cambiarMeta('razon_social', razon);
      if (metodo !== undefined) cambiarMeta('metodo_pago_preferido', metodo);
      if (datos.direccion_principal_id !== undefined) cambiarMeta('direccion_principal_id', datos.direccion_principal_id);
      if (metaSets.length) { metaValores.push(id); await conexion.query(`UPDATE whatsapp_clientes_meta SET ${metaSets.join(', ')} WHERE cliente_id = $${metaValores.length}`, metaValores); }
      await conexion.query('COMMIT');
    } catch (error) { await conexion.query('ROLLBACK'); throw error; } finally { conexion.release(); }
    return { cliente_id: id, campos_actualizados: campos };
  }

  async crearDireccion(id: string, datos: DireccionEntrada) {
    const propietario = await this.cliente(id);
    if (!propietario.activo) throw new HttpException({ error: { codigo: 'CLIENTE_INACTIVO', mensaje: 'El cliente está inactivo.' } }, 422);
    direccionValida(datos);
    let ubicacion: Awaited<ReturnType<WhatsappCatalogoService['resolver']>> | null = null;
    try { ubicacion = await this.catalogo.resolver(datos.direccion, datos.ciudad); }
    catch (error) { if (!(error instanceof HttpException) || error.getStatus() !== 422) throw error; }
    const direccionId = randomUUID();
    const conexion = await this.pool.connect();
    try {
      await conexion.query('BEGIN');
      await conexion.query('SELECT id FROM clientes WHERE id::text = $1 FOR UPDATE', [id]);
      await conexion.query(`INSERT INTO whatsapp_direcciones(id, cliente_id, alias, direccion, barrio, ciudad, indicaciones, telefono_recibe, nombre_recibe, punto_venta_id, lat, lng)
        VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12)`,
      [direccionId, id, textoOpcional(datos.alias, 120, 'El alias'), datos.direccion.trim(), textoOpcional(datos.barrio, 120, 'El barrio'), datos.ciudad.trim(),
        textoOpcional(datos.indicaciones, 255, 'Las indicaciones'), textoOpcional(datos.telefono_recibe, 40, 'El teléfono de recepción'), textoOpcional(datos.nombre_recibe, 255, 'El nombre de recepción'),
        ubicacion?.punto_venta.punto_venta_id ?? null, ubicacion?.ubicacion.lat ?? null, ubicacion?.ubicacion.lng ?? null]);
      if (datos.es_principal) await conexion.query(`INSERT INTO whatsapp_clientes_meta(cliente_id, direccion_principal_id) VALUES ($1,$2)
        ON CONFLICT(cliente_id) DO UPDATE SET direccion_principal_id = EXCLUDED.direccion_principal_id`, [id, direccionId]);
      await conexion.query('COMMIT');
    } catch (error) { await conexion.query('ROLLBACK'); throw error; } finally { conexion.release(); }
    if (!ubicacion) throw new HttpException({ error: { codigo: 'DIRECCION_NO_CONFIRMADA', mensaje: 'La dirección se guardó, pero requiere revisión para asignar el punto.', detalles: { direccion_guardada: true, direccion_id: direccionId } } }, 422);
    return { direccion_id: direccionId, barrio_normalizado: datos.barrio?.trim() ?? null, punto_venta: ubicacion.punto_venta, coincidencia: ubicacion.coincidencia, advertencias: ubicacion.advertencias ?? [] };
  }

  async actualizarDireccion(id: string, direccionId: string, cambios: DireccionEntrada) {
    if (!cambios || typeof cambios !== 'object' || Array.isArray(cambios)) throw new BadRequestException('Datos de dirección inválidos.');
    const campos = Object.keys(cambios);
    const permitidos = ['alias', 'direccion', 'barrio', 'ciudad', 'indicaciones', 'telefono_recibe', 'nombre_recibe', 'es_principal'];
    if (!campos.length || campos.some((campo) => !permitidos.includes(campo))) throw new BadRequestException('Hay campos no permitidos o no se indicó ningún cambio.');
    const propietario = await this.cliente(id);
    const actual = (await this.direccionesCliente(propietario)).find((direccion) => direccion.direccion_id === direccionId);
    if (!actual) throw new NotFoundException('Dirección no encontrada para el cliente.');
    if (cambios.es_principal === false && actual.es_principal) throw new BadRequestException('Elige otra dirección principal antes de desmarcar esta.');
    const combinado = { alias: actual.alias ?? undefined, direccion: actual.direccion, barrio: actual.barrio ?? undefined,
      ciudad: actual.ciudad ?? undefined, indicaciones: actual.indicaciones ?? undefined,
      telefono_recibe: actual.telefono_recibe, nombre_recibe: actual.nombre_recibe, ...cambios };
    direccionValida(combinado);
    const recalcular = cambios.direccion !== undefined || cambios.ciudad !== undefined || cambios.barrio !== undefined;
    let ubicacion: Awaited<ReturnType<WhatsappCatalogoService['resolver']>> | null = null;
    let sinUbicacion = false;
    if (recalcular) {
      try { ubicacion = await this.catalogo.resolver(combinado.direccion, combinado.ciudad); }
      catch (error) { if (error instanceof HttpException && error.getStatus() === 422) sinUbicacion = true; else throw error; }
    }
    const conexion = await this.pool.connect();
    try {
      await conexion.query('BEGIN');
      const bloqueo = await conexion.query('SELECT id FROM clientes WHERE id::text = $1 FOR UPDATE', [id]);
      if (!bloqueo.rowCount) throw new NotFoundException('Cliente no encontrado.');
      const clienteDireccionId = direccionId.startsWith('cliente:') ? direccionId.slice('cliente:'.length) : null;
      if (clienteDireccionId) {
        const resultado = await conexion.query(`UPDATE clientes SET direccion = $2, barrio = $3, ciudad = $4, referencia = $5,
          lat = CASE WHEN $6 THEN $7 ELSE lat END, lng = CASE WHEN $6 THEN $8 ELSE lng END,
          punto_venta = CASE WHEN $6 THEN $9 ELSE punto_venta END
          WHERE id::text = $1 AND direccion IS NOT DISTINCT FROM $10 AND barrio IS NOT DISTINCT FROM $11
            AND ciudad IS NOT DISTINCT FROM $12 AND referencia IS NOT DISTINCT FROM $13
            AND ($1 = $14 OR (left(nit_cedula, length($15) + 1) = $15 || '-' AND substr(nit_cedula, length($15) + 2) ~ '^[0-9]+$'))`,
        [clienteDireccionId, combinado.direccion.trim(), textoOpcional(combinado.barrio, 120, 'El barrio'), combinado.ciudad.trim(), textoOpcional(combinado.indicaciones, 255, 'Las indicaciones'),
          recalcular, ubicacion?.ubicacion.lat ?? null, ubicacion?.ubicacion.lng ?? null, ubicacion?.punto_venta.nombre ?? null,
          actual.direccion, actual.barrio, actual.ciudad, actual.indicaciones, id, propietario.nit_cedula ?? '']);
        if (!resultado.rowCount) throw new HttpException({ error: { codigo: 'DIRECCION_MODIFICADA', mensaje: 'La dirección cambió; vuelve a consultarla.' } }, 409);
      }
      const resultado = await conexion.query(`INSERT INTO whatsapp_direcciones(id, cliente_id, alias, direccion, barrio, ciudad, indicaciones, telefono_recibe, nombre_recibe, punto_venta_id, lat, lng)
        VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12)
        ON CONFLICT(id) DO UPDATE SET alias = EXCLUDED.alias, direccion = EXCLUDED.direccion, barrio = EXCLUDED.barrio,
          ciudad = EXCLUDED.ciudad, indicaciones = EXCLUDED.indicaciones, telefono_recibe = EXCLUDED.telefono_recibe, nombre_recibe = EXCLUDED.nombre_recibe,
          punto_venta_id = CASE WHEN $13 THEN EXCLUDED.punto_venta_id ELSE whatsapp_direcciones.punto_venta_id END,
          lat = CASE WHEN $13 THEN EXCLUDED.lat ELSE whatsapp_direcciones.lat END, lng = CASE WHEN $13 THEN EXCLUDED.lng ELSE whatsapp_direcciones.lng END
        WHERE whatsapp_direcciones.cliente_id = $2 AND whatsapp_direcciones.activa = true`,
      [direccionId, id, textoOpcional(combinado.alias, 120, 'El alias'), combinado.direccion.trim(), textoOpcional(combinado.barrio, 120, 'El barrio'), combinado.ciudad.trim(),
        textoOpcional(combinado.indicaciones, 255, 'Las indicaciones'), textoOpcional(combinado.telefono_recibe, 40, 'El teléfono de recepción'), textoOpcional(combinado.nombre_recibe, 255, 'El nombre de recepción'),
        ubicacion?.punto_venta.punto_venta_id ?? null, ubicacion?.ubicacion.lat ?? null, ubicacion?.ubicacion.lng ?? null, recalcular]);
      if (!resultado.rowCount) throw new NotFoundException('Dirección no encontrada para el cliente.');
      if (cambios.es_principal === true) await conexion.query(`INSERT INTO whatsapp_clientes_meta(cliente_id, direccion_principal_id) VALUES ($1,$2)
        ON CONFLICT(cliente_id) DO UPDATE SET direccion_principal_id = EXCLUDED.direccion_principal_id`, [id, direccionId]);
      await conexion.query('COMMIT');
    } catch (error) { await conexion.query('ROLLBACK'); throw error; } finally { conexion.release(); }
    if (sinUbicacion) throw new HttpException({ error: { codigo: 'DIRECCION_NO_CONFIRMADA', mensaje: 'La dirección se actualizó, pero requiere revisión para asignar el punto.', detalles: { direccion_guardada: true, direccion_id: direccionId } } }, 422);
    return { direccion_id: direccionId, campos_actualizados: campos, ...(recalcular ? { punto_venta: ubicacion?.punto_venta ?? null, coincidencia: ubicacion?.coincidencia ?? null, advertencias: ubicacion?.advertencias ?? [] } : {}) };
  }

  async desactivarDireccion(id: string, direccionId: string) {
    const propietario = await this.cliente(id);
    const direccion = (await this.direccionesCliente(propietario)).find((item) => item.direccion_id === direccionId);
    if (!direccion) throw new NotFoundException('Dirección no encontrada.');
    const conexion = await this.pool.connect();
    try {
      await conexion.query('BEGIN');
      await conexion.query('SELECT id FROM clientes WHERE id::text = $1 FOR UPDATE', [id]);
      if (direccionId === `cliente:${id}`) {
        await conexion.query(`INSERT INTO whatsapp_clientes_meta(cliente_id, direccion_base_activa) VALUES ($1,false)
          ON CONFLICT(cliente_id) DO UPDATE SET direccion_base_activa = false`, [id]);
      } else if (direccionId.startsWith('cliente:')) {
        const resultado = await conexion.query(`INSERT INTO whatsapp_direcciones(id, cliente_id, direccion, ciudad, activa)
          SELECT $1, $2, c.direccion, COALESCE(c.ciudad, ''), false FROM clientes c
           WHERE c.id::text = $3 AND left(c.nit_cedula, length($4) + 1) = $4 || '-'
             AND substr(c.nit_cedula, length($4) + 2) ~ '^[0-9]+$' AND c.activo = true
          ON CONFLICT(id) DO UPDATE SET activa = false WHERE whatsapp_direcciones.cliente_id = $2 AND whatsapp_direcciones.activa = true`,
        [direccionId, id, direccionId.slice('cliente:'.length), propietario.nit_cedula ?? '']);
        if (!resultado.rowCount) throw new NotFoundException('Dirección no encontrada.');
      } else {
        const resultado = await conexion.query('UPDATE whatsapp_direcciones SET activa = false WHERE id = $1 AND cliente_id = $2 AND activa = true', [direccionId, id]);
        if (!resultado.rowCount) throw new NotFoundException('Dirección no encontrada.');
      }
      await conexion.query(`UPDATE whatsapp_clientes_meta SET direccion_principal_id = NULL WHERE cliente_id = $1 AND direccion_principal_id = $2`, [id, direccionId]);
      await conexion.query('COMMIT');
    } catch (error) { await conexion.query('ROLLBACK'); throw error; } finally { conexion.release(); }
    return { direccion_id: direccionId, activa: false };
  }

  async crear(datos: ClienteEntrada) {
    if (!datos || typeof datos !== 'object' || Array.isArray(datos)) throw new BadRequestException('Datos de cliente inválidos.');
    const telefono = telefonoColombiano(datos.telefono_whatsapp);
    if (typeof datos.tipo_documento !== 'string' || !/^[A-Za-z]{2,20}$/.test(datos.tipo_documento.trim()) || typeof datos.numero_documento !== 'string' || !datos.numero_documento.trim() || datos.numero_documento.trim().length > 40) throw new BadRequestException('Tipo y número de documento son obligatorios.');
    const tipo = datos.tipo_documento.trim().toUpperCase();
    const documento = datos.numero_documento.trim();
    const nombres = textoOpcional(datos.nombres, 255, 'El nombre');
    const apellidos = textoOpcional(datos.apellidos, 255, 'Los apellidos');
    const razon = textoOpcional(datos.razon_social, 255, 'La razón social');
    if (!nombres && !razon) throw new BadRequestException('Indica nombres o razón social.');
    const correo = textoOpcional(datos.email, 120, 'El correo');
    if (correo && !isEmail(correo)) throw new BadRequestException('El correo no es válido.');
    const metodo = textoOpcional(datos.metodo_pago_preferido, 80, 'El método de pago');
    const origen = textoOpcional(datos.origen, 80, 'El origen');
    if (datos.conversacion_id !== undefined && ((typeof datos.conversacion_id !== 'string' && typeof datos.conversacion_id !== 'number') || String(datos.conversacion_id).length > 100)) throw new BadRequestException('La conversación no es válida.');
    direccionValida(datos.direccion);
    let ubicacion: Awaited<ReturnType<WhatsappCatalogoService['resolver']>> | null = null;
    const advertencias: string[] = [];
    try { ubicacion = await this.catalogo.resolver(datos.direccion.direccion, datos.direccion.ciudad); advertencias.push(...(ubicacion.advertencias ?? [])); }
    catch (error) {
      if (error instanceof HttpException && error.getStatus() === 422) advertencias.push('DIRECCION_NO_CONFIRMADA');
      else throw error;
    }
    const cliente = await this.pool.connect();
    let id: string;
    try {
      await cliente.query('BEGIN');
      for (const clave of [`whatsapp:documento:${documento}`, `whatsapp:telefono:${telefono}`].sort()) await cliente.query('SELECT pg_advisory_xact_lock(hashtext($1))', [clave]);
      const porDocumento = await cliente.query<{ id: string }>('SELECT id::text AS id FROM clientes WHERE nit_cedula = $1 LIMIT 1', [documento]);
      if (porDocumento.rows[0]) throw new HttpException({ error: { codigo: 'DOCUMENTO_YA_REGISTRADO', mensaje: 'Ya existe un cliente con ese documento.', detalles: { cliente_id: porDocumento.rows[0].id } } }, 409);
      const porTelefono = await cliente.query<{ id: string }>(`SELECT c.id::text AS id FROM clientes c LEFT JOIN whatsapp_clientes_meta m ON m.cliente_id = c.id::text
        WHERE m.telefono_whatsapp = $1 OR regexp_replace(COALESCE(c.telefono, ''), '[^0-9]', '', 'g') = ANY($2::text[]) LIMIT 1`, [telefono, [telefono, `57${telefono}`]]);
      if (porTelefono.rows[0]) throw new HttpException({ error: { codigo: 'TELEFONO_YA_REGISTRADO', mensaje: 'Ya existe un cliente con ese teléfono.', detalles: { cliente_id: porTelefono.rows[0].id } } }, 409);
      const insertado = await cliente.query<{ id: string }>(`INSERT INTO clientes
        (nit_cedula, nombre, apellidos, direccion, referencia, barrio, ciudad, telefono, correo, punto_venta, lat, lng, activo, horeca, fundacion, direccion_incorrecta, dias_despacho)
        VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,true,false,false,false,'[]'::jsonb) RETURNING id::text AS id`,
      [documento, razon ?? nombres, apellidos, datos.direccion.direccion.trim(), textoOpcional(datos.direccion.indicaciones, 255, 'Las indicaciones'),
        textoOpcional(datos.direccion.barrio, 120, 'El barrio'), datos.direccion.ciudad.trim(), telefono, correo,
        ubicacion?.punto_venta.nombre ?? null, ubicacion?.ubicacion.lat ?? null, ubicacion?.ubicacion.lng ?? null]);
      id = insertado.rows[0].id;
      await cliente.query(`INSERT INTO whatsapp_clientes_meta(cliente_id, tipo_documento, telefono_whatsapp, razon_social, metodo_pago_preferido, direccion_principal_id, contacto_nombres, contacto_apellidos, origen, conversacion_id)
        VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)`, [id, tipo, telefono, razon, metodo, `cliente:${id}`, nombres, apellidos, origen, datos.conversacion_id == null ? null : String(datos.conversacion_id)]);
      await cliente.query(`INSERT INTO whatsapp_direcciones(id, cliente_id, alias, direccion, barrio, ciudad, indicaciones, telefono_recibe, nombre_recibe, punto_venta_id, lat, lng)
        VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12)`,
      [`cliente:${id}`, id, textoOpcional(datos.direccion.alias, 120, 'El alias'), datos.direccion.direccion.trim(),
        textoOpcional(datos.direccion.barrio, 120, 'El barrio'), datos.direccion.ciudad.trim(), textoOpcional(datos.direccion.indicaciones, 255, 'Las indicaciones'),
        textoOpcional(datos.direccion.telefono_recibe, 40, 'El teléfono de recepción'), textoOpcional(datos.direccion.nombre_recibe, 255, 'El nombre de recepción'),
        ubicacion?.punto_venta.punto_venta_id ?? null, ubicacion?.ubicacion.lat ?? null, ubicacion?.ubicacion.lng ?? null]);
      await cliente.query('COMMIT');
    } catch (error) {
      await cliente.query('ROLLBACK');
      if ((error as { code?: string })?.code === '23505') throw new HttpException({ error: { codigo: 'CLIENTE_DUPLICADO', mensaje: 'El documento o teléfono ya está registrado.' } }, 409);
      throw error;
    } finally { cliente.release(); }
    return { cliente_id: id, direccion: { direccion_id: `cliente:${id}`, barrio_normalizado: datos.direccion.barrio?.trim() ?? null, punto_venta: ubicacion?.punto_venta ?? null }, advertencias };
  }
}