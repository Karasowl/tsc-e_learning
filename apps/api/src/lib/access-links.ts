/**
 * Enlaces de un solo uso para activar una cuenta o elegir otra contraseña. En la base solo
 * queda la huella del enlace: quien la lea no puede entrar con ella.
 */
import { createHash, randomBytes } from "node:crypto";
import type { Prisma, TokenPurpose } from "@prisma/client";
import { getPrisma } from "@tsc-capacita/db";
import type { AccessLink } from "../contract.js";
import { passwordChange } from "./credentials.js";
import { emailEnabled, renderEmail, sendEmail, webUrl } from "./email.js";
import { gone, notFound, type HttpError } from "./http.js";
import { accountSelect, assertIdentityFree, lockIdentities, mainIdentity, type Account, type Identity } from "./identity.js";
import { transaction, type Db } from "./notify.js";
import { whatsappUrl } from "./text.js";
import { formatDateTime } from "./time.js";

const HOUR = 3_600_000;
export const LINK_LIFETIME = {
  /** Para quien todavía no activa su cuenta. */
  ACTIVATION: 7 * 24 * HOUR,
  /** El que genera el personal para dictarlo o mandarlo por WhatsApp. */
  RECOVERY: 24 * HOUR,
  /** El que la persona se manda sola a su correo. */
  OWN_RECOVERY: HOUR
};

export type NewLink = { url: string; expiresAt: Date; purpose: TokenPurpose };
type Recipient = Identity & { displayName: string };

const fingerprint = (token: string) => createHash("sha256").update(token).digest("hex");

/** Quien cambia la cuenta o los enlaces de alguien espera su turno. Siempre se toma primero. */
export async function lockPeople(tx: Db, userIds: string[]): Promise<void> {
  await tx.$queryRaw`SELECT id FROM "User" WHERE id = ANY(${userIds}) ORDER BY id FOR NO KEY UPDATE`;
}

/** Los enlaces que ya se mandaron dejan de servir. Con `which`, solo esos. */
export async function expireLinks(
  tx: Db,
  userIds: string[],
  now: Date,
  which: Pick<Prisma.InvitationTokenWhereInput, "createdById" | "OR"> = {}
): Promise<void> {
  await tx.invitationToken.updateMany({
    where: { ...which, userId: { in: userIds }, usedAt: null, expiresAt: { gt: now } },
    data: { expiresAt: now }
  });
}

/** Los que la persona se pidió sola desde la entrada. */
export const OWN_LINKS = { createdById: null } satisfies Prisma.InvitationTokenWhereInput;

/**
 * Lo que abre la cuenta por fuera deja de servir: los enlaces que ya se mandaron, salvo los que sacó
 * `keepFrom`, y los avisos en sus teléfonos. El que siga usando se vuelve a registrar solo al abrir la app.
 */
export async function closeAccess(tx: Db, userId: string, now: Date, keepFrom?: string): Promise<void> {
  await expireLinks(tx, [userId], now, keepFrom ? { OR: [OWN_LINKS, { createdById: { not: keepFrom } }] } : {});
  await tx.pushSubscription.deleteMany({ where: { userId } });
}

/**
 * Un enlace nuevo para cada persona. Los anteriores se vencen, menos cuando ella se pide el suyo sin
 * haber entrado: eso lo puede hacer cualquiera, y dejaría sin valer el que le mandó el personal.
 */
export async function createLinks(
  tx: Db,
  input: { userIds: string[]; purpose: TokenPurpose; lifetime: number; createdById: string | null; now: Date }
): Promise<Map<string, NewLink>> {
  const { userIds, purpose, createdById, now } = input;
  const expiresAt = new Date(now.getTime() + input.lifetime);
  const made = userIds.map((userId) => ({ userId, token: randomBytes(32).toString("base64url") }));
  await lockPeople(tx, userIds);
  await expireLinks(tx, userIds, now, createdById === null ? OWN_LINKS : {});
  await tx.invitationToken.createMany({
    data: made.map(({ userId, token }) => ({ userId, tokenHash: fingerprint(token), purpose, expiresAt, createdById, createdAt: now }))
  });
  const screen = purpose === "ACTIVATION" ? "activar" : "recuperar";
  return new Map(made.map(({ userId, token }) => [userId, { url: webUrl(`/${screen}/${token}`), expiresAt, purpose }]));
}

const firstName = (name: string) => name.trim().split(/\s+/)[0] ?? name;

function entersWith(person: Recipient): string {
  const identity = mainIdentity(person);
  return identity ? `Vas a entrar con tu ${identity.label}: ${identity.value}.` : "";
}

