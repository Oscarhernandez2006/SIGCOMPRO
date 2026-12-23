import { apiFetch } from "./api";
import { API_URL } from "./api";
import { getToken } from "./auth";
import type { Pedido, TrazaEvento } from "@/app/(panel)/pedidos/page";

/** Una línea del carrito preparada por un porcionador dentro de un alistamiento segmentado. */
export interface SegmentoAlistamiento {
  /** Id del ítem del carrito al que corresponde este segmento. */
  itemId: string;
  referencia: string;
  producto: string;
  um: string;
  cantidad: number;
  porcionador?: string;
  inicio?: string;
  fin?: string;
  /** Preparación del ítem (solo productos por kg: Entero/Relajado/Picado/Molido). */
  preparacion?: "" | "ENTERO" | "RELAJADO" | "PICADO" | "MOLIDA";
}

/** Metadata de despacho asociada a un pedido (se guarda junto al pedido). */
export interface DespachoMeta {
  evidenciaEntregaClub?: boolean;
  porcionador?: string;
  inicio?: string;
  fin?: string;
  /**
   * Alistamiento SEGMENTADO por producto: cada línea del carrito la prepara
   * un porcionador distinto, con sus propios tiempos. Cuando está activo,
   * `porcionador`/`inicio`/`fin` de arriba quedan como el RESUMEN global
   * (inicio = el primero que arranca, fin = cuando TODOS terminan) para no
   * romper el resto del flujo (facturación, despacho, liquidación, etc.).
   */
  segmentado?: boolean;
  segmentos?: SegmentoAlistamiento[];
  /** Número de la factura. */
  facturaNumero?: string;
  /** Valor facturado (puede diferir del total del pedido). */
  facturaValor?: number;
  /** Nombre del facturador (usuario con rol facturador) que hizo la factura. */
  facturadoPor?: string;
  /** Comanda adicional de una factura ya registrada en otro pedido (valor $0, con clave dinámica). */
  facturaCompartida?: { pedidoPrincipal: number; comandaPrincipal?: string | null; en?: string } | null;
  /** Número de aprobación de la transferencia (se digita en Cuadre de caja). */
  numeroAprobacion?: string;
  /** Domiciliario asignado para el despacho. */
  domiciliario?: string;
  /** Code del vehículo (domiciliario) de Drivin correspondiente a `domiciliario`. */
  domiciliarioCodigo?: string;
  /** El pedido ya se subió a Drivin (evita reenviar si se re-factura). */
  drivinEnviado?: boolean;
  /** Instante en que el pedido pasó a "Despachado". */
  despachoFin?: string;
  /** Drivin marcó la ruta del domiciliario como finalizada: el pedido se ENTREGÓ. */
  entregado?: boolean;
  /** Instante en que Drivin finalizó la entrega (finished_at de la ruta). */
  entregadoEn?: string;
  /** Instante en que se asignó el domiciliario (Drivin); lo fija el servidor. */
  asignadoDrivinEn?: string | null;
  /**
   * Instante en que se confirmó el pago (solo para transferencia). Al fijarse,
   * congela el cronómetro de despacho: el pedido ya está alistado y solo espera
   * que el cliente envíe la transferencia, por lo que no debe marcarse como
   * crítico ni en demora.
   */
  pagoConfirmado?: string;
  /**
   * Réplicas del pedido (el mismo pedido enviado por partes). Cada réplica
   * tiene un número (sufijo -N en el consecutivo del Excel) y puede llevar su
   * propio domiciliario. Deben ser secuenciales (1, 2, 3, 4, 5).
   */
  replicas?: {
    numero: number;
    domiciliario?: string;
    /** Code del vehículo (domiciliario) de Drivin de esta réplica. */
    domiciliarioCodigo?: string;
    /** La réplica ya se subió a Drivin correctamente. */
    drivinEnviado?: boolean;
    /** Momento (ISO) en que la réplica se subió a Drivin. */
    drivinEnviadoEn?: string;
    /**
     * Estado de entrega (POD) que reporta Drivin para esta réplica:
     * 'pending' | 'in-transit' | 'approved' (entregado) | 'rejected'.
     * Se persiste para poder mostrarlo en Despacho, Pedidos, Históricos y
     * Mi Resumen sin volver a consultar Drivin.
     */
    estado?: string;
  }[];
  /** Cuadre de caja: valor liquidado en efectivo por la cajera. */
  cuadreEfectivo?: number;
  /** Cuadre de caja: valor liquidado en otros medios de pago (O.M.P.). */
  cuadreOmp?: number;
  /** Cuadre de caja: el cuadre de ese día quedó cerrado (guardado). */
  cuadreCerrado?: boolean;
  /** Nombre de quien realizó el despacho (cajera/despachadora). */
  despachadoPor?: string;
  /**
   * Bandera liviana del comprobante de pago (la imagen se guarda aparte y se
   * consulta por separado). Solo aplica a pedidos de transferencia o mixto.
   */
  comprobante?: { tiene: boolean; confirmado: boolean; referencia?: string | null } | null;
  /** Devolución registrada en Despacho (ya descontada de facturaValor). */
  devolucion?: DevolucionPedido;
  /** Envíos a FUNDACIÓN: órdenes "comanda-NF" subidas a Drivin hacia direcciones alternas del cliente. */
  enviosFundacion?: EnvioFundacion[];
}

