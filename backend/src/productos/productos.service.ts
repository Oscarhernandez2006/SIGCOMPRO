import { Inject, Injectable, Logger, OnModuleInit } from '@nestjs/common';
import { BadRequestException, NotFoundException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Cron } from '@nestjs/schedule';
import { Pool } from 'pg';
import { PG_POOL } from '../database/database.module';

export interface ProductoPrecioRow {
  id: string;
  lista_precio: string;
  desc_lista: string | null;
  referencia: string;
  producto: string | null;
  categoria: string | null;
  cia: number | null;
  um: string | null;
  precio: number;
  fecha_activacion: string | null;
  fecha_inactivacion: string | null;
  sincronizado_en: string;
  agotado: boolean;
}

export interface ListaPrecio {
  lista_precio: string;
  desc_lista: string | null;
  productos: number;
}

interface ApiProducto {
  LISTA_PRECIO: string | number;
  DESC_LISTA?: string;
  REFERENCIA: string | number;
  PRODUCTO?: string;
  CATEGORIA?: string;
  CIA?: string | number;
  UM?: string;
  PRECIO?: string | number;
  FECHA_ACTIVACION?: string;
  FECHA_INACTIVACION?: string;
}

const TOKEN =
  '1b301e683240d8ab5ddb6eb061b112224e15bbe8d28a6e78f0251bdfaef0e4c2';

// Compañía 4: se cargan todas sus listas TPV/PDV (puntos existentes) más las
// de LISTAS_CIA4_EXTRA, que en Siesa no llevan ese prefijo.
// Compañía 6: solo estas listas adicionales (por su DESC_LISTA, normalizado).
// Compañía 7: solo San Felipe y Olaya (la 014 "NO USAR" queda excluida).
const CIAS = [4, 6, 7] as const;
const LISTAS_CIA4_EXTRA = new Set(['PEREIRA DOSQUEBRADAS']);
const LISTAS_CIA6_PERMITIDAS = new Set([
  'TPV CONCORD',
  'TPV ALAMEDA',
  'TPV ALAMEDA 2',
]);
const LISTAS_CIA7_PERMITIDAS = new Set(['TPV SFELIPE', 'TPV OLAYA']);

/**
 * Código con el que se guarda una lista. En Siesa los códigos se repiten entre
 * compañías (cia 4 "013 PDV LA 93" y cia 7 "013 TPV OLAYA"), así que las de
 * cia 7 se guardan con prefijo ("7-013") para que no se pisen.
 */
function codigoLista(ciaFuente: number, codigo: string): string {
  return ciaFuente === 7 ? `7-${codigo}` : codigo;
}

/** Normaliza el nombre de una lista para compararlo con la lista blanca. */
function nombreLista(desc?: string | null): string {
  return (desc ?? '').replace(/\s+/g, ' ').trim().toUpperCase();
}

/** Indica si una fila debe cargarse según su compañía de origen. */
function listaPermitida(ciaFuente: number, desc?: string | null): boolean {
  const nombre = nombreLista(desc);
  if (ciaFuente === 6) return LISTAS_CIA6_PERMITIDAS.has(nombre);
  if (ciaFuente === 7) return LISTAS_CIA7_PERMITIDAS.has(nombre);
  // Compañía 4 (o cualquier otra): todas las listas TPV/PDV + las extra.
  return nombre.includes('TPV') || nombre.includes('PDV') || LISTAS_CIA4_EXTRA.has(nombre);
}

@Injectable()
export class ProductosService implements OnModuleInit {
  private readonly logger = new Logger(ProductosService.name);

  constructor(
    @Inject(PG_POOL) private readonly pool: Pool,
    private readonly config: ConfigService,
  ) {}

