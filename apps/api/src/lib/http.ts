/**
 * Errores y validación de la API. Todo lo que sale de aquí lo puede leer una persona:
 * las pantallas muestran `error` tal cual, así que va en español y sin tecnicismos.
 *
 * En una ruta se lanza el error (`throw notFound("No se encontró el curso")`) y
 * `registerErrorHandling` lo convierte en respuesta.
 */
import type { FastifyInstance } from "fastify";
import { z, type ZodError, type ZodType } from "zod";

export type ErrorFields = Record<string, string>;

export class HttpError extends Error {
  readonly statusCode: number;
  readonly code: string | undefined;
  readonly fields: ErrorFields | undefined;

  constructor(statusCode: number, message: string, options: { code?: string; fields?: ErrorFields } = {}) {
    super(message);
    this.name = "HttpError";
    this.statusCode = statusCode;
    this.code = options.code;
    this.fields = options.fields;
  }
}

/** 400: los datos que mandó la persona no sirven. */
export function badRequest(message: string, fields?: ErrorFields) {
  return new HttpError(400, message, { code: "BAD_REQUEST", ...(fields ? { fields } : {}) });
}

/** 401: no hay sesión o ya no vale. La web regresa a la pantalla de entrada. */
export function unauthorized(message = "Tu sesión terminó. Vuelve a entrar.") {
  return new HttpError(401, message, { code: "UNAUTHORIZED" });
}

/** 403: hay sesión, pero no permiso. */
export function forbidden(message = "No tienes permiso para hacer esto.") {
  return new HttpError(403, message, { code: "FORBIDDEN" });
}

/** 404: no existe, o no se le puede decir a esta persona que existe. */
export function notFound(message = "No encontramos lo que buscas.") {
  return new HttpError(404, message, { code: "NOT_FOUND" });
}

/** 409: existe, pero en este momento no se puede hacer. `code` sirve a la pantalla. */
export function conflict(message: string, code = "CONFLICT") {
  return new HttpError(409, message, { code });
}

/** 410: existió y ya no vale (un enlace usado, una constancia revocada). */
export function gone(message: string, code = "GONE") {
  return new HttpError(410, message, { code });
}

// ---------------------------------------------------------------------------
// Validación con mensajes en español
// ---------------------------------------------------------------------------

type RawIssue = {
  code?: string;
  expected?: unknown;
  input?: unknown;
  origin?: string;
  minimum?: unknown;
  maximum?: unknown;
  format?: string;
};

/** Traduce lo que falló en un campo a una frase corta que diga qué corregir. */
export function issueMessage(issue: RawIssue): string {
  switch (issue.code) {
    case "invalid_type":
      if (issue.input === undefined || issue.input === null || issue.input === "") {
        return "Falta este dato.";
      }
      if (issue.expected === "number" || issue.expected === "int") {
        return "Escribe un número.";
      }
      if (issue.expected === "date") {
        return "Escribe una fecha válida.";
      }
      return "Este dato no es válido.";
    case "too_small": {
      const minimum = Number(issue.minimum);
      if (issue.origin === "string") {
        return minimum <= 1 ? "Falta este dato." : `Escribe al menos ${minimum} caracteres.`;
      }
      if (issue.origin === "array" || issue.origin === "set") {
        return minimum <= 1 ? "Elige al menos una opción." : `Elige al menos ${minimum} opciones.`;
      }
      return `El mínimo es ${String(issue.minimum)}.`;
    }
    case "too_big": {
      if (issue.origin === "string") {
        return `Escribe ${String(issue.maximum)} caracteres como máximo.`;
      }
      if (issue.origin === "array" || issue.origin === "set") {
        return `El máximo es de ${String(issue.maximum)} opciones.`;
      }
      return `El máximo es ${String(issue.maximum)}.`;
    }
    case "invalid_format":
      if (issue.format === "email") {
        return "Escribe un correo válido, por ejemplo nombre@empresa.com.";
      }
      if (issue.format === "url") {
        return "Escribe una dirección web completa, con https://.";
      }
      return "Este dato no tiene el formato correcto.";
    case "invalid_value":
    case "invalid_union":
      return "Elige una de las opciones.";
    default:
      return "Este dato no es válido.";
  }
}

z.config({ customError: (issue) => issueMessage(issue as RawIssue) });

/** Primer problema de cada campo, con la ruta escrita como `courses.0.dueDays`. */
export function errorFields(error: ZodError): ErrorFields {
  const fields: ErrorFields = {};
  for (const issue of error.issues) {
    const key = issue.path.length > 0 ? issue.path.map(String).join(".") : "_";
    fields[key] ??= issue.message;
  }
  return fields;
}

