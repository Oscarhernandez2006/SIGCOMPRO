import { redirect } from "next/navigation";

export default async function DespachoAnterior({ searchParams }: { searchParams: Promise<{ buscar?: string }> }) {
	const { buscar } = await searchParams;
	redirect(buscar ? `/run-errands/pedidos?buscar=${encodeURIComponent(buscar)}` : "/run-errands/pedidos");
}