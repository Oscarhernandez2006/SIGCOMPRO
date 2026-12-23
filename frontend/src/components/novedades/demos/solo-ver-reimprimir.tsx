"use client";

import { estilosNovedades as css, type DemoDef, type PasoDemo } from "../Escenario";

const pasos: PasoDemo[] = [
  { dur: 1300, resalta: 0 },
  { objetivo: "acc-proceso", dur: 1800, resalta: 0 },
  { objetivo: "acc-transito", dur: 2200, resalta: 1 },
  { objetivo: "acc-entregado", dur: 2400, resalta: 1 },
];

const FILAS = [
  { comanda: "1CS00009209", cliente: "Yuleidys Peña", estado: "En proceso", chip: "bg-amber-100 text-amber-700", demo: "acc-proceso", completo: true },
  { comanda: "1CS00009201", cliente: "Kelly Agamez", estado: "En tránsito", chip: "bg-sky-100 text-sky-700", demo: "acc-transito", completo: false },
  { comanda: "1CS00009200", cliente: "Casa Ancestral", estado: "Entregado", chip: "bg-green-100 text-green-700", demo: "acc-entregado", completo: false },
];

const Ic = ({ c, t }: { c: string; t: string }) => (
  <span className={`flex h-4 w-4 items-center justify-center rounded border text-[7px] ${c}`}>{t}</span>
);

function Escena({ paso }: { paso: number }) {
  return (
    <div className="flex h-full items-center justify-center p-4">
      <div className="w-full max-w-[400px] rounded-xl border border-brand-brown/10 bg-white p-2 shadow-md">
        <p className="mb-1.5 font-serif text-[12px] font-bold text-brand-wine">Pedidos</p>
        {FILAS.map((f) => {
          const foco = (paso === 1 && f.demo === "acc-proceso") || (paso === 2 && f.demo === "acc-transito") || (paso === 3 && f.demo === "acc-entregado");
          return (
            <div key={f.comanda} className="flex items-center gap-2 border-t border-brand-brown/5 py-1.5 text-[8.5px]">
              <span className="w-[68px] font-semibold text-brand-wine">{f.comanda}</span>
              <span className="flex-1 truncate">{f.cliente}</span>
              <span className={`rounded-full px-1.5 py-0.5 text-[7.5px] font-semibold ${f.chip}`}>{f.estado}</span>
              <span
                data-demo={f.demo}
                className={`flex w-[92px] justify-end gap-0.5 rounded px-0.5 py-0.5 transition ${foco ? `ring-2 ring-brand-amber ${css.pulso}` : ""}`}
              >
                <Ic c="border-brand-brown/20" t="👁" />
                <Ic c="border-brand-brown/20" t="🖨" />
                {f.completo && (
                  <>
                    <Ic c="border-brand-brown/20 text-brand-wine" t="✎" />
                    <Ic c="border-red-200 text-red-600" t="⊘" />
                    <Ic c="border-orange-200 text-orange-600" t="▭" />
                  </>
                )}
              </span>
            </div>
          );
        })}
      </div>
    </div>
  );
}

const demo: DemoDef = { url: "/pedidos", pasos, Escena };
export default demo;
