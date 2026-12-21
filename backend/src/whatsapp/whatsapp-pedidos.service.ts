import { BadRequestException, HttpException, Inject, Injectable, NotFoundException } from '@nestjs/common';
import { randomUUID } from 'crypto';
import { Pool } from 'pg';
import { PG_POOL } from '../database/database.module';
import { PedidosService } from '../pedidos/pedidos.service';
import { WhatsappCatalogoService } from './whatsapp-catalogo.service';
import { WhatsappClientesService } from './whatsapp-clientes.service';

const METODOS_PAGO = new Map([
  ['efectivo', 'Efectivo'], ['qr', 'QR'], ['tarjeta', 'Tarjeta'],
  ['transferencia', 'Transferencia'], ['credito', 'Crédito'], ['crédito', 'Crédito'], ['mixto', 'Mixto'],
]);

function objeto(valor: unknown): Record<string, unknown> {
  if (!valor || typeof valor !== 'object' || Array.isArray(valor)) throw new BadRequestException('El cuerpo debe ser un objeto JSON.');
  return valor as Record<string, unknown>;
}

function identificador(valor: unknown, campo: string): string {
  if ((typeof valor !== 'string' && typeof valor !== 'number') || !String(valor).trim() || String(valor).length > 100) throw new BadRequestException(`${campo} es obligatorio.`);
  return String(valor).trim();
}

function textoOpcional(valor: unknown, campo: string, maximo = 500): string | undefined {
  if (valor === undefined || valor === null) return undefined;
  if (typeof valor !== 'string' || valor.length > maximo) throw new BadRequestException(`${campo} no es válido.`);
  return valor.trim() || undefined;
}

@Injectable()
export class WhatsappPedidosService {
  constructor(private readonly pedidos: PedidosService, private readonly clientes: WhatsappClientesService, private readonly catalogo: WhatsappCatalogoService, @Inject(PG_POOL) private readonly pool: Pool) {}

  private carrito(cotizacion: Awaited<ReturnType<WhatsappCatalogoService['cotizar']>>, lista: string | null) {
    if (cotizacion.items_por_confirmar) throw new HttpException({ error: { codigo: 'ITEMS_POR_CONFIRMAR', mensaje: 'Confirma la cantidad y unidad de venta de todos los productos antes de crear el pedido.', detalles: { items: cotizacion.items.filter((item) => !item.calculable) } } }, 422);
    return cotizacion.items.map((item) => ({
      id: randomUUID(),
      producto: { id: item.sku, referencia: item.sku, producto: item.nombre ?? '', um: item.cantidad_kg === undefined ? 'UND' : 'KG', precio: item.precio_unitario, lista_precio: lista },
      cantidad: item.cantidad_kg ?? item.cantidad,
      alVacio: false, porcionado: false, corte: '', gramos: 0, unidades: 0, notas: item.nota ?? '',
    }));
  }

