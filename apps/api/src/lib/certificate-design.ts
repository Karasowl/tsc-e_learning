/** Las imágenes que se suben para una constancia y la de muestra con la que se enseña un diseño. */
import type { Asset } from "@prisma/client";
import { getPrisma } from "@tsc-capacita/db";
import type { TemplateBody } from "../contract.js";
import { preparedImage } from "./certificate-images.js";
import type { PrintableCertificate } from "./certificate-sheet.js";
import { badRequest } from "./http.js";
import { MAX_ON_PAPER, imageSize } from "./image-bytes.js";
import { validUntil } from "./issue-certificate.js";
import type { Db } from "./notify.js";
import { readFromStorage } from "./storage.js";
import { localDayKey } from "./time.js";
import { removeUnusedAssets, type ReceivedFile } from "./uploads.js";

const MB = 1024 * 1024;
const DAMAGED = "No pudimos abrir esa imagen. Vuelve a guardarla y súbela otra vez.";

type ImageRules = {
  title: string;
  /** Lo que le puede pesar a cada constancia: la gente la baja con sus datos. */
  maxBytes: number;
  tooHeavy: string;
  /** Qué tienen de malo sus medidas. Null si sirve. */
  sizeProblem: (width: number, height: number) => string | null;
};

export const SIGNATURE: ImageRules = {
  title: "Firma de constancia",
  maxBytes: MB,
  tooHeavy: "La firma pesa demasiado para ir en cada constancia. Recórtala, guárdala más chica y súbela otra vez.",
  sizeProblem: (width, height) =>
    width < 300
      ? "La firma se vería borrosa. Súbela de 300 píxeles de ancho o más."
      : Math.max(width, height) > 2000 || width * height > 2_500_000
        ? "La imagen es demasiado grande. Recórtala para que solo quede la firma."
        : null
};

export const BACKGROUND: ImageRules = {
  title: "Fondo de constancia",
  maxBytes: 3 * MB,
  tooHeavy: "El fondo pesa demasiado y cada constancia tardaría mucho en bajar. Guárdalo como JPG de menor calidad y súbelo otra vez.",
  sizeProblem: (width, height) =>
    width <= height
      ? "La constancia va en una hoja horizontal. Sube una imagen más ancha que alta."
      : width < 1500
        ? `Esa imagen mide ${width} píxeles de ancho y se vería borrosa en papel. Súbela de 1500 o más.`
        : width > 4000 || width * height > MAX_ON_PAPER
          ? "Esa imagen es demasiado grande. Súbela de 3300 por 2550 píxeles, que es una hoja carta."
          : null
};

/**
 * Guarda la imagen solo si de verdad se puede imprimir. Una dañada o pesada se nota aquí, y
 * no el día de la entrega. Queda privada: la pantalla la ve con un enlace que caduca.
 */
export async function savePrintable(file: ReceivedFile, uploadedById: string, rules: ImageRules): Promise<Asset> {
  const asset = await file.save({ private: true, uploadedById, title: rules.title });
  const size = imageSize(await readFromStorage(asset.storageKey));
  let problem = size ? rules.sizeProblem(size.width, size.height) : DAMAGED;
  if (!problem) {
    const prepared = await preparedImage(asset.id);
    problem = !prepared ? DAMAGED : prepared.byteLength > rules.maxBytes ? rules.tooHeavy : null;
  }
  if (problem) {
    await removeUnusedAssets([asset.id]);
    throw badRequest(problem, { file: problem });
  }
  return asset;
}

/** El fondo de una plantilla tiene que ser de los que se subieron para eso, que ya se revisaron. */
export async function assertBackground(client: Db, assetId: string | null): Promise<void> {
  if (assetId && (await client.asset.count({ where: { id: assetId, title: BACKGROUND.title } })) === 0) {
    const message = "Ese fondo ya no está. Súbelo otra vez.";
    throw badRequest(message, { backgroundAssetId: message });
  }
}

/**
 * Constancia inventada para enseñar un diseño, con los firmantes de hoy. La dibuja lo mismo
 * que a las de verdad, y al comprobarla sale que no existe.
 */
export async function sampleCertificate(template: TemplateBody, now: Date): Promise<PrintableCertificate> {
  const signatories = await getPrisma().signatory.findMany({
    where: { active: true },
    orderBy: [{ position: "asc" }, { createdAt: "asc" }],
    select: { name: true, jobTitle: true, signatureAssetId: true }
  });
  return {
    snapshot: {
      format: 1,
      personName: "Mariana Torres Aguilar",
      employeeCode: null,
      courseTitle: "Control de accesos",
      courseVersion: 1,
      hours: 8,
      topics: ["Revisión de personas y vehículos", "Registro de visitantes", "Llenado de la bitácora", "Manejo de incidentes"],
      scorePercent: 92.5,
      instructorName: "Rodrigo Salas Medina",
      signatories: [{ name: "Rodrigo Salas Medina", jobTitle: "Instructor", signatureAssetId: null }, ...signatories],
      template
    },
    folio: `TSC-${localDayKey(now).replaceAll("-", "")}-MUESTRA`,
    verificationCode: "MUESTRA",
    issuedAt: now,
    validUntil: validUntil(now, 12)
  };
}
