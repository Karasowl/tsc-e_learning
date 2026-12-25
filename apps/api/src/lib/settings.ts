/**
 * Ajustes de la plataforma. Viven en la base (tabla OrgSetting, una fila por sección)
 * y los cambia el superadministrador. Lo que no se ha tocado usa los valores de aquí.
 */
import { getPrisma } from "@tsc-capacita/db";
import type { Prisma } from "@prisma/client";
import { z } from "zod";

const settingsSchema = {
  /** Valores con los que nace un examen nuevo. */
  exam: z.object({
    passingPercent: z.number().int().min(1).max(100).default(80),
    timeLimitMin: z.number().int().min(1).max(240).default(20),
    maxAttempts: z.number().int().min(1).max(50).default(3),
    lockOnFail: z.boolean().default(true)
  }),
  /** Semáforo de cumplimiento: verde desde `green`, amarillo desde `yellow`, rojo lo demás. */
  light: z
    .object({
      green: z.number().int().min(1).max(100).default(90),
      yellow: z.number().int().min(0).max(99).default(86)
    })
    .refine((value) => value.yellow < value.green, {
      message: "El amarillo tiene que empezar antes que el verde.",
      path: ["yellow"]
    }),
  deadlines: z.object({
    defaultDueDays: z.number().int().min(1).max(365).default(15),
    /** Días antes del plazo en los que se recuerda. */
    remindDaysBefore: z.array(z.number().int().min(0).max(60)).max(5).default([5, 1])
  }),
  certificates: z.object({
    /** Días antes de vencer en los que se avisa y se permite renovar. */
    expiringDays: z.number().int().min(1).max(180).default(30),
    showScore: z.boolean().default(true)
  }),
  surveys: z.object({
    enabled: z.boolean().default(true),
    /** No se le pregunta a la misma persona más de una vez en estos días. */
    everyDays: z.number().int().min(0).max(365).default(30),
    questionsPerSurvey: z.number().int().min(1).max(5).default(3),
    /** Con menos respuestas que estas no se muestra el resultado, para cuidar quién contestó. */
    minResponses: z.number().int().min(1).max(20).default(3)
  }),
  /** De noche los avisos se guardan y llegan al teléfono por la mañana. */
  quietHours: z.object({
    enabled: z.boolean().default(true),
    from: z.number().int().min(0).max(23).default(22),
    to: z.number().int().min(0).max(23).default(7)
  }),
  /** A quién acude un colaborador que necesita ayuda. */
  support: z.object({
    name: z.string().trim().max(80).default("Capital Humano de TSC"),
    whatsapp: z.string().trim().max(20).default(""),
    email: z.string().trim().max(120).default("")
  })
};

export type SettingsSection = keyof typeof settingsSchema;
export type OrgSettings = { [K in SettingsSection]: z.output<(typeof settingsSchema)[K]> };

export const SETTINGS_SECTIONS = Object.keys(settingsSchema) as SettingsSection[];

export function settingsSectionSchema(section: SettingsSection) {
  return settingsSchema[section];
}

/** Une lo guardado con los valores de costumbre. Si una sección guardada ya no es válida, se ignora. */
export function resolveSettings(rows: Array<{ key: string; value: unknown }>): OrgSettings {
  const stored = new Map(rows.map((row) => [row.key, row.value]));
  const result: Record<string, unknown> = {};
  for (const section of SETTINGS_SECTIONS) {
    const schema = settingsSchema[section];
    const parsed = schema.safeParse(stored.get(section) ?? {});
    result[section] = parsed.success ? parsed.data : schema.parse({});
  }
  return result as OrgSettings;
}

const CACHE_MS = 15_000;
/** Más vieja que esto, la copia ya no se usa sin volver a leer. */
const STALE_MS = 60_000;
let cached: { value: OrgSettings; at: number } | null = null;

async function readSettings(): Promise<OrgSettings> {
  const rows = await getPrisma().orgSetting.findMany();
  cached = { value: resolveSettings(rows), at: Date.now() };
  return cached.value;
}

/**
 * Los avisos los piden con una transacción abierta. Si al vencer la copia todas esperaran
 * otra conexión para leerlos, nadie soltaría la suya y fallarían todas. Por eso una copia
 * de hace poco se usa tal cual mientras una sola petición la renueva por detrás.
 */
export async function getSettings(): Promise<OrgSettings> {
  const age = cached ? Date.now() - cached.at : Infinity;
  if (!cached || age >= STALE_MS) {
    return readSettings();
  }
  if (age >= CACHE_MS) {
    cached = { ...cached, at: Date.now() };
    // Si no se pudo, lo intenta otra vez quien los pida después.
    readSettings().catch(() => undefined);
  }
  return cached.value;
}

/** Para las pruebas que cambian los ajustes directo en la base. */
export function forgetSettings() {
  cached = null;
}

export async function saveSettings<K extends SettingsSection>(
  section: K,
  value: OrgSettings[K],
  updatedById: string
): Promise<OrgSettings> {
  const data = { value: value as unknown as Prisma.InputJsonValue, updatedById };
  await getPrisma().orgSetting.upsert({ where: { key: section }, create: { key: section, ...data }, update: data });
  return readSettings();
}

export type TrafficLight = "GREEN" | "YELLOW" | "RED" | "NONE";

/** Color del semáforo para un porcentaje. Sin nadie a quien medir no hay color. */
export function trafficLight(percent: number | null, light: OrgSettings["light"]): TrafficLight {
  if (percent === null) {
    return "NONE";
  }
  const rounded = Math.round(percent);
  return rounded >= light.green ? "GREEN" : rounded >= light.yellow ? "YELLOW" : "RED";
}
