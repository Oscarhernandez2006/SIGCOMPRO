"use client";

import { type DemoDef, type PasoDemo } from "../Escenario";

const pasos: PasoDemo[] = [
  { objetivo: "actualizacion", dur: 1700, resalta: 0 },
  { objetivo: "cierre", dur: 2000, resalta: 1 },
  { objetivo: "manual", clic: true, dur: 2200, resalta: 2 },
];

function Escena({ paso }: { paso: number }) {
  return <div className="flex h-full items-start justify-center p-4"><div className="w-64 space-y-3 rounded-lg border border-brand-brown/10 bg-white p-3 shadow-md">
    <div className="flex items-center justify-between"><p className="font-serif text-xs font-bold text-brand-wine">Run Errands</p><span data-demo="manual" className="rounded border border-brand-wine/20 px-2 py-1 text-[9px] text-brand-wine">Sincronizar</span></div>
    <p data-demo="actualizacion" className="text-[9px] text-brand-black/60">{paso === 0 ? "Actualizando estados de Drivin..." : "Consulta a Drivin completada"}</p>
    <div className="border-y border-brand-brown/10 py-2 text-[10px]">Mandado 02846 <span data-demo="cierre" className="ml-2 rounded bg-emerald-50 px-2 py-1 text-emerald-700">{paso > 0 ? "Cerrado: entregado" : "Pendiente"}</span></div>
  </div></div>;
}

const demo: DemoDef = { url: "/run-errands/pedidos", pasos, Escena };
export default demo;