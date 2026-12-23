"use client";

import Image from "next/image";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useState, type ReactNode } from "react";
import { tieneAccesoAdministrativo, puedeVerClaveDinamica, getToken, getUsuario, limpiarSesion, refrescarUsuario, type Usuario } from "@/lib/auth";
import { panelesAccesibles, puedeVerModulo } from "@/lib/permisos";
import { cargarResumenPedidos } from "@/lib/pedidos";
import { yaDespachado } from "@/lib/despacho";
import ClaveDinamica from "./ClaveDinamica";
import AprobacionesDespacho from "./AprobacionesDespacho";
import NovedadesGate from "./novedades/NovedadesGate";
import MenuPerfil from "./novedades/MenuPerfil";
import ChatBubble from "./ChatBubble";
import SidebarLayout, { SidebarNav, SidebarToggle, useSidebarDrawer } from "./SidebarLayout";
import AvisoProcesoPlanes from "./AvisoProcesoPlanes";
import PendientesCreditoBadge from "./PendientesCreditoBadge";
import { ShoppingBag } from "lucide-react";

interface NavItem {
  label: string;
  href: string;
  /** Clave del módulo en el catálogo de permisos. */
  modulo: string;
  /** Si es true, solo lo ven los roles con acceso total (admin/desarrollador). */
  soloAdmin?: boolean;
  /** Si es true, lo ve cualquier usuario operativo (sin permiso específico). */
  personal?: boolean;
  /** Si existe, lo ven solo estos roles (y los de acceso total), sin depender de permisos. */
  roles?: string[];
  icon: ReactNode;
}

