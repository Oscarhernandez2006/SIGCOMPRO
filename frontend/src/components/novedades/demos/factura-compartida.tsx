"use client";

import { MiniBoton, estilosNovedades as css, type DemoDef, type PasoDemo } from "../Escenario";

const pasos: PasoDemo[] = [
  { dur: 1200, resalta: 0 },
  { objetivo: "boton", clic: true, dur: 2000, resalta: 0 },
  { objetivo: "clave", clic: true, dur: 2200, resalta: 1 },
  { objetivo: "resultado", dur: 2200, resalta: 2 },
];

function Escena({ paso }: { paso: number }) {
  return (
    <div className="flex h-full items-start justify-center p-4">
      <div className="w-[230px] space-y-1.5 rounded-xl border border-brand-brown/10 bg-white p-2.5 shadow-md">
        <p className="text-[8px] font-bold uppercase text-brand-black/50">Factura · comanda 1527</p>
        <div className="rounded-md border border-brand-brown/15 px-2 py-1 font-mono text-[9px]">933C10565</div>
        {paso < 3 && (
          <>
            <p className="text-[8px] font-semibold text-red-600">La factura 933C10565 ya está registrada en el pedido #1526.</p>
            <MiniBoton demo="boton" tono="borde" className="w-full">Misma factura, valor $0 (clave)</MiniBoton>
          </>
        )}
        {paso >= 1 && paso < 3 && (
          <div className={`space-y-1 rounded-lg border border-brand-wine/20 p-2 text-center ${css.aparecer}`}>
            <p className="text-[9px] font-bold text-brand-wine">Misma factura, otra comanda</p>
            <div className="rounded-md border border-brand-brown/20 py-1 font-mono text-[11px] font-bold tracking-[0.3em] text-brand-wine">
              {paso >= 2 ? "482913" : "••••••"}
            </div>
            <MiniBoton demo="clave" tono="vino" className="w-full">Facturar en $0</MiniBoton>
          </div>
        )}
        {paso >= 3 && (
          <div data-demo="resultado" className={`space-y-0.5 ${css.aparecer}`}>
            <p className="text-[9px] font-semibold text-brand-wine">Factura compartida · $0 (pedido #1526)</p>
            <p className="text-[8px] font-semibold text-emerald-700">✓ Comanda en Facturado sin duplicar el valor</p>
          </div>
        )}
      </div>
    </div>
  );
}

const demo: DemoDef = { url: "/despacho", pasos, Escena };
export default demo;
