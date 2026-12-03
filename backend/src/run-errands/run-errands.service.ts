import {
  BadRequestException,
  BadGatewayException,
  Injectable,
  Logger,
  NotFoundException,
  OnModuleInit,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Pool } from 'pg';
import * as https from 'https';
import { promises as dnsPromises } from 'dns';
import { Resolver as DnsResolver } from 'dns/promises';
import { randomUUID } from 'node:crypto';
import { Inject } from '@nestjs/common';
import { Cron } from '@nestjs/schedule';
import { PG_POOL } from '../database/database.module';

// ── Tipos ────────────────────────────────────────────────────────────────
export interface RunErrandsPuntoVenta {
  id: string;
  indicador: number;
  nombre: string;
  activo: boolean;
  creadoEn: string;
}

export interface RunErrandsDomiciliario {
  id: string;
  nombre: string;
  telefono: string | null;
  cedula: string | null;
  email: string | null;
  puntoVentaId: string | null;
  todosLosPuntos: boolean;
  activo: boolean;
  creadoEn: string;
  puntoVenta?: RunErrandsPuntoVenta | null;
}

export interface RunErrandsCliente {
  id: string;
  codigo: string;
  nombre: string;
  direccion: string | null;
  referencia: string | null;
  barrio: string | null;
  ciudad: string | null;
  region: string | null;
  telefono: string | null;
  email: string | null;
  observaciones: string | null;
  activo: boolean;
  creadoEn: string;
}

export interface RunErrandsPedido {
  id: string;
  numeroPedido: string;
  clienteId: string;
  puntoVentaId: string | null;
  domiciliarioId: string | null;
  kilos: number;
  estado: string;
  observaciones: string | null;
  fecha: string;
  usuario: string | null;
  creadoEn: string;
  drivinEstadoEnvio: string;
  drivinMensajeEnvio: string | null;
  drivinEstadoEntrega: string | null;
  drivinMotivoEntrega: string | null;
  drivinSyncAt: string | null;
  drivinSchemaName: string | null;
  programadoDrivinEn: string | null;
  cliente?: RunErrandsCliente;
  puntoVenta?: RunErrandsPuntoVenta | null;
  domiciliario?: RunErrandsDomiciliario | null;
}

export const ESTADOS_PEDIDO = ['REVISADO', 'EN_PROCESO', 'ENTREGADO', 'CANCELADO'];

// ── Mapeo de filas (snake_case en BD -> camelCase) ──────────────────────
function mapPdv(r: Record<string, unknown>): RunErrandsPuntoVenta {
  return {
    id: r.id as string,
    indicador: Number(r.indicador),
    nombre: r.nombre as string,
    activo: Boolean(r.activo),
    creadoEn: (r.creado_en as Date)?.toString?.() ?? String(r.creado_en),
  };
}
function mapDomiciliario(r: Record<string, unknown>): RunErrandsDomiciliario {
  return {
    id: r.id as string,
    nombre: r.nombre as string,
    telefono: (r.telefono as string) ?? null,
    cedula: (r.cedula as string) ?? null,
    email: (r.email as string) ?? null,
    puntoVentaId: (r.punto_venta_id as string) ?? null,
    todosLosPuntos: r.todos_los_puntos === true,
    activo: Boolean(r.activo),
    creadoEn: String(r.creado_en),
    puntoVenta: r.pdv_nombre
      ? {
          id: r.punto_venta_id as string,
          indicador: Number(r.pdv_indicador),
          nombre: r.pdv_nombre as string,
          activo: Boolean(r.pdv_activo),
          creadoEn: '',
        }
      : null,
  };
}
function mapCliente(r: Record<string, unknown>): RunErrandsCliente {
  return {
    id: r.id as string,
    codigo: r.codigo as string,
    nombre: r.nombre as string,
    direccion: (r.direccion as string) ?? null,
    referencia: (r.referencia as string) ?? null,
    barrio: (r.barrio as string) ?? null,
    ciudad: (r.ciudad as string) ?? null,
    region: (r.region as string) ?? null,
    telefono: (r.telefono as string) ?? null,
    email: (r.email as string) ?? null,
    observaciones: (r.observaciones as string) ?? null,
    activo: Boolean(r.activo),
    creadoEn: String(r.creado_en),
  };
}
function mapPedido(r: Record<string, unknown>): RunErrandsPedido {
  return {
    id: r.id as string,
    numeroPedido: r.numero_pedido as string,
    clienteId: r.cliente_id as string,
    puntoVentaId: (r.punto_venta_id as string) ?? null,
    domiciliarioId: (r.domiciliario_id as string) ?? null,
    kilos: Number(r.kilos),
    estado: r.estado as string,
    observaciones: (r.observaciones as string) ?? null,
    fecha: String(r.fecha),
    usuario: (r.usuario as string) ?? null,
    creadoEn: String(r.creado_en),
    drivinEstadoEnvio: r.drivin_estado_envio as string,
    drivinMensajeEnvio: (r.drivin_mensaje_envio as string) ?? null,
    drivinEstadoEntrega: (r.drivin_estado_entrega as string) ?? null,
    drivinMotivoEntrega: (r.drivin_motivo_entrega as string) ?? null,
    drivinSyncAt: r.drivin_sync_at ? String(r.drivin_sync_at) : null,
    drivinSchemaName: (r.drivin_schema_name as string) ?? null,
    programadoDrivinEn: r.programado_drivin_en ? new Date(String(r.programado_drivin_en)).toISOString() : null,
    cliente: r.cli_codigo
      ? {
          id: r.cliente_id as string,
          codigo: r.cli_codigo as string,
          nombre: r.cli_nombre as string,
          direccion: (r.cli_direccion as string) ?? null,
          referencia: (r.cli_referencia as string) ?? null,
          barrio: (r.cli_barrio as string) ?? null,
          ciudad: (r.cli_ciudad as string) ?? null,
          region: (r.cli_region as string) ?? null,
          telefono: (r.cli_telefono as string) ?? null,
          email: (r.cli_email as string) ?? null,
          observaciones: null,
          activo: true,
          creadoEn: '',
        }
      : undefined,
    puntoVenta: r.pdv_nombre
      ? {
          id: r.punto_venta_id as string,
          indicador: Number(r.pdv_indicador),
          nombre: r.pdv_nombre as string,
          activo: true,
          creadoEn: '',
        }
      : null,
    domiciliario: r.dom_nombre
      ? {
          id: r.domiciliario_id as string,
          nombre: r.dom_nombre as string,
          telefono: (r.dom_telefono as string) ?? null,
          cedula: null,
          email: null,
          puntoVentaId: null,
          todosLosPuntos: r.dom_todos_los_puntos === true,
          activo: true,
          creadoEn: '',
        }
      : null,
  };
}

@Injectable()
export class RunErrandsService implements OnModuleInit {
  private readonly logger = new Logger(RunErrandsService.name);
  private drivinIp: { ip: string; ts: number } | null = null;
  private readonly sincronizacionesAutomaticas = new Map<string, { hasta: number; enCurso: boolean; tarea: Promise<{ actualizados: number }> }>();

  constructor(
    @Inject(PG_POOL) private readonly pool: Pool,
    private readonly config: ConfigService,
  ) {}