const navItems: NavItem[] = [
  { label: "Club Yo Soy Santacruz", href: "/pedidos-credito", modulo: "credito_empleados", icon: <ShoppingBag className="h-5 w-5" aria-hidden="true" /> },
  {
    label: "Dashboard",
    href: "/dashboard",
    modulo: "dashboard",
    icon: (
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" className="h-5 w-5">
        <path strokeLinecap="round" strokeLinejoin="round" d="M3 13.125C3 12.504 3.504 12 4.125 12h2.25c.621 0 1.125.504 1.125 1.125v6.75C7.5 20.496 6.996 21 6.375 21h-2.25A1.125 1.125 0 0 1 3 19.875v-6.75ZM9.75 8.625c0-.621.504-1.125 1.125-1.125h2.25c.621 0 1.125.504 1.125 1.125v11.25c0 .621-.504 1.125-1.125 1.125h-2.25a1.125 1.125 0 0 1-1.125-1.125V8.625ZM16.5 4.125c0-.621.504-1.125 1.125-1.125h2.25C20.496 3 21 3.504 21 4.125v15.75c0 .621-.504 1.125-1.125 1.125h-2.25a1.125 1.125 0 0 1-1.125-1.125V4.125Z" />
      </svg>
    ),
  },
  {
    label: "Mi resumen",
    href: "/mi-resumen",
    modulo: "mi_resumen",
    personal: true,
    icon: (
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" className="h-5 w-5">
        <path strokeLinecap="round" strokeLinejoin="round" d="M2.25 13.5h3.86a2.25 2.25 0 0 1 2.012 1.244l.256.512a2.25 2.25 0 0 0 2.013 1.244h3.218a2.25 2.25 0 0 0 2.013-1.244l.256-.512a2.25 2.25 0 0 1 2.013-1.244h3.859m-19.5.338V18a2.25 2.25 0 0 0 2.25 2.25h15A2.25 2.25 0 0 0 21.75 18v-4.162c0-.224-.034-.447-.1-.661L19.24 5.338a2.25 2.25 0 0 0-2.15-1.588H6.911a2.25 2.25 0 0 0-2.15 1.588L2.35 13.177a2.25 2.25 0 0 0-.1.661Z" />
      </svg>
    ),
  },
  {
    label: "Pedidos",
    href: "/pedidos",
    modulo: "pedidos",
    icon: (
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" className="h-5 w-5">
        <path strokeLinecap="round" strokeLinejoin="round" d="M9 5H7a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V7a2 2 0 0 0-2-2h-2M9 5a2 2 0 0 0 2 2h2a2 2 0 0 0 2-2M9 5a2 2 0 0 1 2-2h2a2 2 0 0 1 2 2m-6 9h6m-6 4h4" />
      </svg>
    ),
  },
  {
    label: "Despacho",
    href: "/despacho",
    modulo: "despacho",
    icon: (
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" className="h-5 w-5">
        <path strokeLinecap="round" strokeLinejoin="round" d="M8.25 18.75a1.5 1.5 0 0 1-3 0m3 0a1.5 1.5 0 0 0-3 0m3 0h6m-9 0H3.375a1.125 1.125 0 0 1-1.125-1.125V14.25m17.834 4.5a1.5 1.5 0 0 1-3 0m3 0a1.5 1.5 0 0 0-3 0m3 0h1.125c.621 0 1.129-.504 1.09-1.124a17.902 17.902 0 0 0-3.213-9.193 2.056 2.056 0 0 0-1.58-.86H14.25M16.5 18.75h-2.25m0-11.177v-.958c0-.568-.422-1.048-.987-1.106a48.554 48.554 0 0 0-10.026 0 1.106 1.106 0 0 0-.987 1.106v7.635m12-6.677v6.677m0 4.5v-4.5m0 0h-12" />
      </svg>
    ),
  },
  {
    label: "Cotizaciones",
    href: "/cotizaciones",
    modulo: "cotizaciones",
    icon: (
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" className="h-5 w-5">
        <path strokeLinecap="round" strokeLinejoin="round" d="M9 12h6m-6 3.75h3M9 8.25h6m3.75-3.75H5.25A1.5 1.5 0 0 0 3.75 6v13.5A1.5 1.5 0 0 0 5.25 21h13.5a1.5 1.5 0 0 0 1.5-1.5V6a1.5 1.5 0 0 0-1.5-1.5Z" />
      </svg>
    ),
  },
  {
    label: "Lista de precios",
    href: "/lista-precios",
    modulo: "lista_precios",
    icon: (
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" className="h-5 w-5">
        <path strokeLinecap="round" strokeLinejoin="round" d="M9.568 3H5.25A2.25 2.25 0 0 0 3 5.25v4.318c0 .597.237 1.17.659 1.591l9.581 9.581c.699.699 1.78.872 2.607.33a18.095 18.095 0 0 0 5.223-5.223c.542-.827.369-1.908-.33-2.607L11.16 3.66A2.25 2.25 0 0 0 9.568 3Z" />
        <path strokeLinecap="round" strokeLinejoin="round" d="M6 6h.008v.008H6V6Z" />
      </svg>
    ),
  },
  {
    label: "Productos y precios",
    href: "/productos",
    modulo: "productos",
    icon: (
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" className="h-5 w-5">
        <path strokeLinecap="round" strokeLinejoin="round" d="m7.5 4.27 9 5.15M21 8.25l-9 5.25-9-5.25 9-5.25 9 5.25Zm0 0v7.5L12 21m0 0L3 15.75v-7.5M12 21v-7.5" />
      </svg>
    ),
  },
  {
    label: "Clientes",
    href: "/clientes",
    modulo: "clientes",
    icon: (
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" className="h-5 w-5">
        <path strokeLinecap="round" strokeLinejoin="round" d="M15 19.128a9.38 9.38 0 0 0 2.625.372 9.337 9.337 0 0 0 4.121-.952 4.125 4.125 0 0 0-7.533-2.493M15 19.128v-.003c0-1.113-.285-2.16-.786-3.07M15 19.128v.106A12.318 12.318 0 0 1 8.624 21c-2.331 0-4.512-.645-6.374-1.766l-.001-.109a6.375 6.375 0 0 1 11.964-3.07M12 6.375a3.375 3.375 0 1 1-6.75 0 3.375 3.375 0 0 1 6.75 0Zm8.25 2.25a2.625 2.625 0 1 1-5.25 0 2.625 2.625 0 0 1 5.25 0Z" />
      </svg>
    ),
  },
  {
    label: "Direcciones",
    href: "/direcciones",
    modulo: "direcciones",
    icon: (
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" className="h-5 w-5">
        <path strokeLinecap="round" strokeLinejoin="round" d="M15 10.5a3 3 0 1 1-6 0 3 3 0 0 1 6 0Z" />
        <path strokeLinecap="round" strokeLinejoin="round" d="M19.5 10.5c0 7.142-7.5 11.25-7.5 11.25S4.5 17.642 4.5 10.5a7.5 7.5 0 1 1 15 0Z" />
      </svg>
    ),
  },
  {
    label: "Cuadre de caja",
    href: "/cuadre-caja",
    modulo: "cuadre_caja",
    icon: (
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" className="h-5 w-5">
        <path strokeLinecap="round" strokeLinejoin="round" d="M2.25 8.25h19.5M2.25 9h19.5m-16.5 5.25h6m-6 2.25h3m-3.75 3h15a2.25 2.25 0 0 0 2.25-2.25V6.75A2.25 2.25 0 0 0 19.5 4.5h-15a2.25 2.25 0 0 0-2.25 2.25v10.5A2.25 2.25 0 0 0 4.5 19.5Z" />
      </svg>
    ),
  },
  {
    label: "Históricos",
    href: "/historicos",
    modulo: "historicos",
    icon: (
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" className="h-5 w-5">
        <path strokeLinecap="round" strokeLinejoin="round" d="M12 8v4l3 3m6-3a9 9 0 1 1-18 0 9 9 0 0 1 18 0Z" />
      </svg>
    ),
  },
  {
    label: "Reporte de productos",
    href: "/reporte-productos",
    modulo: "reporte_productos",
    icon: (
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" className="h-5 w-5">
        <path strokeLinecap="round" strokeLinejoin="round" d="M3 13.125C3 12.504 3.504 12 4.125 12h2.25c.621 0 1.125.504 1.125 1.125v6.75C7.5 20.496 6.996 21 6.375 21h-2.25A1.125 1.125 0 0 1 3 19.875v-6.75ZM9.75 8.625c0-.621.504-1.125 1.125-1.125h2.25c.621 0 1.125.504 1.125 1.125v11.25c0 .621-.504 1.125-1.125 1.125h-2.25a1.125 1.125 0 0 1-1.125-1.125V8.625ZM16.5 4.125c0-.621.504-1.125 1.125-1.125h2.25C20.496 3 21 3.504 21 4.125v15.75c0 .621-.504 1.125-1.125 1.125h-2.25a1.125 1.125 0 0 1-1.125-1.125V4.125Z" />
      </svg>
    ),
  },
  {
    label: "Liquidación variable",
    href: "/liquidacion-variable",
    modulo: "liquidacion_variable",
    icon: (
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" className="h-5 w-5">
        <path strokeLinecap="round" strokeLinejoin="round" d="M2.25 18 9 11.25l4.306 4.306a11.95 11.95 0 0 1 5.814-5.518l2.74-1.22m0 0-5.94-2.281m5.94 2.28-2.28 5.941" />
      </svg>
    ),
  },
  {
    label: "Puntos de venta",
    href: "/admin/puntos-venta",
    modulo: "puntos_venta",
    soloAdmin: true,
    icon: (
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" className="h-5 w-5">
        <path strokeLinecap="round" strokeLinejoin="round" d="M3 9.75h18M4.5 9.75 5.7 5.25A1.5 1.5 0 0 1 7.14 4.2h9.72a1.5 1.5 0 0 1 1.44 1.05l1.2 4.5M5.25 9.75v9.75A1.5 1.5 0 0 0 6.75 21h10.5a1.5 1.5 0 0 0 1.5-1.5V9.75M9.75 21v-5.25a1.5 1.5 0 0 1 1.5-1.5h1.5a1.5 1.5 0 0 1 1.5 1.5V21" />
      </svg>
    ),
  },
  {
    label: "Configuración",
    href: "/admin/configuracion",
    modulo: "configuracion",
    soloAdmin: true,
    icon: (
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" className="h-5 w-5">
        <path strokeLinecap="round" strokeLinejoin="round" d="M9.594 3.94c.09-.542.56-.94 1.11-.94h2.593c.55 0 1.02.398 1.11.94l.213 1.281c.063.374.313.686.645.87.074.04.147.083.22.127.325.196.72.257 1.075.124l1.217-.456a1.125 1.125 0 0 1 1.37.49l1.296 2.247a1.125 1.125 0 0 1-.26 1.431l-1.003.827c-.293.241-.438.613-.43.992a7.723 7.723 0 0 1 0 .255c-.008.378.137.75.43.991l1.004.827c.424.35.534.955.26 1.43l-1.298 2.247a1.125 1.125 0 0 1-1.369.491l-1.217-.456c-.355-.133-.75-.072-1.076.124a6.47 6.47 0 0 1-.22.128c-.331.183-.581.495-.644.869l-.213 1.281c-.09.543-.56.94-1.11.94h-2.594c-.55 0-1.019-.397-1.11-.94l-.213-1.281c-.062-.374-.312-.686-.644-.87a6.52 6.52 0 0 1-.22-.127c-.325-.196-.72-.257-1.076-.124l-1.217.456a1.125 1.125 0 0 1-1.369-.49l-1.297-2.247a1.125 1.125 0 0 1 .26-1.431l1.004-.827c.292-.24.437-.613.43-.991a6.932 6.932 0 0 1 0-.255c.007-.38-.138-.751-.43-.992l-1.004-.827a1.125 1.125 0 0 1-.26-1.43l1.297-2.247a1.125 1.125 0 0 1 1.37-.491l1.216.456c.356.133.751.072 1.076-.124.072-.044.146-.086.22-.128.332-.183.582-.495.644-.869l.214-1.28Z" />
        <path strokeLinecap="round" strokeLinejoin="round" d="M15 12a3 3 0 1 1-6 0 3 3 0 0 1 6 0Z" />
      </svg>
    ),
  },
];

