import { apiFetch } from "./api";
import { API_URL } from "./api";
import { getToken, limpiarSesion } from "./auth";

export interface Cliente {
  id: string;
  nit_cedula: string;
  nombre: string | null;
  apellidos: string | null;
  direccion: string | null;
  referencia: string | null;
  barrio: string | null;
  ciudad: string | null;
  telefono: string | null;
  correo: string | null;
  punto_venta: string | null;
  lat: number | null;
  lng: number | null;
  activo: boolean;
  horeca: boolean;
  /** Fundación: se marca en el código original y se aplica a sus alternas ("<nit>-N"). */
  fundacion?: boolean;
  direccion_incorrecta: boolean;
  /** El nombre registrado no corresponde a la cédula (validación ADRES). */
  no_confiable?: boolean;
  no_confiable_motivo?: string | null;
  no_confiable_en?: string | null;
  /** Última validación de la cédula contra ADRES; null = sin validar. */
  cedula_validada_en?: string | null;
  dias_despacho?: string[];
  vendedor_asignado: string | null;
  creado_en: string;
  /** Respuesta de crear/actualizar: alternas a las que se aplicó la fundación. */
  alternas_actualizadas?: number;
}

export interface ListarClientesResp {
  items: Cliente[];
  total: number;
}

export interface ClienteInput {
  nit_cedula: string;
  nombre?: string;
  apellidos?: string;
  direccion?: string;
  referencia?: string;
  barrio?: string;
  ciudad?: string;
  telefono?: string;
  correo?: string;
  punto_venta?: string;
  lat?: number | null;
  lng?: number | null;
  activo?: boolean;
  horeca?: boolean;
  fundacion?: boolean;
  direccion_incorrecta?: boolean;
  no_confiable?: boolean;
  no_confiable_motivo?: string;
  /** La cédula se validó contra ADRES en este formulario. */
  cedula_validada?: boolean;
  dias_despacho?: string[];
  vendedor_asignado?: string;
}

export function listarClientes(
  q: string,
  limit: number,
  offset: number,
): Promise<ListarClientesResp> {
  const params = new URLSearchParams();
  if (q.trim()) params.set("q", q.trim());
  params.set("limit", String(limit));
  params.set("offset", String(offset));
  return apiFetch<ListarClientesResp>(`/clientes?${params.toString()}`);
}

/** Exporta todos los clientes sin límite de paginación. */
export function exportarClientes(): Promise<Cliente[]> {
  return apiFetch<Cliente[]>("/clientes/exportar");
}

/** Punto donde compró un cliente y día (YYYY-MM-DD) de su última compra allí. */
export interface PuntoComprado {
  punto: string;
  fecha: string;
}

/**
 * Últimos puntos de venta donde han comprado los clientes indicados (por
 * NIT/cédula), más recientes primero (máx. 3 por cliente).
 */
export function puntosCompradosClientes(
  nits: string[],
): Promise<Record<string, PuntoComprado[]>> {
  const lista = Array.from(new Set(nits.map((n) => n.trim()).filter(Boolean)));
  if (lista.length === 0) return Promise.resolve({});
  const qs = new URLSearchParams({ nits: lista.join(",") }).toString();
  return apiFetch<Record<string, PuntoComprado[]>>(`/clientes/puntos-comprados?${qs}`);
}

/** Estadísticas de clientes según la calidad de su ubicación. */
export interface EstadisticasClientes {
  total: number;
  validados: number;
  incorrectos: number;
  sinVerificar: number;
}
export function estadisticasClientes(): Promise<EstadisticasClientes> {
  return apiFetch<EstadisticasClientes>("/clientes/estadisticas");
}

export type EstadoUbicacion = "validado" | "incorrecto" | "sin";

/**
 * Clasifica la ubicación de un cliente:
 * - "incorrecto": marcada manualmente como incorrecta (para revisión), o con
 *   coordenadas inválidas (0,0 o fuera de rango).
 * - "validado": coordenadas presentes y dentro de rango válido.
 * - "sin": sin coordenadas (el mapa nunca se abrió/confirmó).
 */
export function estadoUbicacion(c: {
  lat: number | null;
  lng: number | null;
  direccion_incorrecta?: boolean | null;
}): EstadoUbicacion {
  if (c.direccion_incorrecta) return "incorrecto";
  if (c.lat == null || c.lng == null) return "sin";
  const latOk = c.lat >= -90 && c.lat <= 90;
  const lngOk = c.lng >= -180 && c.lng <= 180;
  if (!latOk || !lngOk || (c.lat === 0 && c.lng === 0)) return "incorrecto";
  return "validado";
}

export function crearCliente(input: ClienteInput): Promise<Cliente> {
  return apiFetch<Cliente>("/clientes", {
    method: "POST",
    body: JSON.stringify(input),
  });
}

export function actualizarCliente(
  id: string,
  input: Partial<ClienteInput>,
): Promise<Cliente> {
  return apiFetch<Cliente>(`/clientes/${id}`, {
    method: "PATCH",
    body: JSON.stringify(input),
  });
}

export function eliminarCliente(id: string): Promise<{ id: string }> {
  return apiFetch<{ id: string }>(`/clientes/${id}`, {
    method: "DELETE",
  });
}

export interface ImportacionResumen {
  totalFilas: number;
  creados: number;
  actualizados: number;
  sinCambios: number;
  descartadas: number;
}

/**
 * Sube el Excel de BD Clientes para crear/actualizar clientes.
 * Usa FormData (no JSON), por eso no pasa por apiFetch.
 */
export async function importarClientesDB(
  archivo: File,
  onProgress?: (fase: "subiendo" | "procesando", pct: number) => void,
): Promise<ImportacionResumen> {
  const token = getToken();
  const form = new FormData();
  form.append("archivo", archivo);

  // Se usa XMLHttpRequest para poder reportar el progreso de SUBIDA del archivo
  // (fetch no expone el progreso de upload). Al terminar la subida, el servidor
  // procesa (fase indeterminada).
  return new Promise<ImportacionResumen>((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open("POST", `${API_URL}/clientes/importar`);
    if (token) xhr.setRequestHeader("Authorization", `Bearer ${token}`);

    xhr.upload.onprogress = (e) => {
      if (e.lengthComputable && onProgress) {
        onProgress("subiendo", Math.round((e.loaded / e.total) * 100));
      }
    };
    xhr.upload.onload = () => onProgress?.("procesando", 100);

    xhr.onload = () => {
      if (xhr.status === 401) {
        limpiarSesion();
        if (typeof window !== "undefined") window.location.href = "/";
        reject(new Error("Sesión expirada"));
        return;
      }
      let data: unknown = null;
      try {
        data = xhr.responseText ? JSON.parse(xhr.responseText) : null;
      } catch {
        /* respuesta no JSON */
      }
      if (xhr.status >= 200 && xhr.status < 300) {
        resolve(data as ImportacionResumen);
      } else {
        const msg =
          (data as { message?: string | string[] } | null)?.message ??
          "No se pudo importar";
        reject(new Error(Array.isArray(msg) ? msg.join(", ") : msg));
      }
    };
    xhr.onerror = () => reject(new Error("Error de red al importar el archivo"));
    xhr.send(form);
  });
}

/** Barrios ya registrados (autocompletar), opcionalmente filtrados por ciudad. */
export function buscarBarrios(q: string, ciudad?: string): Promise<string[]> {
  const params = new URLSearchParams();
  if (q.trim()) params.set("q", q.trim());
  if (ciudad && ciudad.trim()) params.set("ciudad", ciudad.trim());
  return apiFetch<string[]>(`/clientes/barrios?${params.toString()}`);
}