  async onModuleInit() {
    await this.pool.query(`
      CREATE TABLE IF NOT EXISTS productos_precios (
        id bigserial PRIMARY KEY,
        lista_precio text NOT NULL,
        desc_lista text,
        referencia text NOT NULL,
        producto text,
        cia int,
        um text,
        precio numeric(14,2) DEFAULT 0,
        fecha_activacion date,
        fecha_inactivacion date,
        sincronizado_en timestamptz NOT NULL DEFAULT now(),
        UNIQUE (lista_precio, referencia)
      )
    `);
    // Categoría del producto (agregada al cambiar el API). ALTER idempotente.
    await this.pool.query(
      `ALTER TABLE productos_precios ADD COLUMN IF NOT EXISTS categoria text`,
    );
    await this.pool.query(`
      CREATE TABLE IF NOT EXISTS productos_agotados (
        lista_precio text NOT NULL,
        referencia text NOT NULL,
        agotado_por text,
        actualizado_en timestamptz NOT NULL DEFAULT now(),
        PRIMARY KEY (lista_precio, referencia)
      )
    `);
    await this.separarListasCia7();
  }

  /**
   * Migración única: antes las listas de cia 7 se guardaban con el mismo código
   * que las de cia 4 ("013" Olaya pisaba a "013" La 93). Borra esas filas
   * mezcladas, pasa Olaya/San Felipe a "7-0xx", devuelve a La 93 su "013" y
   * re-sincroniza. Solo actúa si aún hay filas de cia 7 sin prefijo.
   */
  private async separarListasCia7(): Promise<void> {
    const pendientes = await this.pool.query(
      `SELECT 1 FROM productos_precios WHERE cia = 7 AND lista_precio NOT LIKE '7-%' LIMIT 1`,
    );
    if (pendientes.rowCount === 0) return;
    const cliente = await this.pool.connect();
    try {
      await cliente.query('BEGIN');
      await cliente.query(
        `DELETE FROM productos_precios WHERE cia = 7 AND lista_precio NOT LIKE '7-%'`,
      );
      await cliente.query(
        `INSERT INTO productos_agotados (lista_precio, referencia, agotado_por, actualizado_en)
         SELECT '7-' || lista_precio, referencia, agotado_por, actualizado_en
           FROM productos_agotados WHERE lista_precio IN ('012', '013')
         ON CONFLICT (lista_precio, referencia) DO NOTHING`,
      );
      const hayPuntos = await cliente.query<{ t: string | null }>(
        `SELECT to_regclass('puntos_venta')::text AS t`,
      );
      if (hayPuntos.rows[0]?.t) {
        await cliente.query(
          `UPDATE puntos_venta SET lista_precio = '7-013'
            WHERE nombre ILIKE '%olaya%' AND lista_precio = '013'`,
        );
        await cliente.query(
          `UPDATE puntos_venta SET lista_precio = '7-012'
            WHERE nombre ILIKE '%felipe%' AND lista_precio = '012'`,
        );
        await cliente.query(
          `UPDATE puntos_venta SET lista_precio = '013'
            WHERE nombre ILIKE '%la 93%'`,
        );
      }
      await cliente.query('COMMIT');
    } catch (e) {
      await cliente.query('ROLLBACK');
      this.logger.error(
        `No se pudieron separar las listas de cia 7: ${e instanceof Error ? e.message : e}`,
      );
      return;
    } finally {
      cliente.release();
    }
    this.logger.log('Listas de cia 7 separadas (7-012, 7-013); re-sincronizando precios…');
    this.sincronizar().catch((e) =>
      this.logger.error(
        `Falló la re-sincronización tras separar listas: ${e instanceof Error ? e.message : e}`,
      ),
    );
  }

  private apiUrl(cia: number): string {
    const base = this.config.get<string>(
      'LISTAS_PRECIOS_URL',
      'https://apiconsulta.grupo-santacruz.com/listas-precios',
    );
    return `${base}?cia=${cia}&token=${TOKEN}`;
  }