  async onModuleInit() {
    await this.pool.query(`
      CREATE TABLE IF NOT EXISTS run_errands_puntos_venta (
        id text PRIMARY KEY,
        indicador integer NOT NULL UNIQUE,
        nombre text NOT NULL,
        activo boolean NOT NULL DEFAULT true,
        creado_en timestamptz NOT NULL DEFAULT now()
      )
    `);
    await this.pool.query(`
      CREATE TABLE IF NOT EXISTS run_errands_domiciliarios (
        id text PRIMARY KEY,
        nombre text NOT NULL,
        telefono text NULL,
        cedula text NULL,
        email text NULL,
        punto_venta_id text NULL REFERENCES run_errands_puntos_venta(id),
        activo boolean NOT NULL DEFAULT true,
        creado_en timestamptz NOT NULL DEFAULT now()
      )
    `);
    await this.pool.query(
      `CREATE INDEX IF NOT EXISTS run_errands_domiciliarios_pdv_idx ON run_errands_domiciliarios(punto_venta_id)`,
    );
    await this.pool.query(
      `ALTER TABLE run_errands_domiciliarios ADD COLUMN IF NOT EXISTS todos_los_puntos boolean NOT NULL DEFAULT false`,
    );
    await this.pool.query(`
      CREATE TABLE IF NOT EXISTS run_errands_clientes (
        id text PRIMARY KEY,
        codigo text NOT NULL UNIQUE,
        nombre text NOT NULL,
        direccion text NULL,
        referencia text NULL,
        barrio text NULL,
        ciudad text NULL,
        region text NULL,
        telefono text NULL,
        email text NULL,
        observaciones text NULL,
        activo boolean NOT NULL DEFAULT true,
        creado_en timestamptz NOT NULL DEFAULT now()
      )
    `);
    await this.pool.query(`
      CREATE TABLE IF NOT EXISTS run_errands_pedidos (
        id text PRIMARY KEY,
        numero_pedido text NOT NULL UNIQUE,
        cliente_id text NOT NULL REFERENCES run_errands_clientes(id),
        punto_venta_id text NULL REFERENCES run_errands_puntos_venta(id),
        domiciliario_id text NULL REFERENCES run_errands_domiciliarios(id),
        kilos numeric(10,2) NOT NULL DEFAULT 1,
        estado text NOT NULL DEFAULT 'REVISADO',
        observaciones text NULL,
        fecha timestamptz NOT NULL DEFAULT now(),
        usuario text NULL,
        creado_en timestamptz NOT NULL DEFAULT now(),
        drivin_estado_envio text NOT NULL DEFAULT 'PENDIENTE',
        drivin_mensaje_envio text NULL,
        drivin_estado_entrega text NULL,
        drivin_motivo_entrega text NULL,
        drivin_sync_at timestamptz NULL,
        drivin_schema_name text NULL
      )
    `);
    await this.pool.query(
      `CREATE INDEX IF NOT EXISTS run_errands_pedidos_fecha_idx ON run_errands_pedidos(fecha)`,
    );
    await this.pool.query(
      `CREATE INDEX IF NOT EXISTS run_errands_pedidos_cliente_idx ON run_errands_pedidos(cliente_id)`,
    );
    await this.pool.query(
      `ALTER TABLE run_errands_pedidos ADD COLUMN IF NOT EXISTS programado_drivin_en timestamptz NULL`,
    );
    await this.pool.query(
      `CREATE INDEX IF NOT EXISTS run_errands_pedidos_programados_idx ON run_errands_pedidos(programado_drivin_en) WHERE drivin_estado_envio = 'PROGRAMADO'`,
    );
  }

  // ── Puntos de venta ──────────────────────────────────────────────────
  async listarPuntosVenta(todos: boolean): Promise<RunErrandsPuntoVenta[]> {
    const r = await this.pool.query(
      `SELECT * FROM run_errands_puntos_venta ${todos ? '' : 'WHERE activo = true'} ORDER BY indicador ASC`,
    );
    return r.rows.map(mapPdv);
  }

  async crearPuntoVenta(nombre: string): Promise<RunErrandsPuntoVenta> {
    if (!nombre?.trim()) throw new BadRequestException('Falta el nombre del punto de venta');
    const max = await this.pool.query(
      `SELECT COALESCE(MAX(indicador), 0) AS max FROM run_errands_puntos_venta`,
    );
    const indicador = Number(max.rows[0].max) + 1;
    const id = randomUUID();
    const r = await this.pool.query(
      `INSERT INTO run_errands_puntos_venta (id, indicador, nombre) VALUES ($1, $2, $3) RETURNING *`,
      [id, indicador, nombre.trim()],
    );
    return mapPdv(r.rows[0]);
  }

  async actualizarPuntoVenta(
    id: string,
    data: { nombre?: string; activo?: boolean },
  ): Promise<RunErrandsPuntoVenta> {
    const sets: string[] = [];
    const values: unknown[] = [];
    if (data.nombre !== undefined) {
      values.push(data.nombre.trim());
      sets.push(`nombre = $${values.length}`);
    }
    if (data.activo !== undefined) {
      values.push(data.activo);
      sets.push(`activo = $${values.length}`);
    }
    if (sets.length === 0) throw new BadRequestException('Nada para actualizar');
    values.push(id);
    const r = await this.pool.query(
      `UPDATE run_errands_puntos_venta SET ${sets.join(', ')} WHERE id = $${values.length} RETURNING *`,
      values,
    );
    if (r.rowCount === 0) throw new NotFoundException('Punto de venta no encontrado');
    return mapPdv(r.rows[0]);
  }

  async eliminarPuntoVenta(id: string): Promise<{ ok: true }> {
    await this.pool.query(`UPDATE run_errands_puntos_venta SET activo = false WHERE id = $1`, [id]);
    return { ok: true };
  }

  // ── Domiciliarios ────────────────────────────────────────────────────
  async listarDomiciliarios(todos: boolean, pdv?: string): Promise<RunErrandsDomiciliario[]> {
    const where: string[] = [];
    const values: unknown[] = [];
    if (!todos) where.push('d.activo = true');
    if (pdv === 'SIN') where.push('d.punto_venta_id IS NULL AND d.todos_los_puntos = false');
    else if (pdv && pdv !== 'TODOS') {
      values.push(pdv);
      where.push(`(d.punto_venta_id = $${values.length} OR d.todos_los_puntos = true)`);
    }
    const r = await this.pool.query(
      `SELECT d.*, p.nombre AS pdv_nombre, p.indicador AS pdv_indicador, p.activo AS pdv_activo
       FROM run_errands_domiciliarios d
       LEFT JOIN run_errands_puntos_venta p ON p.id = d.punto_venta_id
       ${where.length ? `WHERE ${where.join(' AND ')}` : ''}
       ORDER BY d.nombre ASC`,
      values,
    );
    return r.rows.map(mapDomiciliario);
  }

  async crearDomiciliario(data: {
    nombre: string;
    telefono?: string;
    cedula?: string;
    email?: string;
    puntoVentaId?: string | null;
    todosLosPuntos?: boolean;
  }): Promise<RunErrandsDomiciliario> {
    if (!data.nombre?.trim()) throw new BadRequestException('Falta el nombre');
    const id = randomUUID();
    await this.pool.query(
      `INSERT INTO run_errands_domiciliarios (id, nombre, telefono, cedula, email, punto_venta_id, todos_los_puntos)
       VALUES ($1, $2, $3, $4, $5, $6, $7)`,
      [id, data.nombre.trim(), data.telefono ?? null, data.cedula ?? null, data.email ?? null,
        data.todosLosPuntos === true ? null : data.puntoVentaId ?? null, data.todosLosPuntos === true],
    );
    const [item] = await this.listarDomiciliarioPorId(id);
    return item;
  }

  private async listarDomiciliarioPorId(id: string): Promise<RunErrandsDomiciliario[]> {
    const r = await this.pool.query(
      `SELECT d.*, p.nombre AS pdv_nombre, p.indicador AS pdv_indicador, p.activo AS pdv_activo
       FROM run_errands_domiciliarios d
       LEFT JOIN run_errands_puntos_venta p ON p.id = d.punto_venta_id
       WHERE d.id = $1`,
      [id],
    );
    if (r.rowCount === 0) throw new NotFoundException('Domiciliario no encontrado');
    return r.rows.map(mapDomiciliario);
  }