/** Lo que recibe el personal: el enlace y un mensaje listo para mandarlo. */
export function accessLink(person: Recipient, link: NewLink, emailSent: boolean): AccessLink {
  const what =
    link.purpose === "ACTIVATION"
      ? "TSC te abrió una cuenta para tu capacitación. Actívala con este enlace."
      : "Con este enlace eliges una contraseña nueva para tu capacitación en TSC.";
  const message = [
    `Hola, ${firstName(person.displayName)}. ${what} ${entersWith(person)}`,
    // En su propio renglón, para que el teléfono lo reconozca completo.
    link.url,
    `Sirve una sola vez y vence el ${formatDateTime(link.expiresAt)}`
  ].join("\n");
  return {
    url: link.url,
    expiresAt: link.expiresAt.toISOString(),
    message,
    whatsappUrl: whatsappUrl(person.phone, message),
    emailSent
  };
}

/** Lanza si no salió. */
export async function sendLink(person: Recipient & { email: string }, link: NewLink): Promise<void> {
  const until = `El enlace sirve una sola vez y vence el ${formatDateTime(link.expiresAt)}`;
  const activation = link.purpose === "ACTIVATION";
  const content = renderEmail({
    heading: `Hola, ${firstName(person.displayName)}`,
    paragraphs: activation
      ? [`TSC te abrió una cuenta para tomar tu capacitación. ${entersWith(person)}`, until]
      : [
          "Con este enlace eliges una contraseña nueva para tu capacitación.",
          until,
          "Si no lo pediste, no hagas nada: tu contraseña sigue siendo la misma."
        ],
    action: { label: activation ? "Activar mi cuenta" : "Elegir contraseña", url: link.url }
  });
  await sendEmail({
    to: person.email,
    subject: activation ? "Activa tu cuenta de capacitación de TSC" : "Elige una contraseña nueva",
    ...content
  });
}

type Logger = { warn: (details: unknown, message?: string) => void };

/** Lo manda por correo si se puede. Si falla, el personal todavía tiene el enlace para mandarlo. */
export async function trySendLink(person: Recipient, link: NewLink, log: Logger): Promise<boolean> {
  if (!person.email || !emailEnabled()) {
    return false;
  }
  try {
    await sendLink({ ...person, email: person.email }, link);
    return true;
  } catch (error) {
    log.warn({ err: error }, "No salió el correo con el enlace de acceso");
    return false;
  }
}

// ---------------------------------------------------------------------------
// Abrir un enlace
// ---------------------------------------------------------------------------

type FoundLink = {
  id: string;
  purpose: TokenPurpose;
  state: "VALID" | "USED" | "EXPIRED";
  account: Account;
};

export async function findLink(token: string): Promise<FoundLink> {
  const link = await getPrisma().invitationToken.findUnique({
    where: { tokenHash: fingerprint(token) },
    select: { id: true, purpose: true, usedAt: true, expiresAt: true, user: { select: accountSelect } }
  });
  if (!link) {
    throw notFound("Este enlace no es válido. Ábrelo completo desde el mensaje o pide otro.");
  }
  // Una cuenta suspendida no se abre con un enlace, aunque no haya vencido.
  const expired = link.expiresAt <= new Date() || link.user.status === "DISABLED";
  return { id: link.id, purpose: link.purpose, state: link.usedAt ? "USED" : expired ? "EXPIRED" : "VALID", account: link.user };
}

export function unusableLink(state: "USED" | "EXPIRED"): HttpError {
  return state === "USED"
    ? gone("Este enlace ya se usó. Entra con la contraseña que elegiste o pide otro enlace.", "USED")
    : gone("Este enlace ya venció. Pide otro a quien te lo mandó.", "EXPIRED");
}

/**
 * Usa el enlace: guarda la contraseña, deja la cuenta activa y cierra lo que estuviera
 * abierto. Null si el enlace dejó de valer un instante antes, por ejemplo con un doble toque.
 */
export async function redeemLink(
  link: FoundLink,
  input: { password: string; phone: string | null; ip: string }
): Promise<{ id: string; tokenVersion: number } | null> {
  const change = await passwordChange(input.password, input.ip);
  const { id: userId } = link.account;
  return transaction(async (tx) => {
    if (input.phone) {
      await lockIdentities(tx);
      await assertIdentityFree(tx, { phone: input.phone, email: null, employeeCode: null }, { exceptId: userId });
    }
    await lockPeople(tx, [userId]);
    const now = new Date();
    const mine: Prisma.InvitationTokenWhereInput = { userId, usedAt: null, user: { status: { not: "DISABLED" } } };
    const used = await tx.invitationToken.updateMany({ where: { ...mine, id: link.id, expiresAt: { gt: now } }, data: { usedAt: now } });
    if (used.count === 0) {
      return null;
    }
    await tx.invitationToken.updateMany({ where: mine, data: { usedAt: now } });
    await closeAccess(tx, userId, now);
    return tx.user.update({
      where: { id: userId },
      data: { ...change, ...(input.phone ? { phone: input.phone } : {}), status: "ACTIVE", mustChangePassword: false },
      select: { id: true, tokenVersion: true }
    });
  });
}
