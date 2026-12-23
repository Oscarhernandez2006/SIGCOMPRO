"use client";

import { useEffect, useMemo, useRef, useState, type ChangeEvent, type ReactNode } from "react";
import { usePathname } from "next/navigation";
import { imprimirComanda, METODOS, numerosDelDia, type Pedido } from "@/app/(panel)/pedidos/page";
import { misPuntosVenta, type PuntoVenta } from "@/lib/puntos-venta";
import { getUsuario, puedeMultiPunto, puedeSeleccionarPuntoVenta, tieneAccesoAdministrativo } from "@/lib/auth";
import { puedeAccion } from "@/lib/permisos";
import { ModalSinPermiso, useSinPermiso } from "@/components/SinPermisoModal";
import ZoomImagen from "@/components/ZoomImagen";
import PuntosEnvioFundacion from "@/components/PuntosEnvioFundacion";
import { DetalleDevolucionModal, RegistrarDevolucionModal } from "@/components/DevolucionModal";
import {
  cargarEstadoPedidos,
  actualizarMetaApi,
  marcarImpresoApi,
  guardarPedidoApi,
  descargarExcelDespacho,
  enviarADrivinApi,
  consultarFacturaTpvApi,
  facturaCompartidaApi,
  type OpcionFacturaTpv,
  obtenerComprobanteApi,
  analizarComprobanteApi,
  requiereComprobantePago,
  type LecturaComprobante,
  obtenerEvidenciaEntregaClubApi,
  subirComprobanteApi,
  subirEvidenciaEntregaClubApi,
  confirmarComprobanteApi,
  eliminarComprobanteApi,
  cargarAsignacionesDrivin,
  cargarEntregasDrivin,
  nitsConPuntosEnvio,
  agregarReplicaApi,
  parcharReplicaApi,
  quitarReplicaApi,
  type DespachoMeta,
  type ReplicaPedido,
  type SegmentoAlistamiento,
} from "@/lib/pedidos";
import { obtenerPersonalDespachoTodos, type PersonalDespacho } from "@/lib/configuracion";
import { verificarClaveDinamica, mensajeClaveInvalida } from "@/lib/clave-dinamica";
import { pesoPedidoKg } from "@/lib/peso";
import ConteoKilos from "@/components/ConteoKilos";
import { useCerrarFueraDeVista } from "@/lib/useCerrarFueraDeVista";
import dynamic from "next/dynamic";
import {
  HORA_HABILITA_INCUMPLIMIENTO,
  horaBogota,
  marcadosHoy,
  puedeGestionarIncumplimientos,
} from "@/lib/incumplimientos";
import type { PedidoAMarcar } from "@/components/incumplimientos/MarcarNoGestionadoModal";
import {
  ALERTA_DESPACHO_MS,
  ALERTA_ALISTADO_PEQUENO_MS,
  LIMITE_ALISTADO_PEQUENO_MS,
  LIMITE_DESPACHO_MS,
  LIMITE_TRANSFERENCIA_MS,
  esTransferencia,
  esPedidoPequeno,
  objetivoDespacho,
  deadlinePreparacion,
  msRestantesDespacho,
  yaDespachado,
  colorEstado,
  estadoReplicaVista,
  replicaAsignada,
} from "@/lib/despacho";

const norm = (v?: string | null) => (v ?? "").trim().toLowerCase();
const sumaKg = (lista: Pedido[]) => lista.reduce((s, p) => s + pesoPedidoKg(p), 0);

const MarcarNoGestionadoModal = dynamic(() => import("@/components/incumplimientos/MarcarNoGestionadoModal"), {
  ssr: false,
});

/** Estados que cuentan como "sin gestionar" al cierre del turno. */
const ESTADOS_NO_GESTIONADOS = new Set([
  "en proceso",
  "atrasado",
  "liberación",
  "en producción",
  "alistado",
  "facturado",
  "despachado",
  "en tránsito",
]);
/** Día (YYYY-MM-DD) en Bogotá de una fecha ISO (o de ahora). */
const diaBogota = (iso?: string | null) =>
  new Intl.DateTimeFormat("en-CA", { timeZone: "America/Bogota" }).format(
    iso ? new Date(iso) : new Date(),
  );

/**
 * Comprime una imagen (archivo) a JPEG redimensionado (máx. 2000 px de lado)
 * y la devuelve como data URL base64. Reduce el peso del comprobante sin
 * perder la nitidez de la letra pequeña (para poder leerlo con zoom).
 */
function comprimirImagen(
  file: File,
  maxLado = 2000,
  calidad = 0.85,
): Promise<{ dataUrl: string; mime: string }> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error("No se pudo leer la imagen"));
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error("Imagen inválida"));
      img.onload = () => {
        let { width, height } = img;
        if (width > maxLado || height > maxLado) {
          if (width >= height) {
            height = Math.round((height * maxLado) / width);
            width = maxLado;
          } else {
            width = Math.round((width * maxLado) / height);
            height = maxLado;
          }
        }
        const canvas = document.createElement("canvas");
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext("2d");
        if (!ctx) {
          reject(new Error("No se pudo procesar la imagen"));
          return;
        }
        ctx.drawImage(img, 0, 0, width, height);
        const dataUrl = canvas.toDataURL("image/jpeg", calidad);
        resolve({ dataUrl, mime: "image/jpeg" });
      };
      img.src = reader.result as string;
    };
    reader.readAsDataURL(file);
  });
}

/** Un segmento por cada línea del carrito, sin porcionador ni tiempos (punto de partida). */
function segmentosIniciales(p: Pedido): SegmentoAlistamiento[] {
  return (p.carrito ?? []).map((i) => ({
    itemId: i.id,
    referencia: i.producto?.referencia ?? "",
    producto: i.producto?.producto ?? "—",
    um: i.producto?.um ?? "",
    cantidad: Number(i.cantidad) || 0,
    preparacion: i.preparacion ?? "",
  }));
}

/** Clasifica el tamaño del pedido por kilos: ≤10 Pequeño, 11-20 Mediano, >20 Grande. */
function tamanoPedido(kilos: number): string {
  if (kilos <= 10) return "Pequeño";
  if (kilos <= 20) return "Mediano";
  return "Grande";
}

/** Formatea un número como moneda colombiana: 143320 => "$ 143.320". */
const fmtMoneda = (n: number) => "$ " + Math.round(n || 0).toLocaleString("es-CO");

/** Diferencia entre dos instantes ISO formateada: "5 min 12 s", "1 h 3 min". */
function fmtDuracion(inicio: string, fin: string): string {
  const ms = Math.max(0, new Date(fin).getTime() - new Date(inicio).getTime());
  const totalSeg = Math.floor(ms / 1000);
  const min = Math.floor(totalSeg / 60);
  const seg = totalSeg % 60;
  if (min < 1) return `${seg} s`;
  if (min < 60) return `${min} min ${seg} s`;
  const h = Math.floor(min / 60);
  return `${h} h ${min % 60} min`;
}

// La lógica de deadlines vive en lib/despacho (compartida con el Dashboard).

/** Fecha de hoy en formato YYYY-MM-DD (local). */
function hoyISO(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}
/** Día de entrega efectivo (YYYY-MM-DD): el programado o el de creación. */
function diaEntregaISO(p: Pedido): string {
  if (p.entregaProgramada && p.fechaProgramada) return p.fechaProgramada;
  const d = new Date(p.fecha);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}
/**
 * ¿El pedido es para HOY? Incluye los ARRASTRADOS: pedidos aún activos (no
 * despachados ni anulados) que quedaron de días anteriores y nunca se
 * despacharon, para que no desaparezcan de despacho al cambiar el día.
 */
function esDeHoy(p: Pedido): boolean {
  const dia = diaEntregaISO(p);
  const hoy = hoyISO();
  if (dia === hoy) return true;
  if (dia < hoy) {
    // Quedó de un día anterior: solo se arrastra si sigue activo (no despachado/
    // en tránsito/entregado ni anulado).
    const e = norm(p.estado);
    return !p.anulado && !yaDespachado(p.estado) && e !== "anulado";
  }
  return false;
}
/** ¿El pedido es un "posterior" (programado para un día futuro)? */
function esPosteriorFuturo(p: Pedido): boolean {
  return Boolean(
    p.entregaProgramada && p.fechaProgramada && p.fechaProgramada > hoyISO(),
  );
}
/**
 * ¿Alguna réplica del pedido va en camino (POD "in-transit" de Drivin)? El
 * pedido puede seguir Entregado (se entregó el envío base) aunque sus réplicas
 * aún estén en reparto: igual debe verse en la card "En tránsito".
 */
function tieneReplicaEnTransito(p: Pedido, m?: DespachoMeta): boolean {
  return !p.anulado && (m?.replicas ?? []).some((r) => r.estado === "in-transit");
}

