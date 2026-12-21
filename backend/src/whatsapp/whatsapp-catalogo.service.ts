import { BadRequestException, HttpException, Injectable, ServiceUnavailableException } from '@nestjs/common';
import { Inject } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Pool } from 'pg';
import { PG_POOL } from '../database/database.module';
import { PuntosVentaService } from '../puntos-venta/puntos-venta.service';
import { ProductosService, type ProductoPrecioRow } from '../productos/productos.service';

function errorNegocio(codigo: string, mensaje: string, detalles?: Record<string, unknown>, estado = 422): never {
  throw new HttpException({ error: { codigo, mensaje, ...(detalles ? { detalles } : {}) } }, estado);
}

export interface ItemCotizacion {
  sku: string;
  cantidad: number;
  unidad: string;
  nota?: string;
}

@Injectable()
export class WhatsappCatalogoService {
  constructor(@Inject(PG_POOL) private readonly pool: Pool, private readonly puntos: PuntosVentaService, private readonly productos: ProductosService, private readonly config: ConfigService) {}

  async listarPuntos() {
    const puntos = await this.puntos.listar();
    return { puntos_venta: puntos.map((punto) => ({
      punto_venta_id: punto.id, codigo: punto.codigo, nombre: punto.nombre,
      direccion: punto.direccion, telefono: punto.telefono, horario: null, activo: punto.activo,
    })) };
  }

