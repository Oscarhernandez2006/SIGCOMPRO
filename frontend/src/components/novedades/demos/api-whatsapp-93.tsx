"use client";

import { type DemoDef, type PasoDemo } from "../Escenario";

const pasos: PasoDemo[] = [
  { objetivo: "punto", dur: 1900, resalta: 0 },
  { objetivo: "domicilio", dur: 2100, resalta: 1 },
];

function Escena({ paso }: { paso: number }) {
  return <div className="flex h-full items-start justify-center p-4"><div className="w-64 space-y-3 rounded-lg border border-brand-brown/10 bg-white p-3 shadow-md">
    <p className="font-serif text-xs font-bold text-brand-wine">Pedidos · WhatsApp</p>
    <div data-demo="punto" className="border-b border-brand-brown/10 pb-2 text-[10px]">Punto asignado <span className="text-emerald-700">La 93</span></div>
    <div data-demo="domicilio" className="text-[10px]">Domicilio <span className="text-amber-700">{paso > 0 ? "Por confirmar" : "Pendiente"}</span></div>
  </div></div>;
}

const demo: DemoDef = { url: "/pedidos", pasos, Escena };
export default demo;