  async actualizarDomiciliario(
    id: string,
    data: {
      nombre?: string;
      telefono?: string;
      cedula?: string;
      email?: string;
      puntoVentaId?: string | null;
      todosLosPuntos?: boolean;
      activo?: boolean;
    },
  ): Promise<RunErrandsDomiciliario> {
    const campos: Record<string, unknown> = {
      nombre: data.nombre?.trim(),
      telefono: data.telefono,
      cedula: data.cedula,
      email: data.email,
      punto_venta_id: data.todosLosPuntos === true ? null : data.puntoVentaId,
      todos_los_puntos: data.todosLosPuntos,
      activo: data.activo,
    };
    const sets: string[] = [];
    const values: unknown[] = [];
    for (const [col, val] of Object.entries(campos)) {
      if (val === undefined) continue;
      values.push(val);
      sets.push(`${col} = $${values.length}`);
    }
    if (sets.length === 0) throw new BadRequestException('Nada para actualizar');
    values.push(id);
    const r = await this.pool.query(
      `UPDATE run_errands_domiciliarios SET ${sets.join(', ')} WHERE id = $${values.length}`,
      values,
    );
    if (r.rowCount === 0) throw new NotFoundException('Domiciliario no encontrado');
    return (await this.listarDomiciliarioPorId(id))[0];
  }

  async eliminarDomiciliario(id: string): Promise<{ ok: true }> {
    await this.pool.query(`UPDATE run_errands_domiciliarios SET activo = false WHERE id = $1`, [id]);
    return { ok: true };
  }

  async borrarTodosDomiciliarios(): Promise<{ ok: true }> {
    await this.pool.query(`DELETE FROM run_errands_domiciliarios`);
    return { ok: true };
  }

  async cargaMasivaDomiciliarios(
    filas: { nombre: string; telefono?: string; cedula?: string; email?: string; puntoVentaNombre?: string }[],
  ): Promise<{ creados: number; actualizados: number }> {
    const pdvs = await this.listarPuntosVenta(true);
    const pdvPorNombre = new Map(pdvs.map((p) => [p.nombre.trim().toLowerCase(), p.id]));
    let creados = 0;
    let actualizados = 0;
    for (const f of filas) {
      const nombre = (f.nombre ?? '').trim();
      if (!nombre) continue;
      const puntoVentaId = f.puntoVentaNombre ? pdvPorNombre.get(f.puntoVentaNombre.trim().toLowerCase()) ?? null : null;
      const existente = await this.pool.query(
        `SELECT id FROM run_errands_domiciliarios WHERE lower(nombre) = lower($1)`,
        [nombre],
      );
      if (existente.rowCount && existente.rowCount > 0) {
        await this.pool.query(
          `UPDATE run_errands_domiciliarios SET telefono = COALESCE($2, telefono), cedula = COALESCE($3, cedula),
           email = COALESCE($4, email), punto_venta_id = COALESCE($5, punto_venta_id) WHERE id = $1`,
          [existente.rows[0].id, f.telefono ?? null, f.cedula ?? null, f.email ?? null, puntoVentaId],
        );
        actualizados++;
      } else {
        await this.pool.query(
          `INSERT INTO run_errands_domiciliarios (id, nombre, telefono, cedula, email, punto_venta_id)
           VALUES ($1, $2, $3, $4, $5, $6)`,
          [randomUUID(), nombre, f.telefono ?? null, f.cedula ?? null, f.email ?? null, puntoVentaId],
        );
        creados++;
      }
    }
    return { creados, actualizados };
  }

  // ── Clientes ─────────────────────────────────────────────────────────
  // Código de cliente (equivale a su cédula/NIT): "Run123" + la secuencia que
  // le toque (01, 02, 10, 50, 300, 1058...) en el orden de creación.
  // Confirmado con Carlos Barbas (WhatsApp 1/oct/2026).
  async siguienteCodigoCliente(): Promise<string> {
    const r = await this.pool.query(`SELECT codigo FROM run_errands_clientes`);
    let max = 0;
    for (const row of r.rows) {
      const m = /^Run123(\d+)$/.exec(row.codigo as string);
      if (m) max = Math.max(max, Number(m[1]));
    }
    return `Run123${String(max + 1).padStart(2, '0')}`;
  }

  async listarClientes(buscar: string, todos: boolean): Promise<RunErrandsCliente[]> {
    const where: string[] = [];
    const values: unknown[] = [];
    if (!todos) where.push('activo = true');
    if (buscar?.trim()) {
      values.push(`%${buscar.trim()}%`);
      where.push(`(nombre ILIKE $${values.length} OR codigo ILIKE $${values.length}
        OR direccion ILIKE $${values.length} OR barrio ILIKE $${values.length} OR ciudad ILIKE $${values.length})`);
    }
    const r = await this.pool.query(
      `SELECT * FROM run_errands_clientes ${where.length ? `WHERE ${where.join(' AND ')}` : ''} ORDER BY nombre ASC`,
      values,
    );
    return r.rows.map(mapCliente);
  }

  async obtenerCliente(id: string): Promise<RunErrandsCliente> {
    const r = await this.pool.query(`SELECT * FROM run_errands_clientes WHERE id = $1`, [id]);
    if (r.rowCount === 0) throw new NotFoundException('Cliente no encontrado');
    return mapCliente(r.rows[0]);
  }

  async crearCliente(data: {
    nombre: string;
    direccion?: string;
    referencia?: string;
    barrio?: string;
    ciudad?: string;
    region?: string;
    telefono?: string;
    email?: string;
    observaciones?: string;
  }): Promise<RunErrandsCliente & { drivinOk: boolean; drivinMensaje?: string }> {
    if (!data.nombre?.trim()) throw new BadRequestException('Falta el nombre del cliente');
    const codigo = await this.siguienteCodigoCliente();
    const id = randomUUID();
    await this.pool.query(
      `INSERT INTO run_errands_clientes (id, codigo, nombre, direccion, referencia, barrio, ciudad, region, telefono, email, observaciones)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)`,
      [
        id, codigo, data.nombre.trim(), data.direccion ?? null, data.referencia ?? null, data.barrio ?? null,
        data.ciudad ?? null, data.region ?? null, data.telefono ?? null, data.email ?? null, data.observaciones ?? null,
      ],
    );
    const cliente = await this.obtenerCliente(id);
    const drivin = await this.sincronizarClienteDrivin(cliente);
    return { ...cliente, drivinOk: drivin.ok, drivinMensaje: drivin.mensaje };
  }

  async actualizarCliente(
    id: string,
    data: Partial<{
      nombre: string; direccion: string; referencia: string; barrio: string; ciudad: string;
      region: string; telefono: string; email: string; observaciones: string; activo: boolean;
    }>,
  ): Promise<RunErrandsCliente & { drivinOk: boolean; drivinMensaje?: string }> {
    const sets: string[] = [];
    const values: unknown[] = [];
    for (const [col, val] of Object.entries(data)) {
      if (val === undefined) continue;
      values.push(val);
      sets.push(`${col} = $${values.length}`);
    }
    if (sets.length > 0) {
      values.push(id);
      const r = await this.pool.query(
        `UPDATE run_errands_clientes SET ${sets.join(', ')} WHERE id = $${values.length}`,
        values,
      );
      if (r.rowCount === 0) throw new NotFoundException('Cliente no encontrado');
    }
    const cliente = await this.obtenerCliente(id);
    const drivin = await this.sincronizarClienteDrivin(cliente);
    return { ...cliente, drivinOk: drivin.ok, drivinMensaje: drivin.mensaje };
  }