  async resolver(direccion: unknown, ciudad: unknown) {
    if (typeof direccion !== 'string' || direccion.trim().length < 5 || direccion.length > 255 || typeof ciudad !== 'string' || !ciudad.trim() || ciudad.length > 120) throw new BadRequestException('Indica una dirección y ciudad válidas.');
    const clave = this.config.get<string>('GOOGLE_MAPS_API_KEY')?.trim();
    if (!clave) {
      const puntos = await this.puntos.listar();
      const candidatos = puntos.filter((punto) => punto.activo && (/^0*1(?:\D|$)/.test(String(punto.codigo ?? '').trim()) || String(punto.drivin_localidad ?? '').trim().toLowerCase() === 'la 93' || /\b93\b/.test(punto.nombre)));
      if (candidatos.length !== 1) return errorNegocio('PUNTO_PREDETERMINADO_NO_DISPONIBLE', 'No se pudo identificar un único punto activo de la 93.');
      const punto = candidatos[0];
      return { direccion_ingresada: direccion.trim(), direccion_geocodificada: null,
        ubicacion: { lat: null, lng: null }, distancia_km: null,
        punto_venta: { punto_venta_id: punto.id, codigo: punto.codigo, nombre: punto.nombre, lista_precios_id: punto.lista_precio },
        tarifa_domicilio: { valor: Number(punto.dom_valor_base) || 0, gratis_desde: Number(punto.dom_gratis_desde) || 0, gratis_margen: Number(punto.dom_gratis_margen) || 0 },
        coincidencia: 'predeterminada', advertencias: ['GOOGLE_MAPS_NO_CONFIGURADO', 'DOMICILIO_POR_CONFIRMAR'] };
    }
    const parametros = new URLSearchParams({ address: `${direccion.trim()}, ${ciudad.trim()}, Colombia`, components: 'country:CO', region: 'co', language: 'es', key: clave });
    let datos: { status?: string; results?: Array<{ formatted_address?: string; partial_match?: boolean; geometry?: { location_type?: string; location?: { lat?: number; lng?: number } } }> };
    try {
      const respuesta = await fetch(`https://maps.googleapis.com/maps/api/geocode/json?${parametros}`, { signal: AbortSignal.timeout(7000) });
      if (!respuesta.ok) throw new Error('Google no respondió correctamente');
      datos = await respuesta.json() as typeof datos;
    } catch { throw new ServiceUnavailableException('No fue posible consultar Google Maps.'); }
    if (datos.status === 'ZERO_RESULTS') return errorNegocio('DIRECCION_NO_ENCONTRADA', 'No se encontró la dirección. Confírmala con el cliente.');
    if (datos.status !== 'OK' || !Array.isArray(datos.results)) throw new ServiceUnavailableException('Google Maps no pudo procesar la dirección.');
    const ubicacion = datos.results.find((resultado) => !resultado.partial_match && ['ROOFTOP', 'RANGE_INTERPOLATED'].includes(resultado.geometry?.location_type ?? '') && Number.isFinite(resultado.geometry?.location?.lat) && Number.isFinite(resultado.geometry?.location?.lng));
    if (!ubicacion?.geometry?.location) return errorNegocio('DIRECCION_NO_CONFIRMADA', 'La dirección no pudo ubicarse con suficiente precisión; requiere revisión.');
    const { lat, lng } = ubicacion.geometry.location as { lat: number; lng: number };
    if (lat < -90 || lat > 90 || lng < -180 || lng > 180 || lat === 0 && lng === 0) return errorNegocio('DIRECCION_NO_CONFIRMADA', 'La ubicación de la dirección no es válida.');
    const puntos = await this.puntos.listar();
    const radianes = (grados: number) => grados * Math.PI / 180;
    const candidatos = puntos.filter((punto) => punto.activo && punto.lat != null && punto.lng != null && Number.isFinite(Number(punto.lat)) && Number.isFinite(Number(punto.lng)) && Math.abs(Number(punto.lat)) <= 90 && Math.abs(Number(punto.lng)) <= 180 && !(Number(punto.lat) === 0 && Number(punto.lng) === 0)).map((punto) => {
      const diferenciaLat = radianes(Number(punto.lat) - lat);
      const diferenciaLng = radianes(Number(punto.lng) - lng);
      const distancia = 2 * 6371 * Math.asin(Math.min(1, Math.sqrt(Math.sin(diferenciaLat / 2) ** 2 + Math.cos(radianes(lat)) * Math.cos(radianes(Number(punto.lat))) * Math.sin(diferenciaLng / 2) ** 2)));
      return { punto, distancia };
    }).sort((primero, segundo) => primero.distancia - segundo.distancia);
    const masCercano = candidatos[0];
    if (!masCercano) return errorNegocio('PUNTO_NO_DISPONIBLE', 'No hay puntos activos con coordenadas configuradas.');
    const tarifa = masCercano.punto;
    const valorDomicilio = (Number(tarifa.dom_valor_base) || 0) + Math.max(0, Math.ceil(masCercano.distancia) - (Number(tarifa.dom_km_base) || 0)) * (Number(tarifa.dom_valor_km) || 0);
    return { direccion_ingresada: direccion.trim(), direccion_geocodificada: ubicacion.formatted_address ?? null,
      ubicacion: { lat, lng }, distancia_km: Math.round(masCercano.distancia * 100) / 100,
      punto_venta: { punto_venta_id: masCercano.punto.id, codigo: masCercano.punto.codigo, nombre: masCercano.punto.nombre, lista_precios_id: masCercano.punto.lista_precio },
      tarifa_domicilio: { valor: valorDomicilio, gratis_desde: Number(tarifa.dom_gratis_desde) || 0, gratis_margen: Number(tarifa.dom_gratis_margen) || 0 },
      coincidencia: ubicacion.geometry.location_type === 'ROOFTOP' ? 'exacta' : 'aproximada' };
  }

  private async listaPunto(id: unknown): Promise<{ id: string; lista: string }> {
    if ((typeof id !== 'string' && typeof id !== 'number') || !String(id).trim() || String(id).length > 100) throw new BadRequestException('Indica un punto de venta válido.');
    const punto = await this.puntos.obtener(String(id));
    if (!punto.activo) return errorNegocio('PUNTO_INACTIVO', 'El punto de venta no está activo.');
    if (!punto.lista_precio) return errorNegocio('LISTA_PRECIOS_NO_CONFIGURADA', 'El punto de venta no tiene lista de precios configurada.');
    return { id: String(punto.id), lista: punto.lista_precio };
  }

  private convertirProducto(producto: ProductoPrecioRow) {
    return { producto_id: producto.id, sku: producto.referencia, nombre: producto.producto, unidad_venta: producto.um,
      precio: Number(producto.precio), precio_base_catalogo: null, disponible_en_punto: !producto.agotado, imagen_url: null };
  }

