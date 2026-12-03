"use client";

import { type DemoDef, type PasoDemo } from "../Escenario";

const pasos: PasoDemo[] = [
  { objetivo: "mandados", clic: true, dur: 1700, resalta: 0 },
  { objetivo: "cierre", clic: true, dur: 1900, resalta: 1 },
  { objetivo: "dashboard", clic: true, dur: 2200, resalta: 2 },
];

function Escena({ paso }: { paso: number }) {
  return <div className="flex h-full items-start justify-center p-4"><div className="w-64 space-y-3 rounded-lg border border-brand-brown/10 bg-white p-3 shadow-md">
    <div data-demo="mandados" className="font-serif text-xs font-bold text-brand-wine">Run Errands · Mandados</div>
    <div className="border-y border-brand-brown/10 py-2 text-[10px]">Mandado 02846 <span data-demo="cierre" className="ml-2 rounded bg-emerald-50 px-2 py-1 text-emerald-700">{paso >= 1 ? "Entregado" : "Pendiente"}</span></div>
    <div data-demo="dashboard" className="grid grid-cols-2 gap-2 text-[9px]"><div className="bg-brand-cream-soft p-2">Cierres<br /><strong>8</strong></div><div className="bg-sky-50 p-2">Pendientes<br /><strong>2</strong></div></div>
  </div></div>;
}

const demo: DemoDef = { url: "/run-errands/pedidos", pasos, Escena };
export default demo;