  async eliminarCliente(id: string): Promise<{ ok: true }> {
    await this.pool.query(`UPDATE run_errands_clientes SET activo = false WHERE id = $1`, [id]);
    return { ok: true };
  }

  async borrarTodosClientes(): Promise<{ ok: true }> {
    await this.pool.query(`DELETE FROM run_errands_pedidos`);
    await this.pool.query(`DELETE FROM run_errands_clientes`);
    return { ok: true };
  }

  async cargaMasivaClientes(
    filas: {
      codigo?: string; nombre: string; direccion?: string; referencia?: string; barrio?: string;
      ciudad?: string; region?: string; telefono?: string; email?: string; observaciones?: string;
    }[],
  ): Promise<{ creados: number; actualizados: number }> {
    let creados = 0;
    let actualizados = 0;
    for (const f of filas) {
      const nombre = (f.nombre ?? '').trim();
      if (!nombre) continue;
      const codigoRaw = (f.codigo ?? '').trim();
      const existente = codigoRaw
        ? await this.pool.query(`SELECT id FROM run_errands_clientes WHERE codigo = $1`, [codigoRaw])
        : { rowCount: 0, rows: [] as { id: string }[] };
      if (existente.rowCount && existente.rowCount > 0) {
        await this.pool.query(
          `UPDATE run_errands_clientes SET nombre=$2, direccion=COALESCE($3,direccion), referencia=COALESCE($4,referencia),
           barrio=COALESCE($5,barrio), ciudad=COALESCE($6,ciudad), region=COALESCE($7,region),
           telefono=COALESCE($8,telefono), email=COALESCE($9,email), observaciones=COALESCE($10,observaciones)
           WHERE id = $1`,
          [
            existente.rows[0].id, nombre, f.direccion ?? null, f.referencia ?? null, f.barrio ?? null,
            f.ciudad ?? null, f.region ?? null, f.telefono ?? null, f.email ?? null, f.observaciones ?? null,
          ],
        );
        actualizados++;
      } else {
        const codigo = codigoRaw || (await this.siguienteCodigoCliente());
        await this.pool.query(
          `INSERT INTO run_errands_clientes (id, codigo, nombre, direccion, referencia, barrio, ciudad, region, telefono, email, observaciones)
           VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)`,
          [
            randomUUID(), codigo, nombre, f.direccion ?? null, f.referencia ?? null, f.barrio ?? null,
            f.ciudad ?? null, f.region ?? null, f.telefono ?? null, f.email ?? null, f.observaciones ?? null,
          ],
        );
        creados++;
      }
    }
    return { creados, actualizados };
  }

  // ── Pedidos ──────────────────────────────────────────────────────────
  async siguienteNumeroPedido(): Promise<string> {
    const r = await this.pool.query(`SELECT numero_pedido FROM run_errands_pedidos`);
    // Piso configurable para no reiniciar en 00001 si hay datos migrados de
    // otro sistema con una secuencia más alta (ver RUN_ERRANDS_NUMERO_PEDIDO_BASE).
    let max = Number(this.config.get<string>('RUN_ERRANDS_NUMERO_PEDIDO_BASE', '0')) || 0;
    for (const row of r.rows) {
      const m = /^OSRun(\d+)$/.exec(row.numero_pedido as string);
      if (m) max = Math.max(max, Number(m[1]));
    }
    return `OSRun${String(max + 1).padStart(5, '0')}`;
  }

  private pedidoSelectBase = `
    SELECT pe.*, c.codigo AS cli_codigo, c.nombre AS cli_nombre, c.direccion AS cli_direccion,
      c.referencia AS cli_referencia, c.barrio AS cli_barrio, c.ciudad AS cli_ciudad, c.region AS cli_region,
      c.telefono AS cli_telefono, c.email AS cli_email,
      p.nombre AS pdv_nombre, p.indicador AS pdv_indicador,
      d.nombre AS dom_nombre, d.telefono AS dom_telefono, d.todos_los_puntos AS dom_todos_los_puntos
    FROM run_errands_pedidos pe
    JOIN run_errands_clientes c ON c.id = pe.cliente_id
    LEFT JOIN run_errands_puntos_venta p ON p.id = pe.punto_venta_id
    LEFT JOIN run_errands_domiciliarios d ON d.id = pe.domiciliario_id
  `;

  async listarPedidos(filtros: { estado?: string; pdv?: string; desde?: string; hasta?: string }): Promise<RunErrandsPedido[]> {
    const where: string[] = [];
    const values: unknown[] = [];
    if (filtros.estado) {
      values.push(filtros.estado);
      where.push(`pe.estado = $${values.length}`);
    }
    if (filtros.pdv) {
      values.push(filtros.pdv);
      where.push(`pe.punto_venta_id = $${values.length}`);
    }
    if (filtros.desde) {
      values.push(filtros.desde);
      where.push(`(COALESCE(pe.programado_drivin_en, pe.fecha) >= ($${values.length}::date::timestamp AT TIME ZONE 'America/Bogota') OR pe.drivin_estado_envio = 'PROGRAMADO')`);
    }
    if (filtros.hasta) {
      values.push(filtros.hasta);
      where.push(`(COALESCE(pe.programado_drivin_en, pe.fecha) < (($${values.length}::date + 1)::timestamp AT TIME ZONE 'America/Bogota') OR pe.drivin_estado_envio = 'PROGRAMADO')`);
    }
    const r = await this.pool.query(
      `${this.pedidoSelectBase} ${where.length ? `WHERE ${where.join(' AND ')}` : ''} ORDER BY COALESCE(pe.programado_drivin_en, pe.fecha) DESC`,
      values,
    );
    return r.rows.map(mapPedido);
  }

  async obtenerPedido(id: string): Promise<RunErrandsPedido> {
    const r = await this.pool.query(`${this.pedidoSelectBase} WHERE pe.id = $1`, [id]);
    if (r.rowCount === 0) throw new NotFoundException('Pedido no encontrado');
    return mapPedido(r.rows[0]);
  }

  async crearPedidos(
    filas: {
      clienteId: string; puntoVentaId?: string | null; domiciliarioId?: string | null;
      kilos?: number; estado?: string; observaciones?: string; schemaName?: string;
      posterior?: boolean; fechaEnvioDrivin?: string; horaEnvioDrivin?: string;
    }[],
    usuario: string | null,
  ): Promise<RunErrandsPedido[]> {
    const esquemas = await this.listarEsquemasDrivin();
    const creados: RunErrandsPedido[] = [];
    for (const data of filas) {
      if (!data.clienteId) throw new BadRequestException('Falta el cliente del pedido');
      const numeroPedido = await this.siguienteNumeroPedido();
      const id = randomUUID();
      const programadoDrivinEn = data.posterior ? this.validarProgramacionDrivin(data.fechaEnvioDrivin, data.horaEnvioDrivin) : null;
      const punto = data.puntoVentaId
        ? (await this.pool.query<{ nombre: string }>(`SELECT nombre FROM run_errands_puntos_venta WHERE id = $1`, [data.puntoVentaId])).rows[0]
        : undefined;
      const schemaName = data.schemaName || (punto ? this.emparejarEsquemaDrivin(punto.nombre, esquemas) : null);
      if (programadoDrivinEn && !schemaName) throw new BadRequestException('Selecciona el esquema Drivin del punto antes de programar el mandado.');
      const estadoEnvio = programadoDrivinEn ? 'PROGRAMADO' : 'PENDIENTE';
      const mensajeEnvio = programadoDrivinEn
        ? `En espera hasta ${data.fechaEnvioDrivin} ${data.horaEnvioDrivin} (hora de Bogotá)`
        : null;
      await this.pool.query(
        `INSERT INTO run_errands_pedidos
           (id, numero_pedido, cliente_id, punto_venta_id, domiciliario_id, kilos, estado, observaciones, usuario,
            drivin_estado_envio, drivin_mensaje_envio, drivin_schema_name, programado_drivin_en)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13)`,
        [
          id, numeroPedido, data.clienteId, data.puntoVentaId ?? null, data.domiciliarioId ?? null,
          data.kilos ?? 1, data.estado ?? 'REVISADO', data.observaciones ?? null, usuario,
          estadoEnvio, mensajeEnvio, schemaName, programadoDrivinEn,
        ],
      );
      let pedido = await this.obtenerPedido(id);
      if (!programadoDrivinEn) pedido = await this.enviarPedidoADrivin(pedido, schemaName);
      creados.push(pedido);
    }
    return creados;
  }