  /** Descarga las filas crudas de una compañía. */
  private async descargar(cia: number): Promise<ApiProducto[]> {
    const res = await fetch(this.apiUrl(cia));
    if (!res.ok) {
      throw new Error(`La API (cia ${cia}) respondió ${res.status}`);
    }
    const payload = (await res.json()) as
      | ApiProducto[]
      | { data: ApiProducto[] };
    const datos = Array.isArray(payload) ? payload : payload?.data;
    if (!Array.isArray(datos)) {
      throw new Error(
        `Respuesta inesperada de la API de listas de precios (cia ${cia})`,
      );
    }
    return datos;
  }

  /** Actualiza la lista de precios automáticamente todos los días a las 7:50 a.m. */
  @Cron('50 7 * * *', {
    name: 'sincronizar-listas-precios',
    timeZone: 'America/Bogota',
  })
  async sincronizarProgramado(): Promise<void> {
    try {
      const r = await this.sincronizar();
      this.logger.log(
        `Sincronización programada (7:50 a.m.): ${r.total} precios en ${r.listas} listas.`,
      );
    } catch (e) {
      this.logger.error(
        `Falló la sincronización programada de listas de precios: ${
          e instanceof Error ? e.message : e
        }`,
      );
    }
  }

  private toFecha(valor?: string): string | null {
    if (!valor) return null;
    const fecha = String(valor).trim();
    return fecha ? fecha.slice(0, 10) : null;
  }

