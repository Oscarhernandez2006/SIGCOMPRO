"use client";

import { estilosNovedades as css, type DemoDef, type PasoDemo } from "../Escenario";

const pasos: PasoDemo[] = [
  { dur: 1200, resalta: 0 },
  { objetivo: "menu-reporte", dur: 1800, resalta: 0 },
  { objetivo: "menu-liquidacion", dur: 1800, resalta: 1 },
  { objetivo: "menu-config", clic: true, dur: 1500, resalta: 2 },
  { objetivo: "menu-planes", dur: 2400, resalta: 2 },
];

function Item({ demo, texto, foco, sub }: { demo?: string; texto: string; foco?: boolean; sub?: boolean }) {
  return (
    <p
      data-demo={demo}
      className={`rounded-md px-2 py-1 transition ${sub ? "ml-2 text-[8.5px] text-brand-cream/75" : "text-[9.5px] text-brand-cream/90"} ${
        foco ? `bg-brand-amber text-white ${css.pulso}` : ""
      }`}
    >
      {texto}
    </p>
  );
}

function Escena({ paso }: { paso: number }) {
  const abierto = paso >= 3;
  return (
    <div className="flex h-full items-center justify-center p-4">
      <div className="w-[190px] rounded-xl bg-brand-wine p-2 shadow-xl">
        <Item texto="Clientes" />
        <Item texto="Productos y precios" />
        <Item texto="Históricos" />
        <Item demo="menu-reporte" texto="📊 Reporte de productos" foco={paso === 1} />
        <Item demo="menu-liquidacion" texto="📈 Liquidación variable" foco={paso === 2} />
        <Item demo="menu-config" texto={`⚙ Configuración ${abierto ? "▴" : "▾"}`} />
        {abierto && (
          <div className={`border-l border-brand-cream/15 ${css.aparecer}`}>
            <Item sub texto="Administración de usuarios" />
            <Item sub texto="Gestión de recursos" />
            <Item sub texto="Puntos de venta" />
            <Item sub demo="menu-planes" texto="🗺 Planes y esquemas" foco={paso === 4} />
          </div>
        )}
      </div>
    </div>
  );
}

const demo: DemoDef = { url: "/admin", pasos, Escena };
export default demo;
