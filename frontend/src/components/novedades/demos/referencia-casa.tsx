"use client";

import { Tecleo, estilosNovedades as css, type DemoDef, type PasoDemo } from "../Escenario";

const pasos: PasoDemo[] = [
  { dur: 1200, resalta: 0 },
  { objetivo: "ref-casa", clic: true, dur: 2200, resalta: 0 },
  { objetivo: "ref-resultado", dur: 2400, resalta: 1 },
];

const CAMPOS = [
  { label: "Apartamento", pre: "Apto", ph: "355" },
  { label: "Bloque", pre: "B", ph: "6" },
  { label: "Torre", pre: "T", ph: "9" },
  { label: "Piso", pre: "P", ph: "3" },
];

function Escena({ paso }: { paso: number }) {
  return (
    <div className="flex h-full items-center justify-center p-4">
      <div className="w-full max-w-[380px] rounded-xl border border-brand-brown/10 bg-white p-2.5 shadow-md">
        <p className="mb-1.5 text-[9px] font-bold uppercase tracking-wide text-brand-wine">Contacto y referencia</p>
        <div className="grid grid-cols-[1.4fr_1fr_1fr_1fr_1fr] items-end gap-1">
          {CAMPOS.map((c) => (
            <div key={c.label} className="min-w-0">
              <p className="mb-0.5 truncate text-[7.5px] font-medium">{c.label}</p>
              <div className="flex items-center gap-0.5">
                <span className="text-[8px] font-semibold">{c.pre}</span>
                <span className="min-w-0 flex-1 rounded-md border border-brand-brown/15 py-0.5 text-center text-[8.5px] text-brand-black/30">{c.ph}</span>
              </div>
            </div>
          ))}
          <div className="min-w-0">
            <p className="mb-0.5 text-[7.5px] font-semibold text-brand-amber">Casa</p>
            <div className="flex items-center gap-0.5">
              <span className="text-[8px] font-semibold">C</span>
              <span
                data-demo="ref-casa"
                className={`min-w-0 flex-1 rounded-md border py-0.5 text-center text-[8.5px] ${paso >= 1 ? "border-brand-amber ring-2 ring-brand-amber/30" : "border-brand-brown/15 text-brand-black/30"}`}
              >
                {paso >= 1 ? <Tecleo key="casa" texto="12" inicio={500} ms={180} /> : "12"}
              </span>
            </div>
          </div>
        </div>
        <p data-demo="ref-resultado" className="mt-1.5 text-[8.5px]">
          Se guardará como:{" "}
          {paso >= 2 ? <b className={css.aparecer}>Casa 12</b> : <span className="text-brand-black/40">—</span>}
        </p>
      </div>
    </div>
  );
}

const demo: DemoDef = { url: "/clientes", pasos, Escena };
export default demo;