  async crear(entrada: unknown) {
    const datos = objeto(entrada);
    const permitidos = ['cliente_id', 'direccion_id', 'punto_venta_id', 'items', 'metodo_pago', 'paga_con', 'notas_cliente', 'fecha_entrega_preferida', 'franja_entrega', 'canal_origen', 'conversacion_id', 'estado'];
    if (Object.keys(datos).some((campo) => !permitidos.includes(campo))) throw new BadRequestException('El pedido contiene campos no admitidos.');
    const clienteId = identificador(datos.cliente_id, 'cliente_id');
    const direccionId = identificador(datos.direccion_id, 'direccion_id');
    const puntoSolicitado = datos.punto_venta_id == null ? undefined : identificador(datos.punto_venta_id, 'punto_venta_id');
    const pago = typeof datos.metodo_pago === 'string' ? METODOS_PAGO.get(datos.metodo_pago.trim().toLowerCase()) : undefined;
    if (!pago) throw new BadRequestException('Indica un método de pago válido.');
    if (datos.paga_con != null && (typeof datos.paga_con !== 'number' || !Number.isFinite(datos.paga_con) || datos.paga_con < 0)) throw new BadRequestException('paga_con debe ser un valor no negativo.');
    const notas = textoOpcional(datos.notas_cliente, 'notas_cliente');
    const franja = textoOpcional(datos.franja_entrega, 'franja_entrega', 100);
    const fechaEntrega = textoOpcional(datos.fecha_entrega_preferida, 'fecha_entrega_preferida', 10);
    if (fechaEntrega && (!/^\d{4}-\d{2}-\d{2}$/.test(fechaEntrega) || Number.isNaN(Date.parse(`${fechaEntrega}T12:00:00Z`)) || new Date(`${fechaEntrega}T12:00:00Z`).toISOString().slice(0, 10) !== fechaEntrega)) throw new BadRequestException('La fecha de entrega debe tener formato AAAA-MM-DD y ser válida.');
    const hoy = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Bogota', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
    if (fechaEntrega && fechaEntrega < hoy) throw new BadRequestException('La fecha de entrega no puede ser anterior a hoy.');
    const canal = textoOpcional(datos.canal_origen, 'canal_origen', 100) ?? 'whatsapp_ia';
    if (canal !== 'whatsapp_ia') throw new BadRequestException('El canal de origen debe ser whatsapp_ia.');
    const conversacion = datos.conversacion_id == null ? undefined : identificador(datos.conversacion_id, 'conversacion_id');
    if (datos.estado != null && !['en proceso', 'pendiente_confirmacion'].includes(String(datos.estado).trim().toLowerCase())) throw new BadRequestException('Los pedidos se crean en proceso.');

    const { cliente, direccion, ubicacion } = await this.clientes.datosParaPedido(clienteId, direccionId);
    const punto = ubicacion.punto_venta;
    const cotizacion = await this.catalogo.cotizar(punto.punto_venta_id, datos.items);
    const carrito = this.carrito(cotizacion, punto.lista_precios_id);
    const tarifa = ubicacion.tarifa_domicilio;
    const domicilioGratis = tarifa.gratis_desde > 0 && cotizacion.total_aproximado >= tarifa.gratis_desde - Math.max(0, tarifa.gratis_margen);
    const valorDomicilio = domicilioGratis ? 0 : tarifa.valor;

    const id = randomUUID();
    const pedido = {
      id, fecha: new Date().toISOString(), estado: 'En proceso', anulado: false,
      punto: { id: String(punto.punto_venta_id), codigo: punto.codigo, nombre: punto.nombre },
      cliente: { id: String(cliente.id), nit_cedula: cliente.nit_cedula ?? '', nombre: cliente.nombre ?? '',
        direccion: direccion.direccion, barrio: direccion.barrio ?? '', ciudad: direccion.ciudad ?? '',
        referencia: direccion.indicaciones ?? '', telefono: direccion.telefono_recibe ?? cliente.telefono ?? '', correo: cliente.correo ?? '',
        lat: ubicacion.ubicacion.lat, lng: ubicacion.ubicacion.lng, horeca: !!cliente.horeca, fundacion: !!cliente.fundacion, activo: true },
      carrito, pago, entrega: 'domicilio', valorDomicilio, total: cotizacion.total_aproximado + valorDomicilio,
      entregaProgramada: !!fechaEntrega && fechaEntrega !== hoy, fechaProgramada: fechaEntrega && fechaEntrega !== hoy ? fechaEntrega : undefined,
      observacion: [notas, direccion.nombre_recibe ? `Recibe: ${direccion.nombre_recibe}` : '', datos.paga_con != null ? `Paga con: ${datos.paga_con}` : '', franja ? `Franja de entrega: ${franja}` : '', ubicacion.coincidencia === 'predeterminada' ? 'Punto 93 predeterminado; domicilio por confirmar' : ''].filter(Boolean).join(' | '), vendedorNombre: 'WhatsApp IA',
      whatsapp: { cliente_id: clienteId, direccion_id: direccionId, canal_origen: canal, conversacion_id: conversacion ?? null,
        paga_con: datos.paga_con ?? null, fecha_entrega_preferida: fechaEntrega ?? null, franja_entrega: franja ?? null, tarifa_domicilio: tarifa, items: cotizacion.items },
    };
    const guardado = await this.pedidos.guardar(pedido, undefined, { integracionWhatsapp: true });
    return { pedido_id: id, numero: guardado.comanda ?? String(guardado.consecutivo ?? ''), estado: 'En proceso',
      punto_venta: punto, total_aproximado: pedido.total, valor_domicilio: valorDomicilio, items_por_confirmar: 0, url_seguimiento: null,
      advertencias: [...(ubicacion.coincidencia === 'predeterminada' ? ['GOOGLE_MAPS_NO_CONFIGURADO', 'DOMICILIO_POR_CONFIRMAR'] : []), ...(puntoSolicitado && puntoSolicitado !== String(punto.punto_venta_id) ? ['PUNTO_ASIGNADO_SEGUN_DIRECCION'] : [])] };
  }

