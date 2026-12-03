"use client";

import { useCallback, useEffect, useId, useMemo, useRef, useState } from "react";
import { usePathname } from "next/navigation";
import { CheckCircle2, ChevronDown, Clock3, History, Package, Pencil, Plus, RefreshCw, Search, Send, Truck, XCircle } from "lucide-react";
import { EmptyState, ErrorBanner, fieldClass, IconAction, Metric, PageHeader, primaryClass, secondaryClass, tableClass } from "@/components/RunErrandsUI";
import { getUsuario } from "@/lib/auth";
import { puedeAccion } from "@/lib/permisos";
import { ApiError } from "@/lib/api";
import {
  getPedidos, crearPedidosLote, actualizarPedido, cambiarEstadoPedido, reenviarDrivin, syncDrivin, syncDrivinAutomatico,
  getClientes, getPuntosVenta, getDomiciliarios, getEsquemasDrivin, esquemaParaPunto,
  type Pedido, type Cliente, type PuntoVenta, type Domiciliario, type EsquemaDrivin,
} from "@/lib/runErrandsApi";

const ESTADOS = ["REVISADO", "EN_PROCESO", "ENTREGADO", "CANCELADO"];
const fechaBogota = (dias = 0) => new Date(Date.now() - dias * 86400000).toLocaleDateString("en-CA", { timeZone: "America/Bogota" });
function proximaHoraBogota() {
  const partes = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Bogota", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).formatToParts(new Date(Date.now() + 5 * 60 * 1000));
  const valor = (tipo: string) => partes.find((parte) => parte.type === tipo)?.value ?? "00";
  return { fecha: `${valor("year")}-${valor("month")}-${valor("day")}`, hora: `${valor("hour")}:${valor("minute")}` };
}
const LABEL_ESTADO: Record<string, string> = { REVISADO: "Revisado", EN_PROCESO: "En proceso", ENTREGADO: "Entregado", CANCELADO: "Cancelado" };

const ESTADO_COLOR: Record<string, string> = {
  REVISADO: "bg-sky-50 text-sky-700",
  EN_PROCESO: "bg-amber-50 text-amber-700",
  ENTREGADO: "bg-emerald-50 text-emerald-700",
  CANCELADO: "bg-rose-50 text-rose-700",
};

interface FilaForm {
  clienteId: string;
  puntoVentaId: string;
  domiciliarioId: string;
  kilos: string;
  observaciones: string;
  schemaName: string;
  posterior: boolean;
  fechaEnvioDrivin: string;
  horaEnvioDrivin: string;
}
const FILA_VACIA: FilaForm = { clienteId: "", puntoVentaId: "", domiciliarioId: "", kilos: "1", observaciones: "", schemaName: "", posterior: false, fechaEnvioDrivin: "", horaEnvioDrivin: "" };

