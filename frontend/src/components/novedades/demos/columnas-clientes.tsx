"use client";

import { estilosNovedades as css, type DemoDef, type PasoDemo } from "../Escenario";

const pasos: PasoDemo[] = [
  { dur: 1200, resalta: 0 },
  { objetivo: "col-tipo", dur: 2200, resalta: 0 },
  { objetivo: "col-validacion", dur: 2400, resalta: 1 },
  { objetivo: "val-noconf", dur: 2200, resalta: 2 },
];

const CHIP = "whitespace-nowrap rounded-full px-1.5 py-0.5 text-[7.5px] font-semibold ring-1";
const FILAS = [
  { n: "Aadd.inversiones S.a.s.", tipo: ["HORECA", "bg-violet-50 text-violet-700 ring-violet-200"], val: ["✓ Validado", "bg-green-50 text-green-700 ring-green-200"] },
  { n: "Aaron Alfredo Angulo", tipo: ["Hogar", "bg-brand-amber/10 text-brand-amber ring-brand-amber/25"], val: ["⚠ No confiable", "bg-red-50 text-red-700 ring-red-200"], d: "val-noconf" },
  { n: "Fundación Huellas", tipo: ["Fundación", "bg-sky-50 text-sky-700 ring-sky-200"], val: ["Sin validar", "bg-gray-50 text-gray-500 ring-gray-200"] },
];

function Escena({ paso }: { paso: number }) {
  return (
    <div className="flex h-full items-center justify-center p-4">
      <div className="w-full max-w-[400px] rounded-xl border border-brand-brown/10 bg-white p-2 shadow-md">
        <p className="mb-1.5 font-serif text-[12px] font-bold text-brand-wine">Clientes</p>
        <div className="grid grid-cols-[1fr_64px_74px] gap-1 border-b border-brand-brown/10 pb-1 text-[7.5px] font-bold uppercase text-brand-black/70">
          <span>Nombre</span>
          <span data-demo="col-tipo" className={`text-center ${paso === 1 ? "text-brand-amber" : ""}`}>Tipo</span>
          <span data-demo="col-validacion" className={`text-center ${paso >= 2 ? "text-brand-amber" : ""}`}>Validación</span>
        </div>
        {FILAS.map((f) => (
          <div key={f.n} className="grid grid-cols-[1fr_64px_74px] items-center gap-1 border-b border-brand-brown/5 py-1.5 text-[8.5px]">
            <span className="truncate">{f.n}</span>
            <span className={`text-center ${paso === 1 ? css.pulso : ""}`}>
              <span className={`${CHIP} ${f.tipo[1]}`}>{f.tipo[0]}</span>
            </span>
            <span data-demo={f.d} className={`text-center ${paso === 2 || (paso === 3 && f.d) ? css.pulso : ""}`}>
              <span className={`${CHIP} ${f.val[1]}`}>{f.val[0]}</span>
            </span>
          </div>
        ))}
        {paso === 3 && (
          <p className={`mt-1.5 rounded-md bg-red-50 px-2 py-1 text-[8px] text-red-800 ${css.aparecer}`}>
            El nombre registrado no corresponde a la cédula.
          </p>
        )}
      </div>
    </div>
  );
}

const demo: DemoDef = { url: "/clientes", pasos, Escena };
export default demo;