/** Varios identificadores en la dirección, separados por comas. */
export const idList = (max: number) =>
  z
    .string()
    .default("")
    .transform((text) => text.split(",").filter(Boolean))
    .pipe(z.array(z.string().max(60)).max(max));

/** Valida `value` y devuelve los datos ya limpios. Si algo no cuadra, lanza un 400. */
export function parse<T extends ZodType>(schema: T, value: unknown): z.output<T> {
  const result = schema.safeParse(value);
  if (result.success) {
    return result.data;
  }
  const fields = errorFields(result.error);
  const entries = Object.entries(fields);
  const message =
    entries.length === 1 && entries[0]![0] === "_" ? entries[0]![1] : "Revisa los datos marcados y vuelve a intentarlo.";
  throw badRequest(message, fields);
}

/** Texto opcional: quita espacios y convierte "" en null. */
export const optionalText = (max = 500) =>
  z
    .string()
    .trim()
    .max(max)
    .nullish()
    .transform((value) => (value === undefined ? undefined : value === null || value === "" ? null : value));

/** `{ id }` que viene en la dirección. */
export const idParams = z.object({ id: z.string().min(1).max(60) });

/** `?preview=1`: verlo como quien apenas lo va a empezar. */
export const previewQuery = z.object({ preview: z.enum(["0", "1"]).optional() });

// ---------------------------------------------------------------------------
// Listas por páginas
// ---------------------------------------------------------------------------

export const pageQuery = z.object({
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(200).default(30)
});

export type PageQuery = z.output<typeof pageQuery>;

export function pageArgs(query: PageQuery) {
  return { skip: (query.page - 1) * query.pageSize, take: query.pageSize };
}

export function pageResult<T>(items: T[], total: number, query: PageQuery) {
  return { items, total, page: query.page, pageSize: query.pageSize };
}

// ---------------------------------------------------------------------------
// Respuesta de errores
// ---------------------------------------------------------------------------

function errorCode(error: unknown): string | undefined {
  const code = (error as { code?: unknown } | null)?.code;
  return typeof code === "string" ? code : undefined;
}

/** La base no acepta en un texto el carácter nulo ni la mitad de un emoji. Nadie los escribe con un teclado. */
const hasBrokenText = (error: unknown): boolean =>
  error instanceof Error && /invalid byte sequence for encoding|unexpected end of hex escape/.test(error.message);

/** Choque con un dato que no se puede repetir en la base. */
export function isUniqueViolation(error: unknown) {
  return errorCode(error) === "P2002";
}

export function registerErrorHandling(server: FastifyInstance) {
  server.setErrorHandler((error, request, reply) => {
    if (error instanceof HttpError) {
      return reply.code(error.statusCode).send({
        error: error.message,
        ...(error.code ? { code: error.code } : {}),
        ...(error.fields ? { fields: error.fields } : {})
      });
    }

    const code = errorCode(error);
    const status = (error as { statusCode?: number }).statusCode;

    if (status === 429) {
      return reply
        .code(429)
        .send({ error: "Hiciste muchos intentos seguidos. Espera un minuto y vuelve a probar.", code: "TOO_MANY" });
    }
    if (status === 413 || code === "FST_REQ_FILE_TOO_LARGE") {
      return reply.code(413).send({ error: "El archivo pesa demasiado.", code: "TOO_LARGE" });
    }
    if (code === "P2025") {
      return reply.code(404).send({ error: "Eso ya no existe. Actualiza la pantalla.", code: "NOT_FOUND" });
    }
    if (code === "P2002") {
      return reply.code(409).send({ error: "Ya existe un registro con esos datos.", code: "DUPLICATE" });
    }
    if ((status && status >= 400 && status < 500) || hasBrokenText(error)) {
      request.log.warn({ err: error }, "Petición rechazada");
      return reply.code(status ?? 400).send({ error: "No se entendió la petición. Actualiza la pantalla e intenta otra vez.", code: "BAD_REQUEST" });
    }

    request.log.error({ err: error }, "Error sin controlar");
    return reply
      .code(500)
      .send({ error: "Algo falló de nuestro lado. Intenta otra vez en un momento.", code: "SERVER_ERROR" });
  });

  server.setNotFoundHandler((_request, reply) => {
    return reply.code(404).send({ error: "Esa dirección no existe.", code: "NOT_FOUND" });
  });
}
