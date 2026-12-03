"use client";

import { type DemoDef, type PasoDemo } from "../Escenario";

const pasos: PasoDemo[] = [
  { objetivo: "cliente", clic: true, dur: 1700, resalta: 0 },
  { objetivo: "buscar", clic: true, dur: 1800, resalta: 1 },
  { objetivo: "esquema", clic: true, dur: 2200, resalta: 2 },
];

function Escena({ paso }: { paso: number }) {
  return <div className="flex h-full items-start justify-center p-4"><div className="w-64 space-y-2 rounded-lg border border-brand-brown/10 bg-white p-3 shadow-md">
    <p className="font-serif text-xs font-bold text-brand-wine">Nuevo mandado</p>
    <div data-demo="cliente" className="rounded-md border border-brand-brown/20 px-2 py-1 text-[10px]">Cliente de ejemplo</div>
    <div className="rounded-md bg-brand-cream-soft px-2 py-1 text-[9px] text-brand-black/70">Calle 20 # 15-10 · Centro · Barranquilla</div>
    <div data-demo="buscar" className="rounded-md border border-brand-brown/20 px-2 py-1 text-[10px]">{paso >= 1 ? "Carnes Santacruz Alameda II" : "Buscar punto de venta..."}</div>
    <div data-demo="esquema" className="rounded-md border border-brand-brown/20 px-2 py-1 text-[10px]">{paso >= 1 ? "PDV Alameda II Carnes Santacruz" : "Buscar esquema Drivin..."}</div>
  </div></div>;
}

const demo: DemoDef = { url: "/run-errands/pedidos", pasos, Escena };
export default demo;