export interface ProductoDevuelto {
  itemId: string;
  referencia: string;
  producto: string;
  um: string;
  precio: number;
  cantidadOriginal: number;
  cantidadDevuelta: number;
  cantidadFinal: number;
  valor: number;
}

export interface DevolucionPedido {
  facturaNumero: string;
  valorAnterior: number;
  valorDevuelto: number;
  valorNuevo: number;
  motivo: string | null;
  productos: ProductoDevuelto[];
  estadoAnterior: string;
  fecha: string;
  usuarioNombre: string | null;
}

export interface EstadoPedidos {
  pedidos: Pedido[];
  meta: Record<string, DespachoMeta>;
  impresos: string[];
  /**
   * Instante del servidor de esta respuesta. Se reenvía como `desde` en el
   * siguiente poll para recibir SOLO lo que cambió (polling incremental).
   */
  ahora?: string;
}

/**
 * Carga los pedidos con su metadata e impresos.
 * - `desde`: polling incremental — solo lo cambiado desde ese instante.
 * - `rango`: alcance del conjunto. 'hoy' (Pedidos/Despacho, mucho más liviano),
 *   'fecha' (un día concreto, para ver días anteriores), 'posteriores'. Sin
 *   `rango` = comportamiento previo (activos + últimos días).
 *   'cuadre' consulta el día de despacho en Bogotá, sin límite de antigüedad.
 * - `fecha`: día concreto (YYYY-MM-DD) para 'fecha' o 'cuadre'.
 */
export interface OpcionesCargaPedidos {
  canal?: "club";
  desde?: string;
  rango?: "hoy" | "fecha" | "posteriores" | "todo" | "rango" | "cuadre";
  fecha?: string;
  /** Fin del rango cuando `rango === "rango"` (con `fecha` como inicio, ambos opcionales). */
  hasta?: string;
}

export function cargarEstadoPedidos(
  opts?: OpcionesCargaPedidos,
): Promise<EstadoPedidos> {
  const p = new URLSearchParams();
  if (opts?.desde) p.set("desde", opts.desde);
  if (opts?.rango) p.set("rango", opts.rango);
  if (opts?.fecha) p.set("fecha", opts.fecha);
  if (opts?.hasta) p.set("hasta", opts.hasta);
  const qs = p.toString();
  return apiFetch<EstadoPedidos>(`/pedidos${opts?.canal === "club" ? "/club" : ""}${qs ? `?${qs}` : ""}`);
}

/**
 * Busca pedidos en TODO el historial (Históricos) por comanda, consecutivo,
 * nombre o NIT/cédula, sin la ventana de días recientes del listado normal.
 */
export function buscarPedidos(q: string): Promise<EstadoPedidos> {
  return apiFetch<EstadoPedidos>(`/pedidos/buscar?q=${encodeURIComponent(q)}`);
}

