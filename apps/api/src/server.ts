import { constants } from "node:zlib";
import compress from "@fastify/compress";
import cors from "@fastify/cors";
import jwt from "@fastify/jwt";
import multipart from "@fastify/multipart";
import rateLimit from "@fastify/rate-limit";
import Fastify, { type FastifyInstance, type FastifyRequest } from "fastify";
import { sessionUserId } from "./lib/auth.js";
import { setConfig, type AppConfig } from "./lib/config.js";
import { registerErrorHandling } from "./lib/http.js";
import { networkOf } from "./lib/limits.js";
import { registerAccountRoutes } from "./routes/account.js";
import { registerAnnouncementRoutes } from "./routes/announcements.js";
import { registerAssetRoutes } from "./routes/assets.js";
import { registerAssignmentRoutes } from "./routes/assignments.js";
import { registerAuditRoutes } from "./routes/audit.js";
import { registerAuthRoutes } from "./routes/auth.js";
import { registerAuthoringRoutes } from "./routes/authoring.js";
import { registerAuthoringQuizRoutes } from "./routes/authoring-quizzes.js";
import { registerCertificateRoutes } from "./routes/certificates.js";
import { registerCertificateDesignRoutes } from "./routes/certificate-design.js";
import { registerClientRoutes } from "./routes/clients.js";
import { registerClientReportRoutes } from "./routes/client-reports.js";
import { registerDashboardRoutes } from "./routes/dashboards.js";
import { registerEmailRoutes } from "./routes/emails.js";
import { registerExamRoutes } from "./routes/exams.js";
import { registerGrowthRoutes } from "./routes/growth.js";
import { registerHealthRoutes } from "./routes/health.js";
import { registerJobProfileRoutes } from "./routes/job-profiles.js";
import { registerLearningRoutes } from "./routes/learning.js";
import { registerNoticeRoutes } from "./routes/notices.js";
import { registerPeopleRoutes } from "./routes/people.js";
import { registerReinforcementRoutes } from "./routes/reinforcements.js";
import { registerReportRoutes } from "./routes/reports.js";
import { registerServiceRoutes } from "./routes/services.js";
import { registerSessionRoutes } from "./routes/sessions.js";
import { registerSettingsRoutes } from "./routes/settings.js";
import { registerStaffRoutes } from "./routes/staff.js";
import { registerSurveyRoutes } from "./routes/surveys.js";

const AREAS: Array<(server: FastifyInstance) => Promise<void>> = [
  registerHealthRoutes,
  // Entrada, cuentas y ajustes
  registerAuthRoutes,
  registerAccountRoutes,
  registerPeopleRoutes,
  registerStaffRoutes,
  registerSettingsRoutes,
  registerJobProfileRoutes,
  // Operación
  registerClientRoutes,
  registerServiceRoutes,
  registerAssignmentRoutes,
  registerSessionRoutes,
  // Colaborador
  registerLearningRoutes,
  registerGrowthRoutes,
  // Examen
  registerExamRoutes,
  registerReinforcementRoutes,
  registerSurveyRoutes,
  // Armar cursos
  registerAuthoringRoutes,
  registerAuthoringQuizRoutes,
  registerAssetRoutes,
  // Constancias
  registerCertificateRoutes,
  registerCertificateDesignRoutes,
  // Reportes
  registerReportRoutes,
  registerClientReportRoutes,
  registerDashboardRoutes,
  registerAuditRoutes,
  // Avisos
  registerNoticeRoutes,
  registerAnnouncementRoutes,
  registerEmailRoutes
];

/**
 * De la dirección se anota qué se pidió y no con qué datos: ahí van la llave de un enlace y el
 * nombre o el celular de quien alguien buscó. Las llaves son lo único que trae 40 letras seguidas.
 */
export function loggedUrl(url: string): string {
  const [address = "", query = ""] = url.split("?", 2);
  const names = [...new URLSearchParams(query).keys()].join("&");
  return address.replace(/[\w-]{40,}/g, "[oculto]") + (names && `?${names}`);
}

const loggedRequest = (request: { method: string; url: string; ip: string }) => ({
  method: request.method,
  url: loggedUrl(request.url),
  remoteAddress: request.ip
});

