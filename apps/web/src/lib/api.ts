"use client";

/**
 * Todo lo que la web le pide a la API pasa por aquí. Cada petición y su respuesta están en
 * contract.ts. Los errores salen siempre como ApiProblem, con un texto en español que ya se
 * puede enseñar.
 */
import type { ApiError, FileLink, Me, UploadSession } from "./contract";
import { connectionLost, connectionWorks } from "./connection";
import { closeSession, currentToken, keepMe, keepToken, sessionTurn } from "./session";

export const API_URL = (process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:4000").replace(/\/+$/, "");

export class ApiProblem extends Error {
  constructor(
    message: string,
    /** Código HTTP. Cero: no hubo respuesta. */
    readonly status: number,
    readonly code: string | null = null,
    /** Qué corregir en cada campo del formulario. */
    readonly fields: Record<string, string> = {}
  ) {
    super(message);
    this.name = "ApiProblem";
  }

  /** No llegó a la API: se puede repetir cuando vuelva la señal. */
  get offline() {
    return this.status === 0;
  }
}

export type Query = Record<string, string | number | boolean | null | undefined>;

/** Agrega los filtros a la dirección. Lo vacío no se manda. */
export function withQuery(path: string, query: Query = {}): string {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(query)) {
    if (value !== null && value !== undefined && value !== "" && value !== false) {
      params.set(key, value === true ? "1" : String(value));
    }
  }
  const text = params.toString();
  return text ? `${path}${path.includes("?") ? "&" : "?"}${text}` : path;
}

/** Dirección completa de una foto, portada o archivo (la API las manda relativas). */
export function fileUrl(path: string): string;
export function fileUrl(path: string | null | undefined): string | null;
export function fileUrl(path: string | null | undefined): string | null {
  return path ? (/^(https?:|blob:|data:)/.test(path) ? path : `${API_URL}${path}`) : null;
}

type Options = { query?: Query; signal?: AbortSignal; timeoutMs?: number };

const NO_ANSWER = "No pudimos conectar. Revisa tu señal e inténtalo otra vez.";
const TOO_SLOW = "La señal está muy lenta y no hubo respuesta. Inténtalo otra vez.";

function fallbackMessage(status: number): string {
  if (status === 403) {
    return "Tu cuenta no tiene permiso para hacer esto.";
  }
  if (status === 404) {
    return "Eso ya no existe o cambió de lugar.";
  }
  if (status === 413) {
    return "El archivo pesa demasiado.";
  }
  if (status === 429) {
    return "Fueron muchos intentos seguidos. Espera un momento.";
  }
  return status >= 500 ? "Algo falló de nuestro lado. Inténtalo otra vez en un momento." : "No se pudo completar. Revisa los datos.";
}

function toProblem(status: number, body: unknown): ApiProblem {
  const shaped = (body && typeof body === "object" ? body : {}) as Partial<ApiError>;
  return new ApiProblem(
    typeof shaped.error === "string" && shaped.error ? shaped.error : fallbackMessage(status),
    status,
    shaped.code ?? null,
    shaped.fields ?? {}
  );
}

/** Lo que cambia para toda la app según lo que contestó: la sesión que terminó, la contraseña por cambiar. */
function noticeProblem(problem: ApiProblem, token: string | null) {
  if (problem.status === 401 && token && token === currentToken()) {
    closeSession("expired");
  }
  if (problem.code === "PASSWORD_CHANGE_REQUIRED") {
    void refreshMe().catch(() => {});
  }
  return problem;
}

async function send(method: string, path: string, body: unknown, options: Options): Promise<Response> {
  const token = currentToken();
  const headers: Record<string, string> = token ? { authorization: `Bearer ${token}` } : {};
  const raw = body instanceof FormData || body instanceof Blob;
  if (body !== undefined && !raw) {
    headers["content-type"] = "application/json";
  } else if (body instanceof Blob) {
    headers["content-type"] = "application/octet-stream";
  }
  const limit = new AbortController();
  const timer = setTimeout(() => limit.abort(), options.timeoutMs ?? 30_000);
  const cancel = () => limit.abort();
  options.signal?.addEventListener("abort", cancel);
  let response: Response;
  try {
    response = await fetch(`${API_URL}${withQuery(path, options.query)}`, {
      method,
      headers,
      signal: limit.signal,
      ...(body === undefined ? {} : { body: raw ? (body as BodyInit) : JSON.stringify(body) })
    });
  } catch (error) {
    if (options.signal?.aborted) {
      throw error;
    }
    if (limit.signal.aborted) {
      throw new ApiProblem(TOO_SLOW, 0, "TIMEOUT");
    }
    connectionLost();
    throw new ApiProblem(NO_ANSWER, 0, "OFFLINE");
  } finally {
    clearTimeout(timer);
    options.signal?.removeEventListener("abort", cancel);
  }
  connectionWorks();
  if (!response.ok) {
    throw noticeProblem(toProblem(response.status, await response.json().catch(() => null)), token);
  }
  return response;
}

