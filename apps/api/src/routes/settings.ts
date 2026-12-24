/** Ajustes de la plataforma. Contrato, sección 3. */
import type { FastifyInstance } from "fastify";
import { z } from "zod";
import type { OrgSettings, SystemStatus } from "../contract.js";
import { logAdminAction } from "../lib/audit.js";
import { authorizeStaff, authorizeSuperAdmin } from "../lib/auth.js";
import { changed, changesText } from "../lib/changes.js";
import { badRequest, notFound, parse } from "../lib/http.js";
import { PHONE_HELP, emailField } from "../lib/identity.js";
import { SETTINGS_SECTIONS, getSettings, saveSettings, settingsSectionSchema, type SettingsSection } from "../lib/settings.js";
import { systemStatus } from "../lib/system-status.js";
import { normalizePhone } from "../lib/text.js";

/** Cómo se lee cada ajuste en la bitácora. */
const LABELS: { [Section in SettingsSection]: { title: string; fields: Record<keyof OrgSettings[Section], string> } } = {
  exam: {
    title: "los valores con los que nace un examen",
    fields: { passingPercent: "Calificación mínima", timeLimitMin: "Minutos", maxAttempts: "Intentos", lockOnFail: "Se cierra al reprobar" }
  },
  light: { title: "el semáforo de cumplimiento", fields: { green: "Verde desde", yellow: "Amarillo desde" } },
  deadlines: { title: "los plazos", fields: { defaultDueDays: "Días para terminar un curso", remindDaysBefore: "Días antes en que se recuerda" } },
  certificates: {
    title: "las constancias",
    fields: { expiringDays: "Días antes de vencer en que se avisa", showScore: "Llevan la calificación" }
  },
  surveys: {
    title: "la evaluación a instructores",
    fields: {
      enabled: "Encendida",
      everyDays: "Días entre una y otra",
      questionsPerSurvey: "Preguntas",
      minResponses: "Respuestas mínimas para ver resultados"
    }
  },
  quietHours: { title: "las horas de descanso", fields: { enabled: "Encendidas", from: "Desde las", to: "Hasta las" } },
  support: { title: "el contacto de ayuda", fields: { name: "Nombre", whatsapp: "WhatsApp", email: "Correo" } }
};

const supportInput = z.object({
  name: z.string().trim().min(1).max(80),
  whatsapp: z
    .string()
    .max(40)
    .refine((value) => !value.trim() || normalizePhone(value) !== null, PHONE_HELP)
    .transform((value) => normalizePhone(value) ?? ""),
  email: emailField.transform((value) => value ?? "")
});

function settingText(value: unknown): string | null {
  if (typeof value === "boolean") {
    return value ? "sí" : "no";
  }
  return (Array.isArray(value) ? value.join(", ") : String(value)) || null;
}

async function save(section: SettingsSection, body: unknown, userId: string) {
  const sent = parse(z.record(z.string(), z.unknown()), body ?? {});
  const before = (await getSettings())[section];
  // La sección va completa: lo que faltara regresaría a su valor de fábrica sin que nadie lo pidiera.
  const missing = Object.keys(before).filter((key) => sent[key] === undefined);
  if (missing.length > 0) {
    throw badRequest("Faltan datos. Llena todos los campos de esta sección.", Object.fromEntries(missing.map((key) => [key, "Falta este dato."])));
  }
  const input = section === "support" ? parse(supportInput, sent) : sent;
  const settings = await saveSettings(section, parse(settingsSectionSchema(section), input), userId);
  const { title, fields } = LABELS[section];
  const after: Record<string, unknown> = settings[section];
  const old: Record<string, unknown> = before;
  const changes = changed(
    Object.entries<string>(fields).map(([key, label]) => ({ label, before: settingText(old[key]), after: settingText(after[key]) }))
  );
  return { settings, summary: changes.length > 0 ? `Cambió ${title}. ${changesText(changes)}` : null };
}

export async function registerSettingsRoutes(server: FastifyInstance) {
  server.get("/settings", async (request): Promise<OrgSettings> => {
    await authorizeStaff(request);
    return getSettings();
  });

  server.put("/settings/:section", async (request): Promise<OrgSettings> => {
    const auth = await authorizeSuperAdmin(request);
    const params = parse(z.object({ section: z.string() }), request.params);
    const section = SETTINGS_SECTIONS.find((name) => name === params.section);
    if (!section) {
      throw notFound("Esa sección de ajustes no existe.");
    }
    const { settings, summary } = await save(section, request.body, auth.userId);
    if (summary) {
      await logAdminAction({
        actorId: auth.userId,
        action: "SETTINGS_CHANGED",
        summary,
        targetType: "SETTINGS",
        targetId: section,
        logger: request.log
      });
    }
    return settings;
  });

  server.get("/settings/status", async (request): Promise<SystemStatus> => {
    await authorizeSuperAdmin(request);
    return systemStatus();
  });
}
