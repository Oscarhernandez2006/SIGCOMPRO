"use client";

import { type DemoDef, type PasoDemo } from "../Escenario";

const pasos: PasoDemo[] = [
  { objetivo: "direccion", dur: 1900, resalta: 0 },
  { objetivo: "producto", dur: 1900, resalta: 1 },
  { objetivo: "pedido", dur: 2100, resalta: 2 },
];

function Escena({ paso }: { paso: number }) {
  return <div className="flex h-full items-start justify-center p-4"><div className="w-64 space-y-3 rounded-lg border border-brand-brown/10 bg-white p-3 shadow-md">
    <p className="font-serif text-xs font-bold text-brand-wine">Pedidos · WhatsApp</p>
    <div data-demo="direccion" className="border-b border-brand-brown/10 pb-2 text-[10px]">Calle 93 # 15-10 <span className="text-emerald-700">Punto cercano</span></div>
    <div data-demo="producto" className="flex justify-between text-[10px]"><span>Lomo de cerdo</span><span>2 kg</span></div>
    <div data-demo="pedido" className="flex justify-between border-t border-brand-brown/10 pt-2 text-[10px]"><span>Pedido WhatsApp</span><span className="text-emerald-700">{paso >= 2 ? "En proceso" : "Pendiente"}</span></div>
  </div></div>;
}

const demo: DemoDef = { url: "/pedidos", pasos, Escena };
export default demo;