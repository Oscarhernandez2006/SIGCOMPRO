"use client";

import { estilosNovedades as css, type DemoDef, type PasoDemo } from "../Escenario";

const pasos: PasoDemo[] = [
  { dur: 1200, resalta: 0 },
  { objetivo: "ruta-asignado", dur: 2000, resalta: 0 },
  { objetivo: "ruta-tiempo", dur: 2200, resalta: 1 },
  { objetivo: "ruta-tiempo", dur: 2600, resalta: 2 },
];

function Escena({ paso }: { paso: number }) {
  const entregado = paso >= 3;
  return (
    <div className="flex h-full items-center justify-center p-4">
      <div className="w-[170px] rounded-xl border border-brand-brown/10 bg-white p-2 shadow-md">
        <p className="mb-1 text-center text-[8px] font-bold uppercase tracking-wide">Temporizador</p>
        <p className="text-center text-[7px] font-bold uppercase">Producción (1h)</p>
        <p className="mb-1 rounded border border-green-200 bg-green-50 py-0.5 text-center text-[8.5px] font-bold text-green-700">✓ Cumplido</p>
        <p className="text-center text-[7px] font-bold uppercase">Entrega (2h)</p>
        <p className="rounded border border-green-200 bg-green-50 py-0.5 text-center text-[8.5px] font-bold text-green-700">✓ Cumplido</p>
        <div className={`mt-1.5 rounded-lg border border-sky-200 bg-sky-50/60 px-1.5 py-1 text-[8px] ${css.aparecer}`}>
          <p className="mb-0.5 text-center text-[7px] font-bold uppercase tracking-wide text-sky-700">Ruta Drivin</p>
          <p data-demo="ruta-asignado" className={`flex justify-between rounded px-0.5 ${paso === 1 ? `ring-2 ring-brand-amber ${css.pulso}` : ""}`}>
            <span>Asignado</span>
            <b>01:55 p. m.</b>
          </p>
          {entregado && (
            <p className={`flex justify-between px-0.5 ${css.aparecer}`}>
              <span>Entregado</span>
              <b>03:08 p. m.</b>
            </p>
          )}
          <p
            data-demo="ruta-tiempo"
            className={`mt-0.5 rounded py-0.5 text-center text-[9px] font-bold ${entregado ? "bg-sky-600 text-white" : "bg-amber-100 text-amber-700"} ${
              paso >= 2 ? css.pulso : ""
            }`}
          >
            ⏱ {entregado ? "1 h 13 min" : "En ruta · 42 min"}
          </p>
        </div>
      </div>
    </div>
  );
}

const demo: DemoDef = { url: "/despacho", pasos, Escena };
export default demo;
