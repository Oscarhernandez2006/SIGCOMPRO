"use client";

import { useEffect, useState, type ReactNode } from "react";
import Link from "next/link";
import { Activity, ArrowUpRight, CheckCircle2, Clock3, MapPin, Package, RefreshCw, Scale, Send, ShieldAlert, Truck, UserRound, Users, XCircle } from "lucide-react";
import { getDashboardRunErrands, getPuntosVenta, type DashboardRunErrands, type PuntoVenta } from "@/lib/runErrandsApi";
import { EmptyState, ErrorBanner, tableClass } from "@/components/RunErrandsUI";

const fecha = (dias = 0) => new Date(Date.now() - dias * 86400000).toLocaleDateString("en-CA", { timeZone: "America/Bogota" });
const etiquetas: Record<string, string> = { REVISADO: "Revisado", EN_PROCESO: "En proceso", ENTREGADO: "Entregado", CANCELADO: "Cancelado", approved: "Entregado", rejected: "Rechazado", pending: "Pendiente", "in-transit": "En ruta", partial: "Entrega parcial", "sin confirmar": "Sin confirmar" };
const colores = ["#7b1e3b", "#0284c7", "#059669", "#d97706", "#e11d48", "#0d9488"];

function TituloSeccion({ children, detalle }: { children: ReactNode; detalle?: string }) {
  return <div className="mb-4 flex flex-wrap items-end justify-between gap-2"><h2 className="border-l-[3px] border-brand-wine pl-3 font-serif text-lg font-bold text-brand-black">{children}</h2>{detalle && <p className="text-xs text-brand-black/55">{detalle}</p>}</div>;
}