  private async registro(id: string) {
    identificador(id, 'pedido_id');
    const resultado = await this.pool.query<{ data: Parameters<PedidosService['guardar']>[0]; meta: { facturaValor?: unknown } | null; version: string }>(
      `SELECT data, meta, actualizado_en::text AS version FROM pedidos WHERE id = $1
        AND jsonb_typeof(data->'whatsapp') = 'object' AND data->'whatsapp'->>'canal_origen' = 'whatsapp_ia'`, [id],
    );
    if (!resultado.rows[0]) throw new NotFoundException('Pedido de WhatsApp no encontrado.');
    return resultado.rows[0];
  }

  async listar(filtros: Record<string, string>) {
    if (Object.keys(filtros).some((campo) => !['cliente_id', 'estado', 'punto_venta_id', 'limite'].includes(campo))) throw new BadRequestException('Filtro no admitido.');
    const limite = filtros.limite === undefined ? 20 : Number(filtros.limite);
    if (!Number.isInteger(limite) || limite < 1 || limite > 100) throw new BadRequestException('El límite debe estar entre 1 y 100.');
    const cliente = filtros.cliente_id === undefined ? null : identificador(filtros.cliente_id, 'cliente_id');
    const punto = filtros.punto_venta_id === undefined ? null : identificador(filtros.punto_venta_id, 'punto_venta_id');
    const estado = filtros.estado === undefined ? null : textoOpcional(filtros.estado, 'estado', 100)?.toLowerCase();
    const resultado = await this.pool.query<{ data: Parameters<PedidosService['guardar']>[0]; meta: { facturaValor?: unknown } | null; total: string }>(
      `SELECT data, meta, COUNT(*) OVER()::text AS total FROM pedidos
        WHERE jsonb_typeof(data->'whatsapp') = 'object' AND data->'whatsapp'->>'canal_origen' = 'whatsapp_ia'
          AND ($1::text IS NULL OR data->'whatsapp'->>'cliente_id' = $1)
          AND ($2::text IS NULL OR punto_id::text = $2) AND ($3::text IS NULL OR lower(estado) = $3)
        ORDER BY fecha DESC, id DESC LIMIT $4`, [cliente, punto, estado ?? null, limite],
    );
    return { pedidos: resultado.rows.map(({ data, meta }) => ({ pedido_id: data.id, numero: data.comanda, fecha: data.fecha, estado: data.estado,
      punto_venta_codigo: data.punto?.codigo ?? null, total_aproximado: data.total ?? null, total_final: meta?.facturaValor ?? null })), total: Number(resultado.rows[0]?.total ?? 0) };
  }

  async obtener(id: string) {
    const { data, meta } = await this.registro(id);
    const items = (data.carrito ?? []).map((item) => {
      const producto = item.producto as { referencia?: string; producto?: string; um?: string; precio?: number } | undefined;
      const cantidad = Number(item.cantidad ?? 0);
      const precio = Number(producto?.precio ?? 0);
      const unidad = String(producto?.um ?? '').trim().toUpperCase() === 'KG' ? 'kg' : 'und';
      return { sku: producto?.referencia ?? null, nombre: producto?.producto ?? null, cantidad, unidad,
        ...(unidad === 'kg' ? { cantidad_kg: cantidad } : {}), precio_unitario: precio,
        subtotal_aprox: Math.round(precio * cantidad), nota: (item as { notas?: string }).notas ?? '' };
    });
    return { pedido_id: data.id, numero: data.comanda, estado: data.estado, fecha: data.fecha, punto_venta: data.punto,
      cliente: data.cliente, items, total_aproximado: data.total, total_final: meta?.facturaValor ?? null,
      valor_domicilio: data.valorDomicilio, metodo_pago: data.pago, observaciones: data.observacion, trazabilidad: data.trazabilidad ?? [] };
  }

