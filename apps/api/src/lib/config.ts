import { z } from "zod";

/** Una variable vacía en el archivo es lo mismo que no ponerla. */
const filled = <Schema extends z.ZodType>(schema: Schema) => z.preprocess((value) => (value === "" ? undefined : value), schema);

const configSchema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  API_PORT: z.coerce.number().int().positive().default(4000),
  API_PUBLIC_URL: z.string().url().default("http://localhost:4000"),
  WEB_PUBLIC_URL: z.string().url().default("http://localhost:3000"),
  DATABASE_URL: z.string().min(1),
  JWT_SECRET: z.string().min(24).default("dev-secret-change-this-before-production"),
  // Con otra cosa, o en cero, las sesiones no vencerían nunca o nadie podría entrar.
  JWT_EXPIRES_IN: filled(
    z
      .string()
      .regex(/^[1-9]\d*(s|m|h|d|w)$/, "JWT_EXPIRES_IN lleva un número y su unidad: 45m, 12h o 30d.")
      .default("30d")
  ),
  // Llave de los sellos de las constancias. Sin indicarla se usa la de las sesiones, y
  // entonces cambiar aquella deja sin sello válido a las constancias ya emitidas.
  SEAL_SECRET: filled(z.string().min(24).optional()),
  GOOGLE_CLIENT_ID: z.string().optional(),
  // Only the local filesystem driver is implemented. "s3" was never wired, so it
  // is not an accepted value: setting STORAGE_DRIVER=s3 fails config validation
  // with a clear "Invalid enum value" error instead of silently doing nothing.
  STORAGE_DRIVER: z.enum(["local"]).default("local"),
  LOCAL_STORAGE_ROOT: z.string().default("./storage"),
  SMTP_HOST: z.string().optional(),
  SMTP_PORT: z.coerce.number().int().positive().default(587),
  SMTP_USER: z.string().optional(),
  SMTP_PASSWORD: z.string().optional(),
  SMTP_FROM: z.string().default("TSC Capacita <capacitacion@tscseguridadprivada.com.mx>"),
  NOTIFICATIONS_WORKER_ENABLED: z.string().optional(),
  NOTIFICATIONS_WORKER_INTERVAL_MS: z.coerce.number().int().min(5000).default(60000),
  NOTIFICATIONS_WORKER_BATCH: z.coerce.number().int().positive().max(200).default(25),
  // Peticiones por minuto de cada persona con sesión, o de cada dirección sin ella. Las
  // pruebas de punta a punta lo suben porque mandan todo desde una sola dirección.
  RATE_LIMIT_MAX: z.coerce.number().int().positive().default(300),
  // A qué direcciones se les cree lo que digan en X-Forwarded-For, separadas por comas. Vacío: en
  // producción a las redes privadas, que es donde está el servidor intermedio, y fuera de ella a ninguna.
  TRUST_PROXY: z.string().optional(),
  // Claves para mandar avisos al teléfono. Sin ellas, los avisos solo se ven en la app.
  VAPID_PUBLIC_KEY: z.string().optional(),
  VAPID_PRIVATE_KEY: z.string().optional(),
  VAPID_SUBJECT: z.string().optional(),
  // Correo de la persona que será superadministradora si todavía no hay ninguna.
  SUPERADMIN_EMAIL: z.string().optional(),
  CORS_ORIGINS: z.string().optional()
});

export type AppConfig = {
  nodeEnv: "development" | "test" | "production";
  apiPort: number;
  apiPublicUrl: string;
  webPublicUrl: string;
  databaseUrl: string;
  jwtSecret: string;
  jwtExpiresIn: string;
  sealSecret: string;
  googleClientId: string | undefined;
  storageDriver: "local";
  localStorageRoot: string;
  smtp: {
    host: string | undefined;
    port: number;
    user: string | undefined;
    password: string | undefined;
    from: string;
  };
  notificationsWorker: {
    enabled: boolean;
    intervalMs: number;
    batch: number;
  };
  rateLimitMax: number;
  /** Los servidores intermedios a los que se les cree de quién es cada petición. */
  trustProxy: string[] | false;
  push: { publicKey: string; privateKey: string; subject: string } | null;
  superadminEmail: string | undefined;
  corsOrigins: string[];
};

