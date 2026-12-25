/** Diseños de constancia y quién las firma. Contrato, sección 10. */
import type { Prisma } from "@prisma/client";
import { getPrisma } from "@tsc-capacita/db";
import type { FastifyInstance, FastifyRequest } from "fastify";
import { z } from "zod";
import type { CertificateTemplate, Ok, Signatory } from "../contract.js";
import { assetLinkSelect, assetUrl, optionalAssetUrl } from "../lib/asset-urls.js";
import { logAdminAction } from "../lib/audit.js";
import { authorize, authorizeStaff, type AuthContext } from "../lib/auth.js";
import { BACKGROUND, SIGNATURE, assertBackground, sampleCertificate, savePrintable } from "../lib/certificate-design.js";
import { renderCertificates } from "../lib/certificate-pdf.js";
import { readTemplate, templateProblem } from "../lib/certificate-template.js";
import { duplicate, fieldChanges } from "../lib/fields.js";
import { HttpError, conflict, idParams, notFound, parse } from "../lib/http.js";
import { transaction, type Db } from "../lib/notify.js";
import { courseScope } from "../lib/scope.js";
import { normalizeText } from "../lib/search.js";
import { listText } from "../lib/text.js";
import { removeUnusedAssets, withUpload } from "../lib/uploads.js";
import { courseRef, courseSelect, iso } from "../lib/views.js";

const signatoryInput = z.object({
  name: z.string().trim().min(1).max(80),
  jobTitle: z.string().trim().min(1).max(80),
  active: z.boolean().optional(),
  position: z.number().int().min(0).max(999).optional()
});

/** Texto de la constancia, solo con las variables que existen. */
const designText = (max: number) =>
  z
    .string()
    .trim()
    .min(1)
    .max(max)
    .superRefine((text, context) => {
      const message = templateProblem(text);
      if (message) {
        context.addIssue({ code: "custom", message });
      }
    });

const templateBody = z.object({
  title: designText(80),
  // Con más renglones, todo lo demás quedaría en letra muy chica.
  legend: designText(500).refine((text) => text.split("\n").length <= 6, "Escríbela en 6 renglones cuando mucho."),
  backgroundAssetId: z.string().min(1).max(60).nullable()
});
const templateInput = templateBody.extend({ name: z.string().trim().min(1).max(80) });

/** Preparar una imagen para imprimirla ocupa al servidor un buen rato. */
const UPLOAD_LIMIT = { config: { rateLimit: { max: 10, timeWindow: "1 minute" } } };