/**
 * Versión LIGERA de cargarEstadoPedidos(): usar en Dashboard y Mi resumen, que
 * solo necesitan un subconjunto de campos de cada pedido para sus métricas
 * (no edición ni impresión). El backend proyecta esos campos en el propio SQL
 * en vez de traer el blob completo, lo que evita transferir 100+ MB cuando el
 * periodo es "Todo" o un rango grande.
 */
export function cargarResumenPedidos(
  opts?: Pick<OpcionesCargaPedidos, "rango" | "fecha" | "hasta">,
): Promise<{ pedidos: Pedido[]; meta: Record<string, DespachoMeta>; ahora: string }> {
  const p = new URLSearchParams();
  if (opts?.rango) p.set("rango", opts.rango);
  if (opts?.fecha) p.set("fecha", opts.fecha);
  if (opts?.hasta) p.set("hasta", opts.hasta);
  const qs = p.toString();
  return apiFetch(`/pedidos/resumen${qs ? `?${qs}` : ""}`);
}

/**
 * Trazabilidad (historial) de un pedido, BAJO DEMANDA. El listado no la trae
 * para aligerar el payload que se refresca por polling; se consulta al abrir
 * el modal de trazabilidad de un pedido puntual.
 */
export function cargarTrazabilidad(id: string): Promise<TrazaEvento[]> {
  return apiFetch<{ trazabilidad: TrazaEvento[] }>(
    `/pedidos/${id}/trazabilidad`,
  ).then((r) => r.trazabilidad ?? []);
}

/**
 * Últimos pedidos NO anulados de un cliente (de cualquier fecha), para la
 * función "espejo" (crear un pedido nuevo a partir de uno anterior). Se carga
 * bajo demanda al abrir el modal de "Últimos pedidos" dentro del wizard.
 */
export function cargarPedidosCliente(
  clienteId: string,
  limit = 15,
): Promise<Pedido[]> {
  return apiFetch<{ pedidos: Pedido[] }>(
    `/pedidos/cliente/${encodeURIComponent(clienteId)}?limit=${limit}`,
  ).then((r) => r.pedidos ?? []);
}

/**
 * Crea o actualiza un pedido completo en la base de datos. Devuelve el pedido
 * final tal como quedó en el servidor: para pedidos nuevos, el backend asigna
 * el consecutivo y la comanda de forma atómica (evita duplicados en ventas
 * simultáneas), así que hay que usar este resultado para imprimir/mostrar.
 */
export function guardarPedidoApi(pedido: Pedido): Promise<Pedido> {
  return apiFetch<Pedido>(`/pedidos/${pedido.id}`, {
    method: "PUT",
    body: JSON.stringify(pedido),
  });
}

/** Mezcla cambios en la metadata de despacho de un pedido. */
export function actualizarMetaApi(
  id: string,
  cambios: Partial<DespachoMeta>,
): Promise<{ id: string }> {
  return apiFetch<{ id: string }>(`/pedidos/${id}/meta`, {
    method: "PATCH",
    body: JSON.stringify(cambios),
  });
}

/** Registra la devolución (total o parcial) de un pedido facturado. */
export function registrarDevolucionApi(
  id: string,
  datos: {
    facturaNumero: string;
    valorDevuelto: number;
    motivo?: string;
    productos: { itemId: string; cantidad: number }[];
  },
): Promise<{ pedido: Pedido; meta: DespachoMeta }> {
  return apiFetch(`/pedidos/${id}/devolucion`, {
    method: "POST",
    body: JSON.stringify(datos),
  });
}

export type ReplicaPedido = NonNullable<DespachoMeta["replicas"]>[number];
type RespuestaReplicas = { replicas: ReplicaPedido[]; cambio: boolean };

/**
 * Operaciones ATÓMICAS sobre réplicas: el servidor aplica el cambio sobre la
 * lista actual de la BD (no se reescribe la lista entera con datos viejos de
 * esta pantalla). Devuelven la lista de réplicas vigente.
 */
export function agregarReplicaApi(
  id: string,
  numero: number,
  domiciliario: string,
  domiciliarioCodigo?: string,
): Promise<RespuestaReplicas> {
  return apiFetch<RespuestaReplicas>(`/pedidos/${id}/replicas`, {
    method: "POST",
    body: JSON.stringify({ numero, domiciliario, domiciliarioCodigo }),
  });
}