  /**
   * Descarga las listas de precios de las compañías 4, 6 y 7 y actualiza la
   * tabla. De cia 4 se conservan todas las listas TPV/PDV; de cia 6 solo
   * Concord, Alameda y Alameda 2; de cia 7 solo San Felipe y Olaya.
   */
  async sincronizar(): Promise<{ total: number; listas: number }> {
    // Descarga cada compañía y etiqueta cada fila con su compañía de origen.
    const datos: Array<{ p: ApiProducto; ciaFuente: number }> = [];
    for (const cia of CIAS) {
      const filasCia = await this.descargar(cia);
      for (const p of filasCia) datos.push({ p, ciaFuente: cia });
    }

    // Normaliza y descarta filas inválidas antes de insertar.
    const unicas = new Map<
      string,
      {
        lista: string;
        referencia: string;
        desc: string | null;
        producto: string | null;
        categoria: string | null;
        cia: number;
        um: string | null;
        precio: number;
        fa: string | null;
        fi: string | null;
      }
    >();
    // Hoy (YYYY-MM-DD): una fila con fecha_inactivacion en el pasado ya
    // "venció" en Siesa y no debe ganarle a una fila vigente, aunque tenga
    // fecha_activacion más reciente (pasó con Concord/ref. 2020: una fila
    // se activó e inactivó el MISMO día, y por tener la fecha de activación
    // más nueva se quedaba con el precio en vez de la fila vigente real).
    const hoy = new Date().toISOString().slice(0, 10);
    const vigente = (fi: string | null) => !fi || fi >= hoy;
    for (const { p, ciaFuente } of datos) {
      const codigo = String(p.LISTA_PRECIO ?? '').trim();
      const referencia = String(p.REFERENCIA ?? '').trim();
      if (!codigo || !referencia) continue;
      const lista = codigoLista(ciaFuente, codigo);
      // cia 4: todas TPV/PDV · cia 6: solo Concord/Alameda/Alameda 2.
      if (!listaPermitida(ciaFuente, p.DESC_LISTA)) continue;
      const clave = `${lista}|${referencia}`;
      const fa = this.toFecha(p.FECHA_ACTIVACION);
      const fi = this.toFecha(p.FECHA_INACTIVACION);
      const existente = unicas.get(clave);
      if (existente) {
        const existenteVigente = vigente(existente.fi);
        const actualVigente = vigente(fi);
        // Una fila vigente siempre le gana a una ya vencida, sin importar
        // cuál tenga la fecha de activación más reciente.
        if (existenteVigente && !actualVigente) continue;
        // Entre dos filas con el mismo estado de vigencia, gana la más
        // reciente por fecha de activación (empate: gana la primera).
        if (existenteVigente === actualVigente && (existente.fa ?? '') >= (fa ?? '')) continue;
      }
      unicas.set(clave, {
        lista,
        referencia,
        desc: p.DESC_LISTA ?? null,
        producto: p.PRODUCTO ?? null,
        categoria: p.CATEGORIA?.trim() || null,
        cia: p.CIA != null ? Number(p.CIA) : ciaFuente,
        um: p.UM ?? null,
        precio: p.PRECIO != null ? Number(p.PRECIO) : 0,
        fa,
        fi,
      });
    }
    const filas = [...unicas.values()];

    const listas = new Set(filas.map((f) => f.lista));
    const LOTE = 1000;
    const cliente = await this.pool.connect();
    let total = 0;
    try {
      await cliente.query('BEGIN');
      for (let i = 0; i < filas.length; i += LOTE) {
        const lote = filas.slice(i, i + LOTE);
        const valores: unknown[] = [];
        const placeholders = lote.map((f, n) => {
          const b = n * 10;
          valores.push(
            f.lista, f.desc, f.referencia, f.producto, f.categoria, f.cia,
            f.um, f.precio, f.fa, f.fi,
          );
          return `($${b + 1},$${b + 2},$${b + 3},$${b + 4},$${b + 5},$${b + 6},$${b + 7},$${b + 8},$${b + 9},$${b + 10}, now())`;
        });
        await cliente.query(
          `INSERT INTO productos_precios
             (lista_precio, desc_lista, referencia, producto, categoria, cia, um, precio,
              fecha_activacion, fecha_inactivacion, sincronizado_en)
           VALUES ${placeholders.join(',')}
           ON CONFLICT (lista_precio, referencia) DO UPDATE SET
             desc_lista = EXCLUDED.desc_lista,
             producto = EXCLUDED.producto,
             categoria = EXCLUDED.categoria,
             cia = EXCLUDED.cia,
             um = EXCLUDED.um,
             precio = EXCLUDED.precio,
             fecha_activacion = EXCLUDED.fecha_activacion,
             fecha_inactivacion = EXCLUDED.fecha_inactivacion,
             sincronizado_en = now()`,
          valores,
        );
        total += lote.length;
      }
      // Conserva solo: listas TPV/PDV de otras compañías (cia 4) más las
      // extra de cia 4, y las listas permitidas de cia 6. Elimina el resto.
      await cliente.query(
        `DELETE FROM productos_precios
         WHERE upper(btrim(regexp_replace(coalesce(desc_lista,''), '\\s+', ' ', 'g'))) <> ALL ($1::text[])
         AND NOT (
           (upper(coalesce(desc_lista,'')) LIKE '%TPV%'
             OR upper(coalesce(desc_lista,'')) LIKE '%PDV%')
           AND coalesce(cia, 0) <> 6
         )`,
        [[...LISTAS_CIA6_PERMITIDAS, ...LISTAS_CIA4_EXTRA]],
      );
      // Elimina listas residuales/duplicadas con muy pocos productos.
      await cliente.query(
        `DELETE FROM productos_precios
         WHERE lista_precio IN (
           SELECT lista_precio FROM productos_precios
           GROUP BY lista_precio HAVING COUNT(*) < 10
         )`,
      );
      await cliente.query('COMMIT');
    } catch (e) {
      await cliente.query('ROLLBACK');
      throw e;
    } finally {
      cliente.release();
    }

    this.logger.log(`Sincronizados ${total} productos en ${listas.size} listas`);
    return { total, listas: listas.size };
  }

  /** Listas de precios disponibles con su número de productos. */
  async listas(): Promise<ListaPrecio[]> {
    const res = await this.pool.query<ListaPrecio>(
      `SELECT lista_precio,
              MAX(desc_lista) AS desc_lista,
              COUNT(*)::int AS productos
       FROM productos_precios
       GROUP BY lista_precio
       ORDER BY desc_lista NULLS LAST, lista_precio`,
    );
    return res.rows;
  }