export async function registerCertificateDesignRoutes(server: FastifyInstance) {
  // -------------------------------------------------------------------------
  // Quién firma
  // -------------------------------------------------------------------------

  server.get("/signatories", async (request): Promise<Signatory[]> => {
    await authorize(request, "CERTIFICATES_DESIGN");
    const rows = await getPrisma().signatory.findMany({
      select: signatorySelect,
      orderBy: [{ position: "asc" }, { createdAt: "asc" }]
    });
    return rows.map(signatoryView);
  });

  server.post("/signatories", async (request, reply): Promise<Signatory> => {
    const auth = await authorize(request, "CERTIFICATES_DESIGN");
    const { name, jobTitle, active = true, position } = parse(signatoryInput, request.body);
    const row = await designChange(async (tx) => {
      await assertCanSign(tx, { name, activating: active });
      const { _max } = await tx.signatory.aggregate({ _max: { position: true } });
      const data = { name, jobTitle, active, position: position ?? (_max.position ?? -1) + 1 };
      return tx.signatory.create({ data, select: signatorySelect });
    });
    await log(request, auth, `Agregó como firmante a ${name}, ${jobTitle}${active ? "" : ", sin activar"}.`, "SIGNATORY", row.id);
    reply.code(201);
    return signatoryView(row);
  });

  server.put("/signatories/:id", async (request): Promise<Signatory> => {
    const auth = await authorize(request, "CERTIFICATES_DESIGN");
    const input = parse(signatoryInput, request.body);
    const { id } = parse(idParams, request.params);
    const { before, after } = await designChange(async (tx) => {
      const before = await findSignatory(tx, id);
      const { name, jobTitle, active = before.active, position = before.position } = input;
      await assertCanSign(tx, { name, activating: active && !before.active, exceptId: id });
      const data = { name, jobTitle, active, position };
      return { before, after: await tx.signatory.update({ where: { id }, data, select: signatorySelect }) };
    });
    const changes = fieldChanges(SIGNATORY_FIELDS, signatoryValues(before), signatoryValues(after));
    if (changes) {
      await log(request, auth, `Cambió al firmante ${before.name}. ${changes}`, "SIGNATORY", id);
    }
    return signatoryView(after);
  });

  server.delete("/signatories/:id", async (request): Promise<Ok> => {
    const auth = await authorize(request, "CERTIFICATES_DESIGN");
    const { id } = parse(idParams, request.params);
    const row = await designChange(async (tx) => {
      const current = await findSignatory(tx, id);
      if (current.courseLinks.length > 0) {
        const courses = listText(current.courseLinks.map(({ course }) => course.title), 3);
        throw conflict(`Firma en ${courses}. Escoge ahí a alguien más y después quítalo.`, "IN_USE");
      }
      await tx.signatory.delete({ where: { id } });
      return current;
    });
    // Las constancias que ya firmó guardan su nombre, su cargo y su firma: esa imagen se queda.
    await removeUnusedAssets([row.signatureAsset?.id]);
    await log(request, auth, `Quitó de los firmantes a ${row.name}, ${row.jobTitle}.`, "SIGNATORY", id);
    return { ok: true };
  });

  server.post("/signatories/:id/signature", UPLOAD_LIMIT, async (request): Promise<Signatory> => {
    const auth = await authorize(request, "CERTIFICATES_DESIGN");
    const { id } = parse(idParams, request.params);
    return withUpload(request, { kinds: ["IMAGE"], maxMb: 2 }, async ({ file }) => {
      if (file.mimeType !== "image/png") {
        throw new HttpError(415, "La firma tiene que ser una imagen PNG con fondo transparente.", { code: "FILE_TYPE" });
      }
      await findSignatory(getPrisma(), id);
      const asset = await savePrintable(file, auth.userId, SIGNATURE);
      const { before, after } = await designChange(async (tx) => ({
        before: await findSignatory(tx, id),
        after: await tx.signatory.update({ where: { id }, data: { signatureAssetId: asset.id }, select: signatorySelect })
      }));
      await removeUnusedAssets([before.signatureAsset?.id]);
      await log(request, auth, `${before.signatureAsset ? "Cambió" : "Subió"} la firma de ${after.name}.`, "SIGNATORY", id);
      return signatoryView(after);
    });
  });

  // -------------------------------------------------------------------------
  // Plantillas
  // -------------------------------------------------------------------------

  server.get("/certificate-templates", async (request): Promise<CertificateTemplate[]> => {
    const auth = await authorizeStaff(request);
    const templates = await templateViews(await getPrisma().certificateTemplate.findMany({ select: templateSelect(auth) }));
    return templates.sort((a, b) => a.name.localeCompare(b.name, "es"));
  });

  server.post("/certificate-templates", async (request, reply): Promise<CertificateTemplate> => {
    const auth = await authorize(request, "CERTIFICATES_DESIGN");
    const { name, ...body } = parse(templateInput, request.body);
    const row = await designChange(async (tx) => {
      await assertBackground(tx, body.backgroundAssetId);
      await assertTemplateNameFree(tx, name);
      return tx.certificateTemplate.create({ data: { name, body }, select: templateSelect(auth) });
    });
    await log(request, auth, `Creó la plantilla de constancia "${name}".`, "CERTIFICATE_TEMPLATE", row.id);
    reply.code(201);
    return templateView(row);
  });

  server.put("/certificate-templates/:id", async (request): Promise<CertificateTemplate> => {
    const auth = await authorize(request, "CERTIFICATES_DESIGN");
    const { name, ...body } = parse(templateInput, request.body);
    const { id } = parse(idParams, request.params);
    const { before, after } = await designChange(async (tx) => {
      const before = await findTemplate(tx, id);
      await assertBackground(tx, body.backgroundAssetId);
      await assertTemplateNameFree(tx, name, id);
      return { before, after: await tx.certificateTemplate.update({ where: { id }, data: { name, body }, select: templateSelect(auth) }) };
    });
    const changes = [
      fieldChanges(TEMPLATE_FIELDS, before, { name, ...body }),
      before.backgroundAssetId === body.backgroundAssetId ? "" : "Cambió el fondo."
    ].filter(Boolean);
    if (changes.length > 0) {
      await removeUnusedAssets([before.backgroundAssetId]);
      await log(request, auth, `Cambió la plantilla de constancia "${before.name}". ${changes.join(" ")}`, "CERTIFICATE_TEMPLATE", id);
    }
    return templateView(after);
  });

  server.delete("/certificate-templates/:id", async (request): Promise<Ok> => {
    const auth = await authorize(request, "CERTIFICATES_DESIGN");
    const { id } = parse(idParams, request.params);
    const template = await designChange(async (tx) => {
      const current = await findTemplate(tx, id);
      const links = await tx.certificateTemplateCourse.findMany({
        where: { templateId: id },
        select: { course: { select: { title: true } } },
        orderBy: { course: { title: "asc" } }
      });
      const courses = listText(links.map(({ course }) => course.title), 3);
      if (links.length === 1) {
        throw conflict(`La usa ${courses}. Elige otra plantilla en ese curso y después bórrala.`, "IN_USE");
      }
      if (links.length > 1) {
        throw conflict(`La usan ${courses}. Elige otra plantilla en esos cursos y después bórrala.`, "IN_USE");
      }
      await tx.certificateTemplate.delete({ where: { id } });
      return current;
    });
    await removeUnusedAssets([template.backgroundAssetId]);
    await log(request, auth, `Borró la plantilla de constancia "${template.name}".`, "CERTIFICATE_TEMPLATE", id);
    return { ok: true };
  });

  server.post("/certificate-templates/preview", async (request, reply) => {
    await authorize(request, "CERTIFICATES_DESIGN");
    // Se puede ver antes de ponerle nombre.
    const body = parse(templateBody, request.body);
    await assertBackground(getPrisma(), body.backgroundAssetId);
    const pdf = await renderCertificates([await sampleCertificate(body, new Date())], "digital");
    return reply.type("application/pdf").send(pdf);
  });

  server.post("/certificate-templates/background", UPLOAD_LIMIT, async (request): Promise<{ backgroundAssetId: string; url: string }> => {
    const auth = await authorize(request, "CERTIFICATES_DESIGN");
    return withUpload(request, { kinds: ["IMAGE"], maxMb: 5 }, async ({ file }) => {
      if (file.mimeType !== "image/png" && file.mimeType !== "image/jpeg") {
        throw new HttpError(415, "El fondo tiene que ser una imagen JPG o PNG.", { code: "FILE_TYPE" });
      }
      const asset = await savePrintable(file, auth.userId, BACKGROUND);
      return { backgroundAssetId: asset.id, url: assetUrl(asset) };
    });
  });
}