export default function PedidosPage() {
  const pathname = usePathname();
  const esHistorico = pathname.endsWith("/historicos");
  const esDespacho = pathname.endsWith("/despacho");
  const usuario = getUsuario();
  const puedeEditar = puedeAccion(usuario, "run_errands.editar");
  const [items, setItems] = useState<Pedido[]>([]);
  const [clientes, setClientes] = useState<Cliente[]>([]);
  const [pdvs, setPdvs] = useState<PuntoVenta[]>([]);
  const [domiciliarios, setDomiciliarios] = useState<Domiciliario[]>([]);
  const [esquemas, setEsquemas] = useState<EsquemaDrivin[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [filtroEstado, setFiltroEstado] = useState("");
  const [sincronizando, setSincronizando] = useState(false);
  const [ultimaConsultaDrivin, setUltimaConsultaDrivin] = useState<Date | null>(null);
  const [errorSincronizacion, setErrorSincronizacion] = useState<string | null>(null);
  const [modalAbierto, setModalAbierto] = useState(false);
  const [editando, setEditando] = useState<Pedido | null>(null);
  const [buscar, setBuscar] = useState("");
  const [puntoFiltro, setPuntoFiltro] = useState("");
  const [desde, setDesde] = useState(() => fechaBogota(6));
  const [hasta, setHasta] = useState(() => fechaBogota());
  const [aviso, setAviso] = useState<string | null>(null);
  const cargaActual = useRef(0);
  const sincronizacionEnCurso = useRef(false);

  function cargarListas() {
    Promise.all([getClientes("", false), getPuntosVenta(false), getDomiciliarios({}), getEsquemasDrivin()])
      .then(([c, p, d, e]) => { setClientes(c); setPdvs(p); setDomiciliarios(d); setEsquemas(e); })
      .catch((e) => setError(e instanceof Error ? e.message : "No se pudieron cargar las listas."));
  }

  const cargarPedidos = useCallback(async (silencioso = false) => {
    const carga = ++cargaActual.current;
    if (!silencioso) setLoading(true);
    try {
      if (desde && hasta && desde > hasta) throw new Error("La fecha inicial no puede ser posterior a la final.");
      const resultado = await getPedidos({ estado: filtroEstado || undefined, desde: desde || undefined, hasta: hasta || undefined });
      if (carga === cargaActual.current) { setItems(resultado); if (!silencioso) setError(null); }
    } catch (e) {
      if (carga === cargaActual.current) setError(e instanceof Error ? e.message : "No se pudieron cargar los mandados.");
    } finally {
      if (carga === cargaActual.current) setLoading(false);
    }
  }, [filtroEstado, desde, hasta]);
  const cargarPedidosActual = useRef(cargarPedidos);
  useEffect(() => { cargarPedidosActual.current = cargarPedidos; }, [cargarPedidos]);

  useEffect(() => { cargarListas(); }, []);
  useEffect(() => {
    const inicial = setTimeout(() => void cargarPedidos(), 0);
    const intervalo = setInterval(() => {
      if (document.visibilityState === "visible" && !sincronizacionEnCurso.current) void cargarPedidos(true);
    }, 30000);
    return () => { cargaActual.current++; clearTimeout(inicial); clearInterval(intervalo); };
  }, [cargarPedidos]);
  useEffect(() => {
    const busqueda = new URLSearchParams(window.location.search).get("buscar");
    const inicial = setTimeout(() => { if (busqueda) setBuscar(busqueda); }, 0);
    return () => clearTimeout(inicial);
  }, []);
  const visibles = items.filter((pedido) => {
    if (esHistorico && !["approved", "rejected"].includes(pedido.drivinEstadoEntrega ?? "")) return false;
    if (puntoFiltro && pedido.puntoVentaId !== puntoFiltro) return false;
    const texto = [pedido.numeroPedido, pedido.cliente?.nombre, pedido.cliente?.direccion, pedido.domiciliario?.nombre].join(" ").toLowerCase();
    return texto.includes(buscar.trim().toLowerCase());
  });

  function abrirCrear() {
    setEditando(null);
    setModalAbierto(true);
  }

  function abrirEditar(p: Pedido) {
    setEditando(p);
    setModalAbierto(true);
  }

  async function cambiarEstado(p: Pedido, estado: string) {
    try { await cambiarEstadoPedido(p.id, estado); await cargarPedidos(); }
    catch (e) { setError(e instanceof Error ? e.message : "No se pudo cambiar el estado."); }
  }

  async function cancelar(p: Pedido) {
    if (!confirm(`¿Cancelar el mandado ${p.numeroPedido}? Si ya se envió a Drivin, también se intentará cancelar allá.`)) return;
    await cambiarEstado(p, "CANCELADO");
  }

  async function reintentar(p: Pedido) {
    try { await reenviarDrivin(p.id); await cargarPedidos(); }
    catch (e) { setError(e instanceof Error ? e.message : "No se pudo reenviar a Drivin."); }
  }

  const sincronizar = useCallback(async (automatico = false) => {
    if (sincronizacionEnCurso.current) return;
    if (!desde || !hasta || desde > hasta) { if (!automatico) setError("Selecciona un periodo válido para sincronizar."); return; }
    const cantidad = Math.round((Date.parse(hasta) - Date.parse(desde)) / 86400000) + 1;
    if (!Number.isFinite(cantidad) || cantidad > 31) { if (!automatico) setError("Sincroniza periodos de hasta 31 días."); return; }
    sincronizacionEnCurso.current = true;
    setSincronizando(true);
    setErrorSincronizacion(null);
    if (!automatico) setError(null);
    let actualizados = 0;
    try {
      if (automatico) {
        actualizados = (await syncDrivinAutomatico(desde, hasta)).actualizados;
      } else {
        setAviso("Sincronizando estados con Drivin...");
        actualizados = (await syncDrivin(desde, hasta)).actualizados;
      }
      await cargarPedidosActual.current(automatico);
      setUltimaConsultaDrivin(new Date());
      if (!automatico) setAviso(`${actualizados} mandados actualizados desde Drivin.`);
    } catch (e) {
      await cargarPedidosActual.current(automatico);
      if (!automatico) setAviso(actualizados ? `${actualizados} mandados actualizados antes de la interrupción.` : null);
      setErrorSincronizacion(e instanceof Error ? e.message : "No se pudo sincronizar con Drivin");
    } finally {
      sincronizacionEnCurso.current = false;
      setSincronizando(false);
    }
  }, [desde, hasta]);

  useEffect(() => {
    if (esHistorico) return;
    const alEstarVisible = () => {
      if (document.visibilityState === "visible") void sincronizar(true);
    };
    const inicial = setTimeout(alEstarVisible, 0);
    const intervalo = setInterval(alEstarVisible, 150 * 1000);
    document.addEventListener("visibilitychange", alEstarVisible);
    return () => { clearTimeout(inicial); clearInterval(intervalo); document.removeEventListener("visibilitychange", alEstarVisible); };
  }, [esHistorico, sincronizar]);

  return (
    <div className="mx-auto max-w-[1500px] pb-6">
      <PageHeader title={esHistorico ? "Históricos" : esDespacho ? "Despacho" : "Run-Errands"} icon={esHistorico ? <History className="h-6 w-6" /> : esDespacho ? <Truck className="h-6 w-6" /> : <Package className="h-6 w-6" />}>
          <IconAction label="Actualizar listado" onClick={() => void cargarPedidos()} disabled={loading}><RefreshCw className={`h-4 w-4 ${loading ? "animate-spin" : ""}`} /></IconAction>
          {puedeEditar && (
            <button onClick={() => void sincronizar()} disabled={sincronizando} className={secondaryClass}>
              <RefreshCw className={`h-4 w-4 ${sincronizando ? "animate-spin" : ""}`} />
              {sincronizando ? "Sincronizando…" : "Sincronizar con Drivin"}
            </button>
          )}
          {puedeEditar && !esHistorico && !esDespacho && (
            <button onClick={abrirCrear} className={primaryClass}>
              <Plus className="h-4 w-4" />Nuevo mandado
            </button>
          )}
      </PageHeader>

      <ErrorBanner message={error} />
      <ErrorBanner message={errorSincronizacion} />
      {!esHistorico && (sincronizando || ultimaConsultaDrivin) && <p role="status" className="mb-3 inline-flex items-center gap-2 text-xs font-medium text-brand-black/60"><RefreshCw className={`h-3.5 w-3.5 ${sincronizando ? "animate-spin text-brand-wine" : "text-emerald-700"}`} />{sincronizando ? "Actualizando estados de Drivin..." : `Última consulta a Drivin: ${ultimaConsultaDrivin?.toLocaleTimeString("es-CO", { hour: "2-digit", minute: "2-digit", second: "2-digit" })}`}</p>}
      {aviso && <p role="status" className="mb-4 rounded-lg border border-sky-200 bg-sky-50 px-4 py-3 text-sm text-sky-800">{aviso}</p>}
      {!esHistorico && desde && hasta && (Date.parse(hasta) - Date.parse(desde)) / 86400000 + 1 > 31 && <p role="status" className="mb-4 text-xs text-amber-700">La actualización automática de Drivin requiere un periodo de hasta 31 días.</p>}
      <div className="mb-6 grid grid-cols-2 gap-3 xl:grid-cols-4"><Metric title="Resultados" value={visibles.length} icon={<Package className="h-5 w-5" />} /><Metric title="Pendientes en Drivin" value={visibles.filter((p) => !['approved', 'rejected'].includes(p.drivinEstadoEntrega ?? '')).length} icon={<Clock3 className="h-5 w-5" />} tone="amber" /><Metric title="Entregados confirmados" value={visibles.filter((p) => p.drivinEstadoEntrega === 'approved').length} icon={<CheckCircle2 className="h-5 w-5" />} tone="green" /><Metric title="Rechazados" value={visibles.filter((p) => p.drivinEstadoEntrega === 'rejected').length} icon={<XCircle className="h-5 w-5" />} tone="red" /></div>

      <div className="mt-4 flex flex-wrap gap-2">
        <div className="relative min-w-[180px] flex-1"><Search className="absolute left-3 top-3 h-4 w-4 text-brand-black/40" /><input aria-label="Buscar Run-Errands" placeholder="Número, cliente o dirección..." value={buscar} onChange={(e) => setBuscar(e.target.value)} className={`${fieldClass} w-full pl-9`} /></div>
        <label className="flex items-center gap-2 text-xs text-brand-black/60">Desde<input aria-label="Desde" type="date" value={desde} max={hasta || undefined} onChange={(e) => setDesde(e.target.value)} className={fieldClass} /></label>
        <label className="flex items-center gap-2 text-xs text-brand-black/60">Hasta<input aria-label="Hasta" type="date" value={hasta} min={desde || undefined} onChange={(e) => setHasta(e.target.value)} className={fieldClass} /></label>
        <select aria-label="Filtrar por punto" value={puntoFiltro} onChange={(e) => setPuntoFiltro(e.target.value)} className={fieldClass}>
          <option value="">Todos los puntos</option>
          {pdvs.map((punto) => <option key={punto.id} value={punto.id}>{punto.nombre}</option>)}
        </select>
        <select aria-label="Filtrar por estado" value={filtroEstado} onChange={(e) => setFiltroEstado(e.target.value)} className={fieldClass}>
          <option value="">Todos los estados</option>
          {ESTADOS.map((e) => <option key={e} value={e}>{LABEL_ESTADO[e]}</option>)}
        </select>
      </div>

      <div className="mt-4 overflow-x-auto rounded-lg border border-brand-brown/10 bg-white">
        {loading ? (
          <div className="p-6 text-center text-sm text-brand-black/50">Cargando…</div>
        ) : visibles.length === 0 ? (
          <EmptyState text={esHistorico ? "No hay cierres confirmados en este periodo." : "No hay mandados para estos filtros."} />
        ) : (
          <table className={`${tableClass} min-w-[1100px]`}>
            <thead className="bg-brand-cream-soft text-xs font-semibold uppercase tracking-wide text-brand-black/50">
              <tr>
                <th className="px-4 py-2.5">N° Mandado</th>
                <th className="px-4 py-2.5">Cliente</th>
                <th className="px-4 py-2.5">PDV</th>
                <th className="px-4 py-2.5">Domiciliario</th>
                <th className="px-4 py-2.5 text-right">Kg</th>
                <th className="px-4 py-2.5">Estado</th>
                <th className="px-4 py-2.5">Envío a Drivin</th>
                <th className="px-4 py-2.5">Cierre en Drivin</th>
                {puedeEditar && !esHistorico && <th className="px-4 py-2.5" />}
              </tr>
            </thead>
            <tbody className="divide-y divide-brand-brown/10">
              {visibles.map((p) => (
                <tr key={p.id}>
                  <td className="px-4 py-2 font-mono text-xs text-brand-black/70">{p.numeroPedido}</td>
                  <td className="px-4 py-2 font-medium text-brand-black">{p.cliente?.nombre ?? "—"}<p className="mt-1 max-w-56 truncate text-xs font-normal text-brand-black/50" title={p.cliente?.direccion ?? undefined}>{p.cliente?.direccion}</p></td>
                  <td className="px-4 py-2 text-brand-black/70">{p.puntoVenta?.nombre ?? "—"}</td>
                  <td className="px-4 py-2 text-brand-black/70">{p.domiciliario?.nombre ?? "—"}</td>
                  <td className="px-4 py-2 text-right tabular-nums">{p.kilos}</td>
                  <td className="px-4 py-2">
                    {puedeEditar && !esHistorico ? (
                      <select value={p.estado} onChange={(e) => cambiarEstado(p, e.target.value)} className={`rounded-full border-0 px-2 py-0.5 text-xs font-semibold ${ESTADO_COLOR[p.estado] ?? ""}`}>
                        {ESTADOS.map((e) => <option key={e} value={e}>{LABEL_ESTADO[e]}</option>)}
                      </select>
                    ) : (
                      <span className={`rounded-md px-2 py-1 text-xs font-semibold ${ESTADO_COLOR[p.estado] ?? ""}`}>{LABEL_ESTADO[p.estado] ?? p.estado}</span>
                    )}
                  </td>
                  <td className="px-4 py-2">
                    <span
                      title={p.drivinMensajeEnvio ?? ""}
                      className={`rounded-full px-2 py-0.5 text-xs font-semibold ${
                        p.drivinEstadoEnvio === "ENVIADO" ? "bg-sky-50 text-sky-700" : p.drivinEstadoEnvio === "ERROR" ? "bg-rose-50 text-rose-700" : p.drivinEstadoEnvio === "PROGRAMADO" ? "bg-amber-50 text-amber-800" : p.drivinEstadoEnvio === "ENVIANDO" ? "bg-blue-50 text-blue-700" : "bg-brand-black/5 text-brand-black/50"
                      }`}
                    >
                      {p.drivinEstadoEnvio === "PROGRAMADO" ? "En espera" : p.drivinEstadoEnvio === "ENVIANDO" ? "Enviando…" : p.drivinEstadoEnvio}
                    </span>
                    {p.drivinEstadoEnvio === "PROGRAMADO" && p.programadoDrivinEn && <p className="mt-1 whitespace-nowrap text-xs text-amber-800">{new Date(p.programadoDrivinEn).toLocaleString("es-CO", { timeZone: "America/Bogota", day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit" })}</p>}
                  </td>
                  <td className="px-4 py-2">
                    <span className={`inline-block rounded-md px-2 py-1 text-xs font-semibold ${["approved", "rejected"].includes(p.drivinEstadoEntrega ?? "") ? "bg-emerald-50 text-emerald-800" : "bg-amber-50 text-amber-800"}`}>
                      {p.drivinEstadoEntrega === "approved" ? "Cerrado: entregado" : p.drivinEstadoEntrega === "rejected" ? "Cerrado: rechazado" : p.drivinEstadoEntrega === "in-transit" ? "Pendiente: en ruta" : p.drivinEstadoEntrega === "partial" ? "Pendiente: entrega parcial" : p.drivinEstadoEntrega === "pending" ? "Pendiente" : "Sin confirmar"}
                    </span>
                    {p.drivinMotivoEntrega && <p className="mt-1 text-xs text-brand-black">{p.drivinMotivoEntrega}</p>}
                    {p.drivinSyncAt && <p className="mt-1 text-xs text-brand-black/60">{new Date(p.drivinSyncAt).toLocaleString("es-CO")}</p>}
                  </td>
                  {puedeEditar && !esHistorico && (
                    <td className="px-4 py-2">
                      <div className="flex items-center justify-end gap-1 whitespace-nowrap">
                        {p.drivinEstadoEnvio === "ERROR" && (
                          <IconAction label={`Reenviar ${p.numeroPedido} a Drivin`} onClick={() => void reintentar(p)}><Send className="h-4 w-4" /></IconAction>
                        )}
                        <IconAction label={`Editar ${p.numeroPedido}`} onClick={() => abrirEditar(p)}><Pencil className="h-4 w-4" /></IconAction>
                        {p.estado !== "CANCELADO" && p.estado !== "ENTREGADO" && (
                          <IconAction label={`Cancelar ${p.numeroPedido}`} danger onClick={() => void cancelar(p)}><XCircle className="h-4 w-4" /></IconAction>
                        )}
                      </div>
                    </td>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>

      {modalAbierto && puedeEditar && (
        <ModalPedido
          clientes={clientes}
          pdvs={pdvs}
          domiciliarios={domiciliarios}
          esquemas={esquemas}
          editando={editando}
          onCerrar={() => setModalAbierto(false)}
          onGuardado={() => { setModalAbierto(false); cargarPedidos(); }}
        />
      )}
    </div>
  );
}

function SelectorBuscable({
  etiqueta,
  opciones,
  value,
  onChange,
  placeholder,
}: {
  etiqueta: string;
  opciones: { value: string; label: string; busqueda?: string }[];
  value: string;
  onChange: (id: string) => void;
  placeholder: string;
}) {
  const id = useId();
  const inputRef = useRef<HTMLInputElement>(null);
  const [busqueda, setBusqueda] = useState("");
  const [abierto, setAbierto] = useState(false);
  const [indice, setIndice] = useState(-1);
  const seleccionado = opciones.find((opcion) => opcion.value === value);
  const normalizar = (texto: string) => texto.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
  const coincidencias = opciones.filter((opcion) => normalizar(`${opcion.label} ${opcion.busqueda ?? ""}`).includes(normalizar(busqueda.trim()))).slice(0, 50);
  const filtrados = value && !busqueda.trim() ? [...coincidencias, { value: "", label: "Quitar selección" }] : coincidencias;
  const elegir = (idOpcion: string) => { onChange(idOpcion); setBusqueda(""); setIndice(-1); setAbierto(false); };
  useEffect(() => {
    if (abierto && indice >= 0) document.getElementById(`${id}-opcion-${indice}`)?.scrollIntoView({ block: "nearest" });
  }, [abierto, id, indice]);

  return (
    <div className="relative">
      <input
        ref={inputRef}
        role="combobox"
        aria-label={etiqueta}
        aria-autocomplete="list"
        aria-expanded={abierto}
        aria-controls={`${id}-lista`}
        aria-activedescendant={abierto && indice >= 0 && filtrados[indice] ? `${id}-opcion-${indice}` : undefined}
        value={abierto ? busqueda : seleccionado?.label ?? ""}
        onChange={(e) => { setBusqueda(e.target.value); setIndice(-1); setAbierto(true); }}
        onFocus={() => { setBusqueda(""); setIndice(-1); setAbierto(true); }}
        onBlur={() => { setAbierto(false); setIndice(-1); }}
        onKeyDown={(e) => {
          if (e.key === "ArrowDown") { e.preventDefault(); setAbierto(true); setIndice((actual) => Math.min(actual + 1, filtrados.length - 1)); }
          else if (e.key === "ArrowUp") { e.preventDefault(); setIndice((actual) => Math.max(actual - 1, 0)); }
          else if (e.key === "Enter" && abierto && filtrados.length) { e.preventDefault(); elegir(filtrados[indice < 0 ? 0 : indice].value); }
          else if (e.key === "Escape" && abierto) { e.preventDefault(); e.stopPropagation(); setAbierto(false); }
        }}
        placeholder={placeholder}
        className="w-full rounded-xl border border-brand-brown/20 px-3 py-2 pr-9 text-sm outline-none focus:border-brand-amber"
      />
      <button type="button" aria-label={`${abierto ? "Cerrar" : "Abrir"} ${etiqueta.toLowerCase()}`} onMouseDown={(e) => e.preventDefault()} onClick={() => { if (abierto) setAbierto(false); else { setBusqueda(""); setIndice(-1); setAbierto(true); inputRef.current?.focus(); } }} className="absolute inset-y-0 right-0 flex w-9 items-center justify-center text-brand-black/55"><ChevronDown className="h-4 w-4" /></button>
      {abierto && (
        <div
          onMouseDown={(e) => e.preventDefault()}
          id={`${id}-lista`}
          role="listbox"
          aria-label={etiqueta}
          className="absolute z-30 mt-1 max-h-56 w-full overflow-y-auto rounded-xl border border-brand-brown/20 bg-white shadow-lg"
        >
          {filtrados.length === 0 ? (
            <div className="px-3 py-2 text-sm text-brand-black/40">Sin resultados.</div>
          ) : (
            filtrados.map((opcion, posicion) => (
              <button
                key={opcion.value}
                id={`${id}-opcion-${posicion}`}
                type="button"
                role="option"
                aria-selected={opcion.value === value}
                onMouseEnter={() => setIndice(posicion)}
                onClick={() => elegir(opcion.value)}
                className={`block w-full px-3 py-2 text-left text-sm ${posicion === indice ? "bg-brand-cream-soft" : "hover:bg-brand-cream-soft"}`}
              >
                <span className="font-medium text-brand-black">{opcion.label}</span>
              </button>
            ))
          )}
        </div>
      )}
    </div>
  );
}

/**
 * Modal de pedido: si `editando` viene con datos, edita ese pedido solo. Si no,
 * permite ir "Añadiendo y siguiendo" varios mandados a una cola y guardarlos
 * (y enviarlos a Drivin) todos juntos al final.
 */
function ModalPedido({
  clientes,
  pdvs,
  domiciliarios,
  esquemas,
  editando,
  onCerrar,
  onGuardado,
}: {
  clientes: Cliente[];
  pdvs: PuntoVenta[];
  domiciliarios: Domiciliario[];
  esquemas: EsquemaDrivin[];
  editando: Pedido | null;
  onCerrar: () => void;
  onGuardado: () => void;
}) {
  const [form, setForm] = useState<FilaForm>(() =>
    editando
      ? {
          clienteId: editando.clienteId,
          puntoVentaId: editando.puntoVentaId ?? "",
          domiciliarioId: editando.domiciliarioId ?? "",
          kilos: String(editando.kilos ?? 1),
          observaciones: editando.observaciones ?? "",
          schemaName: editando.drivinSchemaName ?? "",
          posterior: false,
          fechaEnvioDrivin: "",
          horaEnvioDrivin: "",
        }
      : FILA_VACIA,
  );
  const [cola, setCola] = useState<FilaForm[]>([]);
  const [guardando, setGuardando] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const clienteSeleccionado = clientes.find((cliente) => cliente.id === form.clienteId);
  const domiciliariosFiltrados = useMemo(
    () => (form.puntoVentaId ? domiciliarios.filter((d) => d.todosLosPuntos || d.puntoVentaId === form.puntoVentaId) : domiciliarios),
    [domiciliarios, form.puntoVentaId],
  );

  function agregarYSeguir() {
    if (!form.clienteId) {
      setError("Elige un cliente para agregar el mandado.");
      return;
    }
    setError(null);
    setCola((prev) => [...prev, form]);
    // Conserva PDV/domiciliario/esquema (suele ser el mismo lote) y limpia el resto.
    setForm((f) => ({ ...FILA_VACIA, puntoVentaId: f.puntoVentaId, domiciliarioId: f.domiciliarioId, schemaName: f.schemaName, posterior: f.posterior, fechaEnvioDrivin: f.fechaEnvioDrivin, horaEnvioDrivin: f.horaEnvioDrivin }));
  }

  function quitarDeCola(idx: number) {
    setCola((prev) => prev.filter((_, i) => i !== idx));
  }

  function nombreCliente(id: string) {
    return clientes.find((c) => c.id === id)?.nombre ?? "—";
  }

  function filaAPayload(f: FilaForm) {
    return {
      clienteId: f.clienteId,
      puntoVentaId: f.puntoVentaId || null,
      domiciliarioId: f.domiciliarioId || null,
      kilos: Number(f.kilos) || 1,
      observaciones: f.observaciones.trim() || undefined,
      schemaName: f.schemaName || undefined,
      posterior: f.posterior,
      fechaEnvioDrivin: f.posterior ? f.fechaEnvioDrivin : undefined,
      horaEnvioDrivin: f.posterior ? f.horaEnvioDrivin : undefined,
    };
  }

  async function guardar() {
    setError(null);
    if (editando) {
      if (!form.clienteId) { setError("Elige un cliente."); return; }
      setGuardando(true);
      try {
        await actualizarPedido(editando.id, {
          clienteId: form.clienteId,
          puntoVentaId: form.puntoVentaId || null,
          domiciliarioId: form.domiciliarioId || null,
          kilos: Number(form.kilos) || 1,
          observaciones: form.observaciones.trim(),
          drivinSchemaName: form.schemaName || undefined,
        });
        onGuardado();
      } catch (e) {
        setError(e instanceof ApiError ? e.message : "No se pudo guardar el mandado");
      } finally {
        setGuardando(false);
      }
      return;
    }
    // Modo creación: la cola + la fila actual (si tiene cliente elegido).
    const filas = [...cola];
    if (form.clienteId) filas.push(form);
    if (filas.length === 0) {
      setError("Agrega al menos un mandado.");
      return;
    }
    const filaPosteriorInvalida = filas.find((fila) => fila.posterior && (!fila.fechaEnvioDrivin || !fila.horaEnvioDrivin || Date.parse(`${fila.fechaEnvioDrivin}T${fila.horaEnvioDrivin}:00-05:00`) <= Date.now()));
    if (filaPosteriorInvalida) {
      setError("Elige una fecha y hora futuras para enviar el mandado posterior a Drivin.");
      return;
    }
    setGuardando(true);
    try {
      await crearPedidosLote(filas.map(filaAPayload));
      onGuardado();
    } catch (e) {
      setError(e instanceof ApiError ? e.message : "No se pudieron guardar los mandados");
    } finally {
      setGuardando(false);
    }
  }

  const totalAGuardar = cola.length + (!editando && form.clienteId ? 1 : 0);
  const posterioresAGuardar = cola.filter((fila) => fila.posterior).length + (!editando && form.clienteId && form.posterior ? 1 : 0);

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4" onClick={onCerrar}>
      <div
        className="max-h-[90vh] w-full max-w-2xl overflow-y-auto rounded-2xl bg-white p-5 shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between">
          <h2 className="font-serif text-xl font-bold text-brand-wine">
            {editando ? `Editar mandado ${editando.numeroPedido}` : "Nuevo mandado"}
          </h2>
          <button onClick={onCerrar} className="text-sm text-brand-black/40 hover:text-brand-black">✕</button>
        </div>

        {error && <div className="mt-3 rounded-xl bg-rose-50 px-4 py-2.5 text-sm text-rose-700">{error}</div>}

        <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div className="sm:col-span-2">
            <label className="mb-1 block text-xs font-semibold text-brand-black/60">Cliente</label>
            <SelectorBuscable etiqueta="Cliente" placeholder="Buscar cliente por nombre o dirección…" opciones={clientes.map((cliente) => ({ value: cliente.id, label: `${cliente.codigo} — ${cliente.nombre}`, busqueda: [cliente.direccion, cliente.barrio, cliente.ciudad].filter(Boolean).join(" ") }))} value={form.clienteId} onChange={(id) => setForm({ ...form, clienteId: id })} />
            {clienteSeleccionado && (
              <dl className="mt-2 flex flex-wrap gap-x-4 gap-y-1.5 rounded-md border border-brand-brown/10 bg-brand-cream-soft/40 px-3 py-2 text-xs">
                <div className="min-w-0"><dt className="inline font-semibold text-brand-black/60">Dirección: </dt><dd className="inline break-words text-brand-black">{clienteSeleccionado.direccion || "Sin dirección registrada"}</dd></div>
                <div className="min-w-0"><dt className="inline font-semibold text-brand-black/60">Barrio: </dt><dd className="inline break-words text-brand-black">{clienteSeleccionado.barrio || "—"}</dd></div>
                <div className="min-w-0"><dt className="inline font-semibold text-brand-black/60">Ciudad: </dt><dd className="inline break-words text-brand-black">{clienteSeleccionado.ciudad || "—"}</dd></div>
                {clienteSeleccionado.referencia && <div className="min-w-0"><dt className="inline font-semibold text-brand-black/60">Referencia: </dt><dd className="inline break-words text-brand-black">{clienteSeleccionado.referencia}</dd></div>}
                {clienteSeleccionado.telefono && <div className="min-w-0"><dt className="inline font-semibold text-brand-black/60">Teléfono: </dt><dd className="inline break-words text-brand-black">{clienteSeleccionado.telefono}</dd></div>}
                {clienteSeleccionado.email && <div className="min-w-0"><dt className="inline font-semibold text-brand-black/60">Correo: </dt><dd className="inline break-words text-brand-black">{clienteSeleccionado.email}</dd></div>}
                {clienteSeleccionado.observaciones && <div className="min-w-0"><dt className="inline font-semibold text-brand-black/60">Observaciones: </dt><dd className="inline break-words text-brand-black">{clienteSeleccionado.observaciones}</dd></div>}
              </dl>
            )}
          </div>
          <div>
            <label className="mb-1 block text-xs font-semibold text-brand-black/60">Punto de venta</label>
            <SelectorBuscable etiqueta="Punto de venta" placeholder="Buscar punto de venta…" opciones={pdvs.map((punto) => ({ value: punto.id, label: punto.nombre }))} value={form.puntoVentaId} onChange={(puntoVentaId) => { const punto = pdvs.find((item) => item.id === puntoVentaId); setForm({ ...form, puntoVentaId, domiciliarioId: "", schemaName: punto ? esquemaParaPunto(punto.nombre, esquemas) : "" }); }} />
          </div>
          <div>
            <label className="mb-1 block text-xs font-semibold text-brand-black/60">Domiciliario</label>
            <SelectorBuscable etiqueta="Domiciliario" placeholder="Buscar domiciliario…" opciones={domiciliariosFiltrados.map((domiciliario) => ({ value: domiciliario.id, label: domiciliario.nombre }))} value={form.domiciliarioId} onChange={(domiciliarioId) => setForm({ ...form, domiciliarioId })} />
          </div>
          <div>
            <label className="mb-1 block text-xs font-semibold text-brand-black/60">Kilos</label>
            <input type="number" step="0.1" min="0.1" placeholder="Kilos" value={form.kilos} onChange={(e) => setForm({ ...form, kilos: e.target.value })} className="w-full rounded-xl border border-brand-brown/20 px-3 py-2 text-sm outline-none focus:border-brand-amber" />
          </div>
          <div>
            <label className="mb-1 block text-xs font-semibold text-brand-black/60">Esquema Drivin</label>
            <SelectorBuscable etiqueta="Esquema Drivin" placeholder="Buscar esquema Drivin…" opciones={esquemas.map((esquema) => ({ value: esquema.name, label: esquema.name, busqueda: esquema.code }))} value={form.schemaName} onChange={(schemaName) => setForm({ ...form, schemaName })} />
            {form.puntoVentaId && !form.schemaName && <p className="mt-1 text-xs text-amber-700">Sin coincidencia única; selecciona un esquema.</p>}
          </div>
          {!editando && <div className="sm:col-span-2 rounded-lg border border-brand-brown/10 bg-brand-cream-soft/40 p-3">
            <div className="flex flex-wrap items-center gap-x-5 gap-y-3">
              <div className="flex items-center gap-3">
                <span className="text-sm font-semibold text-brand-black">Mandado posterior</span>
                <button type="button" role="switch" aria-label="Mandado posterior" aria-checked={form.posterior} onClick={() => { const siguiente = !form.posterior; const programacion = siguiente ? proximaHoraBogota() : { fecha: "", hora: "" }; setForm({ ...form, posterior: siguiente, fechaEnvioDrivin: siguiente ? programacion.fecha : "", horaEnvioDrivin: siguiente ? programacion.hora : "" }); }} className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors ${form.posterior ? "bg-brand-wine" : "bg-brand-black/20"}`}>
                  <span className={`inline-block h-5 w-5 rounded-full bg-white shadow transition-transform ${form.posterior ? "translate-x-[22px]" : "translate-x-0.5"}`} />
                </button>
                <span className="text-xs font-medium text-brand-black/55">{form.posterior ? "Sí" : "No"}</span>
              </div>
              {form.posterior && <>
                <label className="flex flex-col gap-1 text-xs font-semibold text-brand-black/65">Fecha del run<input aria-label="Fecha del run" type="date" min={fechaBogota()} value={form.fechaEnvioDrivin} onChange={(e) => setForm({ ...form, fechaEnvioDrivin: e.target.value })} className="h-9 rounded-lg border border-brand-brown/20 bg-white px-2 text-sm font-normal text-brand-black outline-none focus:border-brand-amber" /></label>
                <label className="flex flex-col gap-1 text-xs font-semibold text-brand-black/65">Hora del run<input aria-label="Hora del run" type="time" min={form.fechaEnvioDrivin === fechaBogota() ? proximaHoraBogota().hora : undefined} value={form.horaEnvioDrivin} onChange={(e) => setForm({ ...form, horaEnvioDrivin: e.target.value })} className="h-9 rounded-lg border border-brand-brown/20 bg-white px-2 text-sm font-normal text-brand-black outline-none focus:border-brand-amber" /></label>
              </>}
            </div>
            {form.posterior && <p className="mt-2 text-xs text-brand-black/55">Quedará en espera y se enviará automáticamente a Drivin cuando llegue la fecha y hora indicadas (hora de Bogotá).</p>}
          </div>}
          <div className="sm:col-span-2">
            <label className="mb-1 block text-xs font-semibold text-brand-black/60">Observaciones</label>
            <input placeholder="Observaciones (opcional)" value={form.observaciones} onChange={(e) => setForm({ ...form, observaciones: e.target.value })} className="w-full rounded-xl border border-brand-brown/20 px-3 py-2 text-sm outline-none focus:border-brand-amber" />
          </div>
        </div>

        {!editando && (
          <>
            <div className="mt-3 flex justify-end">
              <button onClick={agregarYSeguir} className="rounded-xl border border-brand-amber px-4 py-2 text-sm font-semibold text-brand-amber hover:bg-brand-amber/5">
                Añadir y seguir
              </button>
            </div>
            {cola.length > 0 && (
              <div className="mt-3 rounded-xl border border-brand-brown/10 bg-brand-cream-soft/40 p-3">
                <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-brand-black/50">
                  En la cola ({cola.length})
                </p>
                <ul className="space-y-1.5">
                  {cola.map((f, i) => (
                    <li key={i} className="flex items-center justify-between gap-2 rounded-lg bg-white px-3 py-1.5 text-sm">
                      <span className="truncate">{nombreCliente(f.clienteId)} · {f.kilos} kg{f.posterior ? ` · Posterior ${f.fechaEnvioDrivin} ${f.horaEnvioDrivin}` : ""}</span>
                      <button onClick={() => quitarDeCola(i)} className="shrink-0 text-xs font-medium text-rose-600 hover:underline">Quitar</button>
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </>
        )}

        <div className="mt-4 flex justify-end gap-2 border-t border-brand-brown/10 pt-4">
          <button onClick={onCerrar} className="rounded-xl border border-brand-brown/20 px-4 py-2 text-sm font-medium">Cancelar</button>
          <button onClick={guardar} disabled={guardando} className="rounded-xl bg-brand-amber px-4 py-2 text-sm font-semibold text-white disabled:opacity-50">
            {guardando
              ? "Guardando…"
              : editando
                ? "Guardar cambios"
                : posterioresAGuardar > 0 && posterioresAGuardar === totalAGuardar
                  ? `Programar ${totalAGuardar} ${totalAGuardar === 1 ? "mandado" : "mandados"}`
                  : posterioresAGuardar > 0
                    ? `Crear ${totalAGuardar} mandados (${posterioresAGuardar} programados)`
                    : totalAGuardar > 1
                  ? `Guardar ${totalAGuardar} y enviar a Drivin`
                  : "Crear y enviar a Drivin"}
          </button>
        </div>
      </div>
    </div>
  );
}