/** Formatea milisegundos como cronómetro "1:59:32" (h:mm:ss) usando el valor absoluto. */
function fmtCronometro(ms: number): string {
  const totalSeg = Math.floor(Math.abs(ms) / 1000);
  const h = Math.floor(totalSeg / 3600);
  const m = Math.floor((totalSeg % 3600) / 60);
  const s = totalSeg % 60;
  return `${h}:${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
}

interface EstadoDef {
  key: string;
  label: string;
  sub?: string;
  icon: ReactNode;
  /** Predicado: ¿el pedido corresponde a este estado? (para contar y filtrar). */
  match: (pedido: Pedido) => boolean;
  /** Clases del chip de icono (fondo + texto). */
  chip: string;
  /** ¿Resaltar la card como alerta? */
  alerta?: boolean;
}

/* Iconos (heroicons outline) */
const Icono = {
  reloj: (
    <path strokeLinecap="round" strokeLinejoin="round" d="M12 6v6h4.5m4.5 0a9 9 0 1 1-18 0 9 9 0 0 1 18 0Z" />
  ),
  engranaje: (
    <>
      <path strokeLinecap="round" strokeLinejoin="round" d="M9.594 3.94c.09-.542.56-.94 1.11-.94h2.593c.55 0 1.02.398 1.11.94l.213 1.281c.063.374.313.686.645.87.074.04.147.083.22.127.325.196.72.257 1.075.124l1.217-.456a1.125 1.125 0 0 1 1.37.49l1.296 2.247a1.125 1.125 0 0 1-.26 1.431l-1.003.827c-.293.241-.438.613-.43.992a7.723 7.723 0 0 1 0 .255c-.008.378.137.75.43.991l1.004.827c.424.35.534.955.26 1.43l-1.298 2.247a1.125 1.125 0 0 1-1.369.491l-1.217-.456c-.355-.133-.75-.072-1.076.124a6.47 6.47 0 0 1-.22.128c-.331.183-.581.495-.644.869l-.213 1.281c-.09.543-.56.94-1.11.94h-2.594c-.55 0-1.019-.397-1.11-.94l-.213-1.281c-.062-.374-.312-.686-.644-.87a6.52 6.52 0 0 1-.22-.127c-.325-.196-.72-.257-1.076-.124l-1.217.456a1.125 1.125 0 0 1-1.369-.49l-1.297-2.247a1.125 1.125 0 0 1 .26-1.431l1.004-.827c.292-.24.437-.613.43-.991a6.932 6.932 0 0 1 0-.255c.007-.38-.138-.751-.43-.992l-1.004-.827a1.125 1.125 0 0 1-.26-1.43l1.297-2.247a1.125 1.125 0 0 1 1.37-.491l1.216.456c.356.133.751.072 1.076-.124.072-.044.146-.086.22-.128.332-.183.582-.495.644-.869l.214-1.28Z" />
      <path strokeLinecap="round" strokeLinejoin="round" d="M15 12a3 3 0 1 1-6 0 3 3 0 0 1 6 0Z" />
    </>
  ),
  caja: (
    <path strokeLinecap="round" strokeLinejoin="round" d="m20.25 7.5-.625 10.632a2.25 2.25 0 0 1-2.247 2.118H6.622a2.25 2.25 0 0 1-2.247-2.118L3.75 7.5M10 11.25h4M3.375 7.5h17.25c.621 0 1.125-.504 1.125-1.125v-1.5c0-.621-.504-1.125-1.125-1.125H3.375c-.621 0-1.125.504-1.125 1.125v1.5c0 .621.504 1.125 1.125 1.125Z" />
  ),
  recibo: (
    <path strokeLinecap="round" strokeLinejoin="round" d="M9 12h6m-6 3.75h3M3.375 19.5V6.108c0-.668.46-1.247 1.11-1.394a48.6 48.6 0 0 1 1.123-.238m13.917 0a48.6 48.6 0 0 1 1.123.238c.65.147 1.11.726 1.11 1.394V19.5l-3-1.5-3 1.5-3-1.5-3 1.5-3-1.5-3 1.5Zm9.75-12.75h.008v.008H12V6.75Z" />
  ),
  camion: (
    <path strokeLinecap="round" strokeLinejoin="round" d="M8.25 18.75a1.5 1.5 0 0 1-3 0m3 0a1.5 1.5 0 0 0-3 0m3 0h6m-9 0H3.375a1.125 1.125 0 0 1-1.125-1.125V14.25m17.834 4.5a1.5 1.5 0 0 1-3 0m3 0a1.5 1.5 0 0 0-3 0m3 0h1.125c.621 0 1.129-.504 1.09-1.124a17.902 17.902 0 0 0-3.213-9.193 2.056 2.056 0 0 0-1.58-.86H14.25M16.5 18.75h-2.25m0-11.177v-.958c0-.568-.422-1.048-.987-1.106a48.554 48.554 0 0 0-10.026 0 1.106 1.106 0 0 0-.987 1.106v7.635m12-6.677v6.677m0 4.5v-4.5m0 0h-12" />
  ),
  xcirculo: (
    <path strokeLinecap="round" strokeLinejoin="round" d="m9.75 9.75 4.5 4.5m0-4.5-4.5 4.5M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0Z" />
  ),
  alerta: (
    <path strokeLinecap="round" strokeLinejoin="round" d="M12 9v3.75m-9.303 3.376c-.866 1.5.217 3.374 1.948 3.374h14.71c1.73 0 2.813-1.874 1.948-3.374L13.949 3.378c-.866-1.5-3.032-1.5-3.898 0L2.697 16.126ZM12 15.75h.007v.008H12v-.008Z" />
  ),
  calendario: (
    <path strokeLinecap="round" strokeLinejoin="round" d="M6.75 3v2.25M17.25 3v2.25M3 18.75V7.5a2.25 2.25 0 0 1 2.25-2.25h13.5A2.25 2.25 0 0 1 21 7.5v11.25m-18 0A2.25 2.25 0 0 0 5.25 21h13.5A2.25 2.25 0 0 0 21 18.75m-18 0v-7.5A2.25 2.25 0 0 1 5.25 9h13.5A2.25 2.25 0 0 1 21 11.25v7.5" />
  ),
  tarjeta: (
    <path strokeLinecap="round" strokeLinejoin="round" d="M2.25 8.25h19.5M2.25 9h19.5m-16.5 5.25h6m-6 2.25h3m-3.75 3h15a2.25 2.25 0 0 0 2.25-2.25V6.75A2.25 2.25 0 0 0 19.5 4.5h-15a2.25 2.25 0 0 0-2.25 2.25v10.5A2.25 2.25 0 0 0 4.5 19.5Z" />
  ),
};

const ESTADOS: EstadoDef[] = [
  {
    key: "total",
    label: "Total",
    sub: "Activos de hoy",
    icon: Icono.caja,
    match: (x) =>
      !x.anulado &&
      !yaDespachado(x.estado) &&
      norm(x.estado) !== "anulado",
    chip: "bg-brand-wine/10 text-brand-wine",
  },
  {
    key: "pendientes",
    label: "Pendientes",
    sub: "Sin finalizar",
    icon: Icono.reloj,
    match: (x) => !x.anulado && norm(x.estado) === "en proceso",
    chip: "bg-brand-amber/12 text-brand-amber",
  },
  {
    key: "atrasados",
    label: "Atrasados",
    sub: "No finalizados",
    icon: Icono.alerta,
    match: (x) => norm(x.estado) === "atrasado",
    chip: "bg-red-100 text-red-600",
    alerta: true,
  },
  {
    key: "retenido",
    label: "Retenido",
    sub: "Cartera",
    icon: Icono.tarjeta,
    match: (x) => norm(x.estado) === "liberación",
    chip: "bg-brand-gold/20 text-brand-amber",
  },
  {
    key: "cancelados",
    label: "Anulados / Cancelados",
    sub: "Fuera de flujo",
    icon: Icono.xcirculo,
    match: (x) => x.anulado || norm(x.estado) === "anulado",
    chip: "bg-red-100 text-red-500",
  },
  {
    key: "posteriores",
    label: "Posteriores",
    sub: "Programados",
    icon: Icono.calendario,
    match: (x) => norm(x.estado) === "posterior",
    chip: "bg-indigo-100 text-indigo-600",
  },
  {
    key: "produccion",
    label: "En producción",
    sub: "En preparación",
    icon: Icono.engranaje,
    match: (x) => norm(x.estado) === "en producción",
    chip: "bg-orange-100 text-orange-600",
  },
  {
    key: "alistados",
    label: "Alistados",
    sub: "Listos para facturar",
    icon: Icono.caja,
    match: (x) => norm(x.estado) === "alistado",
    chip: "bg-violet-100 text-violet-600",
  },
  {
    key: "facturados",
    label: "Facturados",
    sub: "Con factura",
    icon: Icono.recibo,
    match: (x) => norm(x.estado) === "facturado",
    chip: "bg-emerald-100 text-emerald-600",
  },
  {
    key: "despachados",
    label: "Despachados",
    sub: "En ruta",
    icon: Icono.camion,
    match: (x) => norm(x.estado) === "despachado",
    chip: "bg-teal-100 text-teal-600",
  },
  {
    key: "transito",
    label: "En tránsito",
    sub: "En reparto (Drivin)",
    icon: Icono.camion,
    match: (x) => norm(x.estado) === "en tránsito",
    chip: "bg-sky-100 text-sky-600",
  },
  {
    key: "entregados",
    label: "Entregados",
    sub: "Entregados (Drivin)",
    icon: (
      <path strokeLinecap="round" strokeLinejoin="round" d="M9 12.75 11.25 15 15 9.75M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0Z" />
    ),
    match: (x) => norm(x.estado) === "entregado" || norm(x.estado) === "rechazado",
    chip: "bg-green-100 text-green-600",
  },
];

/** Estados del flujo del pedido, en orden, para el selector de administradores. */
const ESTADOS_FLUJO = [
  "En proceso",
  "En producción",
  "Alistado",
  "Facturado",
  "Despachado",
  "En tránsito",
  "Entregado",
] as const;

/**
 * Etiqueta amigable para el selector de "Cambiar estado" (solo cambia el TEXTO
 * mostrado; el valor guardado sigue siendo el estado real del flujo).
 */
const ETIQUETA_ESTADO_FLUJO: Record<string, string> = {
  "En proceso": "Pendiente",
  "En producción": "Preparado",
};

/** Píldora con el estado actual del pedido en la Alerta de despacho. */
function EstadoAlerta({ estado }: { estado?: string | null }) {
  const e = estado || "En proceso";
  return (
    <span
      className={`ml-auto shrink-0 rounded-full border px-2 py-0.5 text-[11px] font-bold uppercase tracking-wide ${colorEstado(e)}`}
    >
      {e.trim().toLowerCase() === "en proceso" ? "Pendiente" : e}
    </span>
  );
}

/**
 * Permiso granular requerido para COLOCAR un pedido en cada estado. Cada estado
 * tiene su propio permiso; además, el permiso "maestro" despacho.estado (o un
 * rol con acceso total) habilita todos.
 */
const PERMISO_POR_ESTADO: Record<string, string> = {
  "en proceso": "despacho.estado.proceso",
  "en producción": "despacho.estado.produccion",
  "alistado": "despacho.estado.alistado",
  "facturado": "despacho.estado.facturado",
  "despachado": "despacho.estado.despachado",
  "en tránsito": "despacho.estado.despachado",
  "entregado": "despacho.estado.despachado",
};

function fmtFecha(iso: string): string {
  return new Date(iso).toLocaleDateString("es-CO", { day: "2-digit", month: "2-digit", year: "numeric" });
}

/**
 * Fecha de entrega/despacho del pedido: la programada si el pedido se dejó para
 * otro día, o la de creación si es para hoy/sin programar.
 */
function fechaEntregaISO(p: Pedido): string {
  if (p.entregaProgramada && p.fechaProgramada) {
    return `${p.fechaProgramada}T00:00:00`;
  }
  return p.fecha;
}

function fmtHora(iso: string): string {
  return new Date(iso).toLocaleTimeString("es-CO", { hour: "2-digit", minute: "2-digit", hour12: true });
}

/** Minutos transcurridos legibles: "8 min", "1 h 13 min". */
function fmtMinutos(ms: number): string {
  const min = Math.max(0, Math.floor(ms / 60000));
  if (min < 60) return `${min} min`;
  return `${Math.floor(min / 60)} h ${min % 60} min`;
}

/**
 * Hora en que se asignó el domiciliario (Drivin), hora de entrega y el tiempo
 * entre ambas (o el tiempo que lleva en ruta si aún no se entrega).
 * Pedidos anteriores a este registro usan la hora de despacho como asignación.
 */
function TiempoRutaDrivin({ m, ahora, esDrivin, cerrado }: { m: DespachoMeta; ahora: number; esDrivin: boolean; cerrado: boolean }) {
  const asignado = m.asignadoDrivinEn || (m.domiciliario ? m.despachoFin : undefined);
  if (!asignado) return null;
  const entregado = m.entregado && m.entregadoEn ? m.entregadoEn : null;
  const ms = (entregado ? new Date(entregado).getTime() : ahora) - new Date(asignado).getTime();
  // Cerrado sin hora de entrega de Drivin: no hay tiempo que medir.
  const mostrarTiempo = Boolean(entregado) || !cerrado;
  return (
    <div className="mb-8 mt-2 rounded-lg border border-sky-200 bg-sky-50/60 px-2 py-1.5 text-[10px] text-brand-black">
      <p className="mb-1 text-center text-[9px] font-bold uppercase tracking-wide text-sky-700">
        {esDrivin ? "Ruta Drivin" : "Ruta"}
      </p>
      <p className="flex justify-between gap-2">
        <span>Asignado</span>
        <b className="tabular-nums">{fmtHora(asignado)}</b>
      </p>
      {entregado && (
        <p className="flex justify-between gap-2">
          <span>Entregado</span>
          <b className="tabular-nums">{fmtHora(entregado)}</b>
        </p>
      )}
      {mostrarTiempo && (
      <p
        title={entregado ? "Tiempo desde la asignación hasta la entrega" : "Tiempo que lleva en ruta desde la asignación"}
        className={`mt-1 flex items-center justify-center gap-1 rounded-md px-1.5 py-0.5 text-[11px] font-bold tabular-nums ${
          entregado ? "bg-sky-600 text-white" : "bg-amber-100 text-amber-700"
        }`}
      >
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" className="h-3 w-3">
          <path strokeLinecap="round" strokeLinejoin="round" d="M12 6v6h4.5m4.5 0a9 9 0 1 1-18 0 9 9 0 0 1 18 0Z" />
        </svg>
        {entregado ? fmtMinutos(ms) : `En ruta · ${fmtMinutos(ms)}`}
      </p>
      )}
    </div>
  );
}

function tiempoEnEstado(iso: string): string {
  const min = Math.max(0, Math.floor((Date.now() - new Date(iso).getTime()) / 60000));
  if (min < 1) return "Menos de 1 Mint. EN PROCESO DESDE LA TOMA";
  if (min < 60) return `${min} Mint. EN PROCESO DESDE LA TOMA`;
  const h = Math.floor(min / 60);
  return `${h} h ${min % 60} Mint. EN PROCESO DESDE LA TOMA`;
}

export default function DespachoPage() {
  const esClub = usePathname().includes("pedidos-credito");
  const [pedidos, setPedidos] = useState<Pedido[]>([]);
  const [impresos, setImpresos] = useState<Set<string>>(new Set());
  // Metadata de despacho (porcionador, etapas, liberación) por id de pedido.
  const [meta, setMeta] = useState<Record<string, DespachoMeta>>({});
  // Borrador del porcionador antes de presionar "Guardar".
  const [porcBorrador, setPorcBorrador] = useState<Record<string, string>>({});
  // Factura en edición: se guarda al salir del campo. Guardar por tecla hacía que
  // el refresco (cada 7 s) trajera un valor a medio escribir y lo pisara.
  const [facturaBorrador, setFacturaBorrador] = useState<Record<string, { numero?: string; valor?: string }>>({});
  const [facturaConsultando, setFacturaConsultando] = useState<Record<string, boolean>>({});
  const [facturaError, setFacturaError] = useState<Record<string, string>>({});
  const [selectorFactura, setSelectorFactura] = useState<{
    pedidoId: string;
    consecutivo: string;
    opciones: OpcionFacturaTpv[];
  } | null>(null);
  // Personal de despacho (porcionadores/domiciliarios) por id de punto de venta.
  // Cada pedido usa el de su propio punto (configurable en /admin/configuracion).
  const [personalPorPunto, setPersonalPorPunto] = useState<
    Record<string, PersonalDespacho>
  >({});
  // Asignaciones bajadas de Drivin: comanda -> domiciliario que Drivin asignó
  // (null = está en Drivin pero SIN domiciliario; ausente = no está en Drivin).
  const [asignacionesDrivin, setAsignacionesDrivin] = useState<
    Record<string, { code: string; nombre: string } | null>
  >({});
  // Texto del buscador (consecutivo, nombre o NIT del cliente).
  const [busqueda, setBusqueda] = useState("");
  // Id del pedido cuya ficha completa del cliente está desplegada (al hacer
  // click en el nombre): muestra referencia, correo, ciudad, NIT, etc.
  const [clienteAbierto, setClienteAbierto] = useState<string | null>(null);
  const refFichaCliente = useCerrarFueraDeVista(() => setClienteAbierto(null));
  // Vista activa de la tabla: "activos" oculta despachados y cancelados;
  // "despachados"/"cancelados" muestran solo esos al pulsar su card.
  const [vista, setVista] = useState<string | null>(null);
  // Reloj que avanza cada segundo para los cronómetros de despacho.
  const [ahora, setAhora] = useState(() => Date.now());
  // Alerta de pedidos por vencer / vencidos (modal).
  const [alertaCerrada, setAlertaCerrada] = useState(false);
  const [avisoRiesgoOculto, setAvisoRiesgoOculto] = useState(false);
  // Modal de réplica: crear (elegir domiciliario) o ver detalle (solo lectura).
  const [modalReplica, setModalReplica] = useState<{
    pedido: Pedido;
    numero: number;
    modo: "crear" | "ver";
  } | null>(null);
  // Modal "Puntos de envío": direcciones alternas del cliente → órdenes "-NF" a Drivin.
  const [modalPuntosEnvio, setModalPuntosEnvio] = useState<Pedido | null>(null);
  // NITs (de los pedidos en pantalla) cuyo cliente tiene direcciones alternas;
  // solo esos muestran el botón "Puntos de envío". Se consulta por lotes.
  const [nitsConAlternos, setNitsConAlternos] = useState<Set<string>>(new Set());
  const nitsConsultados = useRef<Set<string>>(new Set());
  useEffect(() => {
    const nuevos = [
      ...new Set(
        pedidos
          .map((p) => String(p.cliente?.nit_cedula ?? "").trim())
          .filter((n) => n && !nitsConsultados.current.has(n)),
      ),
    ];
    if (nuevos.length === 0) return;
    for (const n of nuevos) nitsConsultados.current.add(n);
    nitsConPuntosEnvio(nuevos)
      .then((con) => {
        if (con.length === 0) return;
        setNitsConAlternos((prev) => new Set([...prev, ...con]));
      })
      .catch(() => {
        // Si falla, se vuelve a intentar con esos NITs en el siguiente cambio.
        for (const n of nuevos) nitsConsultados.current.delete(n);
      });
  }, [pedidos]);
  // Modal para que un ADMIN asigne un domiciliario MANUAL (de la Gestión de
  // recursos, según el punto) y así cerrar el ciclo a Despachado cuando Drivin
  // rebotó el pedido y no lo asignó.
  const [despachoManual, setDespachoManual] = useState<{ id: string } | null>(null);
  const [despachoManualSel, setDespachoManualSel] = useState("");
  const firmaAlertaRef = useRef("");
  // Modal para REINICIAR los tiempos de alistamiento de un pedido: se abre al
  // hacer clic en los tiempos y exige la clave dinámica para reiniciarlos.
  const [resetTiemposId, setResetTiemposId] = useState<string | null>(null);
  const [codigoReset, setCodigoReset] = useState("");
  const [verificandoReset, setVerificandoReset] = useState(false);
  const [errorReset, setErrorReset] = useState<string | null>(null);
  // Factura ya registrada en otra comanda: se ofrece usarla con valor $0 (clave dinámica).
  const [facturaCompartidaDe, setFacturaCompartidaDe] = useState<{ id: string; numero: string; principal: string } | null>(null);
  const [codigoCompartida, setCodigoCompartida] = useState("");
  const [errorCompartida, setErrorCompartida] = useState<string | null>(null);
  const [verificandoCompartida, setVerificandoCompartida] = useState(false);
  // Id del pedido cuyo modal de "Segmentación" (varios porcionadores, uno por
  // producto) está abierto.
  const [modalSegmentacion, setModalSegmentacion] = useState<string | null>(null);
  // Comprobante de pago (imagen) por pedido: subida, previsualización y
  // confirmación. La imagen se consulta bajo demanda (no viene en la carga
  // masiva). `compSubirId` = pedido que abrió el selector de archivo.
  const compFileRef = useRef<HTMLInputElement>(null);
  const evidenciaClubFileRef = useRef<HTMLInputElement>(null);
  const [evidenciaClubId, setEvidenciaClubId] = useState<string | null>(null);
  const [evidenciaClubSubiendo, setEvidenciaClubSubiendo] = useState<Record<string, boolean>>({});
  const [evidenciaClubImagen, setEvidenciaClubImagen] = useState<Record<string, string>>({});
  const [evidenciaClubVista, setEvidenciaClubVista] = useState<string | null>(null);
  const [compSubirId, setCompSubirId] = useState<string | null>(null);
  const [compSubiendo, setCompSubiendo] = useState<Record<string, boolean>>({});
  // Imágenes del comprobante por pedido (varias) y modal con la imagen actual.
  const [compImg, setCompImg] = useState<Record<string, string[]>>({});
  const [compModal, setCompModal] = useState<{ id: string; indice: number } | null>(null);
  const [compReferencia, setCompReferencia] = useState<Record<string, string>>({});
  const [compLectura, setCompLectura] = useState<Record<string, LecturaComprobante | null>>({});
  const [compLeyendo, setCompLeyendo] = useState<Record<string, boolean>>({});
  const [compConfirmando, setCompConfirmando] = useState<Record<string, boolean>>({});
  const compRevision = useRef<Record<string, number>>({});
  // Pedidos cuyo comprobante YA confirmado se desbloqueó (con clave dinámica)
  // para poder reemplazarlo o eliminarlo en esta sesión.
  const [compDesbloqueo, setCompDesbloqueo] = useState<Set<string>>(new Set());
  // Modal de clave dinámica para modificar un comprobante ya confirmado.
  const [compClaveId, setCompClaveId] = useState<string | null>(null);
  const [codigoComp, setCodigoComp] = useState("");
  const [verificandoComp, setVerificandoComp] = useState(false);
  const [errorComp, setErrorComp] = useState<string | null>(null);
  // Contenedor scrolleable de la tabla (scroll normal con la rueda/barra).
  const scrollRef = useRef<HTMLDivElement>(null);
  // Ids cuyo pedido base ya se subió a Drivin al despachar (evita reenvíos).
  const drivinDespachoRef = useRef<Set<string>>(new Set());
  // Réplicas: cambios atómicos en curso (evita repetir la misma petición
  // mientras llega la respuesta) y creaciones pendientes por "id|numero"
  // (subir a Drivin / marcar enviado esperan a que la réplica exista).
  const replicasEnVuelo = useRef<Set<string>>(new Set());
  const creacionesReplica = useRef<Map<string, Promise<void>>>(new Map());
  /** Reemplaza las réplicas locales por la lista vigente que devolvió el servidor. */
  const aplicarReplicas = (id: string, replicas: ReplicaPedido[]) =>
    setMeta((prev) => ({ ...prev, [id]: { ...prev[id], replicas } }));
  /** Cambio optimista de UNA réplica en el estado local. */
  const cambiarReplicaLocal = (id: string, numero: number, cambios: Partial<ReplicaPedido>) =>
    setMeta((prev) => {
      const actuales = prev[id]?.replicas ?? [];
      return {
        ...prev,
        [id]: {
          ...prev[id],
          replicas: actuales.map((r) => (r.numero === numero ? { ...r, ...cambios } : r)),
        },
      };
    });
  /** Envía un cambio atómico de una réplica (una sola petición en vuelo por clave). */
  const parcharReplica = (
    id: string,
    numero: number,
    cambios: Parameters<typeof parcharReplicaApi>[2],
    siCodigo?: string,
  ) => {
    const clave = `${id}|${numero}|${JSON.stringify(cambios)}`;
    if (replicasEnVuelo.current.has(clave)) return;
    replicasEnVuelo.current.add(clave);
    cambiarReplicaLocal(id, numero, cambios);
    parcharReplicaApi(id, numero, cambios, siCodigo)
      .then((r) => aplicarReplicas(id, r.replicas))
      .catch(() => { /* se reintenta en el siguiente ciclo de sincronización */ })
      .finally(() => replicasEnVuelo.current.delete(clave));
  };
  // Resultado del envío a Drivin al despachar (modal central).
  const [drivinModal, setDrivinModal] = useState<{
    estado: "enviando" | "ok" | "error";
    comanda: string;
    msg?: string;
  } | null>(null);
  // Reenvío manual a Drivin desde la columna Despacho (pedido Facturado cuya
  // comanda no aparece en Drivin). Va DIRECTO al escenario del día: un reenvío
  // al Gestor solo actualiza la orden y no la mete al escenario.
  // Comandas reenviadas hace poco (comanda -> ms): se oculta el botón 60s para
  // dar tiempo a que el mapa de asignaciones de Drivin las refleje.
  const [reenviadasDrivin, setReenviadasDrivin] = useState<Record<string, number>>({});
  const reenviarADrivin = (p: Pedido) => {
    if (drivinModal?.estado === "enviando") return;
    setDrivinModal({ estado: "enviando", comanda: p.comanda });
    enviarADrivinApi(p.id, undefined, undefined, { escenario: true })
      .then(() => {
        setDrivinModal({ estado: "ok", comanda: p.comanda });
        actualizarMetaApi(p.id, { drivinEnviado: true }).catch(() => { /* ignore */ });
        setMeta((prev) => ({ ...prev, [p.id]: { ...prev[p.id], drivinEnviado: true } }));
        // Oculta el botón de inmediato (el mapa de Drivin se cachea unos segundos)
        // y refresca las asignaciones.
        setReenviadasDrivin((prev) => ({ ...prev, [p.comanda]: Date.now() }));
        cargarAsignacionesDrivin().then((mapa) => setAsignacionesDrivin(mapa ?? {})).catch(() => { /* ignore */ });
      })
      .catch((e) => {
        setDrivinModal({ estado: "error", comanda: p.comanda, msg: e instanceof Error ? e.message : "" });
      });
  };
  // Comanda cuyo número se acaba de copiar al portapapeles (feedback breve).
  const [comandaCopiada, setComandaCopiada] = useState<string | null>(null);
  const copiarComanda = (comanda: string) => {
    navigator.clipboard
      .writeText(comanda)
      .then(() => {
        setComandaCopiada(comanda);
        setTimeout(() => setComandaCopiada((c) => (c === comanda ? null : c)), 1200);
      })
      .catch(() => {});
  };

  // Permisos granulares de despacho y modal de acción no permitida.
  const sinPermiso = useSinPermiso();
  const [usuarioDesp, setUsuarioDesp] = useState<ReturnType<typeof getUsuario>>(null);
  useEffect(() => setUsuarioDesp(getUsuario()), []);
  const permite = useMemo(
    () => ({
      estado: puedeAccion(usuarioDesp, "despacho.estado"),
      pago: puedeAccion(usuarioDesp, "despacho.pago"),
      devolucion:
        puedeAccion(usuarioDesp, "despacho.devolucion") ||
        puedeAccion(usuarioDesp, "despacho.estado"),
    }),
    [usuarioDesp],
  );
  const [devolucionDe, setDevolucionDe] = useState<Pedido | null>(null);
  const [detalleDevolucionDe, setDetalleDevolucionDe] = useState<Pedido | null>(null);

  // ¿El usuario puede COLOCAR un pedido en un estado concreto? Cada estado tiene
  // su permiso (despacho.estado.<estado>); el maestro despacho.estado y los
  // roles con acceso total habilitan todos.
  const puedeEstado = (estado?: string | null): boolean => {
    if (esClub && puedeAccion(usuarioDesp, "credito_empleados.estado")) {
      return ["en producción", "alistado", "facturado", "entregado"].includes(norm(estado));
    }
    if (puedeAccion(usuarioDesp, "despacho.estado")) return true;
    const clave = PERMISO_POR_ESTADO[norm(estado)];
    return clave ? puedeAccion(usuarioDesp, clave) : false;
  };

  // El selector para CAMBIAR/REVERSAR el estado directamente es EXCLUSIVO de los
  // roles administrativos con selector (administrador app / desarrollador). Los
  // demás usuarios avanzan el flujo solo con los botones (según sus permisos).
  const puedeCambiarEstadoManual = puedeSeleccionarPuntoVenta(usuarioDesp?.rol);
  // «Reenviar a Drivin» solo para Administrador App y Desarrollador.
  const puedeReenviarDrivin = ["administrador app", "desarrollador"].includes(
    (usuarioDesp?.rol ?? "").trim().toLowerCase(),
  );
  // «Marcar no gestionado» (incumplimientos): solo Administrador App y Desarrollador.
  const puedeMarcarNG = puedeGestionarIncumplimientos(usuarioDesp?.rol);
  const [marcarNG, setMarcarNG] = useState<PedidoAMarcar | null>(null);
  const [marcadosNG, setMarcadosNG] = useState<Set<string>>(new Set());
  useEffect(() => {
    if (!puedeMarcarNG) return;
    marcadosHoy()
      .then((ids) => setMarcadosNG(new Set(ids)))
      .catch(() => {});
  }, [puedeMarcarNG]);

  // Alcance por punto: roles con selector (administrador app / desarrollador) o
  // usuarios con el permiso "pedidos.multipunto" eligen UN punto de sus
  // asignados; el resto ve la unión de sus asignados.
  const esSelector = useMemo(
    () => puedeMultiPunto(usuarioDesp),
    [usuarioDesp],
  );
  const [puntosAsignados, setPuntosAsignados] = useState<PuntoVenta[]>([]);
  const [puntoActivoId, setPuntoActivoId] = useState<string | null>(null);
  const [filtroListo, setFiltroListo] = useState(false);

  useEffect(() => {
    if (!usuarioDesp) return;
    misPuntosVenta()
      .then((ps) => {
        setPuntosAsignados(ps);
        // Roles con selector: por defecto el primer punto; se cambia en el select.
        if (puedeMultiPunto(usuarioDesp) && ps.length > 0) {
          setPuntoActivoId((prev) => prev ?? String(ps[0].id));
        }
      })
      .catch(() => setPuntosAsignados([]))
      .finally(() => setFiltroListo(true));
  }, [usuarioDesp]);

  const idsPuntos = useMemo(() => {
    if (esSelector) {
      return puntoActivoId ? new Set([puntoActivoId]) : new Set<string>();
    }
    return new Set(puntosAsignados.map((p) => String(p.id)));
  }, [esSelector, puntoActivoId, puntosAsignados]);

  // IDs de los puntos del usuario integrados con Drivin (config por punto). Los
  // que NO están aquí siguen el flujo MANUAL (no suben ni bajan de Drivin).
  const idsDrivin = useMemo(
    () => new Set(esClub ? [] : puntosAsignados.filter((p) => p.drivin).map((p) => String(p.id))),
    [puntosAsignados, esClub],
  );

  // Carga inicial + auto-actualización (polling). Cada 7 s (y al volver a la
  // pestaña) agrega los pedidos NUEVOS y su metadata, sin reemplazar los
  // existentes, para no pisar lo que se está editando (factura, estado, etc.).
  // Instante del último poll EXITOSO de pedidos. Las sincronizaciones con
  // Drivin solo actúan si el listado está fresco: tras dormir el equipo, el
  // mapa de Drivin puede llegar antes que el poll y el estado local es viejo.
  const ultimoPollRef = useRef(0);
  const listadoFresco = () => Date.now() - ultimoPollRef.current < 20_000;
  useEffect(() => {
    let activo = true;
    let primera = true;
    let enVuelo = false;
    let desde: string | undefined;
    const refrescar = () => {
      // Evita ENCABALLAR peticiones: si la carga anterior sigue en curso, se
      // omite este tick. Contra la BD remota una carga puede tardar más que el
      // intervalo (7 s); acumular peticiones satura la red y todo se vuelve
      // progresivamente más lento (lento -> rápido -> lento).
      if (enVuelo) return;
      enVuelo = true;
      // Polling INCREMENTAL: tras la primera carga se envía `desde` (el `ahora`
      // de la respuesta previa) y el backend responde SOLO con lo que cambió,
      // haciendo cada poll mucho más liviano (KB en vez de MB). Alcance 'hoy':
      // activos (cualquier fecha) + finalizados de hoy — Despacho nunca muestra
      // finalizados de días anteriores, así que no cambia lo que se ve.
      cargarEstadoPedidos({ desde, rango: esClub ? "todo" : "hoy", canal: esClub ? "club" : undefined })
        .then((e) => {
          if (!activo) return;
          desde = e.ahora ?? desde;
          ultimoPollRef.current = Date.now();
          if (primera) {
            setPedidos(e.pedidos);
            setMeta(e.meta);
            setImpresos(new Set(e.impresos));
            primera = false;
            return;
          }
          // Incremental: e.pedidos trae SOLO los pedidos que cambiaron.
          if (e.pedidos.length) {
            // UPSERT por id: reemplaza el pedido existente con la versión del
            // servidor (para REFLEJAR cambios de OTRA estación: estado, etc.) y
            // agrega los nuevos al inicio. El delta solo trae lo que cambió, así
            // que un pedido que se edita localmente sin guardar NO viene aquí y
            // no se pisa.
            setPedidos((prev) => {
              const cambiados = new Map(e.pedidos.map((p) => [p.id, p]));
              const idsPrev = new Set(prev.map((p) => p.id));
              const actualizados = prev.map((p) => cambiados.get(p.id) ?? p);
              const nuevos = e.pedidos.filter((p) => !idsPrev.has(p.id));
              return nuevos.length ? [...nuevos, ...actualizados] : actualizados;
            });
            // Reconcilia impresos SOLO para los pedidos que cambiaron.
            const impresosDelta = new Set(e.impresos);
            setImpresos((prev) => {
              let cambio = false;
              const next = new Set(prev);
              for (const p of e.pedidos) {
                const debe = impresosDelta.has(p.id);
                if (debe && !next.has(p.id)) {
                  next.add(p.id);
                  cambio = true;
                } else if (!debe && next.has(p.id)) {
                  next.delete(p.id);
                  cambio = true;
                }
              }
              return cambio ? next : prev;
            });
          }
          if (e.meta && Object.keys(e.meta).length) {
            // Deep-merge por pedido: aplica los campos del servidor y conserva
            // los que se estén editando localmente y aún no se hayan guardado.
            setMeta((prev) => {
              const merged = { ...prev };
              for (const [k, v] of Object.entries(e.meta)) {
                merged[k] = { ...(merged[k] ?? {}), ...v };
              }
              return merged;
            });
          }
        })
        .catch(() => {
          /* ignore */
        })
        .finally(() => {
          enVuelo = false;
        });
    };
    refrescar();
    const id = setInterval(refrescar, 7000);
    const onFocus = () => refrescar();
    window.addEventListener("focus", onFocus);
    return () => {
      activo = false;
      clearInterval(id);
      window.removeEventListener("focus", onFocus);
    };
  }, [esClub]);

  // Carga los selectores de porcionadores y domiciliarios por punto de venta.
  useEffect(() => {
    obtenerPersonalDespachoTodos()
      .then((mapa) => setPersonalPorPunto(mapa ?? {}))
      .catch(() => {
        /* ignore */
      });
  }, []);

  // Avanza el reloj cada segundo para refrescar los cronómetros.
  useEffect(() => {
    const id = setInterval(() => setAhora(Date.now()), 1000);
    return () => clearInterval(id);
  }, []);

  // Baja de Drivin las asignaciones (comanda -> domiciliario) cada 5s. Con esto
  // SIGCOMPRO sabe a quién asignó Drivin cada pedido facturado.
  useEffect(() => {
    let vivo = true;
    const bajar = () => {
      cargarAsignacionesDrivin()
        .then((mapa) => vivo && setAsignacionesDrivin(mapa ?? {}))
        .catch(() => {
          /* ignore */
        });
    };
    bajar();
    const id = setInterval(bajar, 5000);
    return () => {
      vivo = false;
      clearInterval(id);
    };
  }, []);

  // Estado de ENTREGA (POD) de Drivin. Máquina de estados por pedido:
  //   customer_status "approved"    -> estado "Entregado"  (final)
  //   customer_status "rejected"    -> estado "Rechazado"  (incidencia por cliente; permite réplica del día)
  //   customer_status "partial"     -> estado "Rechazado"  (entrega parcial; misma incidencia que un rechazo)
  //   customer_status "in-transit"  -> estado "En tránsito" (sigue consultando)
  //   "pending" / sin POD           -> se deja igual (sigue consultando)
  // El endpoint /pods es POR PEDIDO. Cada ciclo (5s) consulta los NO finales
  // (despachado / en tránsito); los "entregado" y anulados finales cada 6 ciclos
  // (~30s), para autocorregir incidencias de Drivin sin inflar la consulta.
  const entregaRef = useRef({ pedidos, meta, idsPuntos, idsDrivin });
  entregaRef.current = { pedidos, meta, idsPuntos, idsDrivin };
  // Último estado POD conocido por código Drivin (comanda o comanda-N).
  const podRef = useRef<Record<string, string | undefined>>({});
  useEffect(() => {
    let vivo = true;
    let enVuelo = false; // evita encaballar consultas (una a la vez)
    let ciclo = 0;
    const revisar = async () => {
      if (enVuelo) return;
      const { pedidos: peds, meta: mts, idsPuntos: ids, idsDrivin: idsDr } = entregaRef.current;
      ciclo += 1;
      const revisarEntregados = ciclo % 6 === 0;
      const candidatos = peds.filter((p) => {
        // Incluye recoge en PDV: también tienen POD en Drivin (se aprueban al
        // entregarse/recogerse). Solo puntos integrados con Drivin.
        if (!p.punto?.id || !ids.has(String(p.punto.id))) return false;
        if (!idsDr.has(String(p.punto.id))) return false; // punto manual: sin POD
        const e = norm(p.estado);
        if (p.anulado && e !== "anulado" && e !== "cancelado") return false;
        if (e === "despachado" || e === "en tránsito") return true;
        // Pedidos con réplicas: se consultan también en "facturado" para bajar
        // el estado (POD) de cada réplica ni bien Drivin las asigna/despacha.
        if (e === "facturado" && (mts[p.id]?.replicas ?? []).length > 0) return true;
        // Facturado que YA había sido despachado (tiene despachoFin): pudo
        // regresar por error; se revisa su POD para autocorregirlo a Entregado.
        if (e === "facturado" && mts[p.id]?.despachoFin && revisarEntregados) return true;
        if ((e === "entregado" || e === "rechazado") && revisarEntregados) return true;
        // Revalida anulados/cancelados para corregir casos heredados.
        if ((e === "anulado" || e === "cancelado") && revisarEntregados) return true;
        return false;
      });
      // Códigos Drivin por pedido: si tiene RÉPLICAS son "comanda-N" (cada parte
      // es una orden aparte en Drivin) MÁS la comanda base (el envío original,
      // que pudo ser rechazado antes de la reentrega); si no, solo la base.
      const codigosDe = (p: Pedido): string[] => {
        const reps = mts[p.id]?.replicas ?? [];
        return reps.length > 0
          ? [p.comanda, ...reps.map((r) => `${p.comanda}-${r.numero}`)]
          : [p.comanda];
      };
      const comandas = Array.from(
        new Set(candidatos.flatMap(codigosDe).filter(Boolean)),
      );
      if (!comandas.length) return;
      enVuelo = true;
      try {
        const res = await cargarEntregasDrivin(comandas);
        if (!vivo) return;
        for (const [codigo, info] of Object.entries(res)) podRef.current[codigo] = info?.status ?? undefined;
        for (const p of candidatos) {
          const reps = mts[p.id]?.replicas ?? [];
          // Estado AGREGADO del pedido. Con réplicas: se entrega cuando TODAS
          // las partes están aprobadas; va "en tránsito" si alguna va en camino
          // o ya se entregó. (No se auto-cancela por rechazo parcial.)
          let st: string | null | undefined;
          let entregadoEn: string | null | undefined;
          let comment: string | null | undefined;
          if (reps.length > 0) {
            const infos = reps.map((r) => res[`${p.comanda}-${r.numero}`]);
            const sts = infos.map((x) => x?.status);
            // Persiste el estado (POD) individual de cada réplica para mostrarlo
            // en Despacho, Pedidos, Históricos y Mi Resumen.
            const hayCambioEstado = reps.some(
              (r, i) => sts[i] && sts[i] !== r.estado,
            );
            if (hayCambioEstado) {
              // Cambio atómico POR réplica (no se reescribe la lista entera).
              reps.forEach((r, i) => {
                const nuevo = sts[i];
                if (nuevo && nuevo !== r.estado) parcharReplica(p.id, r.numero, { estado: nuevo });
              });
            }
            // El rechazo (o entrega parcial) del envío ORIGINAL (comanda base)
            // prima: aunque las réplicas se hayan entregado, el pedido queda Rechazado.
            const base = res[p.comanda];
            if (base?.status === "rejected" || base?.status === "partial") {
              st = base.status;
              comment = base.comment;
            } else if (sts.some((s) => s === "rejected" || s === "partial")) {
              st = sts.find((s) => s === "rejected" || s === "partial");
            } else if (sts.length && sts.every((s) => s === "approved")) {
              st = "approved";
              entregadoEn =
                infos.map((x) => x?.entregadoEn).filter(Boolean).sort().pop() ??
                new Date().toISOString();
            } else if (sts.some((s) => s === "in-transit" || s === "approved")) {
              st = "in-transit";
            }
          } else {
            const info = res[p.comanda];
            st = info?.status;
            entregadoEn = info?.entregadoEn;
            comment = info?.comment;
          }
          if (st === "approved") {
            const en = entregadoEn ?? new Date().toISOString();
            setMeta((prev) => {
              if (prev[p.id]?.entregadoEn === en && prev[p.id]?.entregado) return prev;
              actualizarMetaApi(p.id, { entregado: true, entregadoEn: en }).catch(() => { /* ignore */ });
              return { ...prev, [p.id]: { ...prev[p.id], entregado: true, entregadoEn: en } };
            });
            setPedidos((prev) => {
              if (norm(prev.find((x) => x.id === p.id)?.estado) === "entregado") return prev;
              const next = prev.map((x) => (x.id === p.id ? { ...x, estado: "Entregado" as Pedido["estado"] } : x));
              const upd = next.find((x) => x.id === p.id);
              if (upd) guardarPedidoApi(upd).catch(() => { /* ignore */ });
              return next;
            });
          } else if (st === "rejected" || st === "partial") {
            const motivo =
              (comment || "").trim() ||
              (st === "partial"
                ? "Entrega parcial (Drivin)"
                : "Rechazado por el cliente (Drivin)");
            setPedidos((prev) => {
              const actual = prev.find((x) => x.id === p.id);
              const yaMarcado =
                !!actual &&
                !actual.anulado &&
                norm(actual.estado) === "rechazado";
              if (!actual || yaMarcado) return prev;
              const next = prev.map((x) =>
                x.id === p.id
                  ? { ...x, anulado: false, estado: "Rechazado" as Pedido["estado"], motivo }
                  : x,
              );
              const upd = next.find((x) => x.id === p.id);
              if (upd) guardarPedidoApi(upd).catch(() => { /* ignore */ });
              return next;
            });
          } else if (st === "in-transit") {
            setPedidos((prev) => {
              // Solo sube de "Despachado" a "En tránsito"; nunca degrada un
              // "Entregado" ya confirmado.
              if (norm(prev.find((x) => x.id === p.id)?.estado) !== "despachado") return prev;
              const next = prev.map((x) => (x.id === p.id ? { ...x, estado: "En tránsito" as Pedido["estado"] } : x));
              const upd = next.find((x) => x.id === p.id);
              if (upd) guardarPedidoApi(upd).catch(() => { /* ignore */ });
              return next;
            });
          }
          // "pending" / sin POD: no se toca (seguirá consultándose).
        }
      } catch {
        /* ignore */
      } finally {
        enVuelo = false;
      }
    };
    revisar();
    const id = setInterval(revisar, 5000);
    return () => {
      vivo = false;
      clearInterval(id);
    };
  }, []);

  // Cierra solo el modal de Drivin cuando el envío fue exitoso (a los 2s).
  useEffect(() => {
    if (drivinModal?.estado !== "ok") return;
    const t = setTimeout(() => setDrivinModal(null), 2000);
    return () => clearTimeout(t);
  }, [drivinModal]);

  // AUTO-CORRECCIÓN de estado (SOLO en la vista, no se guarda): si el
  // alistamiento YA terminó (meta.fin) pero el estado quedó desincronizado en
  // "En producción", se muestra como "Alistado" para no bloquear la facturación.
  // Solo aplica a los pedidos de los puntos del usuario. NO persiste ni registra
  // trazabilidad (la factura se habilita porque `alistado` se deriva de meta.fin).
  const alistadoCorregidoRef = useRef<Set<string>>(new Set());
  useEffect(() => {
    for (const p of pedidos) {
      if (p.anulado) continue;
      // SOLO pedidos de los puntos del usuario: el backend devuelve pedidos de
      // TODOS los puntos, y auto-guardar los de OTROS puntos registraría a este
      // usuario en su trazabilidad sin haberlos tocado.
      if (!p.punto?.id || !idsPuntos.has(String(p.punto.id))) continue;
      if (alistadoCorregidoRef.current.has(p.id)) continue;
      // NO "corregir" a Alistado si el pedido ya avanzó (tiene factura o ya se
      // despachó): hacerlo revertiría el estado puesto por otra estación. Solo se
      // sana la desincronización real "en producción" -> "alistado".
      if (
        meta[p.id]?.fin &&
        norm(p.estado) === "en producción" &&
        !meta[p.id]?.despachoFin &&
        !String(meta[p.id]?.facturaNumero ?? "").trim()
      ) {
        alistadoCorregidoRef.current.add(p.id);
        // Corrección SOLO LOCAL (display): NO se guarda, para no registrar una
        // "edición" en la trazabilidad ni atribuir al usuario un cambio que no
        // hizo. La facturación se habilita igual porque `alistado` se deriva de
        // meta.fin, no del estado guardado.
        setPedidos((prev) =>
          prev.map((x) =>
            x.id === p.id ? { ...x, estado: "Alistado" as Pedido["estado"] } : x,
          ),
        );
      }
    }
  }, [pedidos, meta, idsPuntos]);

  // SINCRONIZACIÓN CONTINUA con Drivin (el domiciliario lo decide Drivin y puede
  // CAMBIAR o DESASIGNARSE, incluso después de despachado o en tránsito):
  //  - Facturado + Drivin asignó  -> guarda el domiciliario y pasa a Despachado.
  //  - Despachado/En tránsito + Drivin cambió -> actualiza el domiciliario.
  //  - Despachado/En tránsito + Drivin DESASIGNÓ -> quita el domiciliario y
  //    vuelve a Facturado (a esperar hasta que Drivin reasigne).
  //  - Entregado/Rechazado: la base ya no se consulta (solo sus réplicas).
  // Solo aplica a pedidos de los puntos del usuario y ya subidos a Drivin.
  useEffect(() => {
    // Si el mapa vino vacío (posible fallo de lectura), NO desasignamos nada.
    const mapaTieneDatos = Object.keys(asignacionesDrivin).length > 0;
    // Con el listado viejo (equipo dormido, poll en vuelo) no se toca nada.
    if (!listadoFresco()) return;
    for (const p of pedidos) {
      if (p.anulado) continue;
      if (!p.punto?.id || !idsPuntos.has(String(p.punto.id))) continue;
      if (!idsDrivin.has(String(p.punto.id))) continue; // punto manual: no toca Drivin
      const m = meta[p.id] ?? {};
      const est = norm(p.estado);
      const enRuta = est === "despachado" || est === "en tránsito" || est === "en transito";
      const baseActiva = est === "facturado" || enRuta;
      // Las réplicas se siguen sincronizando aunque el pedido ya esté Entregado
      // (Drivin puede desasignar una réplica en cualquier momento).
      const replicasActivas = baseActiva || est === "entregado";
      if (!replicasActivas) continue;

      // BASE: refleja la asignación de Drivin (o su AUSENCIA).
      //  - asg = {code,nombre} -> Drivin asignó un domiciliario.
      //  - asg = null          -> la comanda está en Drivin SIN domiciliario.
      //  - asg = undefined     -> la comanda YA NO está en ningún escenario de
      //    Drivin (al desasignar, Drivin la saca de la ruta). También cuenta como
      //    desasignación cuando el pedido ya tenía domiciliario de Drivin.
      const enMapaBase = p.comanda in asignacionesDrivin;
      const asg = enMapaBase ? asignacionesDrivin[p.comanda] : undefined;
      const teniaDomi = !!(m.domiciliario || m.domiciliarioCodigo);
      if (!baseActiva) {
        // Pedido Entregado: la base no se toca, solo sus réplicas.
      } else if (asg) {
        // Drivin tiene un domiciliario asignado.
        const cambioDomi = m.domiciliarioCodigo !== asg.code;
        // NO auto-despachar si hay comprobante subido sin confirmar.
        const compPendiente = !!m.comprobante?.tiene && !m.comprobante?.confirmado;
        const debeDespachar = est === "facturado" && !compPendiente;
        if (cambioDomi || debeDespachar) {
          const despachoFin = m.despachoFin ?? new Date().toISOString();
          // Los admin que solo mueven el estado NO quedan como autores del
          // despacho: se prefiere quien ya estaba o "Auto (Drivin)".
          const despachadoPor =
            m.despachadoPor ||
            (tieneAccesoAdministrativo(usuarioDesp?.rol) ? "" : usuarioDesp?.nombre) ||
            "Auto (Drivin)";
          setMeta((prev) => {
            const nuevo = { ...prev[p.id], domiciliario: asg.nombre, domiciliarioCodigo: asg.code, despachoFin, despachadoPor };
            actualizarMetaApi(p.id, { domiciliario: asg.nombre, domiciliarioCodigo: asg.code, despachoFin, despachadoPor }).catch(() => { /* ignore */ });
            return { ...prev, [p.id]: nuevo };
          });
          if (debeDespachar) {
            setPedidos((prev) => {
              const next = prev.map((x) => (x.id === p.id ? { ...x, estado: "Despachado" as Pedido["estado"] } : x));
              const upd = next.find((x) => x.id === p.id);
              if (upd) guardarPedidoApi(upd).catch(() => { /* ignore */ });
              return next;
            });
          }
        }
      } else if (mapaTieneDatos) {
        // Drivin DESASIGNÓ (asg null o comanda fuera de la ruta). Si la comanda
        // ya no está en el mapa, solo desasignamos si el pedido tenía un
        // domiciliario de Drivin (así no tocamos pedidos que nunca subieron).
        const desasignar = enMapaBase ? (teniaDomi || enRuta) : teniaDomi;
        // Una comanda también SALE de los escenarios cuando la ruta TERMINA
        // (entregada). Si Drivin ya reportó POD (en camino/entregada/rechazada)
        // o el pedido iba "En tránsito" y simplemente desapareció del mapa, NO
        // es una desasignación: lo resuelve la sincronización de entregas.
        const pod = (podRef.current[p.comanda] ?? "").toLowerCase();
        const podActivo = ["in-transit", "approved", "rejected", "partial"].includes(pod);
        const rutaTerminada = !enMapaBase && (est === "en tránsito" || est === "en transito");
        if (desasignar && !podActivo && !rutaTerminada) {
          setMeta((prev) => {
            const nuevo = { ...prev[p.id], domiciliario: "", domiciliarioCodigo: "" };
            actualizarMetaApi(p.id, { domiciliario: "", domiciliarioCodigo: "" }).catch(() => { /* ignore */ });
            return { ...prev, [p.id]: nuevo };
          });
          if (enRuta) {
            setPedidos((prev) => {
              const next = prev.map((x) => (x.id === p.id ? { ...x, estado: "Facturado" as Pedido["estado"] } : x));
              const upd = next.find((x) => x.id === p.id);
              if (upd) guardarPedidoApi(upd).catch(() => { /* ignore */ });
              return next;
            });
          }
        }
      }

      // RÉPLICAS: cada réplica es una orden aparte en Drivin (código "comanda-N").
      // Se baja su domiciliario asignado igual que la base. Cada cambio es
      // ATÓMICO y condicionado al domiciliario que se vio (no se reescribe la
      // lista entera, así varias pantallas y el servidor no se pisan).
      const hoy = diaBogota();
      for (const r of m.replicas ?? []) {
        const key = `${p.comanda}-${r.numero}`;
        // null = sigue en Drivin SIN domiciliario; undefined = fuera de la ruta de hoy.
        const a = key in asignacionesDrivin ? asignacionesDrivin[key] : undefined;
        const codigo = r.domiciliarioCodigo ?? "";
        if (a) {
          if (codigo !== a.code) {
            parcharReplica(p.id, r.numero, { domiciliario: a.nombre, domiciliarioCodigo: a.code }, codigo);
          }
          continue;
        }
        if (!mapaTieneDatos || !(r.domiciliario || r.domiciliarioCodigo)) continue;
        // Fuera del mapa (que solo trae los escenarios de HOY): se libera solo si
        // la réplica se subió hoy y no está ya entregada/rechazada.
        const subidaHoy = r.drivinEnviadoEn ? diaBogota(r.drivinEnviadoEn) === hoy : baseActiva;
        const final = r.estado === "approved" || r.estado === "rejected";
        if (a === null || (subidaHoy && !final)) {
          parcharReplica(p.id, r.numero, { domiciliario: "", domiciliarioCodigo: "" }, codigo);
        }
      }
    }
  }, [pedidos, asignacionesDrivin, idsPuntos, idsDrivin, meta, usuarioDesp]);

  /** Marca un pedido como impreso y lo persiste. */
  const marcarImpreso = (id: string) => {
    setImpresos((prev) => new Set(prev).add(id));
    marcarImpresoApi(id).catch(() => {
      /* ignore */
    });
  };

  /** Actualiza la metadata de despacho de un pedido y la persiste. */
  const actualizarMeta = (id: string, cambios: Partial<DespachoMeta>) => {
    setMeta((prev) => ({ ...prev, [id]: { ...prev[id], ...cambios } }));
    actualizarMetaApi(id, cambios).catch(() => {
      /* ignore */
    });
  };

  /** Guarda el número o el valor de factura escrito (una sola vez, al salir del campo). */
  const confirmarFactura = (id: string, campo: "numero" | "valor") => {
    const texto = facturaBorrador[id]?.[campo];
    if (texto === undefined) return;
    setFacturaBorrador((prev) => {
      const { [campo]: _quitado, ...resto } = prev[id] ?? {};
      void _quitado;
      return { ...prev, [id]: resto };
    });
    const m = meta[id] ?? {};
    if (campo === "numero") {
      const numero = texto.trim();
      if (numero !== (m.facturaNumero ?? "")) actualizarMeta(id, { facturaNumero: numero });
    } else {
      const valor = texto === "" ? undefined : Number(texto);
      if (valor !== m.facturaValor) actualizarMeta(id, { facturaValor: valor });
    }
  };

  /**
   * Facturar con el número digitado: consulta la factura en Siesa (CIA + C.O.
   * del punto), guarda número y valor reales y pasa el pedido a Facturado.
   */
  const facturarConNumero = async (id: string, numeroElegido?: string) => {
    const numero = (numeroElegido ?? facturaBorrador[id]?.numero ?? "").trim();
    if (!numero || facturaConsultando[id]) return;
    setFacturaError((prev) => ({ ...prev, [id]: "" }));
    setFacturaConsultando((prev) => ({ ...prev, [id]: true }));
    try {
      const r = await consultarFacturaTpvApi(id, numero);
      if ("opciones" in r) {
        setSelectorFactura({ pedidoId: id, consecutivo: numero, opciones: r.opciones });
        return;
      }
      const f = r;
      setSelectorFactura(null);
      setFacturaBorrador((prev) => {
        const { numero: _quitado, ...resto } = prev[id] ?? {};
        void _quitado;
        return { ...prev, [id]: resto };
      });
      actualizarMeta(id, { facturaNumero: f.numero, facturaValor: f.valor });
      await cambiarEstado(id, "Facturado", { factura: { numero: f.numero, valor: f.valor } });
    } catch (e) {
      const msg = e instanceof Error && e.message ? e.message : "No se pudo consultar la factura.";
      setFacturaError((prev) => ({
        ...prev,
        [id]: msg,
      }));
    } finally {
      setFacturaConsultando((prev) => ({ ...prev, [id]: false }));
    }
  };

  /** Con la clave dinámica, la comanda toma la factura ya registrada en otro pedido con valor $0. */
  const confirmarFacturaCompartida = async () => {
    if (verificandoCompartida || !facturaCompartidaDe) return;
    const codigo = codigoCompartida.replace(/\D/g, "");
    if (codigo.length !== 6) {
      setErrorCompartida("Ingresa la clave dinámica de 6 dígitos.");
      return;
    }
    const { id, numero } = facturaCompartidaDe;
    setVerificandoCompartida(true);
    setErrorCompartida(null);
    try {
      const r = await facturaCompartidaApi(id, numero, codigo);
      const facturaCompartida = { pedidoPrincipal: r.pedidoPrincipal, comandaPrincipal: r.comandaPrincipal };
      setMeta((prev) => ({ ...prev, [id]: { ...prev[id], facturaNumero: r.numero, facturaValor: 0, facturaCompartida } }));
      setFacturaBorrador((prev) => {
        const { numero: _quitado, ...resto } = prev[id] ?? {};
        void _quitado;
        return { ...prev, [id]: resto };
      });
      setFacturaError((prev) => ({ ...prev, [id]: "" }));
      setFacturaCompartidaDe(null);
      setCodigoCompartida("");
      await cambiarEstado(id, "Facturado", { factura: { numero: r.numero, valor: 0, compartida: true } });
    } catch (e) {
      setErrorCompartida(e instanceof Error && e.message ? e.message : "No se pudo usar la factura. Inténtalo de nuevo.");
    } finally {
      setVerificandoCompartida(false);
    }
  };

  /**
   * Inicia o finaliza el segmento (línea de producto) de un porcionador dentro
   * de un alistamiento SEGMENTADO. La primera vez que arranca CUALQUIER
   * segmento, inicia el alistamiento del pedido (igual que el flujo normal);
   * cuando TODOS los segmentos quedan con porcionador + fin, se cierra el
   * alistamiento completo del pedido (mismo efecto que "Finalizar Preparación").
   */
  const actualizarSegmento = (
    p: Pedido,
    itemId: string,
    cambios: Partial<Pick<SegmentoAlistamiento, "porcionador" | "inicio" | "fin">>,
  ) => {
    const m = meta[p.id] ?? {};
    const base = m.segmentos && m.segmentos.length > 0 ? m.segmentos : segmentosIniciales(p);
    const segmentos = base.map((s) => (s.itemId === itemId ? { ...s, ...cambios } : s));

    const extra: Partial<DespachoMeta> = { segmentado: true, segmentos };
    // Primer segmento en arrancar: inicia el pedido igual que el flujo normal.
    if (cambios.inicio && !m.inicio) {
      extra.inicio = cambios.inicio;
      void cambiarEstado(p.id, "En producción");
    }
    // ¿Ya todos los segmentos tienen porcionador y quedaron terminados?
    const todosListos = segmentos.every((s) => s.porcionador?.trim() && s.fin);
    if (todosListos && !m.fin) {
      const nombres = [...new Set(segmentos.map((s) => (s.porcionador ?? "").trim()).filter(Boolean))];
      extra.fin = cambios.fin ?? new Date().toISOString();
      extra.porcionador = nombres.join(", ");
      void cambiarEstado(p.id, "Alistado");
    }
    actualizarMeta(p.id, extra);
  };

  /** Edita SOLO el método de pago de un pedido y lo persiste. Conserva estado,
   *  factura, alistamiento, confirmación de transferencia y demás información. */
  const cambiarPago = (id: string, pago: string) => {
    if (!permite.pago) {
      sinPermiso.mostrar();
      return;
    }
    setPedidos((prev) => {
      const next = prev.map((p) => (p.id === id ? { ...p, pago } : p));
      const actualizado = next.find((p) => p.id === id);
      if (actualizado) guardarPedidoApi(actualizado).catch(() => { /* ignore */ });
      return next;
    });
  };

  /** Cambia el estado de un pedido y lo persiste. */
  const cambiarEstado = async (
    id: string,
    estado: Pedido["estado"],
    opts?: { domiManual?: string; factura?: { numero: string; valor: number; compartida?: boolean } },
  ) => {
    if (!puedeEstado(estado)) {
      sinPermiso.mostrar();
      return;
    }
    // Validación de flujo (integridad): impide dejar un pedido en un estado
    // final sin sus datos, aunque se use el selector de estado directamente (los
    // botones ya lo validan). Evita pedidos "facturados/despachados" sin
    // porcionador, factura o domiciliario. No aplica al REVERSAR a estados
    // anteriores (solo se exige al colocar Facturado/Despachado).
    // `opts.factura` trae la factura recién consultada (la meta aún no se re-renderizó).
    const mm: DespachoMeta = {
      ...(meta[id] ?? {}),
      ...(opts?.factura
        ? {
            facturaNumero: opts.factura.numero,
            facturaValor: opts.factura.valor,
            ...(opts.factura.compartida ? { facturaCompartida: { pedidoPrincipal: 0 } } : {}),
          }
        : {}),
    };
    const n = norm(estado);
    const tieneFactura =
      Boolean(mm.facturaNumero?.trim()) &&
      typeof mm.facturaValor === "number" &&
      (mm.facturaValor > 0 || (mm.facturaValor === 0 && Boolean(mm.facturaCompartida)));
    if (n === "facturado" || n === "despachado" || (esClub && n === "entregado")) {
      const verbo = n === "facturado" ? "facturar" : n === "entregado" ? "entregar" : "despachar";
      if (!mm.porcionador?.trim()) {
        alert(`No se puede ${verbo} sin un porcionador asignado.`);
        return;
      }
      if (!tieneFactura) {
        alert(`No se puede ${verbo} sin número y valor de factura.`);
        return;
      }
    }
    if (esClub && n === "entregado" && !mm.evidenciaEntregaClub) {
      alert("Adjunta la foto de la factura junto a la cédula antes de marcar la compra como entregada.");
      return;
    }
    if (n === "despachado" && !mm.domiciliario?.trim()) {
      // Solo ADMIN puede asignar un domiciliario MANUAL para cerrar el ciclo
      // (p. ej. si Drivin rebotó el pedido por consecutivo cruzado y no lo
      // asignó). El resto no puede despachar sin domiciliario. Los "recoge en
      // PDV" también llevan domiciliario (el simulado que Drivin asigna).
      const manual = opts?.domiManual?.trim();
      if (manual) {
        mm.domiciliario = manual;
        mm.domiciliarioCodigo = "";
        actualizarMetaApi(id, { domiciliario: manual, domiciliarioCodigo: "" }).catch(() => { /* ignore */ });
        setMeta((prev) => ({
          ...prev,
          [id]: { ...prev[id], domiciliario: manual, domiciliarioCodigo: "" },
        }));
      } else if (tieneAccesoAdministrativo(usuarioDesp?.rol)) {
        // Abre el modal para elegir el domiciliario del punto y reintenta.
        setDespachoManualSel("");
        setDespachoManual({ id });
        return;
      } else {
        alert("No se puede despachar sin un domiciliario asignado.");
        return;
      }
    }
    // Al pasar a "Despachado" se registra la hora exacta del cambio (si aún no
    // existe) y el nombre de quien lo despachó (cajera/despachadora).
    if (norm(estado) === "despachado") {
      setMeta((prev) => {
        if (prev[id]?.despachoFin) return prev;
        const despachoFin = new Date().toISOString();
        // Un admin que solo cambia el estado NO se registra como autor del
        // despacho: se conserva el que hubiera (o vacío).
        const despachadoPor = tieneAccesoAdministrativo(usuarioDesp?.rol)
          ? (prev[id]?.despachadoPor ?? "")
          : (usuarioDesp?.nombre ?? "");
        actualizarMetaApi(id, { despachoFin, despachadoPor }).catch(() => { /* ignore */ });
        return { ...prev, [id]: { ...prev[id], despachoFin, despachadoPor } };
      });
    }
    // Al marcar "Entregado" MANUAL (punto sin Drivin), se registra la entrega
    // igual que lo haría el POD de Drivin (para el tiempo y el sello verde).
    if (norm(estado) === "entregado") {
      setMeta((prev) => {
        if (prev[id]?.entregado) return prev;
        const entregadoEn = new Date().toISOString();
        actualizarMetaApi(id, { entregado: true, entregadoEn }).catch(() => { /* ignore */ });
        return { ...prev, [id]: { ...prev[id], entregado: true, entregadoEn } };
      });
    }
    // Al pasar a "Facturado" se registra el facturador y se SUBE el pedido a
    // Drivin SIN domiciliario: Drivin asigna el vehículo y SIGCOMPRO lo baja
    // luego (poll de asignaciones) para despachar automáticamente.
    if (norm(estado) === "facturado") {
      // Solo los facturadores/operadores quedan como autores de la factura. Un
      // admin que únicamente cambia el estado NO se registra como facturador.
      if (!tieneAccesoAdministrativo(usuarioDesp?.rol)) {
        const facturadoPor = usuarioDesp?.nombre ?? "";
        actualizarMetaApi(id, { facturadoPor }).catch(() => { /* ignore */ });
        setMeta((prev) => ({ ...prev, [id]: { ...prev[id], facturadoPor } }));
      }
      // NO reenviar si ya se subió antes (p. ej. si revierten a Alistado y
      // vuelven a facturar por corregir la factura/un valor). La bandera
      // `drivinEnviado` queda PERSISTIDA en la meta.
      const sinReplicas = (mm.replicas ?? []).length === 0;
      // Solo los puntos integrados con Drivin suben el pedido (los demás son
      // flujo MANUAL: el domiciliario se asigna a mano en el despacho).
      const puntoDrivin = idsDrivin.has(
        String(pedidos.find((x) => x.id === id)?.punto?.id),
      );
      if (
        puntoDrivin &&
        sinReplicas &&
        !mm.drivinEnviado &&
        !drivinDespachoRef.current.has(id)
      ) {
        drivinDespachoRef.current.add(id);
        const comanda = pedidos.find((x) => x.id === id)?.comanda ?? id;
        setDrivinModal({ estado: "enviando", comanda });
        enviarADrivinApi(id)
          .then(() => {
            setDrivinModal({ estado: "ok", comanda });
            actualizarMetaApi(id, { drivinEnviado: true }).catch(() => { /* ignore */ });
            setMeta((prev) => ({ ...prev, [id]: { ...prev[id], drivinEnviado: true } }));
          })
          .catch((e) => {
            drivinDespachoRef.current.delete(id); // permite reintentar
            setDrivinModal({
              estado: "error",
              comanda,
              msg: e instanceof Error ? e.message : "",
            });
          });
      }
    }
    // Para facturar/despachar, garantiza que la factura ya quedó PERSISTIDA en
    // el backend antes de guardar el pedido (evita que la validación del backend
    // falle por una carrera si el último dato de factura seguía en vuelo).
    if (n === "facturado" || n === "despachado" || (esClub && n === "entregado")) {
      try {
        await actualizarMetaApi(id, {
          facturaNumero: mm.facturaNumero,
          facturaValor: mm.facturaValor,
        });
      } catch {
        /* si falla, el guardado del pedido reflejará el rechazo */
      }
    }
    // Al facturar/despachar, si el backend RECHAZA el guardado (p. ej. por falta
    // de número o valor de factura) se revierte el estado optimista para no
    // mostrarlo como hecho.
    const revertible = n === "facturado" || n === "despachado" || (esClub && n === "entregado");
    setPedidos((prev) => {
      const estadoAnterior = prev.find((p) => p.id === id)?.estado;
      const next = prev.map((p) => (p.id === id ? { ...p, estado } : p));
      const actualizado = next.find((p) => p.id === id);
        if (actualizado)
        guardarPedidoApi(actualizado).then(() => {
          if (esClub) window.dispatchEvent(new Event("credito-actualizado"));
        }).catch(() => {
          if (!revertible) return;
          setPedidos((cur) =>
            cur.map((p) =>
              p.id === id ? { ...p, estado: estadoAnterior ?? p.estado } : p,
            ),
          );
          alert(
            "No se pudo facturar o despachar: falta el número o el valor de la factura.",
          );
        });
      return next;
    });
  };

  /**
   * Reversa/cambia el estado de un pedido (solo administradores). Al REVERSAR
   * (ir a un estado anterior del flujo) libera los tiempos de los pasos que se
   * deshacen, para poder rehacer el alistamiento/despacho. Al avanzar o mantener
   * el estado se conservan los tiempos ya tomados.
   */
  const reversarEstado = (id: string, nuevoEstado: Pedido["estado"]) => {
    if (!puedeEstado(nuevoEstado)) {
      sinPermiso.mostrar();
      return;
    }
    const actual = pedidos.find((p) => p.id === id);
    const idxActual = ESTADOS_FLUJO.findIndex(
      (s) => norm(s) === norm(actual?.estado),
    );
    const idxNuevo = ESTADOS_FLUJO.findIndex(
      (s) => norm(s) === norm(nuevoEstado),
    );
    // Solo si es una REVERSA (estado destino anterior al actual) se limpian los
    // DATOS y tiempos de los pasos que se deshacen: si se devuelve un pedido es
    // para corregir, así que las etapas posteriores quedan en blanco para
    // rehacerse (porcionador, factura, domiciliario, réplicas, etc.).
    if (idxNuevo >= 0 && idxActual >= 0 && idxNuevo < idxActual) {
      const n = norm(nuevoEstado);
      const reset: Record<string, unknown> = {};
      const limpiarProduccion = () => {
        reset.porcionador = null;
        reset.inicio = null;
        reset.segmentado = false;
        reset.segmentos = [];
      };
      const limpiarAlistado = () => {
        reset.fin = null;
      };
      const limpiarFactura = () => {
        reset.facturaNumero = "";
        reset.facturaValor = null;
        reset.facturadoPor = null;
        reset.pagoConfirmado = null;
      };
      const limpiarDespacho = () => {
        reset.domiciliario = null;
        reset.despachoFin = null;
        reset.despachadoPor = null;
        reset.replicas = [];
      };
      if (n === "en proceso") {
        limpiarProduccion();
        limpiarAlistado();
        limpiarFactura();
        limpiarDespacho();
      } else if (n === "en producción") {
        // Al regresar a "En producción" (Preparado) se REINICIA el alistamiento:
        // se libera el porcionador y se reinician los tiempos (inicio y fin);
        // además se rehace lo que viene después (factura y despacho).
        limpiarProduccion();
        limpiarAlistado();
        limpiarFactura();
        limpiarDespacho();
      } else if (n === "alistado") {
        limpiarFactura();
        limpiarDespacho();
      } else if (n === "facturado") {
        limpiarDespacho();
      }
      if (Object.keys(reset).length) {
        actualizarMeta(id, reset as Partial<DespachoMeta>);
      }
    }
    cambiarEstado(id, nuevoEstado);
  };

  // Verifica la clave dinámica y, si es válida, REINICIA los tiempos de
  // alistamiento del pedido (inicio y fin). El estado vuelve a "En proceso"
  // para que el porcionador pueda arrancar de nuevo el alistamiento.
  const confirmarResetTiempos = async () => {
    if (verificandoReset || !resetTiemposId) return;
    const codigo = codigoReset.replace(/\D/g, "");
    if (codigo.length !== 6) {
      setErrorReset("Ingresa la clave dinámica de 6 dígitos.");
      return;
    }
    const puntoVentaId = pedidos.find((p) => p.id === resetTiemposId)?.punto?.id;
    if (!puntoVentaId) {
      setErrorReset("No se pudo determinar el punto de venta del pedido.");
      return;
    }
    setVerificandoReset(true);
    setErrorReset(null);
    try {
      const { valido, motivo } = await verificarClaveDinamica(String(puntoVentaId), codigo);
      if (!valido) {
        setErrorReset(mensajeClaveInvalida(motivo));
        return;
      }
      const id = resetTiemposId;
      actualizarMeta(id, { inicio: null, fin: null, segmentado: false, segmentos: [] } as unknown as Partial<DespachoMeta>);
      setPedidos((prev) => {
        const next = prev.map((p) =>
          p.id === id ? { ...p, estado: "En proceso" as Pedido["estado"] } : p,
        );
        const actualizado = next.find((p) => p.id === id);
        if (actualizado) guardarPedidoApi(actualizado).catch(() => { /* ignore */ });
        return next;
      });
      setResetTiemposId(null);
      setCodigoReset("");
    } catch {
      setErrorReset("No se pudo verificar la clave. Inténtalo de nuevo.");
    } finally {
      setVerificandoReset(false);
    }
  };

  /* --- Comprobante de pago (imagen) por pedido --- */
  const analizarCaptura = async (id: string) => {
    const revision = (compRevision.current[id] ?? 0) + 1;
    compRevision.current[id] = revision;
    setCompLeyendo((prev) => ({ ...prev, [id]: true }));
    try {
      const resultado = await analizarComprobanteApi(id);
      if (compRevision.current[id] !== revision) return;
      setCompLectura((prev) => ({ ...prev, [id]: resultado.ocr }));
      setCompReferencia((prev) => ({ ...prev, [id]: prev[id]?.trim() ? prev[id] : resultado.referencia ?? resultado.ocr.referencia ?? "" }));
      if (resultado.referencia) setMeta((prev) => ({ ...prev, [id]: { ...prev[id], comprobante: {
        tiene: true, confirmado: prev[id]?.comprobante?.confirmado ?? false, referencia: resultado.referencia,
      } } }));
    } catch {
      if (compRevision.current[id] === revision) setCompLectura((prev) => ({ ...prev, [id]: { estado: "no_disponible", referencia: null, entidad: null } }));
    } finally {
      if (compRevision.current[id] === revision) setCompLeyendo((prev) => ({ ...prev, [id]: false }));
    }
  };

  // Abre el selector de archivo para subir/reemplazar el comprobante del pedido.
  const abrirSelectorComprobante = (id: string) => {
    setCompSubirId(id);
    if (compFileRef.current) {
      compFileRef.current.value = "";
      compFileRef.current.click();
    }
  };

  // Procesa los archivos elegidos (uno o VARIOS): comprime, sube (agrega) cada
  // uno y refleja la bandera en la meta.
  const onArchivoComprobante = async (e: ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files ?? []);
    const id = compSubirId;
    e.target.value = "";
    if (!files.length || !id) return;
    const imagenes = files.filter((f) => f.type.startsWith("image/"));
    if (!imagenes.length) {
      alert("El comprobante debe ser una imagen.");
      return;
    }
    setCompSubiendo((prev) => ({ ...prev, [id]: true }));
    try {
      const subidas: string[] = [];
      for (const file of imagenes) {
        const { dataUrl, mime } = await comprimirImagen(file);
        await subirComprobanteApi(id, dataUrl, mime, usuarioDesp?.nombre ?? null);
        subidas.push(dataUrl);
      }
      setCompImg((prev) => ({ ...prev, [id]: [...(prev[id] ?? []), ...subidas] }));
      setCompDesbloqueo((prev) => {
        const next = new Set(prev);
        next.delete(id);
        return next;
      });
      setMeta((prev) => ({
        ...prev,
        [id]: { ...prev[id], comprobante: { tiene: true, confirmado: false, referencia: prev[id]?.comprobante?.referencia ?? null } },
      }));
      setCompModal({ id, indice: 0 });
      setCompLectura((prev) => ({ ...prev, [id]: null }));
      void analizarCaptura(id);
    } catch {
      alert("No se pudo subir el comprobante. Inténtalo de nuevo.");
    } finally {
      setCompSubiendo((prev) => ({ ...prev, [id]: false }));
      setCompSubirId(null);
    }
  };

  // Abre la galería del comprobante (lo consulta si no está en caché).
  const verComprobante = async (id: string) => {
    try {
      const c = await obtenerComprobanteApi(id);
      const imgs = (c?.imagenes ?? []).map((x) => x.imagen).filter(Boolean);
      if (!imgs.length) {
        alert("Este pedido no tiene comprobante cargado.");
        return;
      }
      setCompImg((prev) => ({ ...prev, [id]: imgs }));
      setCompReferencia((prev) => ({ ...prev, [id]: prev[id] ?? c?.referencia ?? "" }));
      setCompLectura((prev) => ({ ...prev, [id]: c?.ocr ?? null }));
      setMeta((prev) => ({ ...prev, [id]: { ...prev[id], comprobante: { tiene: true, confirmado: c?.confirmado ?? false, referencia: c?.referencia ?? null } } }));
      setCompModal({ id, indice: 0 });
      if (!c?.ocr) void analizarCaptura(id);
    } catch {
      alert("No se pudo cargar el comprobante.");
    }
  };

  // Confirma el comprobante: queda solo de lectura.
  const confirmarComprobante = async (id: string) => {
    if (compConfirmando[id]) return;
    const referencia = (compReferencia[id] ?? meta[id]?.comprobante?.referencia ?? "").trim();
    if (!referencia) { alert("Ingresa el número de transacción o referencia del comprobante."); return; }
    setCompConfirmando((prev) => ({ ...prev, [id]: true }));
    try {
      const confirmado = await confirmarComprobanteApi(id, usuarioDesp?.nombre ?? null, referencia);
      compRevision.current[id] = (compRevision.current[id] ?? 0) + 1;
      setCompLeyendo((prev) => ({ ...prev, [id]: false }));
      setCompDesbloqueo((prev) => {
        const next = new Set(prev);
        next.delete(id);
        return next;
      });
      setMeta((prev) => ({
        ...prev,
        [id]: { ...prev[id], comprobante: { tiene: true, confirmado: true, referencia: confirmado.referencia } },
      }));
      // Al confirmar, cierra la ventana del comprobante.
      setCompModal((prev) => (prev && prev.id === id ? null : prev));
    } catch (e) {
      alert(e instanceof Error ? e.message : "No se pudo confirmar el comprobante.");
    } finally { setCompConfirmando((prev) => ({ ...prev, [id]: false })); }
  };

  // Elimina el comprobante del pedido (con confirmación).
  // Elimina UNA imagen del comprobante (por índice) o TODAS (indice undefined).
  const eliminarComprobante = async (id: string, indice?: number) => {
    const varias = (compImg[id]?.length ?? 0) > 1;
    const msg =
      typeof indice === "number" && varias
        ? "¿Eliminar esta imagen del comprobante?"
        : "¿Eliminar el comprobante de pago de este pedido?";
    if (!window.confirm(msg)) return;
    try {
      await eliminarComprobanteApi(id, indice);
      compRevision.current[id] = (compRevision.current[id] ?? 0) + 1;
      setCompLeyendo((prev) => ({ ...prev, [id]: false }));
      setCompLectura((prev) => ({ ...prev, [id]: null }));
      // Actualiza la caché local de imágenes.
      const restantes =
        typeof indice === "number"
          ? (compImg[id] ?? []).filter((_, i) => i !== indice)
          : [];
          if (!restantes.length) setCompReferencia((prev) => ({ ...prev, [id]: "" }));
      setCompImg((prev) => {
        const next = { ...prev };
        if (restantes.length) next[id] = restantes;
        else delete next[id];
        return next;
      });
      setCompModal((prev) => {
        if (!prev || prev.id !== id) return prev;
        if (!restantes.length) return null;
        return { id, indice: Math.min(prev.indice, restantes.length - 1) };
      });
      setCompDesbloqueo((prev) => {
        const next = new Set(prev);
        next.delete(id);
        return next;
      });
      setMeta((prev) => ({
        ...prev,
        [id]: {
          ...prev[id],
          comprobante: restantes.length ? { tiene: true, confirmado: false, referencia: prev[id]?.comprobante?.referencia ?? null } : null,
        },
      }));
    } catch {
      alert("No se pudo eliminar el comprobante.");
    }
  };

  const abrirEvidenciaEntregaClub = (id: string) => {
    setEvidenciaClubId(id);
    if (evidenciaClubFileRef.current) {
      evidenciaClubFileRef.current.value = "";
      evidenciaClubFileRef.current.click();
    }
  };

  const subirEvidenciaEntregaClub = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    const id = evidenciaClubId;
    event.target.value = "";
    if (!file || !id) return;
    if (!file.type.startsWith("image/")) { alert("La evidencia debe ser una foto de la factura con la cédula."); return; }
    setEvidenciaClubSubiendo((previous) => ({ ...previous, [id]: true }));
    try {
      const { dataUrl, mime } = await comprimirImagen(file);
      await subirEvidenciaEntregaClubApi(id, dataUrl, mime, usuarioDesp?.nombre ?? null);
      setEvidenciaClubImagen((previous) => ({ ...previous, [id]: dataUrl }));
      setMeta((previous) => ({ ...previous, [id]: { ...previous[id], evidenciaEntregaClub: true } }));
    } catch (error) {
      alert(error instanceof Error ? error.message : "No se pudo subir la foto de factura y cédula.");
    } finally {
      setEvidenciaClubSubiendo((previous) => ({ ...previous, [id]: false }));
      setEvidenciaClubId(null);
    }
  };

  const verEvidenciaEntregaClub = async (id: string) => {
    const cached = evidenciaClubImagen[id];
    if (cached) { setEvidenciaClubVista(cached); return; }
    try {
      const evidence = await obtenerEvidenciaEntregaClubApi(id);
      if (!evidence?.imagen) { alert("La foto de factura y cédula no está disponible."); return; }
      setEvidenciaClubImagen((previous) => ({ ...previous, [id]: evidence.imagen }));
      setEvidenciaClubVista(evidence.imagen);
    } catch (error) {
      alert(error instanceof Error ? error.message : "No se pudo cargar la evidencia de entrega.");
    }
  };

  // Verifica la clave dinámica para desbloquear un comprobante ya confirmado.
  const confirmarClaveComprobante = async () => {
    if (verificandoComp || !compClaveId) return;
    const codigo = codigoComp.replace(/\D/g, "");
    if (codigo.length !== 6) {
      setErrorComp("Ingresa la clave dinámica de 6 dígitos.");
      return;
    }
    const puntoVentaId = pedidos.find((p) => p.id === compClaveId)?.punto?.id;
    if (!puntoVentaId) {
      setErrorComp("No se pudo determinar el punto de venta del pedido.");
      return;
    }
    setVerificandoComp(true);
    setErrorComp(null);
    try {
      const { valido, motivo } = await verificarClaveDinamica(String(puntoVentaId), codigo);
      if (!valido) {
        setErrorComp(mensajeClaveInvalida(motivo));
        return;
      }
      const id = compClaveId;
      setCompDesbloqueo((prev) => new Set(prev).add(id));
      setCompClaveId(null);
      setCodigoComp("");
    } catch {
      setErrorComp("No se pudo verificar la clave. Inténtalo de nuevo.");
    } finally {
      setVerificandoComp(false);
    }
  };


  // Agrega la siguiente réplica en secuencia (máx. 5) con su domiciliario. Es
  // ATÓMICO en el servidor; si otra pantalla ya creó esa réplica, avisa.
  const crearReplica = (id: string, domiciliario: string, code?: string) => {
    const actuales = meta[id]?.replicas ?? [];
    const numero = actuales.reduce((mx, r) => Math.max(mx, r.numero), 0) + 1;
    if (numero > 5) return;
    setMeta((prev) => ({
      ...prev,
      [id]: {
        ...prev[id],
        replicas: [...(prev[id]?.replicas ?? []), { numero, domiciliario, domiciliarioCodigo: code }],
      },
    }));
    const clave = `${id}|${numero}`;
    const creacion = agregarReplicaApi(id, numero, domiciliario, code).then((r) =>
      aplicarReplicas(id, r.replicas),
    );
    creacionesReplica.current.set(clave, creacion);
    creacion
      .catch((e) => {
        setMeta((prev) => ({
          ...prev,
          [id]: {
            ...prev[id],
            replicas: (prev[id]?.replicas ?? []).filter((r) => r.numero !== numero),
          },
        }));
        alert(e instanceof Error ? e.message : "No se pudo crear la réplica.");
      })
      .finally(() => creacionesReplica.current.delete(clave));
  };
  /** Espera a que termine de guardarse la creación de una réplica (si está en curso). */
  const esperarCreacionReplica = (id: string, numero: number) =>
    creacionesReplica.current.get(`${id}|${numero}`) ?? Promise.resolve();
  // Quita la última réplica (para mantener la secuencia).
  const quitarUltimaReplica = (id: string) => {
    const actuales = meta[id]?.replicas ?? [];
    if (actuales.length === 0) return;
    const max = actuales.reduce((mx, r) => Math.max(mx, r.numero), 0);
    setMeta((prev) => ({
      ...prev,
      [id]: { ...prev[id], replicas: (prev[id]?.replicas ?? []).filter((r) => r.numero !== max) },
    }));
    quitarReplicaApi(id, max)
      .then((r) => aplicarReplicas(id, r.replicas))
      .catch((e) => alert(e instanceof Error ? e.message : "No se pudo quitar la réplica."));
  };
  const descargarReplica = (p: Pedido, numero: number) => {
    descargarExcelDespacho(p.id, numero).catch(() =>
      alert("No se pudo generar el Excel de la réplica."),
    );
  };
  // Marca una réplica como ya subida a Drivin (cambio atómico; espera a que la
  // réplica exista si se acaba de crear).
  const marcarReplicaDrivin = (id: string, numero: number) => {
    void esperarCreacionReplica(id, numero)
      .catch(() => undefined)
      .then(() =>
        parcharReplica(id, numero, { drivinEnviado: true, drivinEnviadoEn: new Date().toISOString() }),
      );
  };

  const pedidosVisibles = useMemo(() => {
    if (!filtroListo) return [];
    return pedidos.filter((p) => p.punto?.id != null && idsPuntos.has(String(p.punto.id)));
  }, [pedidos, filtroListo, idsPuntos]);

  // Clones por comanda de origen: comanda del pedido -> comandas de sus clones.
  // Sirve para mostrar la relación de clonación en ambos sentidos (como en Pedidos).
  const clonesPorComanda = useMemo(() => {
    const mapa = new Map<string, string[]>();
    for (const p of pedidos) {
      if (!p.clonadoDe) continue;
      const arr = mapa.get(p.clonadoDe);
      if (arr) arr.push(p.comanda);
      else mapa.set(p.clonadoDe, [p.comanda]);
    }
    return mapa;
  }, [pedidos]);

  // "De hoy": pedidos para hoy (programados con fecha de hoy o no programados
  // creados hoy). Los contadores y cronómetros del día se basan en estos.
  const esDelPanel = (pedido: Pedido) => esClub || esDeHoy(pedido);
  const pedidosDeHoy = useMemo(
    () =>
      pedidosVisibles.filter(
        (p) => esDelPanel(p) || tieneReplicaEnTransito(p, meta[p.id]),
      ),
    [pedidosVisibles, meta, esClub],
  );
  // Posteriores: programados para un día futuro Y con la comanda YA IMPRESA.
  // Un posterior SIN imprimir se queda en la vista de hoy (para poder imprimir
  // su comanda); al imprimirse pasa a esta card/vista de Posteriores.
  const posterioresFuturos = useMemo(
    () => pedidosVisibles.filter((p) => esPosteriorFuturo(p) && impresos.has(p.id)),
    [pedidosVisibles, impresos],
  );

  // Número del día (turno) por punto: se calcula desde la lista completa
  // (arrastrados primero, luego por orden de llegada), único por punto/día y
  // estable — un mismo pedido no cambia de número.
  const numeroDelDiaPorId = useMemo(
    () => numerosDelDia(pedidosVisibles),
    [pedidosVisibles],
  );

  // Pedidos atrasados del día: venció su ventana y siguen sin despachar.
  const atrasados = useMemo(() => {
    return pedidosDeHoy.filter((p) => {
      if (p.anulado) return false;
      const e = norm(p.estado);
      if (yaDespachado(p.estado) || e === "anulado") return false;
      // Transferencia sin confirmar -> objetivo Infinity -> nunca atrasado.
      return msRestantesDespacho(p, ahora, meta[p.id]?.pagoConfirmado) <= 0;
    });
  }, [pedidosDeHoy, meta, ahora]);
  const atrasadosIds = useMemo(
    () => new Set(atrasados.map((p) => p.id)),
    [atrasados],
  );

  const pedidosOrdenados = useMemo(
    () => {
      const hoy = hoyISO();
      // ¿Arrastrado? Pedido activo cuyo día de entrega ya pasó (quedó pendiente
      // de un día anterior). Estos deben salir PRIMERO para no perderse de vista.
      const esArrastrado = (p: Pedido) =>
        diaEntregaISO(p) < hoy &&
        !p.anulado &&
        !yaDespachado(p.estado) &&
        norm(p.estado) !== "anulado";
      return pedidosVisibles.slice().sort((a, b) => {
        // 1) Arrastrados de días anteriores van ARRIBA del todo.
        const ra = esArrastrado(a) ? 0 : 1;
        const rb = esArrastrado(b) ? 0 : 1;
        if (ra !== rb) return ra - rb;
        // 2) Los posteriores YA IMPRESOS (programados a futuro) van al final; los
        // posteriores sin imprimir se ordenan como los de hoy (posición normal).
        const fa = esPosteriorFuturo(a) && impresos.has(a.id) ? 1 : 0;
        const fb = esPosteriorFuturo(b) && impresos.has(b.id) ? 1 : 0;
        if (fa !== fb) return fa - fb;
        // 3) Entre arrastrados, el más antiguo primero (más urgente); en el resto,
        // orden por número del día (turno) DESCENDENTE (el último que entra arriba).
        if (ra === 0 && rb === 0) {
          return new Date(a.fecha).getTime() - new Date(b.fecha).getTime();
        }
        const na = numeroDelDiaPorId.get(a.id) ?? 0;
        const nb = numeroDelDiaPorId.get(b.id) ?? 0;
        if (na !== nb) return nb - na;
        return new Date(b.fecha).getTime() - new Date(a.fecha).getTime();
      });
    },
    [pedidosVisibles, numeroDelDiaPorId, impresos],
  );

  // Filtra por consecutivo, nombre del cliente o NIT/cédula del cliente.
  const pedidosFiltrados = useMemo(() => {
    const q = norm(busqueda);
    const coincide = (p: Pedido) => {
      const consec = String(p.consecutivo ?? "");
      const comanda = norm(p.comanda);
      const nombre = norm(p.cliente?.nombre);
      const nit = norm(p.cliente?.nit_cedula);
      return (
        consec.includes(q) ||
        comanda.includes(q) ||
        nombre.includes(q) ||
        nit.includes(q)
      );
    };
    // Con BÚSQUEDA activa: busca SOLO en los pedidos de HOY (cualquier estado),
    // sin importar la card seleccionada. Nunca trae pedidos de días anteriores.
    if (q) return pedidosOrdenados.filter((p) => coincide(p) && esDelPanel(p));

    const esAnulado = (p: Pedido) => p.anulado || norm(p.estado) === "anulado";
    // Si hay una card de estado seleccionada, filtra por ese estado; si no,
    // muestra la vista activa (oculta despachados y cancelados).
    const estadoSel = vista ? ESTADOS.find((e) => e.key === vista) : null;
    return pedidosOrdenados.filter((p) => {
      if (vista === "atrasados") return atrasadosIds.has(p.id);
      if (vista === "posteriores") return esPosteriorFuturo(p) && impresos.has(p.id);
      // La card "Total" trae TODOS los pedidos en cualquier estado: los de HOY
      // (incluidos despachados, anulados y atrasados) + los Posteriores impresos.
      if (vista === "total")
        return esDelPanel(p) || (esPosteriorFuturo(p) && impresos.has(p.id));
      // Un pedido atrasado sale de su card de proceso (alistado, producción…) y
      // solo aparece bajo "Atrasados", así el conteo coincide con la tabla.
      if (vista === "transito") {
        // Incluye pedidos con réplicas en camino aunque el pedido ya figure Entregado.
        const repEnTransito = tieneReplicaEnTransito(p, meta[p.id]);
        return (esDelPanel(p) || repEnTransito) && (estadoSel?.match(p) || repEnTransito) && !atrasadosIds.has(p.id);
      }
      if (estadoSel) return esDelPanel(p) && estadoSel.match(p) && !atrasadosIds.has(p.id);
      // Vista por defecto: activos de HOY + posteriores aún no impresos (para
      // poder imprimir su comanda; al imprimirse salen de aquí y quedan solo en
      // la card de Posteriores). Oculta los ya despachados/en tránsito/entregados.
      const activo = !yaDespachado(p.estado) && !esAnulado(p);
      if (!activo) return false;
      if (esDelPanel(p)) return true;
      if (esPosteriorFuturo(p) && !impresos.has(p.id)) return true;
      return false;
    });
  }, [pedidosOrdenados, busqueda, vista, atrasadosIds, impresos, meta, esClub]);

  // Pedidos visibles cuya comanda AÚN no se ha impreso (excluye anulados).
  const noImpresos = useMemo(
    () =>
      pedidosFiltrados.filter((p) => !p.anulado && !impresos.has(p.id)).length,
    [pedidosFiltrados, impresos],
  );

  // Pedidos pendientes (ni despachados ni anulados) clasificados por su cronómetro.
  const { porVencer, vencidos } = useMemo(() => {
    const pendientes = pedidosDeHoy.filter(
      (p) => !p.anulado && !yaDespachado(p.estado) && norm(p.estado) !== "anulado",
    );
    const porVencer: Pedido[] = [];
    const vencidos: Pedido[] = [];
    for (const p of pendientes) {
      const pc = meta[p.id]?.pagoConfirmado;
      const restante = msRestantesDespacho(p, ahora, pc);
      if (!Number.isFinite(restante)) continue; // transferencia sin confirmar
      // Transferencia (ventana 1h) avisa con 30 min; el resto con 1h.
      const umbral = esTransferencia(p) ? 30 * 60 * 1000 : ALERTA_DESPACHO_MS;
      if (restante <= 0) vencidos.push(p);
      else if (restante <= umbral) porVencer.push(p);
    }
    // Ordena por urgencia: menos tiempo restante primero.
    const porTiempo = (a: Pedido, b: Pedido) =>
      msRestantesDespacho(a, ahora, meta[a.id]?.pagoConfirmado) -
      msRestantesDespacho(b, ahora, meta[b.id]?.pagoConfirmado);
    return { porVencer: porVencer.sort(porTiempo), vencidos: vencidos.sort(porTiempo) };
  }, [pedidosDeHoy, ahora, meta]);

  const totalAlertas = porVencer.length + vencidos.length;

  // Reabre la alerta automáticamente cuando cambia el conjunto de pedidos en riesgo.
  useEffect(() => {
    const firma = [...porVencer, ...vencidos].map((p) => p.id).sort().join("|");
    if (firma && firma !== firmaAlertaRef.current) {
      firmaAlertaRef.current = firma;
      setAlertaCerrada(false);
      setAvisoRiesgoOculto(false);
    } else if (!firma) {
      firmaAlertaRef.current = "";
    }
  }, [porVencer, vencidos]);

  const mostrarAlerta = totalAlertas > 0 && !alertaCerrada;

  return (
    <div>
      {/* Encabezado + cards Total/Entregados alineadas al grid (misma columna/tamaño). */}
      <div className="mb-3 grid grid-cols-2 items-start gap-3 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5">
        <div className="col-span-2 flex flex-col justify-center sm:col-span-1 lg:col-span-2 xl:col-span-3">
          <h1 className="font-serif text-3xl font-bold text-brand-wine">{esClub ? "Club Yo Soy Santacruz" : "Despacho"}</h1>
          <p className="mt-1 text-sm text-brand-black">
            Seguimiento de los pedidos del día en Carnes Santacruz.
          </p>
          {esSelector && puntosAsignados.length > 0 && (
            <label className="mt-2 inline-flex items-center gap-2">
              <span className="text-xs font-semibold text-brand-black">Punto:</span>
              <div className="relative">
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-brand-wine">
                  <path strokeLinecap="round" strokeLinejoin="round" d="M13.5 21v-7.5h-3V21M3 9.75 12 3l9 6.75M5.25 8.25V21h13.5V8.25" />
                </svg>
                <select
                  value={puntoActivoId ?? ""}
                  onChange={(e) => setPuntoActivoId(e.target.value)}
                  title="Punto de venta que estás viendo"
                  className="cursor-pointer appearance-none rounded-full border border-brand-wine/20 bg-brand-wine/5 py-1.5 pl-8 pr-8 text-xs font-semibold text-brand-wine outline-none transition hover:bg-brand-wine/10 focus:border-brand-wine/40"
                >
                  {puntosAsignados.map((p) => (
                    <option key={p.id} value={String(p.id)}>
                      {p.nombre}
                    </option>
                  ))}
                </select>
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" className="pointer-events-none absolute right-2.5 top-1/2 h-3 w-3 -translate-y-1/2 text-brand-wine/70">
                  <path strokeLinecap="round" strokeLinejoin="round" d="m19.5 8.25-7.5 7.5-7.5-7.5" />
                </svg>
              </div>
            </label>
          )}
        </div>
        {/* Cards TOTAL y ENTREGADOS: celdas del grid (mismo tamaño que las de abajo). */}
        <button
          type="button"
          onClick={() => setVista((v) => (v === "total" ? null : "total"))}
          aria-pressed={vista === "total"}
          title={vista === "total" ? "Ocultar filtro: Total" : "Filtrar pedidos por: Total"}
          className={`group flex items-center gap-3 rounded-xl border p-2.5 text-left shadow-sm transition hover:-translate-y-0.5 hover:shadow-md cursor-pointer ${
            vista === "total"
              ? "border-brand-wine bg-brand-wine/5 ring-1 ring-brand-wine"
              : "border-brand-brown/10 bg-white"
          }`}
        >
          <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-brand-wine/10 text-brand-wine">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" className="h-4 w-4">
              {Icono.caja}
            </svg>
          </span>
          <div className="min-w-0 pr-1">
            <p className="text-xs font-semibold text-brand-black">Total</p>
            <p className="text-[10px] text-brand-black">Activos de hoy</p>
            <p className="text-[10px] font-semibold text-brand-wine">
              {vista === "total" ? "Mostrando · clic para ocultar" : "Clic para ver"}
            </p>
          </div>
          <ConteoKilos
            cantidad={pedidosDeHoy.length + posterioresFuturos.length}
            kg={sumaKg(pedidosDeHoy) + sumaKg(posterioresFuturos)}
          />
        </button>
        <button
          type="button"
          onClick={() => setVista((v) => (v === "entregados" ? null : "entregados"))}
          aria-pressed={vista === "entregados"}
          title={vista === "entregados" ? "Ocultar filtro: Entregados" : "Filtrar pedidos por: Entregados"}
          className={`group flex items-center gap-3 rounded-xl border p-2.5 text-left shadow-sm transition hover:-translate-y-0.5 hover:shadow-md cursor-pointer ${
            vista === "entregados"
              ? "border-brand-wine bg-brand-wine/5 ring-1 ring-brand-wine"
              : "border-brand-brown/10 bg-white"
          }`}
        >
          <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-green-100 text-green-600">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" className="h-4 w-4">
              <path strokeLinecap="round" strokeLinejoin="round" d="M9 12.75 11.25 15 15 9.75M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0Z" />
            </svg>
          </span>
          <div className="min-w-0 pr-1">
            <p className="text-xs font-semibold text-brand-black">Entregados</p>
            <p className="text-[10px] text-brand-black">Entregados (Drivin)</p>
            <p className="text-[10px] font-semibold text-brand-wine">
              {vista === "entregados" ? "Mostrando · clic para ocultar" : "Clic para ver"}
            </p>
          </div>
          {(() => {
            const entregados = pedidosDeHoy.filter((p) => norm(p.estado) === "entregado" || norm(p.estado) === "rechazado");
            return <ConteoKilos cantidad={entregados.length} kg={sumaKg(entregados)} />;
          })()}
        </button>
      </div>

      {/* Grid de estados */}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5">
        {ESTADOS.filter((e) => e.key !== "total" && e.key !== "entregados").map((e) => {
            const listaDeCard = (def: EstadoDef): Pedido[] =>
              def.key === "atrasados"
                ? atrasados
                : def.key === "posteriores"
                  ? posterioresFuturos
                  : def.key === "transito"
                    ? pedidosDeHoy.filter(
                        (p) => (def.match(p) || tieneReplicaEnTransito(p, meta[p.id])) && !atrasadosIds.has(p.id),
                      )
                    : // Un pedido atrasado se contabiliza SOLO en la card "Atrasados"
                      // (aunque su estado real sea alistado/producción/etc.), para no
                      // duplicarlo ni inflar el Total.
                      pedidosDeHoy.filter((p) => def.match(p) && !atrasadosIds.has(p.id));
            // El Total = TODOS los pedidos de cualquier estado: los de hoy +
            // los Posteriores (programados a futuro ya impresos). Así el Total
            // coincide con la suma de todas las cards (incluida Posteriores).
            const lista = e.key === "total" ? [...pedidosDeHoy, ...posterioresFuturos] : listaDeCard(e);
            const valor = lista.length;
            // La card de Cancelados discrimina cuántos se anularon y cuántos se cancelaron.
            let sub = e.sub;
            if (e.key === "cancelados") {
              const fuera = pedidosDeHoy.filter((p) => e.match(p) && !atrasadosIds.has(p.id));
              const nCanc = fuera.filter((p) => norm(p.estado) === "cancelado").length;
              const nAnul = fuera.length - nCanc;
              sub = `${nAnul} anulado${nAnul === 1 ? "" : "s"} · ${nCanc} cancelado${nCanc === 1 ? "" : "s"}`;
            }
            // Todas las cards son interactivas: filtran la tabla por su estado.
            const activo = vista === e.key;
            return (
              <button
                key={e.key}
                type="button"
                onClick={() => setVista((v) => (v === e.key ? null : e.key))}
                aria-pressed={activo}
                title={activo ? `Ocultar filtro: ${e.label}` : `Filtrar pedidos por: ${e.label}`}
                className={`group flex items-center gap-3 rounded-xl border p-2.5 text-left shadow-sm transition hover:-translate-y-0.5 hover:shadow-md cursor-pointer ${
                  activo
                    ? "border-brand-wine bg-brand-wine/5 ring-1 ring-brand-wine"
                    : e.alerta && valor > 0
                      ? "border-red-200 bg-white ring-1 ring-red-100"
                      : "border-brand-brown/10 bg-white"
                }`}
              >
                <span className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-lg ${e.chip}`}>
                  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" className="h-4 w-4">
                    {e.icon}
                  </svg>
                </span>
                <div className="min-w-0 pr-1">
                  <p className="text-xs font-semibold text-brand-black">{e.label}</p>
                  {sub && <p className="text-[10px] text-brand-black">{sub}</p>}
                  <p className="text-[10px] font-semibold text-brand-wine">
                    {activo ? "Mostrando · clic para ocultar" : "Clic para ver"}
                  </p>
                </div>
                <ConteoKilos cantidad={valor} kg={sumaKg(lista)} />
              </button>
            );
          })}
      </div>

      {/* Tabla de pedidos */}
      <div className="mt-6 flex max-h-[calc(100vh-19rem)] flex-col overflow-hidden rounded-2xl border border-brand-brown/10 bg-white">
        <div className="flex shrink-0 flex-col gap-3 border-b border-brand-brown/10 px-4 py-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-center gap-2">
            <h2 className="font-serif text-lg font-bold text-brand-wine">Pedidos</h2>
            <span className="rounded-full bg-brand-cream-soft px-2.5 py-0.5 text-xs font-semibold text-brand-black">
              {pedidosFiltrados.length}
            </span>
            {noImpresos > 0 && (
              <span
                title="Pedidos cuya comanda aún no se ha impreso"
                className="flex items-center gap-1 rounded-full bg-brand-amber/15 px-2.5 py-0.5 text-xs font-semibold text-brand-amber"
              >
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" className="h-3.5 w-3.5">
                  <path strokeLinecap="round" strokeLinejoin="round" d="M6.72 13.829c-.24.03-.48.062-.72.096m.72-.096a42.415 42.415 0 0 1 10.56 0m-10.56 0L6.34 18m10.94-4.171c.24.03.48.062.72.096m-.72-.096L17.66 18m0 0 .229 2.523a1.125 1.125 0 0 1-1.12 1.227H7.231c-.662 0-1.18-.568-1.12-1.227L6.34 18m11.318 0h1.091A2.25 2.25 0 0 0 21 15.75V9.456c0-1.081-.768-2.015-1.837-2.175a48.055 48.055 0 0 0-1.913-.247M6.34 18H5.25A2.25 2.25 0 0 1 3 15.75V9.456c0-1.081.768-2.015 1.837-2.175a48.041 48.041 0 0 1 1.913-.247m10.5 0a48.536 48.536 0 0 0-10.5 0m10.5 0V3.375c0-.621-.504-1.125-1.125-1.125h-8.25c-.621 0-1.125.504-1.125 1.125v3.659M18 10.5h.008v.008H18V10.5Zm-3 0h.008v.008H15V10.5Z" />
                </svg>
                {noImpresos} sin imprimir
              </span>
            )}
          </div>
          <div className="relative w-full sm:w-80">
            <svg
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.8"
              className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-brand-black"
            >
              <path strokeLinecap="round" strokeLinejoin="round" d="m21 21-4.34-4.34M17 11a6 6 0 1 1-12 0 6 6 0 0 1 12 0Z" />
            </svg>
            <input
              type="text"
              value={busqueda}
              onChange={(ev) => setBusqueda(ev.target.value)}
              placeholder="Buscar por consecutivo, cliente o NIT (en cualquier estado)..."
              className="w-full rounded-lg border border-brand-brown/15 bg-white py-2 pl-9 pr-9 text-sm text-brand-black outline-none focus:ring-1 focus:ring-brand-amber"
            />
            {busqueda && (
              <button
                onClick={() => setBusqueda("")}
                aria-label="Limpiar búsqueda"
                title="Limpiar la búsqueda"
                className="absolute right-2 top-1/2 -translate-y-1/2 rounded p-1 text-brand-black hover:bg-brand-cream-soft"
              >
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" className="h-4 w-4">
                  <path strokeLinecap="round" strokeLinejoin="round" d="M6 18 18 6M6 6l12 12" />
                </svg>
              </button>
            )}
          </div>
        </div>

        {pedidosFiltrados.length === 0 ? (
          <p className="px-4 py-12 text-center text-sm text-brand-black">
            {pedidosOrdenados.length === 0
              ? "Aún no hay pedidos. Los pedidos creados aparecerán aquí."
              : "No se encontraron pedidos para la búsqueda."}
          </p>
        ) : (
          <div
            ref={scrollRef}
            className="max-h-[calc(100vh-340px)] overflow-auto"
          >
          <table className="w-full min-w-[1080px] table-fixed text-sm">
            <colgroup>
              <col className="w-[30%]" />
              <col className="w-[16%]" />
              <col className="w-[15%]" />
              <col className="w-[16%]" />
              <col className="w-[13%]" />
              <col className="w-[10%]" />
            </colgroup>
            <thead className="sticky top-0 z-10 bg-brand-cream-soft text-center text-[11px] uppercase tracking-wide text-brand-black shadow-sm">
              <tr>
                <th className="border-r border-brand-brown/10 px-3 py-2.5 font-semibold">Cliente / info. del pedido</th>
                <th className="border-r border-brand-brown/10 px-3 py-2.5 font-semibold">Estado actual del pedido</th>
                <th className="border-r border-brand-brown/10 px-3 py-2.5 font-semibold">Preparación y alistamiento</th>
                <th className="border-r border-brand-brown/10 px-3 py-2.5 font-semibold">Facturación</th>
                <th className="border-r border-brand-brown/10 px-3 py-2.5 font-semibold">Despacho</th>
                <th className="px-3 py-2.5 font-semibold">Temporizador</th>
              </tr>
            </thead>
            <tbody className="divide-y-4 divide-double divide-brand-brown/20">
              {pedidosFiltrados.map((p) => {
                const anulado = p.anulado;
                // Un pedido fuera de flujo puede ser "Anulado" o "Cancelado": se respeta el que guardó Pedidos.
                const estado = anulado
                  ? norm(p.estado) === "cancelado" ? "Cancelado" : "Anulado"
                  : p.estado || "En proceso";
                const m = meta[p.id] ?? {};
                const porcSel = porcBorrador[p.id] ?? m.porcionador ?? "";
                // La facturación exige un porcionador asignado en el alistamiento.
                const hayPorcionador = Boolean((m.porcionador ?? "").trim());
                // Porcionadores y domiciliarios del punto de venta de este pedido.
                const personal = personalPorPunto[String(p.punto?.id ?? "")] ?? {
                  porcionadores: [],
                  domiciliarios: [],
                };
                const porcionadores = [...personal.porcionadores].sort((a, b) =>
                  a.localeCompare(b, "es", { sensitivity: "base" }),
                );
                // Bloqueos: un pedido despachado ya no se reversa; uno facturado no se vuelve a facturar.
                // "En tránsito" y "Entregado" cuentan como despachado (ya salió a reparto).
                const despachado = yaDespachado(estado);
                const facturado = norm(estado) === "facturado" || despachado;
                // Reenvío a Drivin: Facturado (sin despachar), punto Drivin, entrega de HOY
                // (el mapa de asignaciones solo lee los escenarios de hoy) y la comanda no
                // aparece en ningún escenario (mapa con datos, para no dar falsos positivos).
                // En Drivin toda orden entra obligatoriamente a un escenario: ausente = no existe.
                const mostrarReenvioDrivin =
                  puedeReenviarDrivin &&
                  facturado && !despachado && !anulado && idsDrivin.has(String(p.punto?.id ?? "")) &&
                  diaEntregaISO(p) <= hoyISO() &&
                  Object.keys(asignacionesDrivin).length > 0 && !(p.comanda in asignacionesDrivin) &&
                  Date.now() - (reenviadasDrivin[p.comanda] ?? 0) > 60_000;
                // Solo se puede facturar cuando el pedido ya está alistado. Si el
                // alistamiento YA terminó (m.fin) pero el estado quedó pegado en
                // "En producción", se considera alistado igual (y se auto-corrige).
                const alistado =
                  norm(estado) === "alistado" ||
                  (Boolean(m.fin) && !facturado && !despachado);
                // Transferencia: el cobro se confirma aparte para congelar el cronómetro.
                const transferencia = norm(p.pago) === "transferencia";
                const pagoConfirmado = Boolean(m.pagoConfirmado);
                // Comprobante de pago: solo aplica a transferencia o mixto.
                const mixto = norm(p.pago) === "mixto";
                const requiereComprobante = transferencia || mixto;
                const evidenciaEntregaClub = Boolean(m.evidenciaEntregaClub);
                const comp = m.comprobante ?? null;
                const compConfirmado = Boolean(comp?.confirmado);
                // Comprobante opcional: puede adjuntarse y confirmarse después sin bloquear el despacho.
                const comprobantePendiente = false;
                // El cliente recoge en el punto de venta (no lleva domiciliario).
                const esRecoge = p.entrega === "recoge";
                // ¿El punto del pedido está integrado con Drivin? Si no, el
                // domiciliario se asigna a MANO (flujo manual).
                const pedidoEsDrivin = idsDrivin.has(String(p.punto?.id));
                const domiciliarios = [...personal.domiciliarios].sort((a, b) =>
                  a.localeCompare(b, "es", { sensitivity: "base" }),
                );
                // Pedido pequeño (≤10 kg): alistado de 40 min (rojo a los 20 min).
                const esPequeno = esPedidoPequeno(p);
                // Límite de DURACIÓN del alistamiento (producción): pequeño 40 min,
                // recoge 2h, resto (normal/transferencia) 1h. El "Cumplido" se mide
                // por lo que TARDÓ el alistamiento (fin − inicio), no por el reloj
                // de entrega.
                const limitePrepMs = esPequeno
                  ? LIMITE_ALISTADO_PEQUENO_MS
                  : esRecoge
                    ? LIMITE_DESPACHO_MS
                    : ALERTA_DESPACHO_MS;
                // Arrastrado: pedido activo que quedó pendiente de un día anterior.
                const esArrastrado =
                  diaEntregaISO(p) < hoyISO() &&
                  !anulado &&
                  norm(estado) !== "despachado" &&
                  norm(estado) !== "anulado";
                // Posterior aún sin procesar: se muestra como "Posterior" (no "Pendiente").
                const esPosteriorPend = esPosteriorFuturo(p) && norm(estado) === "en proceso";
                // Sin imprimir la comanda NO se habilita ningún cambio de estado
                // (alistar, producción, facturar, despachar). Al gatear la entrada
                // a producción y la confirmación de pago, el resto queda bloqueado
                // en cascada (facturar exige alistado, despachar exige facturado).
                const impreso = impresos.has(p.id);
                const noGestionable =
                  puedeMarcarNG && !anulado && !esPosteriorFuturo(p) && ESTADOS_NO_GESTIONADOS.has(norm(estado));
                return (
                  <tr key={p.id} data-fila-pedido={p.id} className={anulado ? "opacity-60" : ""}>
                    {/* Cliente: agrupa televentas, comanda y medio de pago. La celda
                        ocupa toda la altura de la fila (h-px + h-full) para que la
                        línea divisora llegue hasta abajo. */}
                    <td className="relative h-px border-r border-brand-brown/10 px-3 py-3 align-top">
                      <div className="flex h-full w-full items-stretch gap-3">
                        <div className="relative flex min-w-0 flex-1 flex-col">
                          <button
                            type="button"
                            onClick={() => setClienteAbierto((prev) => (prev === p.id ? null : p.id))}
                            title="Ver toda la información del cliente"
                            className="group flex items-center gap-1 text-left font-bold text-brand-black transition hover:text-brand-wine"
                          >
                            <span className="underline decoration-brand-brown/20 decoration-dotted underline-offset-2 group-hover:decoration-brand-wine">
                              {p.cliente.nombre || p.cliente.nit_cedula}
                            </span>
                            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" className={`h-3 w-3 shrink-0 text-brand-black transition ${clienteAbierto === p.id ? "rotate-180" : ""}`}>
                              <path strokeLinecap="round" strokeLinejoin="round" d="m19.5 8.25-7.5 7.5-7.5-7.5" />
                            </svg>
                          </button>
                          {p.cliente.direccion && (
                            <p className="text-xs text-brand-black">{p.cliente.direccion}</p>
                          )}
                          {p.cliente.barrio && (
                            <p className="text-xs text-brand-black">{p.cliente.barrio}</p>
                          )}
                          {p.cliente.telefono && (
                            <p className="text-xs text-brand-black">Tel: {p.cliente.telefono}</p>
                          )}
                          {clienteAbierto === p.id && (
                            <div ref={refFichaCliente} className="absolute left-0 top-6 z-30 w-64 max-w-[calc(100vw-2rem)] rounded-xl border border-brand-brown/20 bg-white p-3 text-xs shadow-xl">
                              <div className="mb-1.5 flex items-center justify-between gap-2 border-b border-brand-brown/10 pb-1.5">
                                <p className="truncate font-bold text-brand-black">
                                  {p.cliente.nombre || p.cliente.nit_cedula}
                                </p>
                                <button
                                  type="button"
                                  onClick={() => setClienteAbierto(null)}
                                  title="Cerrar"
                                  className="shrink-0 rounded p-0.5 text-brand-black transition hover:bg-brand-cream-soft hover:text-brand-wine"
                                >
                                  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" className="h-3.5 w-3.5">
                                    <path strokeLinecap="round" strokeLinejoin="round" d="M6 18 18 6M6 6l12 12" />
                                  </svg>
                                </button>
                              </div>
                              <div className="space-y-0.5">
                                <p className="text-brand-black">
                                  <span className="font-semibold text-brand-black">NIT/Cédula:</span> {p.cliente.nit_cedula || "—"}
                                </p>
                                <p className="text-brand-black">
                                  <span className="font-semibold text-brand-black">Dirección:</span> {p.cliente.direccion || "—"}
                                </p>
                                <p className="text-brand-black">
                                  <span className="font-semibold text-brand-black">Referencia:</span> {p.cliente.referencia || "—"}
                                </p>
                                <p className="text-brand-black">
                                  <span className="font-semibold text-brand-black">Barrio:</span> {p.cliente.barrio || "—"}
                                </p>
                                <p className="text-brand-black">
                                  <span className="font-semibold text-brand-black">Ciudad:</span> {p.cliente.ciudad || "—"}
                                </p>
                                <p className="text-brand-black">
                                  <span className="font-semibold text-brand-black">Teléfono:</span> {p.cliente.telefono || "—"}
                                </p>
                                <p className="break-all text-brand-black">
                                  <span className="font-semibold text-brand-black">Correo:</span> {p.cliente.correo || "—"}
                                </p>
                              </div>
                            </div>
                          )}
                          <p className="text-xs text-brand-black">
                            <span className="font-semibold text-brand-black">Despacho:</span> {fmtFecha(fechaEntregaISO(p))}
                          </p>
                          <div className="mt-1.5 flex flex-col items-start gap-1">
                            {(() => {
                              const kilos = pesoPedidoKg(p);
                              if (kilos <= 0) return null;
                              return (
                                <span className="inline-flex items-center gap-1 rounded bg-blue-100 px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-wide text-blue-700">
                                  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" className="h-2.5 w-2.5">
                                    <path strokeLinecap="round" strokeLinejoin="round" d="m20.25 7.5-.625 10.632a2.25 2.25 0 0 1-2.247 2.118H6.622a2.25 2.25 0 0 1-2.247-2.118L3.75 7.5M10 11.25h4M3.375 7.5h17.25c.621 0 1.125-.504 1.125-1.125v-1.5c0-.621-.504-1.125-1.125-1.125H3.375c-.621 0-1.125.504-1.125 1.125v1.5c0 .621.504 1.125 1.125 1.125Z" />
                                  </svg>
                                  {tamanoPedido(kilos)} · {kilos % 1 === 0 ? kilos : kilos.toFixed(1)} kg
                                </span>
                              );
                            })()}
                            {p.retenido ? (
                              <span className="inline-flex items-center gap-1 rounded bg-red-50 px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-wide text-red-600">
                                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" className="h-2.5 w-2.5">
                                  <path strokeLinecap="round" strokeLinejoin="round" d="M16.5 10.5V6.75a4.5 4.5 0 1 0-9 0v3.75m-.75 11.25h10.5a2.25 2.25 0 0 0 2.25-2.25v-6.75a2.25 2.25 0 0 0-2.25-2.25H6.75a2.25 2.25 0 0 0-2.25 2.25v6.75a2.25 2.25 0 0 0 2.25 2.25Z" />
                                </svg>
                                Retenido
                              </span>
                            ) : (
                              <span className="inline-flex items-center gap-1 rounded bg-emerald-50 px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-wide text-emerald-700">
                                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" className="h-2.5 w-2.5">
                                  <path strokeLinecap="round" strokeLinejoin="round" d="M13.5 10.5V6.75a4.5 4.5 0 1 1 9 0v3.75M3.75 21.75h10.5a2.25 2.25 0 0 0 2.25-2.25v-6.75a2.25 2.25 0 0 0-2.25-2.25H3.75a2.25 2.25 0 0 0-2.25 2.25v6.75a2.25 2.25 0 0 0 2.25 2.25Z" />
                                </svg>
                                Liberado
                              </span>
                            )}
                          </div>
                          {!anulado && (
                            <div className="mt-auto flex flex-wrap items-center gap-x-2 gap-y-1 pt-3">
                              <button
                                onClick={() => {
                                  marcarImpreso(p.id);
                                  imprimirComanda(p, numeroDelDiaPorId.get(p.id));
                                }}
                                title={impreso ? "Comanda ya impresa · clic para imprimirla de nuevo" : "Imprimir la comanda del pedido"}
                                className={`inline-flex items-center gap-1.5 whitespace-nowrap rounded-lg px-3 py-1.5 text-xs font-semibold text-white transition ${
                                  impreso ? "bg-emerald-600 hover:bg-emerald-700" : "bg-brand-wine hover:bg-brand-wine/90"
                                }`}
                              >
                                {impreso ? (
                                  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" className="h-3.5 w-3.5">
                                    <path strokeLinecap="round" strokeLinejoin="round" d="m4.5 12.75 6 6 9-13.5" />
                                  </svg>
                                ) : (
                                  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" className="h-3.5 w-3.5">
                                    <path strokeLinecap="round" strokeLinejoin="round" d="M6.72 13.829c-.24.03-.48.062-.72.096m.72-.096a42.415 42.415 0 0 1 10.56 0m-10.56 0L6.34 18m10.94-4.171c.24.03.48.062.72.096m-.72-.096L17.66 18m0 0 .229 2.523a1.125 1.125 0 0 1-1.12 1.227H7.231c-.662 0-1.18-.568-1.12-1.227L6.34 18m11.318 0h1.091A2.25 2.25 0 0 0 21 15.75V9.456c0-1.081-.768-2.015-1.837-2.175a48.055 48.055 0 0 0-1.913-.247M6.34 18H5.25A2.25 2.25 0 0 1 3 15.75V9.456c0-1.081.768-2.015 1.837-2.175a48.041 48.041 0 0 1 1.913-.247m10.5 0a48.536 48.536 0 0 0-10.5 0m10.5 0V3.375c0-.621-.504-1.125-1.125-1.125h-8.25c-.621 0-1.125.504-1.125 1.125v3.659M18 10.5h.008v.008H18V10.5Z" />
                                  </svg>
                                )}
                                {impreso ? "Comanda impresa" : "Imprimir comanda"}
                              </button>
                              {!impreso && (
                                <span className="text-[10px] font-semibold leading-tight text-amber-600">
                                  Imprime para habilitar el despacho
                                </span>
                              )}
                            </div>
                          )}
                        </div>
                        <div className="w-px shrink-0 self-stretch bg-brand-brown/10" />
                        <div className="shrink-0 pl-3 text-right">
                          <p className="whitespace-nowrap text-xs font-semibold text-brand-wine">Comanda #</p>
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              copiarComanda(p.comanda);
                            }}
                            title="Clic para copiar el número de comanda"
                            className="whitespace-nowrap rounded px-1 text-sm font-bold text-brand-wine transition hover:bg-brand-wine/10 active:bg-brand-wine/20"
                          >
                            {comandaCopiada === p.comanda ? "¡Copiado!" : p.comanda}
                          </button>
                          {p.clonadoDe && (
                            <p className="mt-0.5 text-[11px] font-medium text-brand-amber">
                              Clonado de #{p.clonadoDe}
                            </p>
                          )}
                          {clonesPorComanda.get(p.comanda) && (
                            <p className="mt-0.5 text-[11px] font-medium text-brand-wine">
                              Ya clonado en #{clonesPorComanda.get(p.comanda)!.join(", #")}
                            </p>
                          )}
                          {p.vendedorNombre && (
                            <div className="mt-1.5">
                              <p className="text-xs font-semibold text-brand-black">Televentas</p>
                              <p className="text-xs text-brand-black">
                                {p.vendedorNombre}
                              </p>
                            </div>
                          )}
                          <div className="mt-1.5 flex justify-end text-[11px]">
                            {!anulado ? (
                              <label className={`inline-flex items-center gap-1 rounded-md bg-brand-amber/12 pl-1.5 pr-0.5 py-0.5 font-medium text-brand-amber ${permite.pago ? "" : "opacity-50"}`}>
                                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" className="h-3 w-3">
                                  <path strokeLinecap="round" strokeLinejoin="round" d="M2.25 8.25h19.5M2.25 9h19.5m-16.5 5.25h6m-6 2.25h3m-3.75 3h15a2.25 2.25 0 0 0 2.25-2.25V6.75A2.25 2.25 0 0 0 19.5 4.5h-15a2.25 2.25 0 0 0-2.25 2.25v10.5A2.25 2.25 0 0 0 4.5 19.5Z" />
                                </svg>
                                <select
                                  value={esClub ? "Crédito" : p.pago ?? ""}
                                  disabled={esClub}
                                  onChange={(ev) => cambiarPago(p.id, ev.target.value)}
                                  className="cursor-pointer rounded bg-transparent py-0.5 pr-1 text-[11px] font-semibold text-brand-amber outline-none focus:ring-1 focus:ring-brand-amber"
                                >
                                  <option value="" disabled>
                                    Medio de pago
                                  </option>
                                  {METODOS.map((m) => (
                                    <option key={m} value={m} className="text-brand-black">
                                      {m}
                                    </option>
                                  ))}
                                </select>
                              </label>
                            ) : (
                              p.pago && (
                                <span className="rounded-md bg-brand-amber/12 px-1.5 py-0.5 font-medium text-brand-amber">
                                  {p.pago}
                                </span>
                              )
                            )}
                          </div>
                          <p className="mt-1.5 whitespace-nowrap text-[11px] text-brand-black">
                            Recibido: {fmtHora(p.fecha)}
                          </p>
                          <p className="mt-1 whitespace-nowrap text-sm font-bold text-brand-wine">
                            {fmtMoneda(p.total)}
                          </p>
                        </div>
                      </div>
                    </td>

                    {/* Estado */}
                    <td className="relative border-r border-brand-brown/10 px-3 py-3 align-top">
                      <div className={puedeCambiarEstadoManual && !anulado && !m.devolucion ? "pb-14" : ""}>
                      <div
                        className={`flex items-center justify-center gap-2 rounded-lg border px-3 py-2 text-sm font-bold ${
                          esPosteriorPend
                            ? "border-blue-200 bg-blue-50 text-blue-600"
                            : colorEstado(estado)
                        }`}
                      >
                        <span className="uppercase tracking-wide">{esPosteriorPend ? "Posterior" : norm(estado) === "en proceso" ? "Pendiente" : estado}</span>
                      </div>
                      {anulado && p.motivo && (
                        <div className={`mt-1.5 rounded-lg border px-3 py-1.5 text-center text-[11px] font-medium ${norm(estado) === "cancelado" ? "border-orange-200 bg-orange-50 text-orange-700" : "border-red-200 bg-red-50 text-red-600"}`}>
                          Motivo: {p.motivo}
                        </div>
                      )}
                      <div className="mt-1.5 rounded-lg border border-brand-brown/10 bg-brand-cream-soft/40 px-3 py-1.5 text-center text-xs font-semibold text-brand-black">
                        ENTREGA: {fmtFecha(fechaEntregaISO(p))}
                      </div>
                      {esArrastrado && (
                        <div className="mt-1.5 rounded-lg border border-red-200 bg-red-50 px-3 py-1.5 text-center text-[11px] font-bold uppercase tracking-wide text-red-600">
                          Pendiente de días anteriores
                        </div>
                      )}
                      {!anulado && norm(estado) === "despachado" ? (
                        <div className="mt-1.5 space-y-0.5 rounded-lg border border-brand-wine/20 bg-brand-wine/5 px-3 py-1.5 text-[11px] font-semibold text-brand-black">
                          <p className="whitespace-nowrap">
                            Recibido: <span className="text-brand-wine">{fmtHora(p.fecha)}</span>
                          </p>
                          {m.despachoFin ? (
                            <>
                              <p className="whitespace-nowrap">
                                Despachado: <span className="text-brand-wine">{fmtHora(m.despachoFin)}</span>
                              </p>
                              <p className="whitespace-nowrap">
                                Tiempo total:{" "}
                                <span className="text-brand-wine">{fmtDuracion(p.fecha, m.despachoFin)}</span>
                              </p>
                            </>
                          ) : (
                            <p className="text-brand-black">Despachado (hora no registrada)</p>
                          )}
                        </div>
                      ) : (
                        !anulado && (
                          <div className="mt-1.5 rounded-lg border border-brand-amber/25 px-3 py-1.5 text-center text-[11px] font-bold tracking-wide text-brand-amber">
                            {tiempoEnEstado(p.fecha)}
                          </div>
                        )
                      )}
                      </div>
                      {puedeCambiarEstadoManual && !anulado && !m.devolucion && (
                        <div className="absolute inset-x-3 bottom-3">
                          <label className="mb-0.5 block text-[10px] font-semibold uppercase tracking-wide text-brand-black">
                            Cambiar estado
                          </label>
                          <select
                            value={ESTADOS_FLUJO.find((s) => norm(s) === norm(estado)) ?? "En proceso"}
                            onChange={(ev) => reversarEstado(p.id, ev.target.value as Pedido["estado"])}
                            className="w-full rounded-lg border border-brand-wine/25 bg-brand-wine/5 px-2 py-1.5 text-xs font-semibold text-brand-wine outline-none focus:ring-1 focus:ring-brand-wine"
                          >
                            {ESTADOS_FLUJO.map((s) => (
                              <option key={s} value={s} disabled={!puedeEstado(s)}>
                                {ETIQUETA_ESTADO_FLUJO[s] ?? s}
                              </option>
                            ))}
                          </select>
                        </div>
                      )}
                    </td>

                    {/* Porcionador */}
                    <td className="relative h-full border-r border-brand-brown/10 px-3 py-3 align-top">
                      <div className="flex flex-col gap-1.5 pb-12">
                        {m.inicio && (
                          <button
                            type="button"
                            onClick={() => {
                              setResetTiemposId(p.id);
                              setCodigoReset("");
                              setErrorReset(null);
                            }}
                            title="Clic para reiniciar los tiempos de alistamiento (requiere clave dinámica)"
                            className="space-y-0.5 rounded-lg px-1.5 py-1 text-left text-[11px] font-semibold text-brand-black transition hover:bg-brand-amber/10"
                          >
                            <p>
                              Inicio: <span className="text-brand-wine">{fmtHora(m.inicio)}</span>
                            </p>
                            {m.fin && (
                              <>
                                <p>
                                  Terminado: <span className="text-brand-wine">{fmtHora(m.fin)}</span>
                                </p>
                                <p>
                                  Diferencia:{" "}
                                  <span className="text-brand-wine">{fmtDuracion(m.inicio, m.fin)}</span>
                                </p>
                              </>
                            )}
                          </button>
                        )}
                        {m.segmentado ? (
                          (() => {
                            const segs = m.segmentos ?? [];
                            const listos = segs.filter((s) => s.porcionador?.trim() && s.fin).length;
                            return (
                              <button
                                type="button"
                                onClick={() => setModalSegmentacion(p.id)}
                                className="flex w-full items-center justify-between gap-2 rounded-lg border border-brand-wine/20 bg-brand-wine/5 px-2.5 py-1.5 text-left text-xs font-semibold text-brand-wine transition hover:bg-brand-wine/10"
                              >
                                <span className="inline-flex items-center gap-1.5">
                                  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" className="h-3.5 w-3.5">
                                    <path strokeLinecap="round" strokeLinejoin="round" d="M9 4.5v15m6-15v15M4.5 9h15M4.5 15h15" />
                                  </svg>
                                  Segmentado
                                </span>
                                <span className="rounded-full bg-brand-wine/15 px-1.5 py-0.5 text-[10px]">
                                  {listos}/{segs.length} listos
                                </span>
                              </button>
                            );
                          })()
                        ) : (
                          <>
                            <select
                              value={porcSel}
                              onChange={(ev) =>
                                setPorcBorrador((prev) => ({ ...prev, [p.id]: ev.target.value }))
                              }
                              disabled={anulado || Boolean(m.fin) || !impreso || (!puedeEstado("En producción") && !puedeEstado("Alistado"))}
                              className="w-full rounded-lg border border-brand-brown/15 bg-white px-2.5 py-1.5 text-xs font-medium text-brand-black outline-none focus:ring-1 focus:ring-brand-amber disabled:opacity-50"
                            >
                              <option value="">Selecciona</option>
                              {(porcSel && !porcionadores.includes(porcSel)
                                ? [porcSel, ...porcionadores]
                                : porcionadores
                              ).map((nombre) => (
                                <option key={nombre} value={nombre}>
                                  {nombre}
                                </option>
                              ))}
                            </select>
                            {!m.inicio && (p.carrito?.length ?? 0) > 1 && !anulado && impreso && puedeEstado("En producción") && (
                              <button
                                type="button"
                                onClick={() => setModalSegmentacion(p.id)}
                                title="El pedido lo preparan varias personas: asigna un porcionador distinto por producto"
                                className="w-full text-left text-[11px] font-semibold text-brand-wine underline underline-offset-2 hover:text-brand-wine/80"
                              >
                                Segmentación
                              </button>
                            )}
                            {(() => {
                              const nPorcionado = (p.carrito ?? []).filter((i) => i.porcionado).length;
                              const nAlVacio = (p.carrito ?? []).filter((i) => i.alVacio).length;
                              if (nPorcionado === 0 && nAlVacio === 0) return null;
                              return (
                                <div className="mt-1 space-y-0.5">
                                  {nPorcionado > 0 && (
                                    <p className="text-[10px] font-semibold text-brand-wine">
                                      {nPorcionado} item{nPorcionado === 1 ? "" : "s"} con Porcionado
                                    </p>
                                  )}
                                  {nAlVacio > 0 && (
                                    <p className="text-[10px] font-semibold text-brand-wine">
                                      {nAlVacio} item{nAlVacio === 1 ? "" : "s"} empacado{nAlVacio === 1 ? "" : "s"} al vacío
                                    </p>
                                  )}
                                </div>
                              );
                            })()}
                          </>
                        )}
                      </div>
                      {!m.fin && !m.segmentado && (
                        <div className="absolute inset-x-3 bottom-3">
                          <button
                            onClick={() => {
                              if (!m.inicio) {
                                actualizarMeta(p.id, {
                                  porcionador: porcSel,
                                  inicio: new Date().toISOString(),
                                });
                                cambiarEstado(p.id, "En producción");
                                setPorcBorrador((prev) => {
                                  const next = { ...prev };
                                  delete next[p.id];
                                  return next;
                                });
                              } else {
                                actualizarMeta(p.id, { fin: new Date().toISOString() });
                                cambiarEstado(p.id, "Alistado");
                              }
                            }}
                            disabled={anulado || !impreso || (!m.inicio && !porcSel.trim()) || (!puedeEstado("En producción") && !puedeEstado("Alistado"))}
                            title={
                              !impreso
                                ? "Imprime la comanda primero para habilitar el despacho"
                                : !m.inicio && !porcSel.trim()
                                  ? "Selecciona el porcionador antes de iniciar el alistamiento"
                                  : m.inicio
                                    ? "Marcar el alistamiento como preparado"
                                    : "Iniciar el alistamiento del pedido"
                            }
                            className={`w-full whitespace-nowrap rounded-lg px-3 py-1.5 text-xs font-semibold text-white transition disabled:opacity-50 ${
                              puedeEstado(m.inicio ? "Alistado" : "En producción") ? "" : "opacity-50"
                            } ${
                              m.inicio
                                ? "bg-green-600 hover:bg-green-700"
                                : "bg-brand-amber hover:bg-brand-amber/90"
                            }`}
                          >
                            {m.inicio ? "Finalizar Preparación" : "Iniciar alistamiento"}
                          </button>
                        </div>
                      )}
                    </td>

                    {/* Factura: número y valor digitados a mano (puede diferir del pedido) */}
                    <td className="relative h-full border-r border-brand-brown/10 px-3 py-3 align-top">
                      <div className="flex w-full flex-col gap-1.5 pb-12">
                        <input
                          type="text"
                          value={facturaBorrador[p.id]?.numero ?? m.facturaNumero ?? ""}
                          onChange={(ev) => {
                            const v = ev.target.value.toUpperCase();
                            setFacturaBorrador((prev) => ({ ...prev, [p.id]: { ...prev[p.id], numero: v } }));
                          }}
                          onBlur={() => confirmarFactura(p.id, "numero")}
                          onKeyDown={(ev) => { if (ev.key === "Enter") ev.currentTarget.blur(); }}
                          disabled={anulado || facturado || !alistado || !hayPorcionador || (transferencia && !pagoConfirmado) || !puedeEstado("Facturado")}
                          placeholder="N° factura"
                          title={!hayPorcionador ? "Asigna un porcionador en el alistamiento antes de facturar" : undefined}
                          className="rounded-lg border border-brand-brown/15 bg-white px-2.5 py-1.5 font-mono text-xs font-medium text-brand-black outline-none focus:ring-1 focus:ring-brand-amber disabled:opacity-50"
                        />
                        <input
                          type="text"
                          inputMode="numeric"
                          value={facturaBorrador[p.id]?.valor ?? (m.facturaValor != null ? String(m.facturaValor) : "")}
                          onChange={(ev) => {
                            const v = ev.target.value.replace(/\D/g, "");
                            setFacturaBorrador((prev) => ({ ...prev, [p.id]: { ...prev[p.id], valor: v } }));
                          }}
                          onBlur={() => confirmarFactura(p.id, "valor")}
                          onKeyDown={(ev) => { if (ev.key === "Enter") ev.currentTarget.blur(); }}
                          disabled={anulado || facturado || !alistado || !hayPorcionador || (transferencia && !pagoConfirmado) || !puedeEstado("Facturado")}
                          placeholder="Valor factura"
                          title={!hayPorcionador ? "Asigna un porcionador en el alistamiento antes de facturar" : undefined}
                          className="rounded-lg border border-brand-brown/15 bg-white px-2.5 py-1.5 text-xs font-medium text-brand-black outline-none focus:ring-1 focus:ring-brand-amber disabled:opacity-50"
                        />
                        {!facturado && !anulado && alistado && hayPorcionador && (facturaBorrador[p.id]?.numero ?? m.facturaNumero ?? "").trim() && (
                          <button
                            type="button"
                            onClick={() => {
                              const numero = (facturaBorrador[p.id]?.numero ?? m.facturaNumero ?? "").trim().toUpperCase();
                              setFacturaCompartidaDe({ id: p.id, numero, principal: "otra comanda" });
                              setCodigoCompartida("");
                              setErrorCompartida(null);
                            }}
                            title="La factura ya está registrada en otra comanda: esta queda con el mismo número y valor $0 (clave dinámica)"
                            className="text-left text-[11px] font-semibold text-brand-wine hover:underline"
                          >
                            Factura de otra comanda ($0)
                          </button>
                        )}
                        {m.facturaCompartida && m.facturaNumero && (
                          <p className="text-[11px] font-semibold text-brand-wine">
                            Factura compartida · $0
                            {m.facturaCompartida.pedidoPrincipal ? ` (pedido #${m.facturaCompartida.pedidoPrincipal})` : ""}
                          </p>
                        )}
                        {typeof m.facturaValor === "number" && m.facturaValor > 0 && (
                          <p className="text-[11px] font-semibold text-brand-wine">
                            Total Factura: {fmtMoneda(m.facturaValor)}
                          </p>
                        )}
                        {m.facturadoPor && (
                          <p className="text-[11px] font-medium text-brand-black">
                            Facturó: {m.facturadoPor}
                          </p>
                        )}
                        <div className={`grid gap-1.5 ${mostrarReenvioDrivin ? "grid-cols-2" : "grid-cols-1"}`}>
                        {m.devolucion ? (
                          <button
                            type="button"
                            onClick={() => setDetalleDevolucionDe(p)}
                            title="Ver el detalle de la devolución"
                            className="flex w-full items-center justify-between gap-1.5 rounded-lg border border-red-200 bg-red-50 px-2.5 py-1.5 text-[11px] font-semibold text-red-700 transition hover:bg-red-100"
                          >
                            <span>Devolución {m.devolucion.facturaNumero}</span>
                            <span>− {fmtMoneda(m.devolucion.valorDevuelto)}</span>
                          </button>
                        ) : (
                          facturado && !anulado && (
                            <button
                              type="button"
                              onClick={() => (permite.devolucion ? setDevolucionDe(p) : sinPermiso.mostrar())}
                              title="Registrar una devolución total o parcial de este pedido"
                              className={`flex w-full items-center justify-center gap-1.5 rounded-lg border border-red-300 bg-white px-2.5 py-1.5 text-[11px] font-semibold text-red-700 transition hover:bg-red-50 ${permite.devolucion ? "" : "opacity-50"}`}
                            >
                              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" className="h-3.5 w-3.5">
                                <path strokeLinecap="round" strokeLinejoin="round" d="M9 15 3 9m0 0 6-6M3 9h12a6 6 0 0 1 0 12h-3" />
                              </svg>
                              Devolución
                            </button>
                          )
                        )}
                        {/* Reenvío a Drivin: solo Facturado (aún sin despachar), punto Drivin y
                            la comanda NO aparece en Drivin (se borró o nunca subió). */}
                        {mostrarReenvioDrivin && (
                          <button
                            type="button"
                            onClick={() => reenviarADrivin(p)}
                            disabled={drivinModal?.estado === "enviando"}
                            title="La comanda no está en Drivin. Volver a subir el pedido a Drivin"
                            className="flex w-full items-center justify-center gap-1.5 whitespace-nowrap rounded-lg border border-sky-300 bg-sky-50 px-2.5 py-1.5 text-[11px] font-semibold text-sky-700 transition hover:bg-sky-100 disabled:opacity-50"
                          >
                            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" className="h-3.5 w-3.5">
                              <path strokeLinecap="round" strokeLinejoin="round" d="M16.023 9.348h4.992v-.001M2.985 19.644v-4.992m0 0h4.992m-4.993 0 3.181 3.183a8.25 8.25 0 0 0 13.803-3.7M4.031 9.865a8.25 8.25 0 0 1 13.803-3.7l3.181 3.182m0-4.991v4.99" />
                            </svg>
                            Reenviar a Drivin
                          </button>
                        )}
                        </div>
                        {requiereComprobante && (
                          <div className="mt-1 border-t border-brand-brown/10 pt-1.5">
                            {!comp?.tiene ? (
                              <button
                                type="button"
                                onClick={() => abrirSelectorComprobante(p.id)}
                                disabled={anulado || compSubiendo[p.id]}
                                title="Adjuntar la imagen del comprobante de pago"
                                className="flex w-full items-center justify-center gap-1.5 rounded-lg border border-dashed border-blue-400 bg-blue-50 px-2.5 py-1.5 text-[11px] font-semibold text-blue-700 transition hover:bg-blue-100 disabled:opacity-50"
                              >
                                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" className="h-3.5 w-3.5">
                                  <path strokeLinecap="round" strokeLinejoin="round" d="M3 16.5v2.25A2.25 2.25 0 0 0 5.25 21h13.5A2.25 2.25 0 0 0 21 18.75V16.5m-13.5-9L12 3m0 0 4.5 4.5M12 3v13.5" />
                                </svg>
                                {compSubiendo[p.id] ? "Subiendo…" : "Adjuntar comprobante obligatorio"}
                              </button>
                            ) : (
                              <button
                                type="button"
                                onClick={() => verComprobante(p.id)}
                                title="Ver y gestionar el comprobante de pago"
                                className={`flex w-full items-center justify-between gap-1.5 rounded-lg border px-2.5 py-1.5 text-[11px] font-semibold transition ${
                                  compConfirmado
                                    ? "border-emerald-200 bg-emerald-50 text-emerald-700 hover:bg-emerald-100"
                                    : "border-amber-200 bg-amber-50 text-amber-700 hover:bg-amber-100"
                                }`}
                              >
                                <span className="flex items-center gap-1.5">
                                  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" className="h-3.5 w-3.5">
                                    <path strokeLinecap="round" strokeLinejoin="round" d="M2.036 12.322a1.012 1.012 0 0 1 0-.639C3.423 7.51 7.36 4.5 12 4.5c4.638 0 8.573 3.007 9.963 7.178.07.207.07.431 0 .639C20.577 16.49 16.64 19.5 12 19.5c-4.638 0-8.573-3.007-9.963-7.178Z" />
                                    <path strokeLinecap="round" strokeLinejoin="round" d="M15 12a3 3 0 1 1-6 0 3 3 0 0 1 6 0Z" />
                                  </svg>
                                  Comprobante
                                </span>
                                <span className="rounded-full bg-white/70 px-1.5 py-0.5 text-[9px] font-bold">
                                  {compConfirmado && comp?.referencia ? "Confirmado" : "Completar"}
                                </span>
                              </button>
                            )}
                          </div>
                        )}
                        {esClub && (
                          <div className="mt-1 border-t border-brand-brown/10 pt-1.5">
                            <p className="mb-1 text-center text-[10px] font-bold uppercase tracking-wide text-brand-wine">Factura + cédula</p>
                            {!evidenciaEntregaClub ? (
                              <button type="button" onClick={() => abrirEvidenciaEntregaClub(p.id)} disabled={anulado || evidenciaClubSubiendo[p.id]} className="flex w-full items-center justify-center gap-1.5 rounded-lg border border-dashed border-brand-wine/40 bg-brand-wine/5 px-2.5 py-1.5 text-[11px] font-semibold text-brand-wine hover:bg-brand-wine/10 disabled:opacity-50">
                                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" className="h-3.5 w-3.5"><path strokeLinecap="round" strokeLinejoin="round" d="M3 16.5v2.25A2.25 2.25 0 0 0 5.25 21h13.5A2.25 2.25 0 0 0 21 18.75V16.5m-13.5-9L12 3m0 0 4.5 4.5M12 3v13.5" /></svg>
                                {evidenciaClubSubiendo[p.id] ? "Subiendo…" : "Subir foto de factura + cédula"}
                              </button>
                            ) : (
                              <button type="button" onClick={() => void verEvidenciaEntregaClub(p.id)} className="flex w-full items-center justify-center gap-1.5 rounded-lg border border-emerald-200 bg-emerald-50 px-2.5 py-1.5 text-[11px] font-semibold text-emerald-700 hover:bg-emerald-100">Ver foto de factura + cédula · Adjunta</button>
                            )}
                          </div>
                        )}
                      </div>
                      <div className="absolute inset-x-3 bottom-3">
                        {transferencia && !pagoConfirmado && !facturado && !despachado ? (
                          <button
                            onClick={() =>
                              actualizarMeta(p.id, { pagoConfirmado: new Date().toISOString() })
                            }
                            disabled={anulado || !impreso || !puedeEstado("Facturado")}
                            title={!impreso ? "Imprime la comanda primero" : "Confirma la transferencia e inicia el cronómetro de 1 hora para despachar"}
                            className={`w-full whitespace-nowrap rounded-lg bg-blue-600 px-3 py-1.5 text-xs font-semibold text-white transition hover:bg-blue-700 disabled:opacity-40 ${puedeEstado("Facturado") ? "" : "opacity-50"}`}
                          >
                            Confirmar transferencia
                          </button>
                        ) : (
                          <button
                            onClick={() => cambiarEstado(p.id, "Facturado")}
                            disabled={anulado || facturado || !alistado || !hayPorcionador || !puedeEstado("Facturado")}
                            title={
                              !hayPorcionador
                                ? "Asigna un porcionador en el alistamiento antes de facturar"
                                : !alistado && !facturado
                                  ? "Debes terminar el alistamiento antes de facturar"
                                  : !m.facturaNumero?.trim() || !(typeof m.facturaValor === "number" && m.facturaValor > 0)
                                      ? "Ingresa el número y el valor de la factura para facturar"
                                      : "Marcar el pedido como facturado"
                            }
                            className={`w-full whitespace-nowrap rounded-lg bg-brand-amber px-3 py-1.5 text-xs font-semibold text-white transition hover:bg-brand-amber/90 disabled:opacity-40 ${puedeEstado("Facturado") ? "" : "opacity-50"}`}
                          >
                            Facturado
                          </button>
                        )}
                      </div>
                    </td>

                    {/* Domiciliario: al asignar pasa a Despachado */}
                    <td className="relative h-full border-r border-brand-brown/10 px-3 py-3 align-top">
                      <div className="flex w-full flex-col gap-1.5 pb-12">
                        {/* Indicador (solo visual) de que el cliente RECOGE en el
                            punto de venta. */}
                        {esRecoge && (
                          <span className="inline-flex w-fit items-center gap-1 rounded-full border border-brand-wine/25 bg-brand-wine/5 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide text-brand-wine">
                            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" className="h-3 w-3">
                              <path strokeLinecap="round" strokeLinejoin="round" d="M3 3h2l.4 2M7 13h10l4-8H5.4M7 13 5.4 5M7 13l-2.293 2.293c-.63.63-.184 1.707.707 1.707H17m0 0a2 2 0 1 0 0 4 2 2 0 0 0 0-4Zm-8 2a2 2 0 1 1-4 0 2 2 0 0 1 4 0Z" />
                            </svg>
                            Recoge en PDV
                          </span>
                        )}
                        {/* Domiciliario: lo ASIGNA Drivin. SIGCOMPRO solo lo
                            muestra (y despacha automáticamente al bajarlo). Los
                            "recoge en PDV" llevan el domiciliario simulado que
                            Drivin asigna para tener trazabilidad. */}
                        {m.domiciliario ? (
                          <div className="rounded-lg border border-green-200 bg-green-50 px-2.5 py-1.5">
                            <p className="text-[9px] font-bold uppercase tracking-wide text-green-700/70">
                              {pedidoEsDrivin ? "Domiciliario (Drivin)" : "Domiciliario"}
                            </p>
                            <p className="text-xs font-semibold text-green-800">{m.domiciliario}</p>
                            {m.entregado && (
                              <p className="mt-1 flex items-center gap-1 text-[11px] font-bold text-green-700">
                                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" className="h-3 w-3">
                                  <path strokeLinecap="round" strokeLinejoin="round" d="m4.5 12.75 6 6 9-13.5" />
                                </svg>
                                Entregado{m.entregadoEn ? ` · ${fmtHora(m.entregadoEn)}` : ""}
                              </p>
                            )}
                            {!esClub && !pedidoEsDrivin && !despachado && (
                              <button
                                onClick={() => actualizarMeta(p.id, { domiciliario: "", domiciliarioCodigo: "" })}
                                className="mt-1 text-[10px] font-semibold text-brand-black underline hover:text-brand-brown"
                              >
                                Cambiar
                              </button>
                            )}
                          </div>
                        ) : !pedidoEsDrivin ? (
                          // Punto MANUAL (sin Drivin): el domiciliario se asigna a mano.
                          <div className="rounded-lg border border-brand-brown/15 bg-white px-2.5 py-1.5">
                            <p className="text-[9px] font-bold uppercase tracking-wide text-brand-black">
                              Domiciliario (manual)
                            </p>
                            <select
                              value=""
                              onChange={(e) => {
                                if (e.target.value)
                                  actualizarMeta(p.id, { domiciliario: e.target.value, domiciliarioCodigo: "" });
                              }}
                              className="mt-1 w-full rounded-md border border-brand-brown/20 bg-white px-2 py-1 text-[11px] font-semibold text-brand-brown outline-none transition focus:border-brand-wine"
                            >
                              <option value="">Seleccionar domiciliario…</option>
                              {domiciliarios.map((d) => (
                                <option key={d} value={d}>{d}</option>
                              ))}
                            </select>
                            {domiciliarios.length === 0 && (
                              <p className="mt-1 text-[10px] text-brand-black">
                                Sin domiciliarios en Gestión de recursos.
                              </p>
                            )}
                          </div>
                        ) : facturado ? (
                          <div className="flex items-center gap-2 rounded-lg border border-amber-200 bg-amber-50 px-2.5 py-1.5 text-xs font-medium text-amber-700">
                            <span className="h-3.5 w-3.5 shrink-0 animate-spin rounded-full border-2 border-amber-500 border-t-transparent" />
                            {esRecoge
                              ? "Esperando que asignes como recoge en punto de venta"
                              : "En espera de domiciliario…"}
                          </div>
                        ) : (
                          <div className="rounded-lg border border-brand-brown/15 bg-brand-cream-soft/40 px-2.5 py-1.5 text-xs text-brand-black">
                            {esRecoge
                              ? "Factura el pedido y asígnalo en Drivin como recoge en punto de venta."
                              : "Factura el pedido y asigna en Drivin el domiciliario."}
                          </div>
                        )}

                        {/* Réplicas del pedido: el mismo pedido enviado por partes */}
                        {!esClub && <div className="mt-1 border-t border-brand-brown/10 pt-1.5">
                          <p className="mb-1 text-[9px] font-bold uppercase tracking-wide text-brand-black">
                            Réplicas (mismo pedido por partes)
                          </p>
                          <div className="flex items-center gap-1">
                            {[1, 2, 3, 4, 5].map((n) => {
                              const reps = m.replicas ?? [];
                              const activa = reps.some((r) => r.numero === n);
                              const maxN = reps.reduce((mx, r) => Math.max(mx, r.numero), 0);
                              const ultima = reps.find((r) => r.numero === maxN);
                              // La siguiente solo se libera cuando la última ya tiene
                              // domiciliario asignado en Drivin (no "En espera").
                              const ultimaEnEspera = !!ultima && !replicaAsignada(ultima);
                              const esSiguiente = n === maxN + 1 && !ultimaEnEspera;
                              const bloqueadaPorEspera = n === maxN + 1 && ultimaEnEspera;
                              // Secuencial: solo el siguiente número (crear) o los ya
                              // generados (ver detalle) son clickeables.
                              const deshabilitado = anulado || (!activa && !esSiguiente);
                              return (
                                <button
                                  key={n}
                                  disabled={deshabilitado}
                                  onClick={() => {
                                    if (activa)
                                      setModalReplica({ pedido: p, numero: n, modo: "ver" });
                                    else if (esSiguiente)
                                      setModalReplica({ pedido: p, numero: n, modo: "crear" });
                                  }}
                                  title={
                                    activa
                                      ? "Ver detalle de la réplica"
                                      : esSiguiente
                                        ? "Crear réplica"
                                        : bloqueadaPorEspera
                                          ? `Asigna primero el domiciliario de la réplica -${maxN} en Drivin`
                                          : "Marca las réplicas en orden"
                                  }
                                  className={`flex h-6 w-6 items-center justify-center rounded-md border text-[11px] font-bold transition disabled:cursor-not-allowed ${
                                    activa
                                      ? "border-brand-wine bg-brand-wine text-white hover:bg-brand-wine/90"
                                      : esSiguiente
                                        ? "border-brand-wine/40 bg-white text-brand-wine hover:bg-brand-wine/10"
                                        : "border-brand-brown/15 bg-white text-brand-black"
                                  }`}
                                >
                                  {n}
                                </button>
                              );
                            })}
                          </div>
                          {/* Estado (Drivin) de cada réplica creada. */}
                          {(m.replicas ?? []).length > 0 && (
                            <div className="mt-1 space-y-0.5">
                              {(m.replicas ?? [])
                                .slice()
                                .sort((a, b) => a.numero - b.numero)
                                .map((r) => {
                                  const ev = estadoReplicaVista(r);
                                  return (
                                    <div key={r.numero} className="flex items-center gap-1.5 text-[10px]">
                                      <span className="font-bold text-brand-black">{r.numero} -</span>
                                      <span className={`rounded px-1.5 py-0.5 font-semibold ${ev.chip}`}>
                                        {ev.label}
                                      </span>
                                      {ev.domiciliario && (
                                        <span className="truncate text-brand-black">{ev.domiciliario}</span>
                                      )}
                                    </div>
                                  );
                                })}
                            </div>
                          )}
                          {/* Puntos de envío: solo si el cliente tiene direcciones alternas (fundaciones). */}
                          {(nitsConAlternos.has(String(p.cliente?.nit_cedula ?? "").trim()) ||
                            (m.enviosFundacion?.length ?? 0) > 0) && (
                          <button
                            type="button"
                            disabled={anulado}
                            onClick={() => setModalPuntosEnvio(p)}
                            title="Enviar este pedido a las direcciones alternas del cliente (órdenes comanda-NF en Drivin)"
                            className="mt-1.5 flex w-full items-center justify-center gap-1.5 rounded-lg border border-sky-200 bg-sky-50 px-2.5 py-1.5 text-[11px] font-semibold text-sky-700 transition hover:bg-sky-100 disabled:opacity-40"
                          >
                            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" className="h-3.5 w-3.5">
                              <path strokeLinecap="round" strokeLinejoin="round" d="M15 10.5a3 3 0 1 1-6 0 3 3 0 0 1 6 0Z" />
                              <path strokeLinecap="round" strokeLinejoin="round" d="M19.5 10.5c0 7.142-7.5 11.25-7.5 11.25S4.5 17.642 4.5 10.5a7.5 7.5 0 1 1 15 0Z" />
                            </svg>
                            Puntos de envío
                            {(m.enviosFundacion?.length ?? 0) > 0 && (
                              <span className="rounded-full bg-sky-600 px-1.5 text-[10px] font-bold text-white">
                                {m.enviosFundacion!.length}
                              </span>
                            )}
                          </button>
                          )}
                        </div>}
                      </div>
                      <div className="absolute inset-x-3 bottom-3">
                        {esClub && !despachado ? (
                          <button type="button" onClick={() => cambiarEstado(p.id, "Entregado")} disabled={anulado || !facturado || !evidenciaEntregaClub || !puedeEstado("Entregado")} title={!evidenciaEntregaClub ? "Adjunta primero la foto de la factura junto a la cédula" : "Confirmar entrega en el punto de venta"} className="w-full rounded-lg bg-green-700 px-3 py-1.5 text-xs font-semibold text-white disabled:opacity-40">Entregado en PDV</button>
                        ) : !pedidoEsDrivin && norm(estado) === "entregado" ? (
                          <div className="flex w-full items-center justify-center gap-1 rounded-lg bg-green-600 px-3 py-1.5 text-xs font-bold text-white">
                            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" className="h-3.5 w-3.5">
                              <path strokeLinecap="round" strokeLinejoin="round" d="m4.5 12.75 6 6 9-13.5" />
                            </svg>
                            Entregado
                          </div>
                        ) : !pedidoEsDrivin && norm(estado) === "en tránsito" ? (
                          <button
                            onClick={() => cambiarEstado(p.id, "Entregado")}
                            disabled={anulado || !puedeEstado("Entregado")}
                            title="Marcar el pedido como entregado"
                            className={`w-full whitespace-nowrap rounded-lg bg-green-600 px-3 py-1.5 text-xs font-semibold text-white transition hover:bg-green-700 disabled:opacity-40 ${puedeEstado("Entregado") ? "" : "opacity-50"}`}
                          >
                            Marcar entregado
                          </button>
                        ) : !pedidoEsDrivin && norm(estado) === "despachado" ? (
                          <button
                            onClick={() => cambiarEstado(p.id, "En tránsito")}
                            disabled={anulado || !puedeEstado("En tránsito")}
                            title="Marcar el pedido en tránsito (va en camino)"
                            className={`w-full whitespace-nowrap rounded-lg bg-sky-600 px-3 py-1.5 text-xs font-semibold text-white transition hover:bg-sky-700 disabled:opacity-40 ${puedeEstado("En tránsito") ? "" : "opacity-50"}`}
                          >
                            En tránsito
                          </button>
                        ) : (
                          <button
                            onClick={() => cambiarEstado(p.id, "Despachado")}
                            disabled={
                              anulado ||
                              despachado ||
                              !facturado ||
                              (!pedidoEsDrivin && !m.domiciliario?.trim()) ||
                              !puedeEstado("Despachado")
                            }
                            title={
                              !facturado && !despachado
                                ? "Debes facturar el pedido antes de despachar"
                                : !m.domiciliario?.trim()
                                  ? "Asigna un domiciliario para despachar"
                                  : "Marcar el pedido como despachado"
                            }
                            className={`w-full whitespace-nowrap rounded-lg bg-brand-wine px-3 py-1.5 text-xs font-semibold text-white transition hover:bg-brand-wine/90 disabled:opacity-40 ${puedeEstado("Despachado") ? "" : "opacity-50"}`}
                          >
                            Despachado
                          </button>
                        )}
                      </div>
                    </td>

                    {/* Temporizador: preparación (1h) y entrega (2h) */}
                    <td className="relative px-3 pb-9 pt-3 align-top">
                      {/* Número del día (orden de llegada) para marcar las bolsas */}
                      <span
                        title="Número del día (orden de llegada)"
                        className="absolute bottom-2 right-2 z-10 flex h-7 min-w-[1.75rem] items-center justify-center rounded-full bg-brand-wine px-1.5 text-xs font-extrabold text-white shadow-sm"
                      >
                        {numeroDelDiaPorId.get(p.id) ?? "—"}
                      </span>
                      {puedeMarcarNG && marcadosNG.has(p.id) ? (
                        <span
                          data-no-captura
                          title="No gestionado: registrado hoy como incumplimiento"
                          aria-label="No gestionado"
                          className="absolute bottom-2 right-11 z-10 flex h-7 w-7 items-center justify-center rounded-full bg-red-600 text-white shadow-sm"
                        >
                          <svg viewBox="0 0 24 24" fill="currentColor" className="h-3.5 w-3.5">
                            <path d="M4 3a1 1 0 0 1 1 1v.3l1.6-.4a8 8 0 0 1 5.3.6 6 6 0 0 0 4 .4l2.9-.7A1 1 0 0 1 20 5v9a1 1 0 0 1-.8 1l-3.1.8a8 8 0 0 1-5.3-.6 6 6 0 0 0-4-.4L5 15.3V21a1 1 0 1 1-2 0V4a1 1 0 0 1 1-1Z" />
                          </svg>
                        </span>
                      ) : (
                        noGestionable && (
                          <button
                            type="button"
                            data-no-captura
                            disabled={horaBogota(ahora) < HORA_HABILITA_INCUMPLIMIENTO}
                            onClick={() =>
                              setMarcarNG({
                                id: p.id,
                                comanda: p.comanda,
                                cliente: p.cliente.nombre || p.cliente.nit_cedula,
                                estado,
                                puntoId: String(p.punto?.id ?? ""),
                                puntoNombre: p.punto?.nombre ?? "",
                                numeroDia: numeroDelDiaPorId.get(p.id) ?? null,
                              })
                            }
                            title={
                              horaBogota(ahora) < HORA_HABILITA_INCUMPLIMIENTO
                                ? "Marcar no gestionado: disponible desde las 8:00 p. m."
                                : "Marcar no gestionado (registrar incumplimiento del responsable)"
                            }
                            aria-label="Marcar no gestionado"
                            className="absolute bottom-2 right-11 z-10 flex h-7 w-7 items-center justify-center rounded-full border border-red-200 bg-white text-red-600 shadow-sm transition hover:bg-red-600 hover:text-white disabled:cursor-not-allowed disabled:opacity-35 disabled:hover:bg-white disabled:hover:text-red-600"
                          >
                            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" className="h-3.5 w-3.5">
                              <path strokeLinecap="round" strokeLinejoin="round" d="M4 21V4m0 0 2-.5a8 8 0 0 1 5.5.6 6 6 0 0 0 4.2.4L19 4v10l-3.3.8a6 6 0 0 1-4.2-.4 8 8 0 0 0-5.5-.6L4 14.3" />
                            </svg>
                          </button>
                        )
                      )}
                      {!anulado &&
                        (() => {
                          // Posterior (programado para otro día): no corre el
                          // cronómetro, solo se muestra el día programado.
                          if (esPosteriorFuturo(p)) {
                            return (
                              <div className="flex items-center justify-center gap-1 rounded-lg border border-indigo-200 bg-indigo-50 px-2 py-1 text-[11px] font-bold text-indigo-600">
                                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" className="h-3 w-3">
                                  <path strokeLinecap="round" strokeLinejoin="round" d="M6.75 3v2.25M17.25 3v2.25M3 18.75V7.5a2.25 2.25 0 0 1 2.25-2.25h13.5A2.25 2.25 0 0 1 21 7.5v11.25m-18 0A2.25 2.25 0 0 0 5.25 21h13.5A2.25 2.25 0 0 0 21 18.75m-18 0v-7.5A2.25 2.25 0 0 1 5.25 9h13.5A2.25 2.25 0 0 1 21 11.25v7.5" />
                                </svg>
                                Programado {p.fechaProgramada}
                              </div>
                            );
                          }
                          const box =
                            "flex items-center justify-center gap-1 rounded-lg border px-2 py-1 text-[11px] font-bold tabular-nums";
                          const iconoReloj = (
                            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" className="h-3 w-3">
                              <path strokeLinecap="round" strokeLinejoin="round" d="M12 6v6h4.5m4.5 0a9 9 0 1 1-18 0 9 9 0 0 1 18 0Z" />
                            </svg>
                          );
                          const iconoOk = (
                            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" className="h-3 w-3">
                              <path strokeLinecap="round" strokeLinejoin="round" d="m4.5 12.75 6 6 9-13.5" />
                            </svg>
                          );

                          // Transferencia: el cronómetro (1 hora) corre desde que
                          // se confirma el pago. Solo se muestra "Esperando
                          // transferencia" si el pedido AÚN no ha empezado; si ya se
                          // alistó/facturó/despachó (p. ej. se corrigió el método de
                          // pago), se conserva su cronómetro/estado usando la creación
                          // como base. Los "recoge" NO usan esta rama (objetivo 6 PM).
                          if (esTransferencia(p) && !esRecoge) {
                            const yaEmpezo =
                              Boolean(m.inicio) || Boolean(m.fin) || facturado || despachado;
                            if (!m.pagoConfirmado && !yaEmpezo) {
                              return (
                                <div className={`${box} border-blue-200 bg-blue-50 text-blue-600`}>
                                  Esperando transferencia
                                </div>
                              );
                            }
                            const baseMs = m.pagoConfirmado
                              ? new Date(m.pagoConfirmado).getTime()
                              : new Date(p.fecha).getTime();
                            const deadline = baseMs + LIMITE_TRANSFERENCIA_MS;
                            const rest = deadline - ahora;
                            const claseTransfer =
                              rest <= 30 * 60 * 1000
                                ? "border-red-300 bg-red-50 text-red-600"
                                : "border-green-200 bg-green-50 text-green-700";
                            // Preparación: meta = alistado (m.fin).
                            let prepT;
                            if (m.fin) {
                              const aTiempo = m.inicio
                                ? new Date(m.fin).getTime() - new Date(m.inicio).getTime() <= limitePrepMs
                                : new Date(m.fin).getTime() <= deadline;
                              prepT = (
                                <div className={`${box} ${aTiempo ? "border-green-200 bg-green-50 text-green-700" : "border-red-300 bg-red-50 text-red-600"}`}>
                                  {aTiempo ? iconoOk : null}
                                  {aTiempo ? "Cumplido" : "Fuera de tiempo"}
                                </div>
                              );
                            } else {
                              prepT = (
                                <div className={`${box} ${claseTransfer}`}>
                                  {iconoReloj}
                                  {rest <= 0 ? "-" : ""}
                                  {fmtCronometro(rest)}
                                </div>
                              );
                            }
                            // Entrega: meta = despachado (m.despachoFin).
                            let entregaT;
                            if (m.despachoFin) {
                              const aTiempo = new Date(m.despachoFin).getTime() <= deadline;
                              entregaT = (
                                <div className={`${box} ${aTiempo ? "border-green-200 bg-green-50 text-green-700" : "border-red-300 bg-red-50 text-red-600"}`}>
                                  {aTiempo ? iconoOk : null}
                                  {aTiempo ? "Cumplido" : "Fuera de tiempo"}
                                </div>
                              );
                            } else {
                              entregaT = (
                                <div className={`${box} ${claseTransfer}`}>
                                  {iconoReloj}
                                  {rest <= 0 ? "-" : ""}
                                  {fmtCronometro(rest)}
                                </div>
                              );
                            }
                            return (
                              <div className="space-y-2">
                                <div>
                                  <p className="mb-0.5 text-center text-[9px] font-bold uppercase tracking-wide text-brand-black">
                                    Producción (1h)
                                  </p>
                                  {prepT}
                                </div>
                                <div>
                                  <p className="mb-0.5 text-center text-[9px] font-bold uppercase tracking-wide text-brand-black">
                                    Entrega
                                  </p>
                                  {entregaT}
                                </div>
                              </div>
                            );
                          }

                          // Resto de pagos: preparación + entrega.
                          // - Normal: preparación (1h) y entrega (2h) desde que entra.
                          // - RECOGE en el punto: 2h para alistar y entrega HASTA las
                          //   6:00 PM (la cuenta regresiva corre hacia esa hora).
                          const deadlineEntrega = objetivoDespacho(p);
                          // deadlinePreparacion contempla pequeños (40 min), recoge (2h)
                          // y el resto (1h antes de la entrega).
                          const deadlinePrep = deadlinePreparacion(p, m.pagoConfirmado);
                          const restEntrega = deadlineEntrega - ahora;
                          const restPrep = deadlinePrep - ahora;
                          const horaObj = (p.horaDespacho ?? "").trim();
                          // Antes de activar: hay hora pedida y faltan más de 2h.
                          // (No aplica a recoge, cuyo objetivo fijo son las 6:00 PM.)
                          const antesDeActivar =
                            !esRecoge && horaObj !== "" && restEntrega > LIMITE_DESPACHO_MS;

                          // Rojo al llegar a la mitad del tiempo (o menos); verde antes.
                          const claseTiempo = (rest: number, mitadMs: number) =>
                            rest <= mitadMs
                              ? "border-red-300 bg-red-50 text-red-600"
                              : "border-green-200 bg-green-50 text-green-700";

                          // Preparación (1h): meta = marcar "Alistado" (m.fin).
                          let prep;
                          if (m.fin) {
                            const aTiempo = m.inicio
                              ? new Date(m.fin).getTime() - new Date(m.inicio).getTime() <= limitePrepMs
                              : new Date(m.fin).getTime() <= deadlinePrep;
                            prep = (
                              <div className={`${box} ${aTiempo ? "border-green-200 bg-green-50 text-green-700" : "border-red-300 bg-red-50 text-red-600"}`}>
                                {aTiempo ? iconoOk : null}
                                {aTiempo ? "Cumplido" : "Fuera de tiempo"}
                              </div>
                            );
                          } else if (antesDeActivar) {
                            prep = <div className={`${box} border-indigo-200 bg-indigo-50 text-indigo-600`}>Programado</div>;
                          } else {
                            prep = (
                              <div className={`${box} ${claseTiempo(restPrep, esPequeno ? ALERTA_ALISTADO_PEQUENO_MS : 30 * 60 * 1000)}`}>
                                {iconoReloj}
                                {restPrep <= 0 ? "-" : ""}{fmtCronometro(restPrep)}
                              </div>
                            );
                          }

                          // Entrega (2h): meta = marcar "Despachado" (m.despachoFin).
                          let entrega;
                          if (m.despachoFin) {
                            const aTiempo = new Date(m.despachoFin).getTime() <= deadlineEntrega;
                            entrega = (
                              <div className={`${box} ${aTiempo ? "border-green-200 bg-green-50 text-green-700" : "border-red-300 bg-red-50 text-red-600"}`}>
                                {aTiempo ? iconoOk : null}
                                {aTiempo ? "Cumplido" : "Fuera de tiempo"}
                              </div>
                            );
                          } else if (antesDeActivar) {
                            entrega = <div className={`${box} border-indigo-200 bg-indigo-50 text-indigo-600`}>Programado</div>;
                          } else {
                            entrega = (
                              <div className={`${box} ${claseTiempo(restEntrega, ALERTA_DESPACHO_MS)}`}>
                                {iconoReloj}
                                {restEntrega <= 0 ? "-" : ""}{fmtCronometro(restEntrega)}
                              </div>
                            );
                          }

                          return (
                            <div className="space-y-2">
                              <div>
                                <p className="mb-0.5 text-center text-[9px] font-bold uppercase tracking-wide text-brand-black">
                                  {esPequeno ? "Alistar (40 min)" : esRecoge ? "Alistar (2h)" : "Preparación (1h)"}
                                </p>
                                {prep}
                              </div>
                              <div>
                                <p className="mb-0.5 text-center text-[9px] font-bold uppercase tracking-wide text-brand-black">
                                  {esRecoge ? "Entrega (hasta 6:00 pm)" : "Entrega (2h)"}
                                </p>
                                {entrega}
                              </div>
                            </div>
                          );
                        })()}
                      {!anulado && (
                        <TiempoRutaDrivin
                          m={m}
                          ahora={ahora}
                          esDrivin={pedidoEsDrivin}
                          cerrado={["entregado", "rechazado", "devolución", "devolucion", "cancelado"].includes(norm(p.estado))}
                        />
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          </div>
        )}
      </div>

      {/* Aviso flotante para reabrir la alerta si fue cerrada (la X lo oculta hasta que entren nuevos pedidos en riesgo) */}
      {alertaCerrada && !avisoRiesgoOculto && totalAlertas > 0 && (
        <div className="fixed right-6 top-6 z-40 flex items-center overflow-hidden rounded-full bg-red-600 text-white shadow-lg shadow-red-900/25 ring-2 ring-white/70">
          <button
            type="button"
            onClick={() => setAlertaCerrada(false)}
            title="Ver los pedidos en riesgo de vencerse"
            className="flex items-center gap-2 py-2 pl-2 pr-3 text-sm font-bold transition hover:bg-red-700"
          >
            <span className="relative flex h-7 w-7 items-center justify-center rounded-full bg-white/20">
              <span className="absolute inset-0 animate-ping rounded-full bg-white/25" />
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" className="relative h-4 w-4">
                <path strokeLinecap="round" strokeLinejoin="round" d="M12 9v3.75m-9.303 3.376c-.866 1.5.217 3.374 1.948 3.374h14.71c1.73 0 2.813-1.874 1.948-3.374L13.949 3.378c-.866-1.5-3.032-1.5-3.898 0L2.697 16.126ZM12 15.75h.007v.008H12v-.008Z" />
              </svg>
            </span>
            <span className="leading-tight">
              <span className="block text-base">{totalAlertas}</span>
              <span className="block text-[10px] font-semibold uppercase tracking-wide text-white/85">
                {totalAlertas === 1 ? "pedido en riesgo" : "pedidos en riesgo"}
              </span>
            </span>
          </button>
          <button
            type="button"
            onClick={() => setAvisoRiesgoOculto(true)}
            title="Ocultar aviso (vuelve si entran nuevos pedidos en riesgo)"
            aria-label="Ocultar aviso de pedidos en riesgo"
            className="flex h-full items-center self-stretch border-l border-white/25 px-2.5 text-white/85 transition hover:bg-red-700 hover:text-white"
          >
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" className="h-4 w-4">
              <path strokeLinecap="round" strokeLinejoin="round" d="M6 6l12 12M18 6 6 18" />
            </svg>
          </button>
        </div>
      )}

      {/* Alerta modal de pedidos por vencer / vencidos */}
      {mostrarAlerta && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-brand-black/50 p-4">
          <div className="flex max-h-[85vh] w-full max-w-2xl flex-col overflow-hidden rounded-2xl bg-white shadow-2xl">
            <div className="flex items-start gap-3 border-b border-brand-brown/10 bg-red-50 px-5 py-4">
              <span className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-red-100 text-red-600">
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" className="h-5 w-5">
                  <path strokeLinecap="round" strokeLinejoin="round" d="M12 9v3.75m-9.303 3.376c-.866 1.5.217 3.374 1.948 3.374h14.71c1.73 0 2.813-1.874 1.948-3.374L13.949 3.378c-.866-1.5-3.032-1.5-3.898 0L2.697 16.126ZM12 15.75h.007v.008H12v-.008Z" />
                </svg>
              </span>
              <div className="min-w-0 flex-1">
                <h3 className="font-serif text-lg font-bold text-red-700">Alerta de despacho</h3>
                <p className="text-xs text-red-600/80">
                  Tienes 2 horas para despachar cada pedido desde que ingresa.
                </p>
              </div>
              <button
                onClick={() => setAlertaCerrada(true)}
                className="rounded-lg p-1.5 text-brand-black transition hover:bg-white hover:text-brand-brown"
                aria-label="Cerrar"
                title="Cerrar alerta"
              >
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" className="h-5 w-5">
                  <path strokeLinecap="round" strokeLinejoin="round" d="M6 18 18 6M6 6l12 12" />
                </svg>
              </button>
            </div>

            <div className="flex-1 space-y-4 overflow-y-auto px-5 py-4">
              {porVencer.length > 0 && (
                <div>
                  <p className="mb-2 text-xs font-bold uppercase tracking-wide text-brand-amber">
                    Por vencer · queda 1 hora o menos
                  </p>
                  <ul className="space-y-1.5">
                    {porVencer.map((p) => (
                      <li
                        key={p.id}
                        className="flex items-center justify-between gap-2 rounded-lg border border-brand-amber/30 bg-brand-amber/5 px-3 py-2 text-sm"
                      >
                        <span className="min-w-0 truncate font-semibold text-brand-black">
                          {p.comanda}
                          <span className="ml-1 font-normal text-brand-black">
                            · {p.cliente?.nombre || p.cliente?.nit_cedula}
                          </span>
                        </span>
                        <EstadoAlerta estado={p.estado} />
                        <span className="min-w-[4.5rem] shrink-0 text-right font-bold tabular-nums text-brand-amber">
                          {fmtCronometro(msRestantesDespacho(p, ahora, meta[p.id]?.pagoConfirmado))}
                        </span>
                      </li>
                    ))}
                  </ul>
                </div>
              )}

              {vencidos.length > 0 && (
                <div>
                  <p className="mb-2 text-xs font-bold uppercase tracking-wide text-red-600">
                    Vencidos · superaron las 2 horas
                  </p>
                  <ul className="space-y-1.5">
                    {vencidos.map((p) => (
                      <li
                        key={p.id}
                        className="flex items-center justify-between gap-2 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm"
                      >
                        <span className="min-w-0 truncate font-semibold text-brand-black">
                          {p.comanda}
                          <span className="ml-1 font-normal text-brand-black">
                            · {p.cliente?.nombre || p.cliente?.nit_cedula}
                          </span>
                        </span>
                        <EstadoAlerta estado={p.estado} />
                        <span className="min-w-[4.5rem] shrink-0 text-right font-bold tabular-nums text-red-600">
                          -{fmtCronometro(msRestantesDespacho(p, ahora, meta[p.id]?.pagoConfirmado))}
                        </span>
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </div>

            <div className="flex items-center justify-between border-t border-brand-brown/10 px-5 py-3">
              <span className="text-xs font-semibold text-brand-black">
                {vencidos.length} vencido{vencidos.length === 1 ? "" : "s"} ·{" "}
                {porVencer.length} por vencer
              </span>
              <button
                onClick={() => setAlertaCerrada(true)}
                title="Cerrar la alerta de despacho"
                className="rounded-xl bg-brand-wine px-4 py-2 text-sm font-semibold text-white transition hover:bg-brand-wine/90"
              >
                Entendido
              </button>
            </div>
          </div>
        </div>
      )}
      {marcarNG && (
        <MarcarNoGestionadoModal
          pedido={marcarNG}
          fila={document.querySelector<HTMLElement>(`tr[data-fila-pedido="${CSS.escape(marcarNG.id)}"]`)}
          onCerrar={() => setMarcarNG(null)}
          puedeAnular
          onGuardado={(id, anulacion) => {
            setMarcadosNG((prev) => new Set(prev).add(id));
            if (anulacion) {
              setPedidos((prev) => prev.map((pedido) => pedido.id === id ? { ...pedido, anulado: true, estado: "Anulado", motivo: anulacion.motivo } : pedido));
              setMeta((prev) => ({ ...prev, [id]: {} }));
            }
            setMarcarNG(null);
          }}
        />
      )}
      {modalPuntosEnvio && (
        <PuntosEnvioFundacion
          pedidoId={modalPuntosEnvio.id}
          comanda={modalPuntosEnvio.comanda}
          cliente={modalPuntosEnvio.cliente?.nombre ?? ""}
          onClose={() => setModalPuntosEnvio(null)}
          onEnvios={(envios) =>
            setMeta((prev) => ({
              ...prev,
              [modalPuntosEnvio.id]: { ...prev[modalPuntosEnvio.id], enviosFundacion: envios },
            }))
          }
        />
      )}
      {modalReplica && (
        <ModalReplica
          pedido={modalReplica.pedido}
          numero={modalReplica.numero}
          modo={modalReplica.modo}
          puntoDrivin={idsDrivin.has(String(modalReplica.pedido.punto?.id))}
          pesoKg={pesoPedidoKg(modalReplica.pedido)}
          facturado={
            ["facturado", "despachado", "en tránsito", "en transito", "entregado", "rechazado"].includes(
              norm(modalReplica.pedido.estado),
            ) || !!(meta[modalReplica.pedido.id]?.facturaNumero ?? "").trim()
          }
          domiciliarioAsignado={
            // Prioriza lo guardado en la réplica; si está vacío, usa la
            // asignación viva de Drivin para ese código de réplica.
            ((meta[modalReplica.pedido.id]?.replicas ?? []).find(
              (r) => r.numero === modalReplica.numero,
            )?.domiciliario || "").trim() ||
            asignacionesDrivin[
              `${modalReplica.pedido.comanda}-${modalReplica.numero}`
            ]?.nombre ||
            ""
          }
          esUltima={
            modalReplica.numero ===
            (meta[modalReplica.pedido.id]?.replicas ?? []).reduce(
              (mx, r) => Math.max(mx, r.numero),
              0,
            )
          }
          yaEnviado={
            (meta[modalReplica.pedido.id]?.replicas ?? []).find(
              (r) => r.numero === modalReplica.numero,
            )?.drivinEnviado ?? false
          }
          onCrear={(domi, code) => {
            crearReplica(modalReplica.pedido.id, domi, code);
          }}
          onDescargar={() =>
            descargarReplica(modalReplica.pedido, modalReplica.numero)
          }
          onDrivin={async () => {
            // Solo se sube si la réplica quedó creada (evita subir un número que
            // otra pantalla ya usó).
            await esperarCreacionReplica(modalReplica.pedido.id, modalReplica.numero);
            return enviarADrivinApi(modalReplica.pedido.id, modalReplica.numero);
          }}
          onMarcarEnviado={() =>
            marcarReplicaDrivin(modalReplica.pedido.id, modalReplica.numero)
          }
          onQuitar={() => {
            quitarUltimaReplica(modalReplica.pedido.id);
            setModalReplica(null);
          }}
          onCerrar={() => setModalReplica(null)}
        />
      )}
      {/* Varias facturas con el mismo consecutivo (una por caja): escoger cuál usar. */}
      {selectorFactura && (() => {
        const ped = pedidos.find((x) => x.id === selectorFactura.pedidoId);
        const cargando = Boolean(facturaConsultando[selectorFactura.pedidoId]);
        const error = facturaError[selectorFactura.pedidoId];
        return (
          <div
            className="fixed inset-0 z-[80] flex items-center justify-center bg-brand-black/50 p-4"
            onClick={() => !cargando && setSelectorFactura(null)}
          >
            <div
              className="w-fit max-w-[95vw] rounded-2xl bg-white p-5 shadow-2xl"
              onClick={(e) => e.stopPropagation()}
            >
              <p className="text-[11px] font-bold uppercase tracking-wider text-brand-amber">Facturación</p>
              <h3 className="font-serif text-xl font-bold text-brand-wine">
                Escoge la factura {selectorFactura.consecutivo}
              </h3>
              <p className="mt-1 whitespace-nowrap text-sm text-brand-black/70">
                Hay {selectorFactura.opciones.length} facturas con ese consecutivo en Siesa
                {ped ? <> · pedido <b>{ped.comanda}</b> de <b>{ped.cliente?.nombre}</b></> : null}.
              </p>
              <div className="mt-4 overflow-x-auto rounded-xl border border-brand-brown/15">
                <table className="w-full whitespace-nowrap text-sm">
                  <thead className="bg-brand-cream/60 text-left text-[11px] uppercase tracking-wider text-brand-black/60">
                    <tr>
                      <th className="px-3 py-2">Factura</th>
                      <th className="px-3 py-2">Cliente</th>
                      <th className="px-3 py-2">NIT</th>
                      <th className="px-3 py-2">Fecha</th>
                      <th className="px-3 py-2 text-right">Valor</th>
                      <th className="px-3 py-2" />
                    </tr>
                  </thead>
                  <tbody>
                    {selectorFactura.opciones.map((o) => {
                      const anulada = /anulad/i.test(o.estado);
                      const bloqueo = anulada
                        ? "Anulada"
                        : o.usadaEnPedido != null
                          ? `Usada en #${o.usadaEnPedido}`
                          : o.valor <= 0
                            ? "Sin valor"
                            : "";
                      return (
                        <tr
                          key={o.numero}
                          className={`border-t border-brand-brown/10 ${o.delCliente ? "bg-green-50" : ""} ${bloqueo ? "opacity-50" : ""}`}
                        >
                          <td className="px-3 py-2 font-mono font-semibold">{o.numero}</td>
                          <td className="px-3 py-2">
                            {o.cliente}
                            {o.delCliente && (
                              <span className="ml-2 rounded-full bg-green-600 px-2 py-0.5 text-[10px] font-bold text-white">
                                Cliente del pedido
                              </span>
                            )}
                          </td>
                          <td className="px-3 py-2 font-mono text-xs">{o.nit}</td>
                          <td className="whitespace-nowrap px-3 py-2 text-xs">
                            {o.fechaHora ? `${o.fechaHora.slice(8, 10)}/${o.fechaHora.slice(5, 7)}/${o.fechaHora.slice(0, 4)} ${o.fechaHora.slice(11, 16)}` : "—"}
                          </td>
                          <td className="whitespace-nowrap px-3 py-2 text-right font-semibold">{fmtMoneda(o.valor)}</td>
                          <td className="px-3 py-2 text-right">
                            {bloqueo && !anulada && o.usadaEnPedido != null ? (
                              <button
                                type="button"
                                onClick={() => {
                                  setFacturaCompartidaDe({ id: selectorFactura.pedidoId, numero: o.numero, principal: String(o.usadaEnPedido) });
                                  setCodigoCompartida("");
                                  setErrorCompartida(null);
                                  setSelectorFactura(null);
                                }}
                                title={`Usada en #${o.usadaEnPedido}: facturar esta comanda con la misma factura y valor $0`}
                                className="rounded-lg border border-brand-wine/30 px-2 py-1 text-xs font-semibold text-brand-wine hover:bg-brand-wine/10"
                              >
                                Usada en #{o.usadaEnPedido} · usar en $0
                              </button>
                            ) : bloqueo ? (
                              <span className="text-xs font-semibold text-red-600">{bloqueo}</span>
                            ) : (
                              <button
                                disabled={cargando}
                                onClick={() => void facturarConNumero(selectorFactura.pedidoId, o.numero)}
                                className="rounded-lg bg-brand-wine px-3 py-1.5 text-xs font-semibold text-white transition hover:bg-brand-wine/90 disabled:opacity-50"
                              >
                                Usar
                              </button>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
              {cargando && <p className="mt-3 text-sm text-brand-black/60">Facturando…</p>}
              {error && <p className="mt-3 text-sm font-semibold text-red-600">{error}</p>}
              <div className="mt-4 flex justify-end">
                <button
                  disabled={cargando}
                  onClick={() => setSelectorFactura(null)}
                  className="rounded-xl border border-brand-brown/20 px-4 py-2 text-sm font-semibold text-brand-black transition hover:bg-brand-cream disabled:opacity-50"
                >
                  Cancelar
                </button>
              </div>
            </div>
          </div>
        );
      })()}
      {/* Resultado del envío a Drivin al despachar (modal central). */}
      {drivinModal && (
        <div className="fixed inset-0 z-[80] flex items-center justify-center bg-brand-black/50 p-4">
          <div className="w-full max-w-sm rounded-2xl bg-white p-6 text-center shadow-2xl">
            {drivinModal.estado === "enviando" && (
              <>
                <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-full bg-blue-100">
                  <span className="h-7 w-7 animate-spin rounded-full border-[3px] border-blue-500 border-t-transparent" />
                </div>
                <h3 className="mt-4 font-serif text-xl font-bold text-brand-wine">
                  Enviando a Drivin…
                </h3>
                <p className="mt-1 text-sm text-brand-black">
                  Pedido <b>{drivinModal.comanda}</b>
                </p>
              </>
            )}
            {drivinModal.estado === "ok" && (
              <>
                <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-full bg-green-100">
                  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" className="h-8 w-8 text-green-600">
                    <path strokeLinecap="round" strokeLinejoin="round" d="M4.5 12.75l6 6 9-13.5" />
                  </svg>
                </div>
                <h3 className="mt-4 font-serif text-xl font-bold text-green-700">
                  Envío a Drivin exitoso
                </h3>
                <p className="mt-1 text-sm text-brand-black">
                  El pedido <b>{drivinModal.comanda}</b> se envió correctamente a Drivin.
                </p>
                <button
                  onClick={() => setDrivinModal(null)}
                  className="mt-5 rounded-xl bg-brand-wine px-5 py-2.5 text-sm font-semibold text-white transition hover:bg-brand-wine/90"
                >
                  Aceptar
                </button>
              </>
            )}
            {drivinModal.estado === "error" && (
              <>
                <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-full bg-red-100">
                  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" className="h-8 w-8 text-red-600">
                    <path strokeLinecap="round" strokeLinejoin="round" d="M12 9v3.75m0 3.75h.008M10.34 3.94l-7.5 12.99A1.5 1.5 0 0 0 4.14 19.5h15.72a1.5 1.5 0 0 0 1.3-2.57l-7.5-12.99a1.5 1.5 0 0 0-2.6 0Z" />
                  </svg>
                </div>
                <h3 className="mt-4 font-serif text-xl font-bold text-red-700">
                  El pedido se despachó, pero falló el envío a Drivin
                </h3>
                <p className="mt-1 text-sm text-brand-black">
                  Pedido <b>{drivinModal.comanda}</b>. Un administrador puede reversar y volver a despachar para reintentar.
                </p>
                {drivinModal.msg && (
                  <p className="mt-2 break-words rounded-lg bg-red-50 px-3 py-2 text-left text-xs text-red-500/90">
                    {drivinModal.msg}
                  </p>
                )}
                <button
                  onClick={() => setDrivinModal(null)}
                  className="mt-5 rounded-xl bg-brand-wine px-5 py-2.5 text-sm font-semibold text-white transition hover:bg-brand-wine/90"
                >
                  Cerrar
                </button>
              </>
            )}
          </div>
        </div>
      )}
      <ModalSinPermiso abierto={sinPermiso.abierto} onCerrar={sinPermiso.cerrar} />
      {devolucionDe && (
        <RegistrarDevolucionModal
          pedido={devolucionDe}
          meta={meta[devolucionDe.id]}
          onCerrar={() => setDevolucionDe(null)}
          onRegistrada={({ pedido, meta: nuevaMeta }) => {
            setPedidos((prev) => prev.map((x) => (x.id === pedido.id ? { ...x, ...pedido } : x)));
            setMeta((prev) => ({ ...prev, [pedido.id]: nuevaMeta }));
            setDevolucionDe(null);
          }}
        />
      )}
      {detalleDevolucionDe && meta[detalleDevolucionDe.id]?.devolucion && (
        <DetalleDevolucionModal
          pedido={detalleDevolucionDe}
          devolucion={meta[detalleDevolucionDe.id]!.devolucion!}
          onCerrar={() => setDetalleDevolucionDe(null)}
        />
      )}
      {despachoManual && (() => {
        const ped = pedidos.find((x) => x.id === despachoManual.id);
        const personal = personalPorPunto[String(ped?.punto?.id ?? "")] ?? {
          porcionadores: [],
          domiciliarios: [],
        };
        const domiciliarios = [...personal.domiciliarios].sort((a, b) =>
          a.localeCompare(b, "es", { sensitivity: "base" }),
        );
        return (
          <div className="fixed inset-0 z-[80] flex items-center justify-center bg-brand-black/50 p-4">
            <div className="w-full max-w-sm rounded-2xl bg-white p-6 shadow-2xl">
              <h3 className="font-serif text-xl font-bold text-brand-wine">
                Domiciliario manual
              </h3>
              <p className="mt-1 text-sm text-brand-black">
                Drivin no asignó domiciliario al pedido <b>{ped?.comanda ?? ""}</b>.
                Selecciona uno de la Gestión de recursos para cerrar el ciclo a
                Despachado.
              </p>
              <select
                value={despachoManualSel}
                onChange={(e) => setDespachoManualSel(e.target.value)}
                className="mt-4 w-full rounded-xl border border-brand-brown/20 bg-white px-3 py-2.5 text-sm text-brand-brown focus:border-brand-wine focus:outline-none"
              >
                <option value="">— Selecciona domiciliario —</option>
                {domiciliarios.map((d) => (
                  <option key={d} value={d}>
                    {d}
                  </option>
                ))}
              </select>
              {domiciliarios.length === 0 && (
                <p className="mt-2 text-xs text-red-500/90">
                  Este punto no tiene domiciliarios en la Gestión de recursos.
                </p>
              )}
              <div className="mt-5 flex justify-end gap-2">
                <button
                  onClick={() => setDespachoManual(null)}
                  className="rounded-xl px-4 py-2.5 text-sm font-semibold text-brand-black transition hover:bg-brand-cream"
                >
                  Cancelar
                </button>
                <button
                  disabled={!despachoManualSel}
                  onClick={() => {
                    const sel = despachoManualSel;
                    const pid = despachoManual.id;
                    setDespachoManual(null);
                    if (sel) cambiarEstado(pid, "Despachado", { domiManual: sel });
                  }}
                  className="rounded-xl bg-brand-wine px-5 py-2.5 text-sm font-semibold text-white transition enabled:hover:bg-brand-wine/90 disabled:cursor-not-allowed disabled:opacity-50"
                >
                  Despachar
                </button>
              </div>
            </div>
          </div>
        );
      })()}
      {resetTiemposId && (
        <div className="fixed inset-0 z-[60] flex items-center justify-center bg-brand-black/60 p-4">
          <div className="w-full max-w-sm rounded-2xl bg-white p-6 shadow-2xl">
            <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-brand-wine/10">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" className="h-6 w-6 text-brand-wine">
                <path strokeLinecap="round" strokeLinejoin="round" d="M16.5 10.5V6.75a4.5 4.5 0 1 0-9 0v3.75m-.75 11.25h10.5a2.25 2.25 0 0 0 2.25-2.25v-6.75a2.25 2.25 0 0 0-2.25-2.25H6.75a2.25 2.25 0 0 0-2.25 2.25v6.75a2.25 2.25 0 0 0 2.25 2.25Z" />
              </svg>
            </div>
            <h3 className="mt-4 text-center font-serif text-xl font-bold text-brand-wine">
              Reiniciar tiempos
            </h3>
            <p className="mt-1 text-center text-sm text-brand-black">
              Para reiniciar los tiempos de alistamiento de este pedido, ingresa
              la <b>clave dinámica</b>. El alistador podrá iniciar de nuevo.
            </p>
            <input
              inputMode="numeric"
              autoFocus
              value={codigoReset}
              onChange={(e) => {
                setCodigoReset(e.target.value.replace(/\D/g, "").slice(0, 6));
                setErrorReset(null);
              }}
              onKeyDown={(e) => {
                if (e.key === "Enter") confirmarResetTiempos();
              }}
              placeholder="••••••"
              className="mt-4 w-full rounded-xl border border-brand-brown/20 px-4 py-3 text-center font-mono text-2xl font-bold tracking-[0.4em] text-brand-wine outline-none focus:border-brand-wine"
            />
            {errorReset && (
              <p className="mt-2 text-center text-sm font-medium text-red-600">{errorReset}</p>
            )}
            <div className="mt-5 flex gap-2">
              <button
                type="button"
                onClick={() => {
                  setResetTiemposId(null);
                  setCodigoReset("");
                  setErrorReset(null);
                }}
                className="flex-1 rounded-xl border border-brand-brown/20 px-4 py-2.5 text-sm font-semibold text-brand-brown transition hover:bg-brand-cream-soft"
              >
                Cancelar
              </button>
              <button
                type="button"
                onClick={confirmarResetTiempos}
                disabled={verificandoReset || codigoReset.length !== 6}
                className="flex-1 rounded-xl bg-brand-wine px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-brand-wine/90 disabled:opacity-50"
              >
                {verificandoReset ? "Verificando…" : "Reiniciar"}
              </button>
            </div>
          </div>
        </div>
      )}

      {facturaCompartidaDe && (
        <div className="fixed inset-0 z-[60] flex items-center justify-center bg-brand-black/60 p-4">
          <div className="w-full max-w-sm rounded-2xl bg-white p-6 shadow-2xl">
            <h3 className="text-center font-serif text-xl font-bold text-brand-wine">Misma factura, otra comanda</h3>
            <p className="mt-1 text-center text-sm text-brand-black">
              La factura <b>{facturaCompartidaDe.numero}</b> ya está en {/^\d+$/.test(facturaCompartidaDe.principal) ? <>el pedido <b>#{facturaCompartidaDe.principal}</b></> : "otra comanda"}.
              Esta comanda quedará facturada con el mismo número y <b>valor $0</b>. Ingresa la <b>clave dinámica</b>.
            </p>
            <input
              inputMode="numeric"
              autoFocus
              value={codigoCompartida}
              onChange={(e) => {
                setCodigoCompartida(e.target.value.replace(/\D/g, "").slice(0, 6));
                setErrorCompartida(null);
              }}
              onKeyDown={(e) => {
                if (e.key === "Enter") void confirmarFacturaCompartida();
              }}
              placeholder="••••••"
              className="mt-4 w-full rounded-xl border border-brand-brown/20 px-4 py-3 text-center font-mono text-2xl font-bold tracking-[0.4em] text-brand-wine outline-none focus:border-brand-wine"
            />
            {errorCompartida && <p className="mt-2 text-center text-sm font-medium text-red-600">{errorCompartida}</p>}
            <div className="mt-5 flex gap-2">
              <button
                type="button"
                onClick={() => {
                  setFacturaCompartidaDe(null);
                  setCodigoCompartida("");
                  setErrorCompartida(null);
                }}
                className="flex-1 rounded-xl border border-brand-brown/20 px-4 py-2.5 text-sm font-semibold text-brand-brown transition hover:bg-brand-cream-soft"
              >
                Cancelar
              </button>
              <button
                type="button"
                onClick={() => void confirmarFacturaCompartida()}
                disabled={verificandoCompartida || codigoCompartida.length !== 6}
                className="flex-1 rounded-xl bg-brand-wine px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-brand-wine/90 disabled:opacity-50"
              >
                {verificandoCompartida ? "Verificando…" : "Facturar en $0"}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Modal de segmentación: un porcionador distinto por producto */}
      {modalSegmentacion && (() => {
        const p = pedidos.find((x) => x.id === modalSegmentacion);
        if (!p) return null;
        const m = meta[p.id] ?? {};
        const personal = personalPorPunto[String(p.punto?.id ?? "")] ?? { porcionadores: [], domiciliarios: [] };
        const listaPorcionadores = [...personal.porcionadores].sort((a, b) =>
          a.localeCompare(b, "es", { sensitivity: "base" }),
        );
        return (
          <ModalSegmentacion
            pedido={p}
            segmentos={m.segmentos && m.segmentos.length > 0 ? m.segmentos : segmentosIniciales(p)}
            finalizado={Boolean(m.fin)}
            porcionadores={listaPorcionadores}
            onIniciar={(itemId, porcionador) =>
              actualizarSegmento(p, itemId, { porcionador, inicio: new Date().toISOString() })
            }
            onFinalizar={(itemId) => actualizarSegmento(p, itemId, { fin: new Date().toISOString() })}
            onCerrar={() => setModalSegmentacion(null)}
          />
        );
      })()}

      {/* Input oculto para subir imágenes del comprobante de pago (varias) */}
      <input
        ref={compFileRef}
        type="file"
        accept="image/*"
        multiple
        onChange={onArchivoComprobante}
        className="hidden"
      />
      <input ref={evidenciaClubFileRef} type="file" accept="image/*" capture="environment" onChange={subirEvidenciaEntregaClub} className="hidden" />
      {evidenciaClubVista && <div className="fixed inset-0 z-[80] flex items-center justify-center bg-brand-black/75 p-4" onClick={() => setEvidenciaClubVista(null)}>
        <div role="dialog" aria-modal="true" aria-label="Foto de factura y cédula" className="max-h-[92vh] w-full max-w-3xl overflow-auto rounded-xl bg-white p-3 shadow-2xl" onClick={(event) => event.stopPropagation()}>
          <div className="mb-3 flex items-center justify-between gap-3"><p className="text-sm font-bold text-brand-wine">Factura + cédula</p><button type="button" onClick={() => setEvidenciaClubVista(null)} className="rounded-lg border border-brand-brown/20 px-3 py-1.5 text-sm">Cerrar</button></div>
          {/* eslint-disable-next-line @next/next/no-img-element */}<img src={evidenciaClubVista} alt="Factura y cédula del colaborador" className="mx-auto max-h-[78vh] w-auto rounded-lg object-contain" />
        </div>
      </div>}

      {/* Modal del comprobante de pago: previsualización + acciones */}
      {compModal && (() => {
        const cid = compModal.id;
        const cConf = Boolean(meta[cid]?.comprobante?.confirmado);
        const cDesb = compDesbloqueo.has(cid);
        const subiendo = Boolean(compSubiendo[cid]);
        const imgs = compImg[cid] ?? [];
        const total = imgs.length;
        const idx = Math.min(compModal.indice, Math.max(0, total - 1));
        const imgActual = imgs[idx];
        const referencia = compReferencia[cid] ?? meta[cid]?.comprobante?.referencia ?? "";
        const lectura = compLectura[cid];
        const confirmando = Boolean(compConfirmando[cid]);
        const puedeEditar = !cConf || cDesb;
        const puedeCompletarReferencia = puedeEditar || !meta[cid]?.comprobante?.referencia;
        return (
          <div
            className="fixed inset-0 z-[60] flex items-center justify-center bg-brand-black/70 p-4"
            onClick={() => setCompModal(null)}
          >
            <div
              role="dialog" aria-modal="true" aria-label="Comprobante de pago"
              className="flex max-h-[94vh] w-full max-w-3xl flex-col overflow-hidden rounded-2xl bg-white shadow-2xl"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="flex items-center justify-between gap-2 border-b border-brand-brown/10 px-4 py-3">
                <div className="flex items-center gap-2">
                  <h3 className="font-serif text-base font-bold text-brand-wine">Comprobante de pago</h3>
                  {total > 1 && (
                    <span className="rounded-full bg-brand-brown/10 px-2 py-0.5 text-[10px] font-bold text-brand-black">
                      {idx + 1}/{total}
                    </span>
                  )}
                  <span
                    className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${
                      cConf ? "bg-emerald-100 text-emerald-700" : "bg-amber-100 text-amber-700"
                    }`}
                  >
                    {cConf ? "Confirmado" : "Sin confirmar"}
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => setCompModal(null)}
                  className="rounded-lg p-1 text-brand-black transition hover:bg-brand-cream-soft hover:text-brand-brown"
                >
                  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" className="h-5 w-5">
                    <path strokeLinecap="round" strokeLinejoin="round" d="M6 18 18 6M6 6l12 12" />
                  </svg>
                </button>
              </div>
              <div className="border-b border-brand-brown/10 px-4 py-3">
                <label className="block text-xs font-semibold text-brand-black">Número de transacción / referencia / aprobación *
                  <input value={referencia} maxLength={80} disabled={!puedeCompletarReferencia || confirmando} onChange={(e) => setCompReferencia((prev) => ({ ...prev, [cid]: e.target.value }))} placeholder="Referencia Nequi, aprobación Bancolombia, registro..." className="mt-1.5 w-full rounded-lg border border-brand-brown/20 bg-white px-3 py-2 text-sm font-normal outline-none focus:border-brand-wine disabled:bg-brand-cream-soft" />
                </label>
                <div className="mt-2 flex flex-wrap items-center gap-2 text-[11px]">
                  {compLeyendo[cid] ? <span className="text-brand-black/55">Leyendo referencia...</span> : lectura && <span title="Lectura orientativa: no verifica la autenticidad del comprobante ni la recepción del dinero." className={`rounded-md px-2 py-1 font-medium ${lectura.estado === "positivo" ? "bg-emerald-50 text-emerald-700" : "bg-amber-50 text-amber-800"}`}>{lectura.estado === "positivo" ? "Compatible con transferencia" : lectura.estado === "dudoso" ? "Posible no transferencia" : "Lectura no disponible"}{lectura.entidad ? ` · ${lectura.entidad}` : ""}</span>}
                  <span className="text-brand-black/50">Verifica la captura y la referencia.</span>
                </div>
              </div>
              <div className="relative min-h-0 overflow-y-auto bg-brand-cream-soft/40 p-3">
                {imgActual && (
                  <ZoomImagen key={`${cid}-${idx}`} src={imgActual} alt={`Comprobante ${idx + 1}`} alto="64vh" />
                )}
                {total > 1 && (
                  <>
                    <button
                      type="button"
                      onClick={() => setCompModal({ id: cid, indice: (idx - 1 + total) % total })}
                      className="absolute left-2 top-1/2 z-10 -translate-y-1/2 rounded-full bg-black/40 p-1.5 text-white transition hover:bg-black/60"
                      aria-label="Anterior"
                    >
                      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" className="h-5 w-5">
                        <path strokeLinecap="round" strokeLinejoin="round" d="M15.75 19.5 8.25 12l7.5-7.5" />
                      </svg>
                    </button>
                    <button
                      type="button"
                      onClick={() => setCompModal({ id: cid, indice: (idx + 1) % total })}
                      className="absolute right-2 top-1/2 z-10 -translate-y-1/2 rounded-full bg-black/40 p-1.5 text-white transition hover:bg-black/60"
                      aria-label="Siguiente"
                    >
                      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" className="h-5 w-5">
                        <path strokeLinecap="round" strokeLinejoin="round" d="m8.25 4.5 7.5 7.5-7.5 7.5" />
                      </svg>
                    </button>
                  </>
                )}
              </div>
              {/* Miniaturas para saltar entre imágenes */}
              {total > 1 && (
                <div className="flex gap-1.5 overflow-x-auto border-t border-brand-brown/10 px-3 py-2">
                  {imgs.map((src, i) => (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img
                      key={i}
                      src={src}
                      alt={`Miniatura ${i + 1}`}
                      onClick={() => setCompModal({ id: cid, indice: i })}
                      className={`h-12 w-12 shrink-0 cursor-pointer rounded-md object-cover ring-2 transition ${
                        i === idx ? "ring-brand-wine" : "ring-transparent hover:ring-brand-amber/60"
                      }`}
                    />
                  ))}
                </div>
              )}
              <div className="border-t border-brand-brown/10 px-4 py-3">
                {puedeEditar ? (
                  <div className="flex flex-wrap gap-2">
                    <button
                      type="button"
                      onClick={() => abrirSelectorComprobante(cid)}
                      disabled={subiendo || confirmando}
                      className="flex-1 rounded-xl border border-brand-brown/20 bg-white px-3 py-2 text-sm font-semibold text-brand-brown transition hover:bg-brand-cream-soft disabled:opacity-50"
                    >
                      {subiendo ? "Subiendo…" : "Agregar imagen"}
                    </button>
                    <button
                      type="button"
                      onClick={() => eliminarComprobante(cid, total > 1 ? idx : undefined)}
                      disabled={subiendo || confirmando || !total}
                      className="flex-1 rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-sm font-semibold text-red-600 transition hover:bg-red-100"
                    >
                      {total > 1 ? "Eliminar esta" : "Eliminar"}
                    </button>
                    {(!cConf || puedeEditar) && (
                      <button
                        type="button"
                        onClick={() => confirmarComprobante(cid)}
                        disabled={!total || !referencia.trim() || subiendo || confirmando}
                        className="flex-1 rounded-xl bg-emerald-600 px-3 py-2 text-sm font-semibold text-white transition hover:bg-emerald-700 disabled:opacity-50"
                      >
                        {confirmando ? "Confirmando..." : "Confirmar"}
                      </button>
                    )}
                  </div>
                ) : (
                  <div className="space-y-2">
                  {puedeCompletarReferencia && <button type="button" disabled={!referencia.trim() || confirmando} onClick={() => confirmarComprobante(cid)} className="w-full rounded-lg bg-emerald-600 px-3 py-2 text-sm font-semibold text-white disabled:opacity-50">{confirmando ? "Confirmando..." : "Guardar referencia"}</button>}
                  <button
                    type="button"
                    onClick={() => {
                      setCompClaveId(cid);
                      setCodigoComp("");
                      setErrorComp(null);
                    }}
                    title="Modificar un comprobante ya confirmado requiere clave dinámica"
                    className="flex w-full items-center justify-center gap-1.5 rounded-xl border border-brand-wine/25 bg-brand-wine/5 px-3 py-2 text-sm font-semibold text-brand-wine transition hover:bg-brand-wine/10"
                  >
                    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" className="h-4 w-4">
                      <path strokeLinecap="round" strokeLinejoin="round" d="M16.5 10.5V6.75a4.5 4.5 0 1 0-9 0v3.75m-.75 11.25h10.5a2.25 2.25 0 0 0 2.25-2.25v-6.75a2.25 2.25 0 0 0-2.25-2.25H6.75a2.25 2.25 0 0 0-2.25 2.25v6.75a2.25 2.25 0 0 0 2.25 2.25Z" />
                    </svg>
                    Modificar (clave dinámica)
                  </button>
                  </div>
                )}
              </div>
            </div>
          </div>
        );
      })()}

      {/* Modal de clave dinámica para modificar un comprobante confirmado */}
      {compClaveId && (
        <div className="fixed inset-0 z-[60] flex items-center justify-center bg-brand-black/60 p-4">
          <div className="w-full max-w-sm rounded-2xl bg-white p-6 shadow-2xl">
            <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-brand-wine/10">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" className="h-6 w-6 text-brand-wine">
                <path strokeLinecap="round" strokeLinejoin="round" d="M16.5 10.5V6.75a4.5 4.5 0 1 0-9 0v3.75m-.75 11.25h10.5a2.25 2.25 0 0 0 2.25-2.25v-6.75a2.25 2.25 0 0 0-2.25-2.25H6.75a2.25 2.25 0 0 0-2.25 2.25v6.75a2.25 2.25 0 0 0 2.25 2.25Z" />
              </svg>
            </div>
            <h3 className="mt-4 text-center font-serif text-xl font-bold text-brand-wine">
              Modificar comprobante
            </h3>
            <p className="mt-1 text-center text-sm text-brand-black">
              Este comprobante ya fue <b>confirmado</b>. Para reemplazarlo o
              eliminarlo, ingresa la <b>clave dinámica</b>.
            </p>
            <input
              inputMode="numeric"
              autoFocus
              value={codigoComp}
              onChange={(e) => {
                setCodigoComp(e.target.value.replace(/\D/g, "").slice(0, 6));
                setErrorComp(null);
              }}
              onKeyDown={(e) => {
                if (e.key === "Enter") confirmarClaveComprobante();
              }}
              placeholder="••••••"
              className="mt-4 w-full rounded-xl border border-brand-brown/20 px-4 py-3 text-center font-mono text-2xl font-bold tracking-[0.4em] text-brand-wine outline-none focus:border-brand-wine"
            />
            {errorComp && (
              <p className="mt-2 text-center text-sm font-medium text-red-600">{errorComp}</p>
            )}
            <div className="mt-5 flex gap-2">
              <button
                type="button"
                onClick={() => {
                  setCompClaveId(null);
                  setCodigoComp("");
                  setErrorComp(null);
                }}
                className="flex-1 rounded-xl border border-brand-brown/20 px-4 py-2.5 text-sm font-semibold text-brand-brown transition hover:bg-brand-cream-soft"
              >
                Cancelar
              </button>
              <button
                type="button"
                onClick={confirmarClaveComprobante}
                disabled={verificandoComp || codigoComp.length !== 6}
                className="flex-1 rounded-xl bg-brand-wine px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-brand-wine/90 disabled:opacity-50"
              >
                {verificandoComp ? "Verificando…" : "Desbloquear"}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

/* ---------------------------------------------------------------- */
/* Modal de segmentación: cada producto lo prepara un porcionador   */
/* distinto, con sus propios tiempos.                                */
/* ---------------------------------------------------------------- */
function ModalSegmentacion({
  pedido,
  segmentos,
  finalizado,
  porcionadores,
  onIniciar,
  onFinalizar,
  onCerrar,
}: {
  pedido: Pedido;
  segmentos: SegmentoAlistamiento[];
  /** El alistamiento del pedido ya quedó cerrado (m.fin): todo queda de solo lectura. */
  finalizado: boolean;
  porcionadores: string[];
  onIniciar: (itemId: string, porcionador: string) => void;
  onFinalizar: (itemId: string) => void;
  onCerrar: () => void;
}) {
  // Borrador del porcionador elegido por fila, antes de presionar "Iniciar".
  const [borrador, setBorrador] = useState<Record<string, string>>({});
  const listos = segmentos.filter((s) => s.porcionador?.trim() && s.fin).length;

  return (
    <div className="fixed inset-0 z-[60] flex items-center justify-center bg-brand-black/60 p-4">
      <div className="flex max-h-[92vh] w-full max-w-2xl flex-col overflow-hidden rounded-2xl bg-white shadow-2xl">
        <div className="flex items-start justify-between gap-3 border-b border-brand-brown/10 px-5 py-4">
          <div>
            <h3 className="font-serif text-lg font-bold text-brand-wine">Segmentación del alistamiento</h3>
            <p className="mt-0.5 text-xs text-brand-black">
              Comanda #{pedido.comanda} · {pedido.cliente?.nombre || pedido.cliente?.nit_cedula} · Asigna un
              porcionador por producto; el pedido queda &quot;Alistado&quot; cuando TODOS terminen.
            </p>
          </div>
          <button
            type="button"
            onClick={onCerrar}
            className="shrink-0 rounded-lg p-1.5 text-brand-black transition hover:bg-brand-cream-soft"
            aria-label="Cerrar"
            title="Cerrar"
          >
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" className="h-5 w-5">
              <path strokeLinecap="round" strokeLinejoin="round" d="M6 18 18 6M6 6l12 12" />
            </svg>
          </button>
        </div>

        <div className="flex items-center justify-between gap-3 border-b border-brand-brown/10 bg-brand-wine/5 px-5 py-2.5">
          <span className="text-xs font-semibold text-brand-wine">
            {listos} de {segmentos.length} productos listos
          </span>
          <div className="h-1.5 w-32 overflow-hidden rounded-full bg-brand-wine/10">
            <div
              className="h-full rounded-full bg-brand-wine transition-all"
              style={{ width: `${segmentos.length ? (listos / segmentos.length) * 100 : 0}%` }}
            />
          </div>
        </div>

        <div className="min-h-0 flex-1 divide-y divide-brand-brown/8 overflow-y-auto">
          {segmentos.map((s) => {
            const porcSel = borrador[s.itemId] ?? s.porcionador ?? "";
            const enCurso = Boolean(s.inicio) && !s.fin;
            return (
              <div key={s.itemId} className="flex flex-wrap items-center gap-3 px-5 py-3">
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-semibold text-brand-black">{s.producto}</p>
                  <p className="text-xs text-brand-black">
                    {s.cantidad} {s.um || ""} {s.referencia ? `· Ref. ${s.referencia}` : ""}
                  </p>
                  {s.inicio && (
                    <p className="mt-0.5 text-[11px] font-medium text-brand-black">
                      Inicio: <span className="text-brand-wine">{fmtHora(s.inicio)}</span>
                      {s.fin && (
                        <>
                          {" "}
                          · Fin: <span className="text-brand-wine">{fmtHora(s.fin)}</span> · Duración:{" "}
                          <span className="text-brand-wine">{fmtDuracion(s.inicio, s.fin)}</span>
                        </>
                      )}
                    </p>
                  )}
                </div>
                <select
                  value={porcSel}
                  onChange={(ev) => setBorrador((prev) => ({ ...prev, [s.itemId]: ev.target.value }))}
                  disabled={finalizado || Boolean(s.fin)}
                  className="w-44 shrink-0 rounded-lg border border-brand-brown/15 bg-white px-2.5 py-1.5 text-xs font-medium text-brand-black outline-none focus:ring-1 focus:ring-brand-wine disabled:opacity-50"
                >
                  <option value="">Selecciona</option>
                  {(porcSel && !porcionadores.includes(porcSel) ? [porcSel, ...porcionadores] : porcionadores).map(
                    (nombre) => (
                      <option key={nombre} value={nombre}>
                        {nombre}
                      </option>
                    ),
                  )}
                </select>
                {!s.fin ? (
                  <button
                    type="button"
                    onClick={() => {
                      if (!s.inicio) onIniciar(s.itemId, porcSel);
                      else onFinalizar(s.itemId);
                    }}
                    disabled={finalizado || (!s.inicio && !porcSel.trim())}
                    title={!porcSel.trim() ? "Selecciona el porcionador de este producto" : undefined}
                    className={`w-28 shrink-0 whitespace-nowrap rounded-lg px-3 py-1.5 text-xs font-semibold text-white transition disabled:opacity-50 ${
                      enCurso ? "bg-green-600 hover:bg-green-700" : "bg-brand-wine hover:bg-brand-wine/90"
                    }`}
                  >
                    {enCurso ? "Finalizar" : "Iniciar"}
                  </button>
                ) : (
                  <span className="w-28 shrink-0 rounded-lg bg-emerald-50 px-3 py-1.5 text-center text-xs font-semibold text-emerald-700">
                    Listo
                  </span>
                )}
              </div>
            );
          })}
        </div>

        <div className="flex items-center justify-between gap-3 border-t border-brand-brown/10 px-5 py-3.5">
          <p className="text-xs text-brand-black">
            {finalizado
              ? "El alistamiento ya quedó cerrado."
              : listos === segmentos.length
                ? "Todos los productos están listos."
                : "Faltan productos por asignar/terminar."}
          </p>
          <button
            type="button"
            onClick={onCerrar}
            className="rounded-xl bg-brand-wine px-4 py-2 text-sm font-semibold text-white transition hover:bg-brand-wine/90"
          >
            Cerrar
          </button>
        </div>
      </div>
    </div>
  );
}

/* ---------------------------------------------------------------- */
/* Modal de réplica: crear (elegir domiciliario) o ver detalle      */
/* ---------------------------------------------------------------- */
function ModalReplica({
  pedido,
  numero,
  modo,
  puntoDrivin,
  pesoKg,
  facturado,
  domiciliarioAsignado,
  esUltima,
  yaEnviado,
  onCrear,
  onDescargar,
  onDrivin,
  onMarcarEnviado,
  onQuitar,
  onCerrar,
}: {
  pedido: Pedido;
  numero: number;
  modo: "crear" | "ver";
  puntoDrivin: boolean;
  /** Kilos KG del pedido; 0 si no tiene ítems por KG. */
  pesoKg: number;
  facturado: boolean;
  domiciliarioAsignado: string;
  esUltima: boolean;
  yaEnviado: boolean;
  onCrear: (domiciliario: string, code: string) => void;
  onDescargar: () => void;
  onDrivin: (code?: string) => Promise<{ comanda: string; status: number }>;
  onMarcarEnviado: () => void;
  onQuitar: () => void;
  onCerrar: () => void;
}) {
  const [drivinEstado, setDrivinEstado] = useState<"idle" | "enviando" | "ok" | "error">(
    yaEnviado ? "ok" : "idle",
  );
  const [drivinMsg, setDrivinMsg] = useState("");
  // Clave dinámica para confirmar réplica de incidencias Drivin
  const [requiereClaveReplica, setRequiereClaveReplica] = useState(false);
  const [codigoClaveReplica, setCodigoClaveReplica] = useState("");
  const [verificandoClaveReplica, setVerificandoClaveReplica] = useState(false);
  const [errorClaveReplica, setErrorClaveReplica] = useState<string | null>(null);

  // Estado para el bloqueo por peso < 60 kg
  const [claveParaPesoValida, setClaveParaPesoValida] = useState(false);
  const [clavePeso, setClavePeso] = useState("");
  const [motivoPeso, setMotivoPeso] = useState("");
  const [verificandoClavePeso, setVerificandoClavePeso] = useState(false);
  const [errorClavePeso, setErrorClavePeso] = useState<string | null>(null);
  
  const codigoReplica = `${pedido.comanda}-${numero}`;
  // Solo se puede REPLICAR un pedido que YA esté facturado. La factura es la del
  // pedido ORIGINAL, así que basta con que el pedido tenga factura registrada,
  // aunque ya haya avanzado a Despachado/En tránsito/Entregado.
  const esFacturado = facturado;
  // ¿El punto del pedido está integrado con Drivin? (config por punto). Si no,
  // la réplica es manual (no sube a Drivin).
  const esDrivin = puntoDrivin;
  
  const estadoNorm = norm(pedido.estado);
  const motivoNorm = norm(pedido.motivo ?? "");
  // Compatibilidad: pedidos viejos en estado "rechazado" y nuevos mapeados a
  // "entregado" con motivo de rechazo en Drivin.
  const esRechazoDrivin =
    estadoNorm === "rechazado" ||
    (estadoNorm === "entregado" &&
      (motivoNorm.includes("rechazado por el cliente") ||
        motivoNorm.includes("cliente no atend")));
  // Compatibilidad: pedidos viejos "cancelado" y nuevos como "anulado".
  const esCancelacionDrivin =
    estadoNorm === "cancelado" ||
    ((pedido.anulado || estadoNorm === "anulado") &&
      motivoNorm.includes("cancelado por drivin"));
  // Solo permite réplica de incidencias Drivin si el pedido es del día.
  const rechazoDrivinDelDia = esRechazoDrivin && esDeHoy(pedido);
  const cancelacionDrivinDelDia = esCancelacionDrivin && esDeHoy(pedido);

  // Pedidos < 60 kg no pueden replicarse sin autorización (excepto rechazados en Drivin).
  const pesoBloqueado = pesoKg > 0 && pesoKg < 60 && !esRechazoDrivin && !esCancelacionDrivin;

  // Permite réplica si está facturado o si es una incidencia Drivin del día Y el peso es ≥60 kg (o tiene autorización).
  const permitirReplica =
    (esFacturado || rechazoDrivinDelDia || cancelacionDrivinDelDia) &&
    (!pesoBloqueado || claveParaPesoValida);
  const requiereClaveParaReplica =
    rechazoDrivinDelDia || cancelacionDrivinDelDia;

  // Sube la réplica a Drivin (se usa al confirmar y como reintento). SIN
  // domiciliario: Drivin lo asigna y SIGCOMPRO lo baja luego.
  async function enviarDrivin() {
    if (drivinEstado === "enviando") return;
    setDrivinEstado("enviando");
    setDrivinMsg("");
    try {
      await onDrivin();
      setDrivinEstado("ok");
      onMarcarEnviado();
    } catch (e) {
      setDrivinEstado("error");
      setDrivinMsg(e instanceof Error ? e.message : "");
    }
  }

  // Confirmar (modo crear): crea la réplica SIN domiciliario y la sube a Drivin.
  // El domiciliario lo asigna Drivin (queda "esperando asignación").
  // Si es incidencia Drivin del mismo día, requiere clave dinámica antes.
  function confirmar() {
    // Si requiere clave y no se ha verificado, mostrar input.
    if (requiereClaveParaReplica && !requiereClaveReplica) {
      setRequiereClaveReplica(true);
      return;
    }
    onCrear("", "");
    if (esDrivin) {
      enviarDrivin();
    } else {
      onCerrar();
    }
  }
  
  // Autoriza la réplica de un pedido < 60 kg mediante clave dinámica + motivo
  const verificarClavePesoHandler = async () => {
    if (!motivoPeso.trim()) {
      setErrorClavePeso("Ingresa el motivo de la réplica.");
      return;
    }
    if (clavePeso.replace(/\D/g, "").length < 6) {
      setErrorClavePeso("Ingresa la clave dinámica de 6 dígitos.");
      return;
    }
    setVerificandoClavePeso(true);
    setErrorClavePeso(null);
    try {
      const puntoVentaId = pedido.punto?.id;
      if (!puntoVentaId) {
        setErrorClavePeso("No se pudo determinar el punto de venta del pedido.");
        return;
      }
      const { valido, motivo } = await verificarClaveDinamica(String(puntoVentaId), clavePeso.replace(/\D/g, ""));
      if (!valido) {
        setErrorClavePeso(mensajeClaveInvalida(motivo));
        return;
      }
      setClaveParaPesoValida(true);
    } catch {
      setErrorClavePeso("No se pudo verificar la clave. Inténtalo de nuevo.");
    } finally {
      setVerificandoClavePeso(false);
    }
  };

  // Verifica la clave dinámica para réplica de incidencias Drivin
  const verificarClaveReplicaHandler = async () => {
    if (!codigoClaveReplica || codigoClaveReplica.length < 6) {
      setErrorClaveReplica("Ingresa la clave dinámica de 6 dígitos.");
      return;
    }
    setVerificandoClaveReplica(true);
    setErrorClaveReplica(null);
    try {
      const puntoVentaId = pedido.punto?.id;
      if (!puntoVentaId) {
        setErrorClaveReplica("No se pudo determinar el punto de venta del pedido.");
        return;
      }
      const { valido, motivo } = await verificarClaveDinamica(String(puntoVentaId), codigoClaveReplica);
      if (!valido) {
        setErrorClaveReplica(mensajeClaveInvalida(motivo));
        return;
      }
      // Clave válida: proceder con la réplica
      onCrear("", "");
      if (esDrivin) {
        enviarDrivin();
      } else {
        onCerrar();
      }
    } catch {
      setErrorClaveReplica("No se pudo verificar la clave. Inténtalo de nuevo.");
    } finally {
      setVerificandoClaveReplica(false);
    }
  };

  return (
    <div className="fixed inset-0 z-[70] flex items-center justify-center bg-brand-black/50 p-4">
      <div className="w-full max-w-sm overflow-hidden rounded-2xl bg-white shadow-2xl">
        <div className="flex items-center justify-between border-b border-brand-brown/10 px-5 py-4">
          <h2 className="font-serif text-lg font-bold text-brand-wine">
            {modo === "crear" ? "Nueva réplica" : `Réplica -${numero}`}
          </h2>
          <button
            onClick={onCerrar}
            className="rounded-lg p-1.5 text-brand-black hover:bg-brand-cream-soft"
            aria-label="Cerrar"
            title="Cerrar"
          >
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" className="h-5 w-5">
              <path strokeLinecap="round" strokeLinejoin="round" d="M6 18 18 6M6 6l12 12" />
            </svg>
          </button>
        </div>

        <div className="space-y-3 px-5 py-4">
          <div className="rounded-lg border border-brand-brown/10 bg-brand-cream-soft/40 px-3 py-2 text-sm">
            <p className="text-brand-black">
              {modo === "crear"
                ? "Estás haciendo una réplica del pedido"
                : "Este pedido es una réplica del pedido"}{" "}
              <span className="font-bold text-brand-wine">#{pedido.comanda}</span>
            </p>
            {pedido.cliente?.nombre && (
              <p className="mt-0.5 text-xs text-brand-black">{pedido.cliente.nombre}</p>
            )}
          </div>

          <div className="grid grid-cols-2 gap-2 text-sm">
            <div className="rounded-lg border border-brand-brown/10 px-3 py-2">
              <p className="text-[10px] font-bold uppercase tracking-wide text-brand-black">
                Consecutivo del pedido
              </p>
              <p className="font-bold text-brand-black">
                {pedido.consecutivo ?? pedido.comanda}
              </p>
            </div>
            <div className="rounded-lg border border-brand-brown/10 px-3 py-2">
              <p className="text-[10px] font-bold uppercase tracking-wide text-brand-black">
                Consecutivo de la réplica
              </p>
              <p className="font-bold text-brand-black">{codigoReplica}</p>
            </div>
          </div>

          {/* Réplica < 60 kg: motivo + clave dinámica en una sola vista */}
          {modo === "crear" && pesoBloqueado && !claveParaPesoValida && esFacturado && (
            <div className="rounded-xl border border-amber-300 bg-amber-50 px-4 py-3.5 text-sm">
              <p className="font-semibold text-amber-900">
                ⚠️ Réplica de pedido menor a 60 kg
              </p>
              <p className="mt-1 text-xs text-amber-800">
                Este pedido pesa <b>{pesoKg % 1 === 0 ? pesoKg : pesoKg.toFixed(1)} kg</b>. Para replicarlo, indica el <b>motivo</b> e ingresa la <b>clave dinámica</b> de un administrador.
              </p>

              <div className="mt-3">
                <label className="mb-1 block text-[11px] font-semibold uppercase tracking-wide text-amber-900/70">
                  Motivo de la réplica *
                </label>
                <textarea
                  value={motivoPeso}
                  onChange={(e) => { setMotivoPeso(e.target.value); setErrorClavePeso(null); }}
                  rows={2}
                  placeholder="Describe el motivo por el que se autoriza esta réplica…"
                  className="w-full resize-none rounded-xl border border-amber-300 bg-white px-3 py-2 text-sm text-brand-black outline-none focus:border-brand-wine"
                />
              </div>

              <div className="mt-3">
                <label className="mb-1 block text-[11px] font-semibold uppercase tracking-wide text-amber-900/70">
                  Clave dinámica *
                </label>
                <input
                  type="text"
                  inputMode="numeric"
                  maxLength={6}
                  value={clavePeso}
                  onChange={(e) => { setClavePeso(e.target.value.replace(/\D/g, "")); setErrorClavePeso(null); }}
                  onKeyDown={(e) => { if (e.key === "Enter") verificarClavePesoHandler(); }}
                  placeholder="••••••"
                  disabled={verificandoClavePeso}
                  className="w-full rounded-xl border border-amber-300 bg-white px-4 py-2.5 text-center font-mono text-xl font-bold tracking-[0.4em] text-brand-wine outline-none focus:border-brand-wine disabled:opacity-50"
                />
              </div>

              {errorClavePeso && (
                <p className="mt-2 text-center text-sm font-medium text-red-600">{errorClavePeso}</p>
              )}

              <button
                type="button"
                onClick={verificarClavePesoHandler}
                disabled={verificandoClavePeso || !motivoPeso.trim() || clavePeso.length < 6}
                className="mt-3 w-full rounded-xl bg-brand-wine px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-brand-wine/90 disabled:opacity-50"
              >
                {verificandoClavePeso ? "Verificando…" : "Autorizar y continuar"}
              </button>
            </div>
          )}

          {/* Autorización concedida por peso */}
          {modo === "crear" && pesoBloqueado && claveParaPesoValida && (
            <div className="flex items-center gap-2 rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs font-semibold text-emerald-700">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" className="h-4 w-4 shrink-0">
                <path strokeLinecap="round" strokeLinejoin="round" d="m4.5 12.75 6 6 9-13.5" />
              </svg>
              Autorización concedida · motivo registrado
            </div>
          )}

          {modo === "crear" ? (
            permitirReplica ? (
              <>
                <div className={`rounded-lg border px-3 py-2.5 text-sm ${
                  requiereClaveParaReplica 
                    ? "border-orange-200 bg-orange-50 text-orange-800"
                    : "border-amber-200 bg-amber-50 text-amber-800"
                }`}>
                  Al confirmar, la réplica <b>{codigoReplica}</b> se sube a Drivin y
                  <b> deberá ir al Gestor de Drivin para asignar Domiciliario</b> (no se
                  selecciona aquí).
                  {rechazoDrivinDelDia && (
                    <>
                      <br />
                      <span className="text-xs text-orange-700 mt-1 block">
                        ✓ Este pedido fue rechazado en Drivin (cliente no estaba). Se intentará entregar nuevamente hoy con nueva asignación de domiciliario.
                      </span>
                    </>
                  )}
                  {cancelacionDrivinDelDia && (
                    <>
                      <br />
                      <span className="text-xs text-orange-700 mt-1 block">
                        ✓ Este pedido fue cancelado en Drivin. Se puede intentar entregar nuevamente hoy con nueva asignación de domiciliario.
                      </span>
                    </>
                  )}
                  {esRechazoDrivin && !rechazoDrivinDelDia && (
                    <>
                      <br />
                      <span className="text-xs text-red-600 mt-1 block font-semibold">
                        ⚠️ Las réplicas de pedidos rechazados en Drivin solo se permiten el mismo día.
                      </span>
                    </>
                  )}
                  {esCancelacionDrivin && !cancelacionDrivinDelDia && (
                    <>
                      <br />
                      <span className="text-xs text-red-600 mt-1 block font-semibold">
                        ⚠️ Las réplicas de pedidos cancelados en Drivin solo se permiten el mismo día.
                      </span>
                    </>
                  )}
                </div>
                
                {/* Clave dinámica para incidencias Drivin del mismo día */}
                {requiereClaveParaReplica && requiereClaveReplica && (
                  <div className="rounded-lg border border-orange-300 bg-orange-50 px-4 py-3 space-y-2">
                    <p className="text-sm font-semibold text-orange-900">
                      🔐 Clave dinámica requerida para réplica
                    </p>
                    <p className="text-xs text-orange-700">
                      Ingresa la clave de 6 dígitos para autorizar la réplica de esta incidencia.
                    </p>
                    <input
                      type="text"
                      inputMode="numeric"
                      maxLength={6}
                      value={codigoClaveReplica}
                      onChange={(e) => {
                        setCodigoClaveReplica(e.target.value.replace(/\D/g, ""));
                        setErrorClaveReplica(null);
                      }}
                      onKeyDown={(e) => {
                        if (e.key === "Enter" && codigoClaveReplica.length === 6) {
                          verificarClaveReplicaHandler();
                        }
                      }}
                      placeholder="••••••"
                      disabled={verificandoClaveReplica}
                      autoFocus
                      className="w-full rounded-xl border border-brand-brown/20 bg-white px-4 py-3 text-center font-mono text-2xl font-bold tracking-[0.4em] text-brand-wine outline-none focus:border-brand-wine disabled:opacity-50"
                    />
                    {errorClaveReplica && (
                      <p className="text-xs font-semibold text-red-600">❌ {errorClaveReplica}</p>
                    )}
                  </div>
                )}
              </>
            ) : !esFacturado ? (
              <div className="rounded-lg border border-red-200 bg-red-50 px-3 py-2.5 text-sm font-semibold text-red-700">
                {esRechazoDrivin ? (
                  <>
                    No se puede hacer réplica de este pedido rechazado en Drivin porque NO es de hoy. <br/>
                    <span className="text-xs">Las réplicas solo se permiten el mismo día de la entrega original.</span>
                  </>
                ) : esCancelacionDrivin ? (
                  <>
                    No se puede hacer réplica de este pedido cancelado en Drivin porque NO es de hoy. <br/>
                    <span className="text-xs">Las réplicas solo se permiten el mismo día de la cancelación.</span>
                  </>
                ) : (
                  <>No se puede realizar réplica si el pedido no está facturado.</>
                )}
              </div>
            ) : null
          ) : (
            <div className="rounded-lg border border-brand-brown/10 px-3 py-2">
              <p className="text-[10px] font-bold uppercase tracking-wide text-brand-black">
                Domiciliario (Drivin)
              </p>
              <p className="font-bold text-brand-black">{domiciliarioAsignado || "Esperando asignación…"}</p>
            </div>
          )}

          {drivinEstado === "enviando" && (
            <div className="flex items-center gap-2 rounded-lg border border-brand-brown/15 bg-brand-cream-soft/50 px-3 py-2 text-sm font-semibold text-brand-brown">
              <span className="h-4 w-4 shrink-0 animate-spin rounded-full border-2 border-brand-wine border-t-transparent" />
              Subiendo la réplica {codigoReplica} a Drivin…
            </div>
          )}
          {drivinEstado === "ok" && (
            <div className="flex items-center gap-2 rounded-lg border border-green-200 bg-green-50 px-3 py-2 text-sm font-semibold text-green-700">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" className="h-4 w-4 shrink-0">
                <path strokeLinecap="round" strokeLinejoin="round" d="M4.5 12.75l6 6 9-13.5" />
              </svg>
              Envío exitoso del pedido {codigoReplica} a Drivin.
            </div>
          )}
          {drivinEstado === "error" && (
            <div className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">
              <p className="font-semibold">Error al subir el pedido a Drivin.</p>
              <p className="mt-0.5">Reintenta o genera el Excel (ícono) e inténtalo manual.</p>
              {drivinMsg && (
                <p className="mt-1 break-words text-xs text-red-500/80">{drivinMsg}</p>
              )}
            </div>
          )}
        </div>

        <div className="flex items-center justify-between gap-2 border-t border-brand-brown/10 px-5 py-4">
          {modo === "ver" && esUltima ? (
            <button
              onClick={onQuitar}
              title="Quitar esta réplica"
              className="rounded-xl border border-red-200 px-3 py-2 text-sm font-semibold text-red-600 transition hover:bg-red-50"
            >
              Quitar
            </button>
          ) : (
            <span />
          )}
          <div className="flex gap-2">
            <button
              onClick={onCerrar}
              title={modo === "crear" && drivinEstado === "idle" ? "Cancelar" : "Cerrar"}
              className="rounded-xl border border-brand-brown/15 px-4 py-2 text-sm font-semibold text-brand-brown hover:bg-brand-cream-soft"
            >
              {modo === "crear" && drivinEstado === "idle" ? "Cancelar" : "Cerrar"}
            </button>
            {modo === "crear" ? (
              drivinEstado === "ok" ? (
                <button
                  onClick={onCerrar}
                  title="Listo"
                  className="rounded-xl bg-brand-wine px-4 py-2 text-sm font-semibold text-white hover:bg-brand-wine/90"
                >
                  Listo
                </button>
              ) : drivinEstado === "error" ? (
                <button
                  onClick={enviarDrivin}
                  title="Reintentar el envío a Drivin"
                  className="rounded-xl bg-brand-wine px-4 py-2 text-sm font-semibold text-white hover:bg-brand-wine/90"
                >
                  Reintentar envío
                </button>
              ) : permitirReplica ? (
                <>
                  {/* Si es incidencia Drivin y requiere clave, mostrar verificación. */}
                  {requiereClaveParaReplica && requiereClaveReplica ? (
                    <button
                      onClick={verificarClaveReplicaHandler}
                      disabled={verificandoClaveReplica || codigoClaveReplica.length < 6}
                      title="Verificar clave dinámica"
                      className="inline-flex items-center gap-1.5 rounded-xl bg-orange-600 px-4 py-2 text-sm font-semibold text-white hover:bg-orange-700 disabled:opacity-60"
                    >
                      {verificandoClaveReplica && (
                        <span className="h-4 w-4 animate-spin rounded-full border-2 border-white border-t-transparent" />
                      )}
                      {verificandoClaveReplica ? "Verificando…" : "Verificar clave"}
                    </button>
                  ) : (
                    /* Botón normal de confirmar */
                    <button
                      onClick={confirmar}
                      disabled={drivinEstado === "enviando"}
                      title={requiereClaveParaReplica ? "Confirmar (se pedirá clave dinámica)" : (esDrivin ? "Confirmar la réplica y subirla a Drivin" : "Confirmar y crear la réplica")}
                      className="inline-flex items-center gap-1.5 rounded-xl bg-brand-wine px-4 py-2 text-sm font-semibold text-white hover:bg-brand-wine/90 disabled:opacity-60"
                    >
                      {drivinEstado === "enviando" && (
                        <span className="h-4 w-4 animate-spin rounded-full border-2 border-white border-t-transparent" />
                      )}
                      {drivinEstado === "enviando"
                        ? "Enviando…"
                        : esDrivin
                          ? "Confirmar y subir"
                          : "Confirmar"}
                    </button>
                  )}
                </>
              ) : null
            ) : esDrivin ? (
              <>
                <button
                  onClick={onDescargar}
                  title={`Descargar el Excel de la réplica -${numero} (respaldo)`}
                  aria-label="Descargar Excel de respaldo"
                  className="inline-flex h-10 w-10 items-center justify-center rounded-xl border border-brand-brown/20 text-brand-brown transition hover:bg-brand-cream-soft"
                >
                  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" className="h-5 w-5">
                    <path strokeLinecap="round" strokeLinejoin="round" d="M3 16.5v2.25A2.25 2.25 0 0 0 5.25 21h13.5A2.25 2.25 0 0 0 21 18.75V16.5M16.5 12 12 16.5m0 0L7.5 12m4.5 4.5V3" />
                  </svg>
                </button>
                {yaEnviado ? (
                  <span className="inline-flex items-center gap-1.5 rounded-xl border border-green-200 bg-green-50 px-4 py-2 text-sm font-semibold text-green-700">
                    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" className="h-4 w-4">
                      <path strokeLinecap="round" strokeLinejoin="round" d="M4.5 12.75l6 6 9-13.5" />
                    </svg>
                    Ya enviado a Drivin
                  </span>
                ) : (
                  <button
                    onClick={enviarDrivin}
                    disabled={drivinEstado === "enviando"}
                    title={`Enviar la réplica -${numero} directamente a Drivin`}
                    className="inline-flex items-center gap-1.5 rounded-xl bg-brand-wine px-4 py-2 text-sm font-semibold text-white transition hover:bg-brand-wine/90 disabled:opacity-60"
                  >
                    {drivinEstado === "enviando" ? (
                      <span className="h-4 w-4 animate-spin rounded-full border-2 border-white border-t-transparent" />
                    ) : (
                      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" className="h-4 w-4">
                        <path strokeLinecap="round" strokeLinejoin="round" d="M6 12 3.269 3.125A59.769 59.769 0 0 1 21.485 12 59.768 59.768 0 0 1 3.27 20.875L5.999 12Zm0 0h7.5" />
                      </svg>
                    )}
                    Enviar a Drivin
                  </button>
                )}
              </>
            ) : (
              <button
                onClick={onDescargar}
                title={`Descargar el Excel de la réplica -${numero}`}
                className="inline-flex items-center gap-1.5 rounded-xl bg-brand-wine px-4 py-2 text-sm font-semibold text-white hover:bg-brand-wine/90"
              >
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" className="h-4 w-4">
                  <path strokeLinecap="round" strokeLinejoin="round" d="M3 16.5v2.25A2.25 2.25 0 0 0 5.25 21h13.5A2.25 2.25 0 0 0 21 18.75V16.5M16.5 12 12 16.5m0 0L7.5 12m4.5 4.5V3" />
                </svg>
                Excel -{numero}
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
