"use client";

import { MiniBoton, estilosNovedades as css, type DemoDef, type PasoDemo } from "../Escenario";

const pasos: PasoDemo[] = [
  { dur: 1200, resalta: 0 },
  { objetivo: "numero", clic: true, dur: 1800, resalta: 0 },
  { objetivo: "valor", clic: true, dur: 1800, resalta: 0 },
  { objetivo: "facturado", clic: true, dur: 2200, resalta: 1 },
];

function Escena({ paso }: { paso: number }) {
  return (
    <div className="flex h-full items-start justify-center p-4">
      <div className="w-[200px] space-y-1.5 rounded-xl border border-brand-brown/10 bg-white p-2.5 shadow-md">
        <p className="text-[8px] font-bold uppercase text-brand-black/50">Facturación</p>
        <div data-demo="numero" className={`rounded-md border px-2 py-1 font-mono text-[9.5px] ${paso === 1 ? "border-brand-amber" : "border-brand-brown/15"}`}>
          {paso >= 1 ? "43CC344" : <span className="font-sans text-brand-black/30">N° factura</span>}
        </div>
        <div data-demo="valor" className={`rounded-md border px-2 py-1 text-[9.5px] ${paso === 2 ? "border-brand-amber" : "border-brand-brown/15"}`}>
          {paso >= 2 ? "518580" : <span className="text-brand-black/30">Valor factura</span>}
        </div>
        <MiniBoton demo="facturado" tono="ambar" className="w-full">Facturado</MiniBoton>
        {paso >= 3 && (
          <p className={`text-[8.5px] font-semibold text-emerald-700 ${css.aparecer}`}>✓ Facturado con los datos digitados</p>
        )}
      </div>
    </div>
  );
}

const demo: DemoDef = { url: "/despacho", pasos, Escena };
export default demo;