/** Los cambios de diseño van uno tras otro, para que dos a la vez no se salten el tope ni repitan un nombre. */
function designChange<T>(work: (tx: Db) => Promise<T>): Promise<T> {
  return transaction(async (tx) => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended('diseño de constancias', 0))`;
    return work(tx);
  });
}

function log(
  request: FastifyRequest,
  auth: AuthContext,
  summary: string,
  targetType: "SIGNATORY" | "CERTIFICATE_TEMPLATE",
  targetId: string
): Promise<void> {
  return logAdminAction({ actorId: auth.userId, action: "CERTIFICATE_DESIGN_CHANGED", summary, targetType, targetId, logger: request.log });
}

// ---------------------------------------------------------------------------
// Firmantes
// ---------------------------------------------------------------------------

/** Los que caben en la constancia, además de quien capacitó. */
const MAX_ACTIVE = 3;

const signatorySelect = {
  id: true,
  name: true,
  jobTitle: true,
  active: true,
  position: true,
  signatureAsset: { select: assetLinkSelect },
  // Uno archivado ya no da constancias: no detiene a nadie.
  courseLinks: { where: { course: { status: { not: "ARCHIVED" } } }, orderBy: { course: { title: "asc" } }, select: { course: { select: courseSelect } } }
} satisfies Prisma.SignatorySelect;
type SignatoryData = Prisma.SignatoryGetPayload<{ select: typeof signatorySelect }>;

const signatoryView = ({ signatureAsset, courseLinks, ...row }: SignatoryData): Signatory => ({
  ...row,
  signatureUrl: optionalAssetUrl(signatureAsset),
  courses: courseLinks.map(({ course }) => courseRef(course))
});

const SIGNATORY_FIELDS = [
  ["name", "Nombre"],
  ["jobTitle", "Cargo"],
  ["active", "Activo"],
  ["position", "Orden"]
] as const;
const signatoryValues = ({ name, jobTitle, active, position }: SignatoryData) => ({
  name,
  jobTitle,
  active: active ? "sí" : "no",
  position: String(position)
});

async function findSignatory(client: Db, id: string): Promise<SignatoryData> {
  const row = await client.signatory.findUnique({ where: { id }, select: signatorySelect });
  if (!row) {
    throw notFound("Ese firmante ya no está. Actualiza la lista.");
  }
  return row;
}

/** Con el nombre repetido, la misma persona saldría firmando dos veces. */
async function assertCanSign(tx: Db, input: { name: string; activating: boolean; exceptId?: string }): Promise<void> {
  const rows = await tx.signatory.findMany({ select: { id: true, name: true, active: true } });
  const others = rows.filter((row) => row.id !== input.exceptId);
  if (others.some((row) => normalizeText(row.name) === normalizeText(input.name))) {
    throw duplicate("name", "Ya hay un firmante con ese nombre.");
  }
  if (input.activating && others.filter((row) => row.active).length >= MAX_ACTIVE) {
    throw conflict("Ya hay tres firmantes activos, que son los que caben en la constancia. Desactiva uno para poner a otro.");
  }
}

// ---------------------------------------------------------------------------
// Plantillas
// ---------------------------------------------------------------------------

/** Nombre con el que se guardó la que llegó de la plataforma anterior. A nadie de TSC le dice algo. */
const IMPORTED_NAME = "WordPress diploma-detect legacy template";
const templateName = (stored: string) => (stored === IMPORTED_NAME ? "Diploma de la plataforma anterior" : stored);

const TEMPLATE_FIELDS = [
  ["name", "Nombre"],
  ["title", "Título"],
  ["legend", "Leyenda"]
] as const;

/** Con los cursos que la usan, de los que puede ver quien pregunta. */
const templateSelect = (auth: AuthContext) =>
  ({
    id: true,
    name: true,
    body: true,
    updatedAt: true,
    courseLinks: { where: { course: courseScope(auth) }, orderBy: { course: { title: "asc" } }, select: { course: { select: courseSelect } } }
  }) satisfies Prisma.CertificateTemplateSelect;
type TemplateData = Prisma.CertificateTemplateGetPayload<{ select: ReturnType<typeof templateSelect> }>;

async function templateViews(rows: TemplateData[]): Promise<CertificateTemplate[]> {
  const bodies = rows.map((row) => readTemplate(row.body));
  const backgrounds = await getPrisma().asset.findMany({
    where: { id: { in: bodies.flatMap((body) => body.backgroundAssetId ?? []) } },
    select: assetLinkSelect
  });
  return rows.map((row, index) => {
    const { title, legend, backgroundAssetId } = bodies[index]!;
    // Si el fondo ya no está, la constancia sale con el de siempre y así se muestra.
    const background = backgrounds.find((asset) => asset.id === backgroundAssetId);
    return {
      id: row.id,
      name: templateName(row.name),
      title,
      legend,
      backgroundAssetId: background?.id ?? null,
      backgroundUrl: optionalAssetUrl(background),
      courses: row.courseLinks.map(({ course }) => courseRef(course)),
      updatedAt: iso(row.updatedAt)
    };
  });
}

async function templateView(row: TemplateData): Promise<CertificateTemplate> {
  const [view] = await templateViews([row]);
  return view!;
}

async function findTemplate(tx: Db, id: string) {
  const row = await tx.certificateTemplate.findUnique({ where: { id }, select: { name: true, body: true } });
  if (!row) {
    throw notFound("Esa plantilla ya no está. Actualiza la lista.");
  }
  return { name: templateName(row.name), ...readTemplate(row.body) };
}

/** Al armar un curso la plantilla se elige por su nombre. */
async function assertTemplateNameFree(tx: Db, name: string, exceptId?: string): Promise<void> {
  const rows = await tx.certificateTemplate.findMany({ select: { id: true, name: true } });
  if (rows.some((row) => row.id !== exceptId && normalizeText(templateName(row.name)) === normalizeText(name))) {
    throw duplicate("name", "Ya hay una plantilla con ese nombre.");
  }
}