/** Manda la petición y lee lo que contestó. */
async function ask(method: string, path: string, body: unknown, options: Options = {}): Promise<{ data: unknown; headers: Headers }> {
  const turn = sessionTurn();
  const response = await send(method, path, body, options);
  const data: unknown = response.status === 204 ? undefined : await response.json();
  if (turn !== sessionTurn()) {
    // Con señal lenta dio tiempo de salir y de que entrara otra persona: esto ya no es de quien está aquí.
    throw new ApiProblem("Esa respuesta era para quien usó la app antes.", 0, "OTHER_SESSION");
  }
  return { data, headers: response.headers };
}

const json = async <T>(...request: Parameters<typeof ask>) => (await ask(...request)).data as T;

export const api = {
  get: <T>(path: string, query?: Query, options: Options = {}) => json<T>("GET", path, undefined, { ...options, ...(query ? { query } : {}) }),
  post: <T>(path: string, body: unknown = {}, options?: Options) => json<T>("POST", path, body, options),
  put: <T>(path: string, body: unknown = {}, options?: Options) => json<T>("PUT", path, body, options),
  delete: <T>(path: string, body?: unknown, options?: Options) => json<T>("DELETE", path, body, options)
};

/** Vuelve a preguntar quién es y qué puede hacer: sus permisos pudieron cambiar. */
export async function refreshMe(): Promise<Me> {
  const { data, headers } = await ask("GET", "/me", undefined);
  keepToken(headers.get("X-Session-Token"));
  keepMe(data as Me);
  return data as Me;
}

// ---------------------------------------------------------------------------
// Bajar archivos
// ---------------------------------------------------------------------------

export type Download = { blob: Blob; name: string };

/** Pide un archivo que necesita sesión (PDF, Excel). */
export async function download(
  path: string,
  options: Options & { method?: "GET" | "POST"; body?: unknown; name?: string } = {}
): Promise<Download> {
  const { method = "GET", body, name, ...rest } = options;
  const response = await send(method, path, body, { timeoutMs: 90_000, ...rest });
  return { blob: await response.blob(), name: nameIn(response.headers.get("content-disposition")) ?? name ?? "archivo" };
}

function nameIn(disposition: string | null): string | null {
  const encoded = /filename\*=(?:UTF-8'')?([^;]+)/i.exec(disposition ?? "")?.[1];
  if (encoded) {
    try {
      return decodeURIComponent(encoded.trim().replace(/^"|"$/g, ""));
    } catch {
      // Viene mal escrito: sirve el nombre simple.
    }
  }
  return /filename="?([^";]+)"?/i.exec(disposition ?? "")?.[1]?.trim() ?? null;
}

/** Lo guarda en el teléfono o la computadora. */
export function saveFile({ blob, name }: Download) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = name;
  document.body.append(link);
  link.click();
  link.remove();
  // El iPhone tarda en leerlo: soltarlo de inmediato deja la descarga en blanco.
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

/** Este teléfono puede mandar archivos directo a WhatsApp, correo u otra app. */
export function canShareFiles(): boolean {
  try {
    return typeof navigator.canShare === "function" && navigator.canShare({ files: [new File(["a"], "a.pdf", { type: "application/pdf" })] });
  } catch {
    return false;
  }
}

/**
 * Abre el menú de compartir del teléfono. BLOCKED: el navegador pide otro toque, porque el
 * archivo tardó en llegar y ya no lo relaciona con el primero.
 */
export async function shareFile({ blob, name }: Download, text?: string): Promise<"SHARED" | "CLOSED" | "BLOCKED"> {
  try {
    await navigator.share({ files: [new File([blob], name, { type: blob.type || "application/pdf" })], ...(text ? { text } : {}) });
    return "SHARED";
  } catch (error) {
    return error instanceof DOMException && error.name === "AbortError" ? "CLOSED" : "BLOCKED";
  }
}

// ---------------------------------------------------------------------------
// Subir archivos
// ---------------------------------------------------------------------------

