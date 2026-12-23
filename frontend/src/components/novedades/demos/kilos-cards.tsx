"use client";

import { estilosNovedades as css, type DemoDef, type PasoDemo } from "../Escenario";

const pasos: PasoDemo[] = [
  { dur: 1200, resalta: 0 },
  { objetivo: "card-pendientes", dur: 1800, resalta: 0 },
  { objetivo: "card-transito", dur: 1800, resalta: 0 },
  { dur: 900, resalta: 1 },
  { objetivo: "foto-alistados", dur: 2600, resalta: 1 },
];

const CARDS = [
  { k: "card-pendientes", label: "Pendientes", n: 6, kg: "48,5" },
  { k: "card-atrasados", label: "Atrasados", n: 2, kg: "9" },
  { k: "card-alistados", label: "Alistados", n: 1, kg: "3,2" },
  { k: "card-transito", label: "En tránsito", n: 4, kg: "27,8" },
];

function Card({ k, label, n, kg, foco }: { k: string; label: string; n: number; kg: string; foco: boolean }) {
  return (
    <div
      data-demo={k}
      className={`flex items-center gap-1.5 rounded-lg border bg-white p-1.5 shadow-sm transition ${foco ? `border-brand-amber ring-2 ring-brand-amber/40 ${css.pulso}` : "border-brand-brown/10"}`}
    >
      <span className="h-4 w-4 rounded bg-brand-amber/15" />
      <span className="flex-1 text-[8.5px] font-semibold">{label}</span>
      <span className="flex flex-col items-end gap-0.5">
        <span className="text-[13px] font-extrabold leading-none">{n}</span>
        <span className={`rounded-full bg-brand-wine/5 px-1.5 text-[7px] font-bold text-brand-wine ring-1 ring-brand-wine/15 ${css.aparecer}`}>⚖ {kg} kg</span>
      </span>
    </div>
  );
}

function Escena({ paso }: { paso: number }) {
  const foto = paso >= 3;
  return (
    <div className="flex h-full items-center justify-center p-4">
      {!foto ? (
        <div className="grid w-full max-w-[380px] grid-cols-2 gap-1.5">
          {CARDS.map((c) => (
            <Card key={c.k} {...c} foco={(paso === 1 && c.k === "card-pendientes") || (paso === 2 && c.k === "card-transito")} />
          ))}
        </div>
      ) : (
        <div className={`w-full max-w-[380px] rounded-xl border border-brand-brown/10 bg-white p-2 shadow-md ${css.pop}`}>
          <p className="mb-1.5 font-serif text-[11px] font-bold text-brand-wine">Solicitud de extensión · Foto de Despacho</p>
          <div className="grid grid-cols-2 gap-1.5">
            {CARDS.map((c) => (
              <Card key={c.k} {...c} k={c.k === "card-alistados" ? "foto-alistados" : `foto-${c.k}`} foco={paso === 4 && c.k === "card-alistados"} />
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

const demo: DemoDef = { url: (p) => (p >= 3 ? "/admin/solicitudes-extension" : "/despacho"), pasos, Escena };
export default demo;