function Indicador({ titulo, valor, detalle, icono, tono }: { titulo: string; valor: string | number; detalle: string; icono: ReactNode; tono: "wine" | "green" | "amber" | "blue" }) {
  const estilos = { wine: "border-t-brand-wine bg-brand-wine/10 text-brand-wine", green: "border-t-emerald-600 bg-emerald-50 text-emerald-700", amber: "border-t-amber-500 bg-amber-50 text-amber-700", blue: "border-t-sky-600 bg-sky-50 text-sky-700" };
  return <article className={`min-w-0 rounded-lg border border-brand-brown/10 border-t-[3px] bg-white px-3 py-2.5 shadow-sm ${estilos[tono].split(" ")[0]}`}><div className="flex items-start justify-between gap-2"><div className="min-w-0"><p className="text-xs font-semibold text-brand-black/60">{titulo}</p><p className="mt-1 break-words font-display text-2xl font-extrabold tabular-nums leading-tight text-brand-black sm:text-3xl">{valor}</p></div><span className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-md ${estilos[tono].split(" ").slice(1).join(" ")}`}>{icono}</span></div><p className="mt-1 text-xs text-brand-black/60">{detalle}</p></article>;
}

function ResumenEntrega({ titulo, valor, total, color, detalle }: { titulo: string; valor: number; total: number; color: string; detalle: string }) {
  const porcentaje = total ? Math.min(100, valor / total * 100) : 0;
  return <div className="min-w-0 border-l-2 border-brand-brown/10 pl-4"><p className="text-xs font-semibold text-brand-black/60">{titulo}</p><p className="mt-2 font-display text-2xl font-extrabold tabular-nums text-brand-black">{valor.toLocaleString("es-CO")} <span className="text-sm font-medium text-brand-black/45">/ {total.toLocaleString("es-CO")}</span></p><p className="mt-1 text-xs text-brand-black/55">{porcentaje.toFixed(1)}% · {detalle}</p><div className="mt-3 h-2 overflow-hidden rounded-full bg-brand-brown/10"><div className="h-full rounded-full" style={{ width: `${porcentaje}%`, backgroundColor: color }} /></div></div>;
}

function Ranking({ title, items, total }: { title: string; items: { label: string; value: number }[]; total: number }) {
  const max = Math.max(1, ...items.map((item) => item.value));
  return <section className="min-w-0"><TituloSeccion detalle="Participación en el periodo">{title}</TituloSeccion>
    {!items.length ? <EmptyState /> : <div className="space-y-3">{items.slice(0, 8).map((item, index) => <div key={item.label} className="grid grid-cols-[1.5rem_minmax(0,1fr)_auto] items-center gap-x-3 gap-y-1.5"><span className="flex h-6 w-6 items-center justify-center rounded-md bg-brand-wine/5 text-[10px] font-bold text-brand-wine">{index + 1}</span><span className="truncate text-sm font-medium text-brand-black/80" title={item.label}>{etiquetas[item.label] ?? item.label}</span><span className="text-xs font-bold tabular-nums text-brand-black">{item.value.toLocaleString("es-CO")} <span className="ml-1 font-normal text-brand-black/45">{total ? Math.round(item.value / total * 100) : 0}%</span></span><div className="col-start-2 col-end-4 h-2 overflow-hidden rounded-full bg-brand-brown/10"><div className="h-full rounded-full" style={{ width: `${item.value / max * 100}%`, background: colores[index % colores.length] }} /></div></div>)}</div>}
  </section>;
}

export default function DashboardRunErrandsPage() {
  const [data, setData] = useState<DashboardRunErrands | null>(null);
  const [pdvs, setPdvs] = useState<PuntoVenta[]>([]);
  const [desde, setDesde] = useState(() => fecha(6));
  const [hasta, setHasta] = useState(() => fecha());
  const [pdv, setPdv] = useState("");
  const [revision, setRevision] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => { getPuntosVenta(true).then(setPdvs).catch(() => undefined); }, []);
  useEffect(() => {
    let activo = true;
    getDashboardRunErrands(desde || undefined, hasta || undefined, pdv || undefined)
      .then((resultado) => { if (activo) { setData(resultado); setError(null); } })
      .catch((e) => { if (activo) setError(e instanceof Error ? e.message : "No se pudo cargar el dashboard."); })
      .finally(() => { if (activo) setLoading(false); });
    return () => { activo = false; };
  }, [desde, hasta, pdv, revision]);
  function periodo(dias: number) { setLoading(true); setDesde(fecha(dias - 1)); setHasta(fecha()); setRevision((value) => value + 1); }
  const maxDia = Math.max(1, ...(data?.porDia ?? []).map((dia) => dia.value));
  const cierres = (data?.entregadosDrivin ?? 0) + (data?.rechazadosDrivin ?? 0);
  const periodoActivo = (dias: number) => desde === fecha(dias - 1) && hasta === fecha();

  return <div className="mx-auto max-w-[1500px] pb-6">
    <header className="mb-7 overflow-hidden rounded-lg bg-brand-wine text-white shadow-sm">
      <div className="flex flex-col gap-4 px-5 py-4 sm:px-6 xl:flex-row xl:items-start xl:justify-between">
        <div className="min-w-0 xl:max-w-64"><p className="text-xs font-bold uppercase text-brand-gold">Run Errands · Operación</p><h1 className="mt-1 font-display text-3xl font-extrabold">Dashboard</h1><p className="mt-1 text-sm text-white/75">Seguimiento de mandados y entregas de <strong className="text-white">{pdv ? pdvs.find((punto) => punto.id === pdv)?.nombre ?? "punto seleccionado" : "todos los puntos"}</strong></p></div>
        <div className="min-w-0 xl:flex-1">
          <div className="flex items-center justify-end gap-2"><Link href="/run-errands/pedidos" className="inline-flex items-center gap-1.5 rounded-md border border-white/25 px-3 py-2 text-xs font-semibold text-white hover:bg-white/10">Ver mandados <ArrowUpRight className="h-4 w-4" /></Link><button type="button" title="Actualizar dashboard" aria-label="Actualizar dashboard" onClick={() => { setLoading(true); setRevision((value) => value + 1); }} disabled={loading} className="rounded-md border border-white/25 p-2 text-white hover:bg-white/10 disabled:opacity-50"><RefreshCw className={`h-4 w-4 ${loading ? "animate-spin" : ""}`} /></button></div>
          <div className="mt-3 flex flex-wrap items-end gap-3 xl:justify-end">
        <label className="flex flex-col gap-1.5 text-[11px] font-semibold uppercase text-white/70">Punto de venta<select aria-label="Punto de venta" value={pdv} onChange={(e) => { setLoading(true); setPdv(e.target.value); }} className="h-9 min-w-40 max-w-56 rounded-md border border-white/25 bg-white/10 px-3 text-sm font-medium normal-case text-white outline-none focus:border-brand-gold [&>option]:text-brand-black"><option value="">Todos los puntos</option>{pdvs.map((punto) => <option key={punto.id} value={punto.id}>{punto.nombre}</option>)}</select></label>
        <div className="flex flex-col gap-1.5 text-[11px] font-semibold uppercase text-white/70">Periodo<div className="inline-flex h-9 rounded-md border border-white/25 bg-white/10 p-0.5" role="group" aria-label="Periodo">{[1, 7, 30].map((dias) => <button key={dias} type="button" onClick={() => periodo(dias)} aria-pressed={periodoActivo(dias)} className={`rounded px-3 text-xs font-semibold normal-case ${periodoActivo(dias) ? "bg-white text-brand-wine" : "text-white/75 hover:bg-white/10"}`}>{dias === 1 ? "Hoy" : `${dias} días`}</button>)}</div></div>
        <label className="flex flex-col gap-1.5 text-[11px] font-semibold uppercase text-white/70">Desde<input type="date" aria-label="Desde" value={desde} max={hasta || undefined} onChange={(e) => { setLoading(true); setDesde(e.target.value); }} className="h-9 rounded-md border border-white/25 bg-white/10 px-2 text-sm font-medium text-white outline-none [color-scheme:dark]" /></label>
        <label className="flex flex-col gap-1.5 text-[11px] font-semibold uppercase text-white/70">Hasta<input type="date" aria-label="Hasta" value={hasta} min={desde || undefined} onChange={(e) => { setLoading(true); setHasta(e.target.value); }} className="h-9 rounded-md border border-white/25 bg-white/10 px-2 text-sm font-medium text-white outline-none [color-scheme:dark]" /></label>
          </div>
        </div>
      </div>
    </header>
    <ErrorBanner message={error} />
    {!data ? (loading ? <div className="flex min-h-64 items-center justify-center"><RefreshCw className="h-6 w-6 animate-spin text-brand-wine" /></div> : <EmptyState text="No se pudo cargar el resumen." />) : <div className={loading ? "opacity-60" : ""} aria-busy={loading}>
      <section><TituloSeccion detalle={`${desde} a ${hasta}`}>Rendimiento del periodo</TituloSeccion>
        <div className="grid grid-cols-2 gap-3 xl:grid-cols-4">
          <Indicador titulo="Mandados" valor={data.totalPedidos.toLocaleString("es-CO")} detalle={`${data.clientesAtendidos} clientes atendidos`} icono={<Package className="h-5 w-5" />} tono="wine" />
          <Indicador titulo="Entregados en Drivin" valor={data.entregadosDrivin.toLocaleString("es-CO")} detalle={`${data.tasaEntrega}% de los cierres confirmados`} icono={<CheckCircle2 className="h-5 w-5" />} tono="green" />
          <Indicador titulo="Pendientes en Drivin" valor={data.pendientesDrivin.toLocaleString("es-CO")} detalle={`${data.pendientesAnteriores} con más de 24 horas`} icono={<Clock3 className="h-5 w-5" />} tono="amber" />
          <Indicador titulo="Carga del periodo" valor={`${data.totalKilos.toLocaleString("es-CO", { maximumFractionDigits: 1 })} kg`} detalle={`${data.promedioKilos} kg por mandado`} icono={<Scale className="h-5 w-5" />} tono="blue" />
        </div>
        <div className="mt-4 grid grid-cols-2 gap-3 xl:grid-cols-4">{[
          { titulo: "Rechazados", valor: data.rechazadosDrivin, icono: <XCircle className="h-4 w-4 text-rose-600" /> },
          { titulo: "Sin domiciliario", valor: data.sinDomiciliario, icono: <UserRound className="h-4 w-4 text-amber-600" /> },
          { titulo: "Errores de envío", valor: data.erroresEnvio, icono: <ShieldAlert className="h-4 w-4 text-rose-600" /> },
          { titulo: "Domiciliarios activos", valor: data.totalDomiciliarios, icono: <Users className="h-4 w-4 text-teal-700" /> },
        ].map((item) => <div key={item.titulo} className="flex min-w-0 items-center gap-3 rounded-lg border border-brand-brown/10 bg-white px-4 py-3"><span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-md bg-brand-cream-soft">{item.icono}</span><div className="min-w-0"><p className="text-xs text-brand-black/60">{item.titulo}</p><p className="text-lg font-bold tabular-nums text-brand-black">{item.valor.toLocaleString("es-CO")}</p></div></div>)}</div>
      </section>
      <section className="mt-8"><TituloSeccion detalle={`Última sincronización: ${data.ultimaSincronizacion ? new Date(data.ultimaSincronizacion).toLocaleString("es-CO") : "Sin sincronización"}`}>Cumplimiento de entregas</TituloSeccion>
        <div className="grid grid-cols-1 gap-5 border-y border-brand-brown/10 py-5 sm:grid-cols-3"><ResumenEntrega titulo="Cierres confirmados" valor={cierres} total={data.totalPedidos} color="#7b1e3b" detalle="del total de mandados" /><ResumenEntrega titulo="Entregas exitosas" valor={data.entregadosDrivin} total={cierres} color="#059669" detalle="de los cierres confirmados" /><ResumenEntrega titulo="Pendientes de más de 24 horas" valor={data.pendientesAnteriores} total={data.pendientesDrivin} color="#d97706" detalle="de los pendientes" /></div>
      </section>
      <div className="mt-8 grid min-w-0 gap-10 xl:grid-cols-[1.5fr_1fr]">
        <section className="min-w-0"><TituloSeccion detalle={`${data.porDia.length} días`}>Actividad diaria</TituloSeccion><div className="mb-4 flex items-center gap-2 text-xs text-brand-black/60"><Activity className="h-4 w-4 text-brand-wine" />Mandados creados por día</div>
          {data.porDia.length ? <div className="overflow-x-auto"><div className="flex h-56 items-end gap-2 border-b border-brand-brown/20 px-1 pb-1" style={{ minWidth: `${Math.max(360, data.porDia.length * 38)}px` }}>{data.porDia.map((dia) => <div key={dia.label} className="flex h-full min-w-0 flex-1 flex-col items-center justify-end gap-1.5" title={`${dia.label}: ${dia.value} mandados`}><span className="text-[10px] font-semibold tabular-nums text-brand-black/65">{dia.value || ""}</span><div className="w-full max-w-9 rounded-t-md bg-brand-wine/85" style={{ height: `${dia.value ? Math.max(2, dia.value / maxDia * 75) : 1}%` }} /><span className="whitespace-nowrap text-[10px] text-brand-black/55">{dia.label}</span></div>)}</div></div> : <EmptyState />}
        </section>
        <Ranking title="Cierres en Drivin" items={data.porDrivin} total={data.totalPedidos} />
      </div>
      <div className="mt-10 grid min-w-0 gap-10 border-t border-brand-brown/10 pt-7 lg:grid-cols-2"><Ranking title="Actividad por punto de venta" items={data.porPdv} total={data.totalPedidos} /><Ranking title="Clientes con más mandados" items={data.porCliente} total={data.totalPedidos} /></div>
      <div className="mt-10 grid min-w-0 gap-10 border-t border-brand-brown/10 pt-7 lg:grid-cols-[1fr_1.5fr]"><Ranking title="Estado de los mandados" items={data.porEstado} total={data.totalPedidos} />
        <section className="min-w-0"><TituloSeccion detalle={`${data.porDomiciliario.length} registros`}>Carga por domiciliario</TituloSeccion><div className="overflow-x-auto border-y border-brand-brown/10"><table className={`${tableClass} min-w-[620px]`}><thead className="bg-brand-wine/5 text-brand-wine"><tr><th>Domiciliario</th><th>Mandados</th><th>Entregados</th><th>Pendientes</th><th>Rechazados</th><th>Kg</th></tr></thead><tbody>{data.porDomiciliario.map((dom) => <tr key={dom.label}><td className="font-semibold"><span className="inline-flex items-center gap-2"><Truck className="h-4 w-4 shrink-0 text-brand-wine/60" />{dom.label}</span></td><td className="tabular-nums">{dom.value}</td><td className="font-semibold text-emerald-700">{dom.entregados}</td><td className="font-semibold text-amber-700">{dom.pendientes}</td><td className="font-semibold text-rose-700">{dom.rechazados}</td><td className="tabular-nums">{dom.kilos.toLocaleString("es-CO", { maximumFractionDigits: 1 })}</td></tr>)}</tbody></table>{!data.porDomiciliario.length && <EmptyState />}</div></section>
      </div>
      <section className="mt-10 border-t border-brand-brown/10 pt-7"><TituloSeccion detalle="Errores de envío o mandados sin domiciliario">Pendientes de atención</TituloSeccion>{data.incidencias.length ? <div className="divide-y divide-brand-brown/10 border-y border-brand-brown/10">{data.incidencias.map((item) => <Link key={item.id} href={`/run-errands/pedidos?buscar=${encodeURIComponent(item.numeroPedido)}`} className="flex flex-wrap items-center justify-between gap-3 px-2 py-3 text-sm transition hover:bg-brand-wine/5"><div className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1"><Send className="h-4 w-4 shrink-0 text-rose-600" /><span className="font-bold text-brand-wine">{item.numeroPedido}</span><span className="text-brand-black">{item.cliente}</span><span className="inline-flex items-center gap-1 text-xs text-brand-black/55"><MapPin className="h-3 w-3" />{item.punto}</span></div><span className="rounded-md bg-rose-50 px-2 py-1 text-xs font-semibold text-rose-700">{item.motivo}</span></Link>)}</div> : <p className="border-y border-brand-brown/10 py-5 text-sm text-brand-black/55">No hay incidencias en este periodo.</p>}</section>
    </div>}
  </div>;
}