  async actualizarPedido(
    id: string,
    data: Partial<{
      clienteId: string; puntoVentaId: string | null; domiciliarioId: string | null;
      kilos: number; estado: string; observaciones: string; drivinSchemaName: string;
    }>,
  ): Promise<RunErrandsPedido> {
    const columnas: Record<string, string> = {
      clienteId: 'cliente_id', puntoVentaId: 'punto_venta_id', domiciliarioId: 'domiciliario_id',
      kilos: 'kilos', estado: 'estado', observaciones: 'observaciones', drivinSchemaName: 'drivin_schema_name',
    };
    const sets: string[] = [];
    const values: unknown[] = [];
    for (const [key, col] of Object.entries(columnas)) {
      const val = (data as Record<string, unknown>)[key];
      if (val === undefined) continue;
      values.push(val);
      sets.push(`${col} = $${values.length}`);
    }
    if (sets.length > 0) {
      values.push(id);
      const r = await this.pool.query(`UPDATE run_errands_pedidos SET ${sets.join(', ')} WHERE id = $${values.length}`, values);
      if (r.rowCount === 0) throw new NotFoundException('Pedido no encontrado');
    }
    return this.obtenerPedido(id);
  }

  async cambiarEstadoPedido(id: string, estado: string): Promise<RunErrandsPedido> {
    if (!ESTADOS_PEDIDO.includes(estado)) throw new BadRequestException('Estado inválido');
    const previo = await this.obtenerPedido(id).catch(() => null);
    const r = await this.pool.query(
      `UPDATE run_errands_pedidos
        SET estado = $2,
          drivin_estado_envio = CASE WHEN $2 = 'CANCELADO' AND drivin_estado_envio = 'PROGRAMADO' THEN 'CANCELADO' ELSE drivin_estado_envio END,
          drivin_mensaje_envio = CASE WHEN $2 = 'CANCELADO' AND drivin_estado_envio = 'PROGRAMADO' THEN 'Cancelado antes de enviarse a Drivin' ELSE drivin_mensaje_envio END
      WHERE id = $1`, [id, estado],
    );
    if (r.rowCount === 0) throw new NotFoundException('Pedido no encontrado');
    // Si ya se había enviado a Drivin, intenta cancelarlo allá también
    // (best-effort: no bloquea si Drivin falla, igual que al enviarlo).
    if (estado === 'CANCELADO' && previo?.drivinEstadoEnvio === 'ENVIADO') {
      this.cancelarPedidoDrivin(previo).catch(() => { /* ya quedó logueado adentro */ });
    }
    return this.obtenerPedido(id);
  }

  private validarProgramacionDrivin(fecha?: string, hora?: string): Date {
    if (!fecha || !/^\d{4}-\d{2}-\d{2}$/.test(fecha) || !hora || !/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(hora)) {
      throw new BadRequestException('Indica una fecha y hora válidas para enviar el mandado a Drivin.');
    }
    const medianoche = Date.parse(`${fecha}T12:00:00-05:00`);
    const instante = Date.parse(`${fecha}T${hora}:00-05:00`);
    if (!Number.isFinite(medianoche) || new Date(medianoche).toISOString().slice(0, 10) !== fecha || !Number.isFinite(instante)) {
      throw new BadRequestException('La fecha y hora programadas no son válidas.');
    }
    if (instante <= Date.now()) throw new BadRequestException('La fecha y hora de envío deben estar en el futuro.');
    return new Date(instante);
  }

  @Cron('*/30 * * * * *', { name: 'enviar-run-errands-programados', timeZone: 'America/Bogota' })
  async enviarPedidosProgramados(): Promise<number> {
    const { rows } = await this.pool.query<{ id: string }>(
      `WITH vencidos AS (
         SELECT id FROM run_errands_pedidos
          WHERE drivin_estado_envio = 'PROGRAMADO'
            AND programado_drivin_en <= now()
            AND estado <> 'CANCELADO'
          ORDER BY programado_drivin_en
          FOR UPDATE SKIP LOCKED
          LIMIT 25
       )
       UPDATE run_errands_pedidos pedido
          SET drivin_estado_envio = 'ENVIANDO', drivin_mensaje_envio = 'Enviando a Drivin...'
         FROM vencidos WHERE pedido.id = vencidos.id
       RETURNING pedido.id`,
    );
    for (const { id } of rows) {
      try {
        const pedido = await this.obtenerPedido(id);
        if (pedido.estado === 'CANCELADO') {
          await this.pool.query(`UPDATE run_errands_pedidos SET drivin_estado_envio = 'CANCELADO', drivin_mensaje_envio = 'Cancelado antes de enviarse a Drivin' WHERE id = $1 AND drivin_estado_envio = 'ENVIANDO'`, [id]);
          continue;
        }
        const actualizado = await this.enviarPedidoADrivin(pedido, pedido.drivinSchemaName);
        if (actualizado.estado === 'CANCELADO' && actualizado.drivinEstadoEnvio === 'ENVIADO') {
          await this.cancelarPedidoDrivin(actualizado);
          await this.pool.query(`UPDATE run_errands_pedidos SET drivin_estado_envio = 'CANCELADO', drivin_mensaje_envio = 'Cancelado después de completar un envío concurrente' WHERE id = $1`, [id]);
        }
      } catch (error) {
        const mensaje = error instanceof Error ? error.message : 'Error enviando el mandado programado a Drivin.';
        this.logger.error(`No se pudo enviar el mandado programado ${id}: ${mensaje}`);
        await this.pool.query(
          `UPDATE run_errands_pedidos SET drivin_estado_envio = 'ERROR', drivin_mensaje_envio = $2 WHERE id = $1 AND drivin_estado_envio = 'ENVIANDO'`,
          [id, mensaje.slice(0, 500)],
        );
      }
    }
    return rows.length;
  }

  /** Cancela el pedido en Drivin (best-effort, no bloquea el cambio de estado en SIGCOMPRO). */
  private async cancelarPedidoDrivin(pedido: RunErrandsPedido): Promise<void> {
    try {
      const esquemas = await this.listarEsquemasDrivin();
      const schemaCode = esquemas.find((e) => e.name === pedido.drivinSchemaName)?.code ?? pedido.drivinSchemaName;
      if (!schemaCode) return;
      const path = `/orders/${encodeURIComponent(pedido.numeroPedido)}?schema_code=${encodeURIComponent(schemaCode)}`;
      const { status } = await this.drivinRequest('PUT', path, JSON.stringify({ status: 'cancelled' }));
      if (status < 200 || status >= 300) {
        this.logger.warn(`No se pudo cancelar en Drivin el pedido ${pedido.numeroPedido} (status ${status})`);
      }
    } catch (e) {
      this.logger.warn(
        `Error cancelando en Drivin el pedido ${pedido.numeroPedido}: ${e instanceof Error ? e.message : String(e)}`,
      );
    }
  }

