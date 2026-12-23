export function formatoKg(kg: number): string {
  return (Number.isFinite(kg) ? kg : 0).toLocaleString("es-CO", { maximumFractionDigits: 1 });
}

/** Chip con el total de kilos (balanza + "12,5 kg"). */
export function ChipKilos({ kg }: { kg: number }) {
  return (
    <span
      title="Total de kilos"
      className="inline-flex items-center gap-1 whitespace-nowrap rounded-full bg-brand-wine/5 px-2 py-0.5 text-[10px] font-bold text-brand-wine ring-1 ring-brand-wine/15"
    >
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" className="h-3 w-3">
        <path strokeLinecap="round" strokeLinejoin="round" d="M12 3v17.25m0 0c-1.472 0-2.882.265-4.185.75M12 20.25c1.472 0 2.882.265 4.185.75M18.75 4.97A48.416 48.416 0 0 0 12 4.5c-2.291 0-4.545.16-6.75.47m13.5 0c1.01.143 2.01.317 3 .52m-3-.52 2.62 10.726c.122.499-.106 1.028-.589 1.202a5.988 5.988 0 0 1-2.031.352 5.988 5.988 0 0 1-2.031-.352c-.483-.174-.711-.703-.59-1.202L18.75 4.971Zm-16.5.52c.99-.203 1.99-.377 3-.52m0 0 2.62 10.726c.122.499-.106 1.028-.589 1.202a5.989 5.989 0 0 1-2.031.352 5.989 5.989 0 0 1-2.031-.352c-.483-.174-.711-.703-.59-1.202L5.25 4.971Z" />
      </svg>
      {formatoKg(kg)} kg
    </span>
  );
}

/** Lado derecho de una card de Despacho: cantidad grande y, debajo, sus kilos. */
export default function ConteoKilos({ cantidad, kg }: { cantidad: number; kg: number }) {
  return (
    <span className="ml-auto flex shrink-0 flex-col items-end gap-1">
      <span className="text-2xl font-extrabold leading-none text-brand-black">{cantidad}</span>
      <ChipKilos kg={kg} />
    </span>
  );
}