export default function PanelShell({ children }: { children: ReactNode }) {
  const router = useRouter();
  const pathname = usePathname();
  const [usuario, setUsuario] = useState<Usuario | null>(null);
  const [ready, setReady] = useState(false);
  const [mobileOpen, setMobileOpen] = useSidebarDrawer();

  useEffect(() => {
    const token = getToken();
    if (!token) {
      router.replace("/");
      return;
    }
    const u = getUsuario();
    // Si el usuario no tiene ningún módulo operativo, no debe estar aquí.
    const tieneOperativo = navItems.some((item) =>
      puedeVerModulo(u, item.modulo),
    );
    if (!tieneOperativo) {
      const otros = panelesAccesibles(u).filter((p) => p.key !== "operativo");
      router.replace(otros.length > 0 ? "/seleccionar-panel" : "/");
      return;
    }
    setUsuario(u);
    setReady(true);
    // No bloqueante: si un admin le cambió permisos/rol, la próxima carga de
    // página ya los verá (evita depender de que vuelva a iniciar sesión).
    void refrescarUsuario();
  }, [router]);

  // Facturador/Despacho: si quedan pedidos de hoy sin terminar en Despacho, se
  // muestra un modal de aviso antes de salir (en vez de confirm() nativo).
  const [avisoPendientes, setAvisoPendientes] = useState<{
    total: number;
    porPunto: { id: string; nombre: string; total: number }[];
  } | null>(null);

  function salirAhora() {
    limpiarSesion();
    router.replace("/");
  }

  async function cerrarSesion() {
    const rol = (usuario?.rol ?? "").trim().toLowerCase();
    if (rol === "facturador" || rol === "despacho") {
      try {
        const { pedidos } = await cargarResumenPedidos({ rango: "hoy" });
        const pendientes = pedidos.filter(
          (p) => !p.anulado && !yaDespachado(p.estado) && (p.estado ?? "").trim().toLowerCase() !== "anulado",
        );
        if (pendientes.length > 0) {
          const conteoPorPunto = new Map<string, { id: string; nombre: string; total: number }>();
          for (const pedido of pendientes) {
            const id = pedido.punto?.id ?? "sin-punto";
            const nombre = pedido.punto?.nombre ?? "Punto no identificado";
            const conteo = conteoPorPunto.get(id);
            if (conteo) {
              conteo.total += 1;
            } else {
              conteoPorPunto.set(id, { id, nombre, total: 1 });
            }
          }
          setAvisoPendientes({
            total: pendientes.length,
            porPunto: [...conteoPorPunto.values()].sort((a, b) => a.nombre.localeCompare(b.nombre)),
          });
          return;
        }
      } catch {
        /* si falla la consulta, no bloquea el cierre de sesión */
      }
    }
    salirAhora();
  }

  if (!ready) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-brand-cream-soft">
        <div className="h-8 w-8 animate-spin rounded-full border-2 border-brand-amber border-t-transparent" />
      </div>
    );
  }

  const iniciales = (usuario?.nombre ?? "U")
    .split(" ")
    .map((p) => p[0])
    .slice(0, 2)
    .join("")
    .toUpperCase();

  // Mostrar "Cambiar de panel" solo si el usuario tiene acceso a más de un panel.
  const puedeCambiarPanel = panelesAccesibles(usuario).length > 1;

  // Módulos visibles para este usuario según sus permisos. "Mi resumen" también
  // se gobierna por permiso (módulo mi_resumen): solo lo ve quien lo tenga.
  const esAdmin = tieneAccesoAdministrativo(usuario?.rol);
  const rolUsuario = (usuario?.rol ?? "").trim().toLowerCase();
  const itemsVisibles = navItems.filter((item) =>
    (!item.roles || tieneAccesoAdministrativo(usuario?.rol) || item.roles.includes((usuario?.rol ?? "").trim().toLowerCase())) &&
    item.roles
      ? esAdmin || item.roles.includes(rolUsuario)
      : item.soloAdmin
        ? esAdmin
        : puedeVerModulo(usuario, item.modulo),
  );

  function NavList({ onNavigate }: { onNavigate?: () => void }) {
    return (
      <SidebarNav className="flex flex-1 flex-col gap-1 px-3">
        {itemsVisibles.map((item) => {
          const active = pathname === item.href;
          return (
            <Link
              key={item.href}
              href={item.href}
              onClick={onNavigate}
              title={item.label}
              aria-label={item.label}
              aria-current={active ? "page" : undefined}
              className={`flex items-center gap-3 rounded-xl px-3 py-2.5 text-sm font-medium transition ${
                active
                  ? "bg-brand-amber text-white shadow-sm"
                  : "text-brand-cream/80 hover:bg-brand-cream/10 hover:text-brand-cream"
              }`}
            >
              {item.href === "/pedidos-credito" ? <div className="relative shrink-0">{item.icon}<PendientesCreditoBadge /></div> : item.icon}
              <span>{item.label}</span>
            </Link>
          );
        })}
      </SidebarNav>
    );
  }

  return (
    <SidebarLayout panel="operativo">
      {/* ---------- Sidebar (desktop) ---------- */}
      <aside data-sidebar id="panel-sidebar-navigation" className="fixed inset-y-0 left-0 z-30 hidden w-64 flex-col bg-brand-wine text-brand-cream lg:flex">
        <div data-sidebar-brand className="flex items-center gap-3 px-5 py-5">
          <Image
            src="/LOGOCARNESSANTACRUZ.png"
            alt="Carnes Santacruz"
            width={120}
            height={120}
            priority
            className="h-16 w-auto drop-shadow"
          />
          <div className="leading-tight">
            <p className="font-serif text-base font-bold">Carnes Santacruz</p>
            <p className="text-[11px] text-brand-cream/60">Panel de gestión</p>
          </div>
        </div>
        <div className="mx-3 mb-2 border-t border-brand-cream/10" />
        <NavList />
        <div className="space-y-1 border-t border-brand-cream/10 p-3">
          {puedeCambiarPanel && (
            <Link
              href="/seleccionar-panel"
              title="Cambiar de panel"
              aria-label="Cambiar de panel"
              className="flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-sm font-medium text-brand-cream/80 transition hover:bg-brand-cream/10 hover:text-brand-cream"
            >
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" className="h-5 w-5">
                <path strokeLinecap="round" strokeLinejoin="round" d="M7.5 21 3 16.5m0 0L7.5 12M3 16.5h13.5m0-13.5L21 7.5m0 0L16.5 12M21 7.5H7.5" />
              </svg>
              <span>Cambiar de panel</span>
            </Link>
          )}
          <div data-sidebar-actions>
            <button
              onClick={cerrarSesion}
              title="Cerrar sesión"
              aria-label="Cerrar sesión"
              className="flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-sm font-medium text-brand-cream/80 transition hover:bg-brand-cream/10 hover:text-brand-cream"
            >
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" className="h-5 w-5">
                <path strokeLinecap="round" strokeLinejoin="round" d="M15 12H3m12 0-4-4m4 4-4 4m6-13h2a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2h-2" />
              </svg>
              <span>Cerrar sesión</span>
            </button>
            <SidebarToggle />
          </div>
        </div>
      </aside>

      {/* ---------- Sidebar (móvil) ---------- */}
      {mobileOpen && (
        <div className="fixed inset-0 z-40 lg:hidden">
          <div
            className="absolute inset-0 bg-brand-black/50"
            onClick={() => setMobileOpen(false)}
          />
          <aside data-sidebar-drawer role="dialog" aria-modal="true" aria-label="Menú principal" className="absolute inset-y-0 left-0 flex w-64 flex-col bg-brand-wine text-brand-cream shadow-2xl">
            <div className="flex items-center justify-between px-5 py-5">
              <div className="flex items-center gap-2">
                <Image
                  src="/sigcompro-removebg-preview.png"
                  alt="SIGCOMPRO"
                  width={120}
                  height={120}
                  className="h-11 w-auto"
                />
                <span className="flex h-7 w-7 items-center justify-center rounded-full bg-brand-cream/10">
                  <svg viewBox="0 0 24 24" fill="none" className="h-4 w-4 text-brand-cream/70" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                    <path d="M17 1l4 4-4 4" />
                    <path d="M3 11V9a4 4 0 0 1 4-4h14" />
                    <path d="M7 23l-4-4 4-4" />
                    <path d="M21 13v2a4 4 0 0 1-4 4H3" />
                  </svg>
                </span>
                <Image
                  src="/LOGOCARNESSANTACRUZ.png"
                  alt="Carnes Santacruz"
                  width={120}
                  height={120}
                  className="h-14 w-auto"
                />
                <p className="font-serif text-sm font-bold">Carnes Santacruz</p>
              </div>
              <button
                onClick={() => setMobileOpen(false)}
                className="rounded-lg p-1 text-brand-cream/70 hover:bg-brand-cream/10"
                aria-label="Cerrar menú"
                title="Cerrar menú"
              >
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" className="h-5 w-5">
                  <path strokeLinecap="round" strokeLinejoin="round" d="M6 6l12 12M18 6 6 18" />
                </svg>
              </button>
            </div>
            <div className="mx-3 mb-2 border-t border-brand-cream/10" />
            <NavList onNavigate={() => setMobileOpen(false)} />
            <div className="px-3 py-2"><SidebarToggle allowCollapse={false} /></div>
            <div className="space-y-1 border-t border-brand-cream/10 p-3">
              {puedeCambiarPanel && (
                <Link
                  href="/seleccionar-panel"
                  onClick={() => setMobileOpen(false)}
                  className="flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-sm font-medium text-brand-cream/80 transition hover:bg-brand-cream/10"
                >
                  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" className="h-5 w-5">
                    <path strokeLinecap="round" strokeLinejoin="round" d="M7.5 21 3 16.5m0 0L7.5 12M3 16.5h13.5m0-13.5L21 7.5m0 0L16.5 12M21 7.5H7.5" />
                  </svg>
                  Cambiar de panel
                </Link>
              )}
              <button
                onClick={cerrarSesion}
                title="Cerrar sesión"
                className="flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-sm font-medium text-brand-cream/80 transition hover:bg-brand-cream/10"
              >
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" className="h-5 w-5">
                  <path strokeLinecap="round" strokeLinejoin="round" d="M15 12H3m12 0-4-4m4 4-4 4m6-13h2a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2h-2" />
                </svg>
                Cerrar sesión
              </button>
            </div>
          </aside>
        </div>
      )}

      {/* ---------- Contenido ---------- */}
      <div data-sidebar-content className="lg:pl-64">
        {/* Topbar */}
        <header className="sticky top-0 z-20 flex items-center justify-between border-b border-brand-wine-dark/15 bg-brand-cream/90 px-4 py-3 backdrop-blur-md sm:px-6">
          <button
            onClick={() => setMobileOpen(true)}
            className="rounded-lg p-1.5 text-brand-wine hover:bg-brand-wine/10 lg:hidden"
            aria-label="Abrir menú"
            title="Abrir menú"
          >
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" className="h-6 w-6">
              <path strokeLinecap="round" strokeLinejoin="round" d="M4 6h16M4 12h16M4 18h16" />
            </svg>
          </button>

          <Image
            src="/sigcompro-removebg-preview.png"
            alt="SIGCOMPRO"
            width={120}
            height={120}
            className="absolute left-1/2 h-16 w-auto -translate-x-1/2"
          />

          <div className="ml-auto flex items-center gap-3">
            {pathname.startsWith("/despacho") && <AprobacionesDespacho usuario={usuario} />}
            {puedeVerClaveDinamica(usuario?.rol) && <ClaveDinamica />}
            <NovedadesGate usuario={usuario} />
            <div className="hidden text-right sm:block">
              <p className="text-sm font-semibold text-brand-black">
                {usuario?.nombre ?? "Usuario"}
              </p>
              <p className="text-xs capitalize text-brand-black">
                {usuario?.rol ?? ""}
              </p>
            </div>
            <MenuPerfil usuario={usuario} iniciales={iniciales} colorAvatar="bg-brand-amber" />
          </div>
        </header>

        <main className={`mx-auto px-4 py-8 sm:px-6 ${pathname.startsWith("/direcciones") ? "max-w-none" : "max-w-6xl"}`}>{children}</main>
      </div>

      {avisoPendientes !== null && (
        <div className="fixed inset-0 z-[80] flex items-center justify-center bg-black/40 p-4" onClick={() => setAvisoPendientes(null)}>
          <div
            className="w-full max-w-sm rounded-2xl bg-white p-6 text-center shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-amber-100 text-amber-600">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" className="h-6 w-6">
                <path strokeLinecap="round" strokeLinejoin="round" d="M12 9v3.75m-9.303 3.376c-.866 1.5.217 3.374 1.948 3.374h14.71c1.73 0 2.813-1.874 1.948-3.374L13.949 3.378c-.866-1.5-3.032-1.5-3.898 0L2.697 16.126ZM12 15.75h.007v.008H12v-.008Z" />
              </svg>
            </div>
            <h3 className="mt-3 font-serif text-lg font-bold text-brand-wine">Tienes pedidos pendientes</h3>
            <p className="mt-1.5 text-sm text-brand-black">
              Hay {avisoPendientes.total} pedido{avisoPendientes.total === 1 ? "" : "s"} sin terminar en Despacho:
            </p>
            <ul className="mt-3 max-h-40 space-y-1 overflow-y-auto rounded-xl bg-brand-cream-soft px-3 py-2 text-left text-sm text-brand-black">
              {avisoPendientes.porPunto.map((punto) => (
                <li key={punto.id} className="flex items-start justify-between gap-3">
                  <span>{punto.nombre}</span>
                  <span className="shrink-0 font-semibold">
                    {punto.total} pedido{punto.total === 1 ? "" : "s"}
                  </span>
                </li>
              ))}
            </ul>
            <p className="mt-2 text-sm text-brand-black">¿Seguro que quieres cerrar sesión?</p>
            <div className="mt-5 flex justify-center gap-2">
              <button
                onClick={() => setAvisoPendientes(null)}
                className="rounded-xl border border-brand-brown/20 px-4 py-2.5 text-sm font-semibold text-brand-black transition hover:bg-brand-cream-soft"
              >
                Seguir trabajando
              </button>
              <button
                onClick={salirAhora}
                className="rounded-xl bg-brand-wine px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-brand-wine/90"
              >
                Cerrar sesión
              </button>
            </div>
          </div>
        </div>
      )}
      <ChatBubble />
      <AvisoProcesoPlanes />
    </SidebarLayout>
  );
}