  async reenviarDrivin(id: string): Promise<RunErrandsPedido> {
    const pedido = await this.obtenerPedido(id);
    const esquemas = await this.listarEsquemasDrivin();
    const schemaName = pedido.drivinSchemaName || (pedido.puntoVenta ? this.emparejarEsquemaDrivin(pedido.puntoVenta.nombre, esquemas) : null);
    return this.enviarPedidoADrivin(pedido, schemaName);
  }

  async eliminarPedido(id: string): Promise<{ ok: true }> {
    await this.pool.query(`DELETE FROM run_errands_pedidos WHERE id = $1`, [id]);
    return { ok: true };
  }

  async borrarTodosPedidos(): Promise<{ ok: true }> {
    await this.pool.query(`DELETE FROM run_errands_pedidos`);
    return { ok: true };
  }

  // ── Dashboard ────────────────────────────────────────────────────────
  async dashboard(desde?: string, hasta?: string, puntoId?: string) {
    const where: string[] = [];
    const values: unknown[] = [];
    if (desde) {
      values.push(desde);
      where.push(`pe.fecha >= ($${values.length}::date::timestamp AT TIME ZONE 'America/Bogota')`);
    }
    if (hasta) {
      values.push(hasta);
      where.push(`pe.fecha < (($${values.length}::date + 1)::timestamp AT TIME ZONE 'America/Bogota')`);
    }
    if (puntoId) {
      values.push(puntoId);
      where.push(`pe.punto_venta_id = $${values.length}`);
    }
    const r = await this.pool.query(
            `SELECT pe.id, pe.numero_pedido, pe.estado, pe.kilos, pe.fecha,
              pe.drivin_estado_envio, pe.drivin_estado_entrega, pe.drivin_sync_at,
              pe.domiciliario_id, c.nombre AS cliente_nombre, p.nombre AS pdv_nombre,
              d.nombre AS domiciliario_nombre,
              to_char(pe.fecha AT TIME ZONE 'America/Bogota', 'YYYY-MM-DD') AS dia
       FROM run_errands_pedidos pe
       JOIN run_errands_clientes c ON c.id = pe.cliente_id
       LEFT JOIN run_errands_puntos_venta p ON p.id = pe.punto_venta_id
      LEFT JOIN run_errands_domiciliarios d ON d.id = pe.domiciliario_id
       ${where.length ? `WHERE ${where.join(' AND ')}` : ''}`,
      values,
    );

    const porPdv = new Map<string, number>();
    const porCliente = new Map<string, number>();
    const porDia = new Map<string, number>();
    const porEstado = new Map<string, number>();
    const porDomiciliario = new Map<string, { label: string; value: number; kilos: number; entregados: number; pendientes: number; rechazados: number }>();
    const porDrivin = new Map<string, number>();
    const incidencias: { id: string; numeroPedido: string; cliente: string; punto: string; motivo: string; fecha: string }[] = [];
    let entregadosDrivin = 0;
    let rechazadosDrivin = 0;
    let pendientesDrivin = 0;
    let erroresEnvio = 0;
    let sinDomiciliario = 0;
    let pendientesAnteriores = 0;
    let ultimaSincronizacion: string | null = null;
    let totalKilos = 0;
    for (const p of r.rows) {
      const pdvLabel = (p.pdv_nombre as string) ?? 'Sin PDV';
      porPdv.set(pdvLabel, (porPdv.get(pdvLabel) ?? 0) + 1);
      porCliente.set(p.cliente_nombre as string, (porCliente.get(p.cliente_nombre as string) ?? 0) + 1);
      porEstado.set(p.estado as string, (porEstado.get(p.estado as string) ?? 0) + 1);
      totalKilos += Number(p.kilos);
      const dia = String(p.dia);
      porDia.set(dia, (porDia.get(dia) ?? 0) + 1);
      const pod = String(p.drivin_estado_entrega ?? 'sin confirmar');
      porDrivin.set(pod, (porDrivin.get(pod) ?? 0) + 1);
      const cerrado = pod === 'approved' || pod === 'rejected';
      if (pod === 'approved') entregadosDrivin++;
      else if (pod === 'rejected') rechazadosDrivin++;
      else pendientesDrivin++;
      if (p.drivin_estado_envio === 'ERROR') erroresEnvio++;
      if (!cerrado && !p.domiciliario_id) sinDomiciliario++;
      if (!cerrado && Date.now() - new Date(p.fecha).getTime() > 86400000) pendientesAnteriores++;
      const nombre = String(p.domiciliario_nombre ?? 'Sin asignar');
      const dom = porDomiciliario.get(nombre) ?? { label: nombre, value: 0, kilos: 0, entregados: 0, pendientes: 0, rechazados: 0 };
      dom.value++;
      dom.kilos += Number(p.kilos) || 0;
      if (pod === 'approved') dom.entregados++;
      else if (pod === 'rejected') dom.rechazados++;
      else dom.pendientes++;
      porDomiciliario.set(nombre, dom);
      if (p.drivin_sync_at) {
        const instante = new Date(p.drivin_sync_at).toISOString();
        if (!ultimaSincronizacion || instante > ultimaSincronizacion) ultimaSincronizacion = instante;
      }
      if (p.drivin_estado_envio === 'ERROR' || (!cerrado && !p.domiciliario_id)) {
        incidencias.push({ id: String(p.id), numeroPedido: String(p.numero_pedido),
          cliente: String(p.cliente_nombre), punto: pdvLabel,
          motivo: p.drivin_estado_envio === 'ERROR' ? 'Error de envío a Drivin' : 'Sin domiciliario',
          fecha: new Date(p.fecha).toISOString() });
      }
    }

    const dias14: { label: string; value: number }[] = [];
    const finSerie = hasta ? new Date(`${hasta}T12:00:00Z`) : new Date();
    const cantidadDias = desde ? Math.min(31, Math.max(1, Math.round((finSerie.getTime() - new Date(`${desde}T12:00:00Z`).getTime()) / 86400000) + 1)) : 14;
    for (let i = cantidadDias - 1; i >= 0; i--) {
      const d = new Date(finSerie);
      d.setUTCDate(d.getUTCDate() - i);
      const key = d.toISOString().slice(0, 10);
      dias14.push({ label: key.slice(5), value: porDia.get(key) ?? 0 });
    }

    const [{ rows: clienteRows }, { rows: pdvRows }, { rows: domRows }] = await Promise.all([
      this.pool.query(`SELECT COUNT(*) AS n FROM run_errands_clientes WHERE activo = true`),
      this.pool.query(`SELECT COUNT(*) AS n FROM run_errands_puntos_venta WHERE activo = true`),
      this.pool.query(`SELECT COUNT(*) AS n FROM run_errands_domiciliarios WHERE activo = true`),
    ]);

    return {
      totalPedidos: r.rows.length,
      totalKilos,
      totalClientes: Number(clienteRows[0].n),
      totalPuntosVenta: Number(pdvRows[0].n),
      totalDomiciliarios: Number(domRows[0].n),
      entregadosDrivin, rechazadosDrivin, pendientesDrivin, erroresEnvio, sinDomiciliario, pendientesAnteriores,
      tasaEntrega: entregadosDrivin + rechazadosDrivin ? Math.round(entregadosDrivin / (entregadosDrivin + rechazadosDrivin) * 1000) / 10 : 0,
      promedioKilos: r.rows.length ? Math.round(totalKilos / r.rows.length * 10) / 10 : 0,
      clientesAtendidos: porCliente.size,
      ultimaSincronizacion,
      porDrivin: [...porDrivin.entries()].map(([label, value]) => ({ label, value })),
      porDomiciliario: [...porDomiciliario.values()].sort((a, b) => b.value - a.value),
      incidencias: incidencias.sort((a, b) => b.fecha.localeCompare(a.fecha)).slice(0, 8),
      porEstado: ESTADOS_PEDIDO.map((e) => ({ label: e, value: porEstado.get(e) ?? 0 })),
      porPdv: [...porPdv.entries()].map(([label, value]) => ({ label, value })).sort((a, b) => b.value - a.value),
      porCliente: [...porCliente.entries()].map(([label, value]) => ({ label, value })).sort((a, b) => b.value - a.value).slice(0, 10),
      porDia: dias14,
    };
  }