  /** Productos de una lista (o todos) con búsqueda opcional. */
  async listar(
    listaPrecio?: string,
    buscar?: string,
  ): Promise<ProductoPrecioRow[]> {
    const cond: string[] = [];
    const params: unknown[] = [];
    let i = 1;
    if (listaPrecio) {
      cond.push(`p.lista_precio = $${i++}`);
      params.push(listaPrecio);
    }
    if (buscar?.trim()) {
      cond.push(
        `(p.producto ILIKE $${i} OR p.referencia ILIKE $${i} OR p.categoria ILIKE $${i})`,
      );
      params.push(`%${buscar.trim()}%`);
      i++;
    }
    const where = cond.length ? `WHERE ${cond.join(' AND ')}` : '';
    const res = await this.pool.query<ProductoPrecioRow>(
            `SELECT p.id, p.lista_precio, p.desc_lista, p.referencia, p.producto, p.categoria, p.cia, p.um,
              p.precio, p.fecha_activacion, p.fecha_inactivacion, p.sincronizado_en,
              (a.referencia IS NOT NULL) AS agotado
             FROM productos_precios p
             LEFT JOIN productos_agotados a ON a.lista_precio = p.lista_precio AND a.referencia = p.referencia
       ${where}
             ORDER BY p.producto NULLS LAST
       LIMIT 1000`,
      params,
    );
    return res.rows;
  }

  async actualizarAgotado(lista: string, referencia: string, agotado: boolean, usuario: string) {
    const listaLimpia = String(lista ?? '').trim();
    const referenciaLimpia = String(referencia ?? '').trim();
    if (!listaLimpia || !referenciaLimpia || typeof agotado !== 'boolean') throw new BadRequestException('Lista, referencia y estado agotado son obligatorios.');
    const producto = await this.pool.query(`SELECT 1 FROM productos_precios WHERE lista_precio = $1 AND referencia = $2 LIMIT 1`, [listaLimpia, referenciaLimpia]);
    if (!producto.rowCount) throw new NotFoundException('El producto no existe en esa lista.');
    if (agotado) {
      await this.pool.query(`INSERT INTO productos_agotados (lista_precio, referencia, agotado_por) VALUES ($1, $2, $3) ON CONFLICT (lista_precio, referencia) DO UPDATE SET agotado_por = EXCLUDED.agotado_por, actualizado_en = now()`, [listaLimpia, referenciaLimpia, usuario || null]);
    } else {
      await this.pool.query(`DELETE FROM productos_agotados WHERE lista_precio = $1 AND referencia = $2`, [listaLimpia, referenciaLimpia]);
    }
    return { lista_precio: listaLimpia, referencia: referenciaLimpia, agotado };
  }

  /**
   * Cuántos pedidos (últimos `dias`) incluyen cada referencia, en todos los
   * puntos. Sirve para ordenar la lista de productos: primero los que sí se
   * mueven. Devuelve { referencia: nPedidos } (referencia sin ceros a la izq.).
   */
  async movimientos(dias = 90): Promise<Record<string, number>> {
    const d = Math.min(365, Math.max(1, Math.trunc(Number(dias)) || 90));
    const res = await this.pool.query<{ referencia: string; n: string }>(
      `SELECT ltrim(btrim(it->'producto'->>'referencia'), '0') AS referencia,
              COUNT(DISTINCT p.id) AS n
         FROM pedidos p,
              jsonb_array_elements(COALESCE(p.data->'carrito', '[]'::jsonb)) AS it
        WHERE p.fecha >= now() - ($1 || ' days')::interval
          AND COALESCE(it->'producto'->>'referencia', '') <> ''
        GROUP BY 1`,
      [String(d)],
    );
    const mapa: Record<string, number> = {};
    for (const r of res.rows) if (r.referencia) mapa[r.referencia] = Number(r.n) || 0;
    return mapa;
  }

  async ultimaSincronizacion(): Promise<string | null> {
    const res = await this.pool.query<{ max: string | null }>(
      `SELECT MAX(sincronizado_en) AS max FROM productos_precios`,
    );
    return res.rows[0]?.max ?? null;
  }
}