  async buscarProductos(id: unknown, consulta: unknown, limite: unknown) {
    if (consulta !== undefined && (typeof consulta !== 'string' || consulta.length > 120)) throw new BadRequestException('La búsqueda no es válida.');
    const numero = limite === undefined ? 20 : Number(limite);
    if (!Number.isInteger(numero) || numero < 1 || numero > 100) throw new BadRequestException('El límite debe estar entre 1 y 100.');
    const punto = await this.listaPunto(id);
    const productos = await this.productos.listar(punto.lista, consulta as string | undefined);
    return { punto_venta_id: punto.id, productos: productos.slice(0, numero).map((producto) => this.convertirProducto(producto)) };
  }

  async cotizar(id: unknown, items: unknown) {
    if (!Array.isArray(items) || items.length === 0 || items.length > 100) throw new BadRequestException('Indica entre 1 y 100 productos.');
    const punto = await this.listaPunto(id);
    const solicitados = items as ItemCotizacion[];
    for (const item of solicitados) {
      if (!item || typeof item.sku !== 'string' || !item.sku.trim() || item.sku.length > 100 || typeof item.cantidad !== 'number' || !Number.isFinite(item.cantidad) || item.cantidad <= 0 || item.cantidad > 100000 || typeof item.unidad !== 'string' || !['kg', 'lb', 'und'].includes(item.unidad.toLowerCase().trim()) || item.nota !== undefined && (typeof item.nota !== 'string' || item.nota.length > 500) || Object.keys(item).some((campo) => !['sku', 'cantidad', 'unidad', 'nota'].includes(campo))) throw new BadRequestException('Cada producto necesita SKU, cantidad positiva y unidad kg, lb o und.');
    }
    const consulta = await this.pool.query<ProductoPrecioRow>(
      `SELECT p.id, p.lista_precio, p.referencia, p.producto, p.um, p.precio,
              (a.referencia IS NOT NULL) AS agotado
         FROM productos_precios p LEFT JOIN productos_agotados a
           ON a.lista_precio = p.lista_precio AND a.referencia = p.referencia
        WHERE p.lista_precio = $1 AND p.referencia = ANY($2::text[])`,
      [punto.lista, [...new Set(solicitados.map((item) => item.sku.trim()))]],
    );
    const encontrados = new Map(consulta.rows.map((producto) => [producto.referencia, producto]));
    const detalles = solicitados.map((item) => {
      const producto = encontrados.get(item.sku.trim());
      if (!producto || producto.agotado) return errorNegocio('PRODUCTO_NO_DISPONIBLE', `El producto '${item.sku}' no está disponible en este punto.`, { sku: item.sku });
      const precio = Number(producto.precio);
      if (!Number.isFinite(precio) || precio <= 0) return errorNegocio('PRECIO_NO_DISPONIBLE', `El producto '${item.sku}' no tiene un precio válido.`, { sku: item.sku });
      const unidad = item.unidad.trim().toLowerCase();
      const unidadVenta = (producto.um ?? '').trim().toUpperCase();
      if (!['KG', 'UND', 'UN', 'UNIDAD', 'UNIDADES'].includes(unidadVenta)) return errorNegocio('UNIDAD_VENTA_NO_SOPORTADA', `La unidad de venta de '${item.sku}' requiere revisión.`, { sku: item.sku });
      const porPeso = unidadVenta === 'KG';
      const calculable = porPeso ? unidad === 'kg' || unidad === 'lb' : unidad === 'und';
      const cantidadKg = porPeso && calculable ? item.cantidad * (unidad === 'lb' ? 0.5 : 1) : undefined;
      return { sku: producto.referencia, nombre: producto.producto, cantidad: item.cantidad, unidad,
        ...(cantidadKg !== undefined ? { cantidad_kg: cantidadKg } : {}), precio_unitario: calculable ? precio : null,
        subtotal_aprox: calculable ? Math.round(precio * (cantidadKg ?? item.cantidad)) : null,
        calculable, ...(!calculable ? { motivo: porPeso ? 'Este producto se vende por peso; solicita la cantidad en kilogramos.' : 'Este producto se vende por unidades.' } : {}), ...(item.nota ? { nota: item.nota } : {}) };
    });
    return { punto_venta_id: punto.id, items: detalles, total_aproximado: detalles.reduce((total, item) => total + (item.subtotal_aprox ?? 0), 0), items_por_confirmar: detalles.filter((item) => !item.calculable).length };
  }
}