  // ── Drivin ───────────────────────────────────────────────────────────
  // Misma integración (conectar por IP + SNI manual) que ya usa PedidosService
  // para saltar bloqueos intermitentes de DNS a external.driv.in.
  private async resolveDrivinIp(): Promise<string> {
    const host = 'external.driv.in';
    if (this.drivinIp && Date.now() - this.drivinIp.ts < 10 * 60 * 1000) return this.drivinIp.ip;
    try {
      const res = await dnsPromises.lookup(host, { family: 4 });
      this.drivinIp = { ip: res.address, ts: Date.now() };
      return res.address;
    } catch {
      const resolver = new DnsResolver();
      resolver.setServers(['8.8.8.8', '1.1.1.1']);
      const ips = await resolver.resolve4(host);
      if (!ips.length) throw new Error('Sin IP para external.driv.in');
      this.drivinIp = { ip: ips[0], ts: Date.now() };
      return ips[0];
    }
  }

  private async drivinRequest(method: string, path: string, body?: string): Promise<{ status: number; text: string }> {
    // Run Errands (Santacruz Domicilios) es una ORGANIZACIÓN de Drivin distinta
    // de la de despacho/distribución de Carnes -- en SIGROUTE usaba una API key
    // separada (DRIVIN_ERRANDS_API_KEY) y no se pueden unificar. Si no está
    // configurada acá todavía, cae de respaldo a DRIVIN_API_KEY (la de
    // Pedidos), pero ESO HAY QUE CONFIRMARLO: si los esquemas/domiciliarios de
    // Run Errands no aparecen, es porque se necesita la key de esa org aparte.
    const apiKey = this.config.get<string>('DRIVIN_ERRANDS_API_KEY') || this.config.get<string>('DRIVIN_API_KEY');
    if (!apiKey) throw new Error('Falta DRIVIN_ERRANDS_API_KEY (o DRIVIN_API_KEY) en el backend (.env)');
    const host = 'external.driv.in';
    const ip = await this.resolveDrivinIp();
    return new Promise((resolve, reject) => {
      const req = https.request(
        {
          host: ip,
          servername: host,
          port: 443,
          path: `/api/external/v2${path}`,
          method,
          headers: {
            'X-API-Key': apiKey,
            Host: host,
            ...(body ? { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(body) } : {}),
          },
          timeout: 15000,
        },
        (res) => {
          let data = '';
          res.setEncoding('utf8');
          res.on('data', (c) => (data += c));
          res.on('end', () => resolve({ status: res.statusCode ?? 0, text: data }));
        },
      );
      req.on('error', reject);
      req.on('timeout', () => req.destroy(new Error('Drivin: timeout')));
      if (body) req.write(body);
      req.end();
    });
  }

  private async llamarDrivin(path: string, body: unknown): Promise<{ ok: boolean; mensaje?: string }> {
    try {
      const { status, text } = await this.drivinRequest('POST', path, JSON.stringify(body));
      const json = text ? JSON.parse(text) : {};
      if (status < 200 || status >= 300 || json?.success === false) {
        this.drivinIp = null;
        return { ok: false, mensaje: `Drivin ${status}: ${text.slice(0, 300)}` };
      }
      return { ok: true };
    } catch (err) {
      this.drivinIp = null;
      return { ok: false, mensaje: (err as Error)?.message ?? 'Error de red con Drivin' };
    }
  }

  async sincronizarClienteDrivin(c: {
    codigo: string; nombre: string; direccion: string | null; barrio: string | null;
    ciudad: string | null; region: string | null; telefono: string | null; email: string | null;
  }): Promise<{ ok: boolean; mensaje?: string }> {
    const nombreDrivin = `Run Errands - ${c.nombre}`;
    return this.llamarDrivin('/addresses', {
      addresses: [{
        code: c.codigo,
        address1: c.direccion || c.nombre,
        address2: c.barrio || undefined,
        city: c.ciudad || 'Barranquilla',
        state: c.region || 'Atlántico',
        country: 'Colombia',
        name: nombreDrivin,
        client: nombreDrivin,
        client_code: c.codigo,
        phone: c.telefono || undefined,
        email: c.email || undefined,
        update_all: true,
      }],
    });
  }

  async listarEsquemasDrivin(): Promise<{ code: string; name: string }[]> {
    try {
      const { status, text } = await this.drivinRequest('GET', '/schemas');
      if (status < 200 || status >= 300) return [];
      const json = JSON.parse(text) as { response?: { code?: string; name?: string }[] };
      return (json.response ?? []).filter((s): s is { code: string; name: string } => Boolean(s.code && s.name));
    } catch {
      return [];
    }
  }

  private emparejarEsquemaDrivin(pdvNombre: string, esquemas: { code: string; name: string }[]): string | null {
    const norm = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').replace(/\b(?:carnes\s+)?(?:santacruz|santa\s+cruz)\b/g, ' ').replace(/\b(?:pdv|punto\s+de\s+venta|ruta|esquema)\b/g, ' ').replace(/\b(?:iv|iii|ii|i)\b/g, (numero) => ({ i: '1', ii: '2', iii: '3', iv: '4' })[numero] ?? numero).trim().replace(/\s+/g, ' ');
    const punto = norm(pdvNombre);
    if (!punto) return null;
    const numeros = punto.match(/\d+/g) ?? [];
    const candidatos = esquemas.filter((esquema) => {
      const nombre = norm(esquema.name);
      const numerosEsquema = nombre.match(/\d+/g) ?? [];
      return !!nombre && numeros.join(',') === numerosEsquema.join(',') && (` ${nombre} `.includes(` ${punto} `) || ` ${punto} `.includes(` ${nombre} `));
    });
    const exactos = candidatos.filter((esquema) => norm(esquema.name) === punto);
    return exactos.length === 1 ? exactos[0].name : exactos.length === 0 && candidatos.length === 1 ? candidatos[0].name : null;
  }