  private verificarEditable(estado: unknown) {
    if (!['en proceso', 'en producción', 'en produccion'].includes(String(estado ?? '').trim().toLowerCase())) {
      throw new HttpException({ error: { codigo: 'PEDIDO_NO_EDITABLE', mensaje: 'El pedido ya avanzó y debe gestionarse desde SIGCOMPRO.' } }, 422);
    }
  }

  async actualizar(id: string, entrada: unknown) {
    const datos = objeto(entrada);
    const campos = ['metodo_pago', 'notas_cliente'];
    if (!Object.keys(datos).length || Object.keys(datos).some((campo) => !campos.includes(campo))) throw new BadRequestException('Solo se pueden actualizar método de pago y notas del cliente.');
    const { data, version } = await this.registro(id);
    if (datos.metodo_pago !== undefined) {
      const pago = typeof datos.metodo_pago === 'string' ? METODOS_PAGO.get(datos.metodo_pago.trim().toLowerCase()) : undefined;
      if (!pago) throw new BadRequestException('Indica un método de pago válido.');
      data.pago = pago;
    }
    if (datos.notas_cliente !== undefined) data.observacion = textoOpcional(datos.notas_cliente, 'notas_cliente') ?? '';
    await this.pedidos.guardar(data, undefined, { versionEsperada: version, integracionWhatsapp: true });
    return this.obtener(id);
  }

  async reemplazarItems(id: string, entrada: unknown) {
    const datos = objeto(entrada);
    if (Object.keys(datos).some((campo) => campo !== 'items')) throw new BadRequestException('Solo se admiten los productos.');
    const { data, version } = await this.registro(id);
    this.verificarEditable(data.estado);
    const whatsapp = data.whatsapp as Record<string, unknown>;
    const puntoId = identificador(data.punto?.id, 'punto_venta_id');
    const cotizacion = await this.catalogo.cotizar(puntoId, datos.items);
    data.carrito = this.carrito(cotizacion, null);
    const tarifa = whatsapp.tarifa_domicilio as { valor: number; gratis_desde: number; gratis_margen: number };
    if (!tarifa) throw new BadRequestException('El pedido no tiene tarifa de domicilio registrada.');
    const gratis = tarifa.gratis_desde > 0 && cotizacion.total_aproximado >= tarifa.gratis_desde - Math.max(0, tarifa.gratis_margen);
    data.valorDomicilio = gratis ? 0 : tarifa.valor;
    data.total = cotizacion.total_aproximado + Number(data.valorDomicilio);
    data.whatsapp = { ...whatsapp, items: cotizacion.items };
    await this.pedidos.guardar(data, undefined, { versionEsperada: version, integracionWhatsapp: true });
    return this.obtener(id);
  }

  async cancelar(id: string, entrada: unknown) {
    const datos = objeto(entrada);
    if (Object.keys(datos).some((campo) => !['motivo', 'cancelado_por'].includes(campo))) throw new BadRequestException('El cuerpo contiene campos no admitidos.');
    const motivo = textoOpcional(datos.motivo, 'motivo');
    if (!motivo) throw new BadRequestException('Indica el motivo de la cancelación.');
    const canceladoPor = textoOpcional(datos.cancelado_por, 'cancelado_por', 100);
    const { data, version } = await this.registro(id);
    this.verificarEditable(data.estado);
    data.estado = 'Cancelado';
    data.anulado = true;
    data.motivo = motivo;
    data.whatsapp = { ...(data.whatsapp as Record<string, unknown>), cancelado_por: canceladoPor ?? null };
    await this.pedidos.guardar(data, undefined, { versionEsperada: version, integracionWhatsapp: true });
    return { pedido_id: id, estado: 'cancelado' };
  }
}