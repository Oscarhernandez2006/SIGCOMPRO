"use client";

import { MiniBoton, estilosNovedades as css, type DemoDef, type PasoDemo } from "../Escenario";

const pasos: PasoDemo[] = [
  { objetivo: "paso-permisos", clic: true, dur: 1800, resalta: 0 },
  { objetivo: "mosaico", dur: 2600, resalta: 1 },
];

const tarjetas = [
  ["Pedidos", 6],
  ["Despacho", 5],
  ["Históricos", 0],
  ["Clientes", 4],
  ["Cotizaciones", 3],
  ["Dashboard", 0],
  ["Direcciones", 4],
  ["Productos", 1],
  ["Monitoreo", 0],
  ["Club", 3],
  ["Run Errands", 1],
  ["Cuadre", 0],
] as const;

function Escena({ paso }: { paso: number }) {
  const ancho = paso >= 1;
  return (
    <div className="flex h-full items-start justify-center p-3">
      <div
        className={`space-y-1.5 rounded-xl border border-brand-brown/10 bg-white p-2 shadow-md transition-all duration-500 ${
          ancho ? "w-[330px]" : "w-[200px]"
        }`}
      >
        <div className="flex items-center justify-between">
          <p className="font-serif text-[10px] font-bold text-brand-wine">Editar usuario</p>
          <MiniBoton demo="paso-permisos" tono="borde">2 Permisos</MiniBoton>
        </div>
        <div data-demo="mosaico" className={`gap-1 ${ancho ? `columns-4 ${css.aparecer}` : "columns-2"}`}>
          {tarjetas.map(([nombre, n]) => (
            <div key={nombre} className="mb-1 break-inside-avoid rounded border border-brand-brown/10 bg-brand-cream-soft/40 p-1">
              <p className="text-[7px] font-bold">☑ {nombre}</p>
              {Array.from({ length: n }).map((_, i) => (
                <div key={i} className="ml-2 mt-0.5 h-1 rounded bg-brand-brown/15" />
              ))}
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

const demo: DemoDef = { url: "/admin/usuarios", pasos, Escena };
export default demo;