  private async enviarPedidoADrivin(pedido: RunErrandsPedido, schemaName: string | null): Promise<RunErrandsPedido> {
    if (!schemaName || !pedido.cliente) {
      await this.pool.query(
        `UPDATE run_errands_pedidos SET drivin_estado_envio = 'ERROR', drivin_mensaje_envio = $2 WHERE id = $1`,
        [pedido.id, 'No se encontró un esquema de Drivin para este PDV; elige uno manualmente e inténtalo de nuevo.'],
      );
      return this.obtenerPedido(pedido.id);
    }
    const esquemas = await this.listarEsquemasDrivin();
    const schemaCode = esquemas.find((e) => e.name === schemaName)?.code ?? schemaName;
    await this.sincronizarClienteDrivin(pedido.cliente);
    const comentarios = (pedido.observaciones ?? '').trim();
    const descripcion = `Mandado ${pedido.numeroPedido}`;
    const fecha = new Date(pedido.programadoDrivinEn ?? pedido.fecha).toLocaleDateString('en-CA', { timeZone: 'America/Bogota' });
    // El domiciliario ve "nombre / referencia" donde normalmente iría el
    // cliente; sin `reference`/`name` en el pedido (solo se mandaban en el
    // sync de /addresses) esa línea queda en blanco en la app de Drivin.
    const referencia = `${pedido.numeroPedido} / Mandado`;
    const drivin = await this.llamarDrivin(`/orders?schema_code=${encodeURIComponent(schemaCode)}`, {
      clients: [{
        code: pedido.cliente.codigo,
        reference: referencia,
        name: `Run Errands - ${pedido.cliente.nombre}`,
        client_name: `Run Errands - ${pedido.cliente.nombre}`,
        orders: [{
          code: pedido.numeroPedido,
          alt_code: referencia,
          description: descripcion,
          comments: comentarios || null,
          category: 'Delivery',
          units_1: pedido.kilos,
          delivery_date: fecha,
          deploy_date: fecha,
          items: [{ code: 'RUN-ERRANDS', description: descripcion, units: 1, units_1: pedido.kilos }],
        }],
      }],
    });
    await this.pool.query(
      `UPDATE run_errands_pedidos SET drivin_estado_envio = $2, drivin_mensaje_envio = $3, drivin_schema_name = $4 WHERE id = $1`,
      [pedido.id, drivin.ok ? 'ENVIADO' : 'ERROR', drivin.mensaje ?? null, schemaName],
    );
    return this.obtenerPedido(pedido.id);
  }

  async syncDrivinAutomatico(desde: string, hasta: string): Promise<{ actualizados: number }> {
    const fechaValida = (valor: string) => typeof valor === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(valor) && Number.isFinite(Date.parse(valor)) && new Date(valor).toISOString().slice(0, 10) === valor;
    const dias = (Date.parse(hasta) - Date.parse(desde)) / 86400000 + 1;
    if (!fechaValida(desde) || !fechaValida(hasta) || dias < 1 || dias > 31) throw new BadRequestException('Selecciona un periodo válido de hasta 31 días.');
    const clave = `${desde}:${hasta}`;
    const ahora = Date.now();
    const existente = this.sincronizacionesAutomaticas.get(clave);
    if (existente && (existente.enCurso || existente.hasta > ahora)) return existente.tarea;
    for (const [periodo, estado] of this.sincronizacionesAutomaticas) if (!estado.enCurso && estado.hasta <= ahora) this.sincronizacionesAutomaticas.delete(periodo);
    if (this.sincronizacionesAutomaticas.size >= 32) throw new BadRequestException('Hay demasiadas sincronizaciones automáticas; intenta de nuevo más tarde.');
    const tarea = this.syncDrivin(desde, hasta).then((resultado) => {
      const estado = this.sincronizacionesAutomaticas.get(clave);
      if (estado) estado.enCurso = false;
      return resultado;
    }).catch((error) => { this.sincronizacionesAutomaticas.delete(clave); throw error; });
    this.sincronizacionesAutomaticas.set(clave, { hasta: ahora + 150 * 1000, enCurso: true, tarea });
    return tarea;
  }

  async syncDrivin(desdeISO: string, hastaISO: string): Promise<{ actualizados: number }> {
    const fechaValida = (valor: string) => /^\d{4}-\d{2}-\d{2}$/.test(valor) &&
      Number.isFinite(Date.parse(valor)) && new Date(valor).toISOString().slice(0, 10) === valor;
    if (!fechaValida(desdeISO) || !fechaValida(hastaISO) || desdeISO > hastaISO) {
      throw new BadRequestException('Selecciona un periodo válido para sincronizar.');
    }
    const r = await this.pool.query(
      `SELECT id, numero_pedido, to_char(COALESCE(programado_drivin_en, fecha) AT TIME ZONE 'America/Bogota', 'YYYY-MM-DD') AS dia
         FROM run_errands_pedidos
        WHERE COALESCE(programado_drivin_en, fecha) >= ($1::date::timestamp AT TIME ZONE 'America/Bogota')
          AND COALESCE(programado_drivin_en, fecha) < (($2::date + 1)::timestamp AT TIME ZONE 'America/Bogota')`,
      [desdeISO, hastaISO],
    );
    if (!r.rows.length) return { actualizados: 0 };
    const dias = new Set<string>(r.rows.map((row) => String(row.dia ?? desdeISO)));
    if (dias.size > 31) throw new BadRequestException('Sincroniza periodos de hasta 31 días con actividad.');
    const desdeMs = Date.parse(`${desdeISO}T00:00:00Z`);
    const hastaMs = Date.parse(`${hastaISO}T00:00:00Z`);
    if ((hastaMs - desdeMs) / 86400000 < 31) {
      for (let instante = desdeMs; instante <= hastaMs; instante += 86400000) dias.add(new Date(instante).toISOString().slice(0, 10));
    }
    dias.add(new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Bogota', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date()));
    const diasConsulta = [...dias].sort();
    const pods = new Map<string, { status: string; reason: string | null }>();
    const consultarDia = async (dia: string) => {
      try {
      const { status, text } = await this.drivinRequest(
        'GET',
        `/pods?start_date=${dia}&end_date=${dia}`,
      );
      if (status >= 200 && status < 300) {
        type OrdenPod = { code?: string; status?: string; customer_status?: string; reason?: string; comment?: string };
        const json = JSON.parse(text) as {
          response?: { orders?: OrdenPod[] }[];
          data?: { attributes?: OrdenPod }[];
        };
        if (!Array.isArray(json.response) && !Array.isArray(json.data)) throw new Error('Respuesta POD inválida');
        const ordenes = Array.isArray(json.response)
          ? json.response.flatMap((parada) => parada.orders ?? [])
          : (json.data ?? []).map((item) => item.attributes ?? {});
        for (const orden of ordenes) {
          if (!orden.code) continue;
          const estado = (orden.customer_status || orden.status || '').trim().toLowerCase();
          const previo = pods.get(orden.code);
          if (previo && ['approved', 'rejected'].includes(previo.status) && !['approved', 'rejected'].includes(estado)) continue;
          pods.set(orden.code, { status: estado, reason: orden.reason || orden.comment || null });
        }
      } else {
        throw new BadGatewayException(`Drivin rechazó la consulta (HTTP ${status}). Revisa la conexión y la autorización de Run-Errands.`);
      }
    } catch (error) {
      if (error instanceof BadGatewayException) throw error;
      throw new BadGatewayException('No se pudo sincronizar con Drivin. Los estados guardados no se modificaron.');
    }
    };
    for (let indice = 0; indice < diasConsulta.length; indice += 2) {
      await Promise.all(diasConsulta.slice(indice, indice + 2).map(consultarDia));
    }
    const cambios: { id: string; status: string; reason: string | null; estado: string | null }[] = [];
    for (const row of r.rows) {
      const pod = pods.get(row.numero_pedido as string);
      if (!pod) continue;
      const estadoLocal =
        pod.status === 'approved' ? 'ENTREGADO' : pod.status === 'rejected' ? 'CANCELADO'
        : pod.status === 'pending' || pod.status === 'in-transit' ? 'EN_PROCESO' : null;
      cambios.push({ id: String(row.id), status: pod.status, reason: pod.reason, estado: estadoLocal });
    }
    if (cambios.length) {
      await this.pool.query(
        `UPDATE run_errands_pedidos AS pedido
            SET drivin_estado_entrega = cambio.status, drivin_motivo_entrega = cambio.reason,
                drivin_sync_at = now(), estado = COALESCE(cambio.estado, pedido.estado)
           FROM jsonb_to_recordset($1::jsonb) AS cambio(id text, status text, reason text, estado text)
          WHERE pedido.id = cambio.id`,
        [JSON.stringify(cambios)],
      );
    }
    return { actualizados: cambios.length };
  }
}