/** Cambia campos de una réplica. Con `siCodigo`, solo si su domiciliarioCodigo actual es ese. */
export function parcharReplicaApi(
  id: string,
  numero: number,
  cambios: Partial<Pick<ReplicaPedido, "domiciliario" | "domiciliarioCodigo" | "estado" | "drivinEnviado" | "drivinEnviadoEn">>,
  siCodigo?: string,
): Promise<RespuestaReplicas> {
  return apiFetch<RespuestaReplicas>(`/pedidos/${id}/replicas/${numero}`, {
    method: "PATCH",
    body: JSON.stringify({ cambios, siCodigo }),
  });
}

/** Quita una réplica (solo la última). */
export function quitarReplicaApi(id: string, numero: number): Promise<RespuestaReplicas> {
  return apiFetch<RespuestaReplicas>(`/pedidos/${id}/replicas/${numero}`, {
    method: "DELETE",
  });
}

/** Marca un pedido como impreso. */
export function marcarImpresoApi(
  id: string,
  impreso = true,
): Promise<{ id: string }> {
  return apiFetch<{ id: string }>(`/pedidos/${id}/impreso`, {
    method: "PATCH",
    body: JSON.stringify({ impreso }),
  });
}

/** Comprobante de pago de un pedido (una o varias imágenes + estado). */
export interface ComprobantePago {
  imagenes: { imagen: string; mime: string | null }[];
  confirmado: boolean;
  subidoPor: string | null;
  confirmadoPor: string | null;
  referencia: string | null;
  ocr: LecturaComprobante | null;
}

export interface LecturaComprobante {
  estado: "positivo" | "dudoso" | "no_disponible";
  referencia: string | null;
  entidad: string | null;
}

export const requiereComprobantePago = (pago?: string | null) =>
  ["transferencia", "mixto"].includes((pago ?? "").trim().toLowerCase());

export function analizarComprobanteApi(id: string): Promise<{ ocr: LecturaComprobante; referencia: string | null }> {
  return apiFetch(`/pedidos/${id}/comprobante/analizar`, { method: "POST" });
}

/** Consulta el comprobante de pago de un pedido (o null si no existe). */
export function obtenerComprobanteApi(
  id: string,
): Promise<ComprobantePago | null> {
  return apiFetch<ComprobantePago | null>(`/pedidos/${id}/comprobante`);
}

export interface EvidenciaEntregaClub {
  imagen: string;
  mime: string | null;
  subidoPor: string | null;
  creadoEn: string;
}

export function obtenerEvidenciaEntregaClubApi(id: string): Promise<EvidenciaEntregaClub | null> {
  return apiFetch(`/pedidos/${encodeURIComponent(id)}/evidencia-entrega-club`);
}

export function subirEvidenciaEntregaClubApi(id: string, imagen: string, mime: string | null, subidoPor?: string | null): Promise<{ id: string }> {
  return apiFetch(`/pedidos/${encodeURIComponent(id)}/evidencia-entrega-club`, { method: "POST", body: JSON.stringify({ imagen, mime, subidoPor }) });
}

/** AGREGA una imagen al comprobante de pago de un pedido. Queda sin confirmar. */
export function subirComprobanteApi(
  id: string,
  imagen: string,
  mime: string | null,
  subidoPor?: string | null,
): Promise<{ id: string }> {
  return apiFetch<{ id: string }>(`/pedidos/${id}/comprobante`, {
    method: "POST",
    body: JSON.stringify({ imagen, mime, subidoPor }),
  });
}

/** Confirma el comprobante de pago de un pedido (queda solo de lectura). */
export function confirmarComprobanteApi(
  id: string,
  confirmadoPor?: string | null,
  referencia?: string,
): Promise<{ id: string; referencia: string }> {
  return apiFetch<{ id: string; referencia: string }>(`/pedidos/${id}/comprobante/confirmar`, {
    method: "PATCH",
    body: JSON.stringify({ confirmadoPor, referencia }),
  });
}