type UploadOptions = {
  /** Campo del archivo. De costumbre, "file". */
  field?: string;
  fields?: Record<string, string | null | undefined>;
  /** De 0 a 100. */
  onProgress?: (percent: number) => void;
  signal?: AbortSignal;
};

/** Sube una foto, una firma o un documento de hasta 25 MB. */
export function upload<T>(path: string, file: Blob | null, options: UploadOptions = {}): Promise<T> {
  const form = new FormData();
  // Los datos van antes que el archivo: la API los lee en ese orden.
  for (const [key, value] of Object.entries(options.fields ?? {})) {
    if (value !== null && value !== undefined) {
      form.append(key, value);
    }
  }
  if (file) {
    form.append(options.field ?? "file", file, file instanceof File ? file.name : "archivo");
  }
  const token = currentToken();
  return new Promise<T>((resolve, reject) => {
    const request = new XMLHttpRequest();
    request.open("POST", `${API_URL}${path}`);
    request.responseType = "json";
    if (token) {
      request.setRequestHeader("authorization", `Bearer ${token}`);
    }
    request.upload.onprogress = (event) => {
      if (event.lengthComputable) {
        options.onProgress?.(Math.round((event.loaded / event.total) * 100));
      }
    };
    request.onload = () => {
      connectionWorks();
      if (request.status >= 200 && request.status < 300) {
        resolve(request.response as T);
      } else {
        reject(noticeProblem(toProblem(request.status, request.response), token));
      }
    };
    request.onerror = () => {
      connectionLost();
      reject(new ApiProblem(NO_ANSWER, 0, "OFFLINE"));
    };
    request.onabort = () => reject(new ApiProblem("Se canceló la subida.", 0, "CANCELLED"));
    options.signal?.addEventListener("abort", () => request.abort());
    request.send(form);
  });
}

/**
 * Sube un video o un archivo pesado por tramos. Si se corta la señal espera y sigue donde
 * iba, sin empezar de cero.
 */
export async function uploadLarge(
  file: File,
  options: {
    courseId?: string;
    lessonId?: string;
    onProgress?: (percent: number) => void;
    /** Avisa cuando está esperando señal y cuando ya siguió. */
    onWaiting?: (waiting: boolean) => void;
    signal?: AbortSignal;
  } = {}
): Promise<FileLink> {
  const { courseId, lessonId, onProgress, onWaiting, signal } = options;
  const cancelled = () => new ApiProblem("Se canceló la subida.", 0, "CANCELLED");
  const session = await api.post<UploadSession>("/assets/uploads", { name: file.name, sizeBytes: file.size });
  const base = `/assets/uploads/${session.id}`;
  let sent = 0;
  let failures = 0;
  const going = () => {
    if (signal?.aborted) {
      throw cancelled();
    }
  };
  /** Sin señal espera lo que haga falta, cada vez un poco más. Si no tiene remedio, lo dice. */
  const hold = async (error: unknown) => {
    going();
    const problem = error instanceof ApiProblem ? error : null;
    const misplaced = problem?.code === "OFFSET";
    const passing = misplaced || (problem?.status ?? 0) >= 500;
    failures += 1;
    if (!problem?.offline && (!passing || failures > 40)) {
      throw error;
    }
    if (!misplaced) {
      onWaiting?.(true);
      await new Promise((resolve) => setTimeout(resolve, Math.min(1000 * failures, 10_000)));
    }
    going();
  };
  try {
    while (sent < file.size) {
      going();
      try {
        const part = file.slice(sent, sent + session.partBytes);
        const { received } = await json<{ received: number }>("PUT", base, part, {
          query: { offset: String(sent) },
          timeoutMs: 120_000,
          ...(signal ? { signal } : {})
        });
        sent = received;
        failures = 0;
        onWaiting?.(false);
        onProgress?.(Math.round((sent / file.size) * 100));
      } catch (error) {
        await hold(error);
        // Lo que de verdad llegó: el tramo pudo guardarse aunque la respuesta se perdiera.
        sent = await api.get<{ received: number }>(base).then(
          (progress) => progress.received,
          () => sent
        );
      }
    }
    // Ya llegó completo: perder la señal justo aquí no obliga a subirlo otra vez.
    for (;;) {
      try {
        return await api.post<FileLink>(`${base}/finish`, { ...(courseId ? { courseId } : {}), ...(lessonId ? { lessonId } : {}) }, { timeoutMs: 90_000 });
      } catch (error) {
        await hold(error);
      }
    }
  } catch (error) {
    void api.delete(base).catch(() => {});
    throw error;
  }
}