/**
 * Desde qué páginas se puede llamar a la API. Una entrada con asterisco, como
 * https://tsc-capacita-*-equipo.vercel.app, vale por cualquier texto sin puntos.
 */
function originMatcher(config: AppConfig): (origin: string) => boolean {
  const allowed = [config.webPublicUrl, "https://tsc-capacita.vercel.app", ...config.corsOrigins];
  if (config.nodeEnv !== "production") {
    allowed.push("http://localhost:3000", "http://127.0.0.1:3000", "http://localhost:3001", "http://127.0.0.1:3001");
  }
  const patterns = allowed.map(
    (entry) => new RegExp(`^${entry.replace(/\/+$/, "").split("*").map(escapeRegExp).join("[a-z0-9-]+")}$`, "i")
  );
  return (origin) => patterns.some((pattern) => pattern.test(origin));
}

const escapeRegExp = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** Fotos, video, tramos de una subida y la revisión de salud no gastan el cupo de nadie. */
function hasOwnPace(request: FastifyRequest): boolean {
  const route = request.routeOptions.url ?? "";
  return route.startsWith("/health") || route === "/assets/:id/file" || route === "/assets/uploads/:id";
}

/** `onRoute` recibe cada ruta registrada. Lo usa la prueba que las compara con el contrato. */
export async function buildServer(
  config: AppConfig,
  onRoute?: (route: { method: string | string[]; url: string }) => void
): Promise<FastifyInstance> {
  setConfig(config);

  const server: FastifyInstance = Fastify({
    logger:
      config.nodeEnv === "test"
        ? false
        : { level: config.nodeEnv === "production" ? "info" : "debug", serializers: { req: loggedRequest } },
    bodyLimit: 2 * 1024 * 1024,
    // Quien comprueba una constancia puede pegar la dirección completa en vez del código.
    routerOptions: { maxParamLength: 300 },
    // Sin esto, detrás del servidor intermedio toda la empresa parece una sola persona.
    trustProxy: config.trustProxy
  });
  if (onRoute) {
    server.addHook("onRoute", ({ method, url }) => onRoute({ method, url }));
  }
  registerErrorHandling(server);

  const allowedOrigin = originMatcher(config);
  await server.register(cors, {
    origin: (origin, callback) => callback(null, !origin || allowedOrigin(origin)),
    methods: ["GET", "HEAD", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
    allowedHeaders: ["Content-Type", "Authorization"],
    exposedHeaders: ["Content-Disposition", "Retry-After", "X-Session-Token"],
    // El navegador recuerda este permiso dos horas en vez de preguntar en cada petición.
    maxAge: 7200
  });

  await server.register(compress, {
    globalDecompression: false,
    encodings: ["br", "gzip"],
    // La calidad de costumbre comprime apenas mejor y tarda mucho más.
    brotliOptions: { params: { [constants.BROTLI_PARAM_QUALITY]: 4 } }
  });

  await server.register(jwt, { secret: config.jwtSecret, sign: { expiresIn: config.jwtExpiresIn } });

  await server.register(multipart, {
    limits: { fileSize: 25 * 1024 * 1024, files: 1, fields: 30, fieldSize: 200_000 },
    throwFileSizeLimit: false
  });
  // Los tramos de un archivo llegan tal cual y se escriben a disco conforme llegan.
  server.addContentTypeParser("application/octet-stream", (_request, payload, done) => done(null, payload));

  // Con sesión, cada persona tiene su propio cupo. Sin ella, se cuenta por dirección.
  await server.register(rateLimit, {
    max: config.rateLimitMax,
    timeWindow: "1 minute",
    keyGenerator: (request) => sessionUserId(request) ?? networkOf(request.ip),
    allowList: hasOwnPace
  });

  // Lo que regresa la API es de quien lo pidió: ni el navegador ni nadie en medio lo guarda.
  server.addHook("onSend", async (_request, reply) => {
    reply.header("x-content-type-options", "nosniff");
    if (!reply.hasHeader("cache-control")) {
      reply.header("cache-control", "no-store");
    }
  });

  for (const register of AREAS) {
    await register(server);
  }
  return server;
}
