"use client";

import { type DemoDef, type PasoDemo } from "../Escenario";

const pasos: PasoDemo[] = [
  { objetivo: "switch", clic: true, dur: 1500, resalta: 0 },
  { objetivo: "fecha", clic: true, dur: 1600, resalta: 1 },
  { objetivo: "hora", clic: true, dur: 1600, resalta: 1 },
  { objetivo: "espera", dur: 2000, resalta: 2 },
];

function Escena({ paso }: { paso: number }) {
  return <div className="flex h-full items-start justify-center p-4"><div className="w-64 space-y-3 rounded-lg border border-brand-brown/10 bg-white p-3 shadow-md">
    <p className="font-serif text-xs font-bold text-brand-wine">Nuevo mandado</p>
    <div data-demo="switch" className="flex items-center justify-between text-[10px]"><span className="font-semibold">Mandado posterior</span><span className={`rounded-full px-2 py-1 ${paso >= 1 ? "bg-brand-wine text-white" : "bg-brand-black/10 text-brand-black/50"}`}>{paso >= 1 ? "Sí" : "No"}</span></div>
    {paso >= 1 && <div className="grid grid-cols-2 gap-2"><div data-demo="fecha" className="rounded border border-brand-brown/20 px-2 py-1 text-[9px]">Fecha del run<br />04/12/2026</div><div data-demo="hora" className="rounded border border-brand-brown/20 px-2 py-1 text-[9px]">Hora del run<br />08:30</div></div>}
    {paso >= 3 && <p data-demo="espera" className="rounded bg-amber-50 px-2 py-1.5 text-[9px] text-amber-800">En espera · Se enviará a Drivin a la hora indicada</p>}
  </div></div>;
}

const demo: DemoDef = { url: "/run-errands/pedidos", pasos, Escena };
export default demo;