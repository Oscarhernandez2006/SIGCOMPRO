"use client";

import { estilosNovedades as css, type DemoDef, type PasoDemo } from "../Escenario";

const pasos: PasoDemo[] = [
  { objetivo: "buscar", clic: true, dur: 1800, resalta: 0 },
  { objetivo: "fecha", dur: 2600, resalta: 1 },
];

const compras = [
  { punto: "PDV Carnes Santacruz Pereira", fecha: "18/12/2026" },
  { punto: "PDV Carnes Santacruz La 93", fecha: "02/12/2026" },
];

function Escena({ paso }: { paso: number }) {
  return (
    <div className="flex h-full items-start justify-center p-4">
      <div className="w-[280px] space-y-1.5 rounded-xl border border-brand-brown/10 bg-white p-2.5 shadow-md">
        <p className="text-[9px] font-semibold text-brand-black">¿Para quién es el pedido?</p>
        <div data-demo="buscar" className="rounded-md border border-brand-amber/60 px-2 py-1 text-[9px]">72008611</div>
        {paso >= 1 && (
          <div className={`flex justify-between gap-2 rounded-lg border border-brand-brown/10 p-2 ${css.aparecer}`}>
            <div className="text-[8px]">
              <p className="text-[10px] font-bold">Carlos Mejía</p>
              <p>72008611</p>
            </div>
            <div className="flex flex-col items-end gap-0.5">
              <span className="text-[7px] font-semibold uppercase">Últimas compras</span>
              {compras.map((c, i) => (
                <span key={c.punto} className="rounded bg-brand-cream-soft px-1 py-0.5 text-[7px] text-brand-wine">
                  {c.punto}
                  <span data-demo={i === 0 ? "fecha" : undefined} className="ml-1 font-semibold text-brand-black">
                    · {c.fecha}
                  </span>
                </span>
              ))}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

const demo: DemoDef = { url: "/pedidos", pasos, Escena };
export default demo;