const listOf = (text: string | undefined) => (text ?? "").split(",").map((value) => value.trim()).filter(Boolean);

let current: AppConfig | null = null;

/** La deja lista para quien la necesite fuera de las rutas (sellos, enlaces, avisos). */
export function setConfig(config: AppConfig) {
  current = config;
}

export function getConfig(): AppConfig {
  current ??= readConfig();
  return current;
}

export function readConfig(env = process.env): AppConfig {
  const parsed = configSchema.parse(env);

  // Los valores de ejemplo están a la vista en el repositorio: con ellos, cualquiera podría
  // fabricarse una sesión de administrador o el sello de una constancia.
  for (const name of ["JWT_SECRET", "SEAL_SECRET"] as const) {
    if (parsed.NODE_ENV === "production" && /change|replace|ejemplo|example/i.test(parsed[name] ?? "")) {
      throw new Error(`${name} debe configurarse con un valor propio en producción, no con el de ejemplo.`);
    }
  }
  // Salen en los códigos QR de las constancias, en los correos y en las imágenes de las clases.
  for (const name of ["API_PUBLIC_URL", "WEB_PUBLIC_URL"] as const) {
    if (parsed.NODE_ENV === "production" && ["localhost", "127.0.0.1"].includes(new URL(parsed[name]).hostname)) {
      throw new Error(`${name} debe llevar la dirección pública en producción, no la de esta máquina.`);
    }
  }

  const trusted = listOf(parsed.TRUST_PROXY || (parsed.NODE_ENV === "production" ? "loopback,linklocal,uniquelocal" : ""));

  return {
    nodeEnv: parsed.NODE_ENV,
    apiPort: parsed.API_PORT,
    apiPublicUrl: parsed.API_PUBLIC_URL,
    webPublicUrl: parsed.WEB_PUBLIC_URL,
    databaseUrl: parsed.DATABASE_URL,
    jwtSecret: parsed.JWT_SECRET,
    jwtExpiresIn: parsed.JWT_EXPIRES_IN,
    sealSecret: parsed.SEAL_SECRET ?? parsed.JWT_SECRET,
    googleClientId: parsed.GOOGLE_CLIENT_ID,
    storageDriver: parsed.STORAGE_DRIVER,
    localStorageRoot: parsed.LOCAL_STORAGE_ROOT,
    smtp: {
      host: parsed.SMTP_HOST,
      port: parsed.SMTP_PORT,
      user: parsed.SMTP_USER,
      password: parsed.SMTP_PASSWORD,
      from: parsed.SMTP_FROM
    },
    notificationsWorker: {
      enabled: parsed.NOTIFICATIONS_WORKER_ENABLED !== "false",
      intervalMs: parsed.NOTIFICATIONS_WORKER_INTERVAL_MS,
      batch: parsed.NOTIFICATIONS_WORKER_BATCH
    },
    rateLimitMax: parsed.RATE_LIMIT_MAX,
    trustProxy: trusted.length > 0 ? trusted : false,
    push:
      parsed.VAPID_PUBLIC_KEY && parsed.VAPID_PRIVATE_KEY
        ? {
            publicKey: parsed.VAPID_PUBLIC_KEY,
            privateKey: parsed.VAPID_PRIVATE_KEY,
            subject: parsed.VAPID_SUBJECT || parsed.WEB_PUBLIC_URL
          }
        : null,
    superadminEmail: parsed.SUPERADMIN_EMAIL?.trim().toLowerCase() || undefined,
    corsOrigins: listOf(parsed.CORS_ORIGINS)
  };
}