/** Elimina el comprobante: una imagen (indica `indice`) o todas. */
export function eliminarComprobanteApi(
  id: string,
  indice?: number,
): Promise<{ id: string }> {
  const qs = typeof indice === "number" ? `?indice=${indice}` : "";
  return apiFetch<{ id: string }>(`/pedidos/${id}/comprobante${qs}`, {
    method: "DELETE",
  });
}

/** Borra todos los pedidos (reinicio para producción). */
export function vaciarPedidosApi(): Promise<{ eliminados: number }> {
  return apiFetch<{ eliminados: number }>("/pedidos", { method: "DELETE" });
}

/**
 * Descarga el Excel de despacho del pedido (formato del software de ruteo).
 * Usa fetch directo para recibir el binario y dispara la descarga en el navegador.
 * Si se indica `replica` (1-5), el consecutivo del Excel lleva el sufijo "-N".
 */
export async function descargarExcelDespacho(
  id: string,
  replica?: number,
): Promise<void> {
  const token = getToken();
  const qs = replica ? `?replica=${replica}` : "";
  const res = await fetch(`${API_URL}/pedidos/${id}/excel${qs}`, {
    headers: token ? { Authorization: `Bearer ${token}` } : undefined,
  });
  if (!res.ok) {
    throw new Error("No se pudo generar el Excel de despacho");
  }

  // El nombre viene en Content-Disposition; si no, se arma uno por defecto.
  const cd = res.headers.get("Content-Disposition") ?? "";
  const match = cd.match(/filename="?([^"]+)"?/i);
  const filename = match?.[1] ?? `Despacho_${id}.xlsx`;

  const blob = await res.blob();
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

/**
 * Envía el pedido directamente a Drivin (reemplazo del Excel de cargue).
 * Usa el mismo mapeo de campos. Si se indica `replica` (1-5), el consecutivo
 * lleva el sufijo "-N". `vehiculo` = code del domiciliario de Drivin a
 * preasignar. Devuelve la respuesta del API de Drivin.
 */
/** Factura TPV de Siesa encontrada para un pedido (número completo y valor total). */
export interface FacturaTpv {
  numero: string;
  valor: number;
  estado: string;
  co: string;
  pdv: string;
  nit: string;
  cliente: string;
  fechaHora: string | null;
}

/** Opción cuando el consecutivo coincide con varias facturas (una por caja/TPV). */
export interface OpcionFacturaTpv {
  numero: string;
  valor: number;
  estado: string;
  tpv: string;
  nit: string;
  cliente: string;
  fechaHora: string | null;
  /** El NIT de la factura es el del cliente del pedido. */
  delCliente: boolean;
  /** Consecutivo del pedido que ya usa esta factura, si aplica. */
  usadaEnPedido: number | null;
}

/**
 * Busca en Siesa la factura digitada (con la CIA y el C.O. del punto del pedido).
 * Si solo se digitó el consecutivo y hay varias, devuelve `{ opciones }` para escoger.
 */
export function consultarFacturaTpvApi(
  pedidoId: string,
  numero: string,
): Promise<FacturaTpv | { opciones: OpcionFacturaTpv[] }> {
  const qs = new URLSearchParams({ pedido_id: pedidoId, numero });
  return apiFetch(`/siesa/factura-tpv?${qs}`);
}

/** Comanda adicional de una factura ya usada en otro pedido: mismo número con valor $0 (clave dinámica). */
export function facturaCompartidaApi(
  pedidoId: string,
  numero: string,
  clave: string,
): Promise<{ numero: string; valor: number; pedidoPrincipal: number; comandaPrincipal: string | null }> {
  return apiFetch("/siesa/factura-compartida", {
    method: "POST",
    body: JSON.stringify({ pedido_id: pedidoId, numero, clave }),
  });
}

