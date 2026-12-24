"use client";

import { estilosNovedades as css, type DemoDef, type PasoDemo } from "../Escenario";

const pasos: PasoDemo[] = [
  { objetivo: "la93", dur: 2200, resalta: 0 },
  { objetivo: "la93", dur: 2600, resalta: 1 },
];

function Escena({ paso }: { paso: number }) {
  const corregido = paso >= 1;
  const filas = [
    { punto: "PDV La 93", antes: "013 · TPV OLAYA", despues: "013 · PDV LA 93", demo: "la93" },
    { punto: "PDV Olaya", antes: "013 · TPV OLAYA", despues: "7-013 · TPV OLAYA" },
    { punto: "PDV San Felipe", antes: "012 · TPV SFELIPE", despues: "7-012 · TPV SFELIPE" },
  ];
  return (
    <div className="flex h-full items-start justify-center p-4">
      <div className="w-[280px] space-y-1 rounded-xl border border-brand-brown/10 bg-white p-2.5 shadow-md">
        <p className="font-serif text-[10px] font-bold text-brand-wine">Puntos de venta · Lista de precios</p>
        {filas.map((f) => (
          <div
            key={f.punto}
            data-demo={f.demo}
            className="flex items-center justify-between rounded-md border border-brand-brown/10 px-2 py-1 text-[8px]"
          >
            <span className="font-semibold">{f.punto}</span>
            <span
              key={corregido ? "d" : "a"}
              className={`rounded px-1.5 py-0.5 text-[7.5px] font-semibold ${
                corregido ? `bg-emerald-50 text-emerald-700 ${css.aparecer}` : f.demo ? "bg-rose-50 text-rose-600" : "bg-brand-cream-soft"
              }`}
            >
              {corregido ? f.despues : f.antes}
            </span>
          </div>
        ))}
      </div>
    </div>
  );
}

const demo: DemoDef = { url: "/admin/puntos-venta", pasos, Escena };
export default demo;