export function enviarADrivinApi(
  id: string,
  replica?: number,
  vehiculo?: string,
  opciones?: { escenario?: boolean },
): Promise<{ status: number; comanda: string; respuesta: unknown }> {
  const p = new URLSearchParams();
  if (replica) p.set("replica", String(replica));
  if (vehiculo) p.set("vehiculo", vehiculo);
  // `escenario`: sube la orden directo al escenario del día (reenvío manual).
  if (opciones?.escenario) p.set("escenario", "1");
  const qs = p.toString();
  return apiFetch<{ status: number; comanda: string; respuesta: unknown }>(
    `/pedidos/${id}/drivin${qs ? `?${qs}` : ""}`,
    { method: "POST" },
  );
}

/** Domiciliario (vehículo de Drivin) simplificado para el selector. */
export interface DomiciliarioDrivin {
  code: string;
  nombre: string;
  tipo?: string | null;
}

/**
 * Domiciliarios (vehículos de Drivin) asignados a un punto de venta. Se filtran
 * por la flota "Domiciliarios PDV <localidad>" del punto. Reemplaza la lista de
 * "Gestión de recursos" en el selector de despacho.
 */
export function cargarDomiciliariosDrivin(
  codigo: string,
  nombre: string,
): Promise<DomiciliarioDrivin[]> {
  const p = new URLSearchParams();
  if (codigo) p.set("codigo", codigo);
  if (nombre) p.set("nombre", nombre);
  return apiFetch<DomiciliarioDrivin[]>(
    `/pedidos/drivin/domiciliarios?${p.toString()}`,
  );
}

/**
 * Mapa comanda → domiciliario que Drivin asignó (o `null` si está en Drivin
 * pero sin domiciliario). Si la comanda NO está en el mapa, no está en Drivin.
 * Se consulta por polling para "bajar" la asignación y despachar automáticamente.
 */
export function cargarAsignacionesDrivin(): Promise<
  Record<string, { code: string; nombre: string } | null>
> {
  return apiFetch<Record<string, { code: string; nombre: string } | null>>(
    `/pedidos/drivin/asignaciones`,
  );
}

/**
 * Estado de ENTREGA (POD) de una lista de comandas. Devuelve por comanda
 * `{ status, entregadoEn }`. `status === "approved"` significa ENTREGADO.
 */
export function cargarEntregasDrivin(
  comandas: string[],
): Promise<
  Record<string, { status: string | null; entregadoEn: string | null; comment: string | null }>
> {
  return apiFetch<
    Record<string, { status: string | null; entregadoEn: string | null; comment: string | null }>
  >(`/pedidos/drivin/entregas`, {
    method: "POST",
    body: JSON.stringify({ comandas }),
  });
}

/** Punto de envío alterno (fila "cédula-N" de clientes) del cliente de un pedido. */
export interface PuntoEnvio {
  sufijo: number;
  nit: string;
  nombre: string | null;
  direccion: string | null;
  barrio: string | null;
  ciudad: string | null;
  telefono: string | null;
  /** Código de la orden en Drivin: "comanda-NF". */
  comanda: string;
}

/** Envío a fundación ya subido a Drivin (meta.enviosFundacion). */
export interface EnvioFundacion {
  sufijo: number;
  nit: string;
  comanda: string;
  direccion?: string;
  barrio?: string;
  ciudad?: string;
  drivinEnviadoEn: string;
}

export function cargarPuntosEnvio(pedidoId: string): Promise<{
  comanda: string;
  nitBase: string;
  puntos: PuntoEnvio[];
  envios: EnvioFundacion[];
}> {
  return apiFetch(`/pedidos/${pedidoId}/puntos-envio`);
}

/** Sube a Drivin la orden "comanda-NF" hacia el punto de envío alterno N. */
export function enviarFundacionADrivin(
  pedidoId: string,
  sufijo: number,
  nit: string,
): Promise<{ status: number; comanda: string }> {
  return apiFetch(`/pedidos/${pedidoId}/puntos-envio/${sufijo}/drivin`, {
    method: "POST",
    body: JSON.stringify({ nit }),
  });
}

/** De una lista de NITs, cuáles tienen direcciones alternas ("nit-N") para puntos de envío. */
export function nitsConPuntosEnvio(nits: string[]): Promise<string[]> {
  return apiFetch<string[]>(`/pedidos/puntos-envio/existen`, {
    method: "POST",
    body: JSON.stringify({ nits }),
  });
}
