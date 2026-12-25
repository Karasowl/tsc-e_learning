/**
 * Contraseñas: comprobar una, frenar a quien las adivina, guardar una nueva e inventar una
 * temporal. También acepta las que venían de la plataforma anterior y las vuelve a guardar
 * con el cifrado propio la primera vez que se usan.
 */
import { randomInt } from "node:crypto";
import type { Prisma } from "@prisma/client";
import { getPrisma } from "@tsc-capacita/db";
import { hashApplicationPassword, verifyWordPressPassword } from "@tsc-capacita/wp-compat";
import { z } from "zod";
import { PASSWORD_MIN } from "../contract.js";
import { badRequest, HttpError } from "./http.js";
import type { Account, Identity } from "./identity.js";
import { AttemptLimiter, networkOf } from "./limits.js";
import { oneByOne } from "./one-by-one.js";
import { normalizePhone } from "./text.js";

const MINUTE = 60_000;
const byAccountAndAddress = new AttemptLimiter(8, 15 * MINUTE);
const byAccount = new AttemptLimiter(100, 60 * MINUTE);
const byAddress = new AttemptLimiter(100, 15 * MINUTE);

/** Donde ya entró bien cada cuenta. Ahí, quien gaste intentos a propósito no la deja fuera. */
const knownPlaces = new Set<string>();
const MAX_KNOWN = 10_000;

function rememberPlace(place: string): void {
  knownPlaces.delete(place);
  knownPlaces.add(place);
  if (knownPlaces.size > MAX_KNOWN) {
    knownPlaces.delete(knownPlaces.values().next().value!);
  }
}

/** Una sala llena de guardias entra desde una sola red. Los últimos esperan menos de lo que aguanta la app. */
const MAX_WAITING = 40;
const lines = new Map<string, { run: ReturnType<typeof oneByOne>; waiting: number }>();

function assertRoom(network: string): void {
  if ((lines.get(network)?.waiting ?? 0) >= MAX_WAITING) {
    throw new HttpError(429, "Hay muchas personas entrando al mismo tiempo. Espera unos segundos y vuelve a probar.", { code: "TOO_MANY" });
  }
}

/** Cifrar y comparar cuesta mucho: cada red hace su propia fila, y una ráfaga solo hace esperar a la suya. */
async function inLine<T>(network: string, work: () => Promise<T>): Promise<T> {
  assertRoom(network);
  const line = lines.get(network) ?? { run: oneByOne(), waiting: 0 };
  lines.set(network, line);
  line.waiting += 1;
  try {
    return await line.run(work);
  } finally {
    line.waiting -= 1;
    if (line.waiting === 0) {
      lines.delete(network);
    }
  }
}

/** Tiene la forma y el costo de una de verdad, pero no es la de nadie. */
const NOBODYS_PASSWORD = `$2b$12$${".".repeat(53)}`;

export const givenPassword = z.string().min(1).max(200);
/** Más allá de 72 caracteres el cifrado ya no distingue una de otra. */
export const newPassword = z.string().min(PASSWORD_MIN).max(72);

export const hasPassword = (account: Pick<Account, "passwordHash" | "legacyPasswordHash">): boolean =>
  Boolean(account.passwordHash ?? account.legacyPasswordHash);

/**
 * Dice si la contraseña es la de esa cuenta y lleva la cuenta de los fallos. Lanza un 429
 * si ya fueron demasiados. Sin cuenta tarda lo mismo, para que el tiempo no diga quién
 * está registrado.
 */
export async function checkPassword(input: {
  account: Account | null;
  /** Lo que escribió para entrar. Sirve para contar cuando la cuenta no existe. */
  identifier: string;
  password: string;
  ip: string;
  /** Ya tiene la sesión abierta y solo confirma que es su cuenta. */
  signedIn?: boolean;
}): Promise<boolean> {
  const { account, password } = input;
  const network = networkOf(input.ip);
  // Con la versión de sus accesos, una contraseña nueva empieza sin fallos anteriores. Sin cuenta, un
  // celular cuenta igual como lo escriba, para que el tope no diga cuáles están registrados.
  const who = account
    ? `${account.id}:${account.tokenVersion}`
    : (normalizePhone(input.identifier) ?? input.identifier.trim().toLowerCase());
  const place = `${who}|${network}`;
  const known = `${account?.id}|${network}`;
  byAccountAndAddress.assertAllowed(place);
  if (!input.signedIn && !knownPlaces.has(known)) {
    byAccount.assertAllowed(who);
    byAddress.assertAllowed(network);
  }
  assertRoom(network);
  // Se cuenta antes de comparar. Si no, muchos intentos al mismo tiempo pasarían todos.
  byAccountAndAddress.fail(place);
  byAccount.fail(who);
  byAddress.fail(network);

  const stored = account?.passwordHash ?? account?.legacyPasswordHash ?? NOBODYS_PASSWORD;
  const { ok, renewed } = await inLine(network, async () => {
    const result = await verifyWordPressPassword(password, stored);
    if (!result.ok && (result.needsRehash || result.algorithm === "unsupported")) {
      // Las de antes se comparan más rápido y eso delataría la cuenta.
      await verifyWordPressPassword(password, NOBODYS_PASSWORD);
    }
    return { ok: result.ok, renewed: result.ok && result.needsRehash ? await hashApplicationPassword(password) : null };
  });
  if (!ok) {
    return false;
  }
  byAccountAndAddress.clear(place);
  byAccount.clear(who);
  byAddress.forgive(network);
  rememberPlace(known);
  if (account && renewed) {
    // Solo si sigue siendo la misma: alguien pudo cambiarla mientras tanto.
    await getPrisma().user.updateMany({
      where: { id: account.id, passwordHash: account.passwordHash, legacyPasswordHash: account.legacyPasswordHash },
      data: { passwordHash: renewed, legacyPasswordHash: null, legacyPasswordAlgo: null }
    });
  }
  return true;
}

/** Es la misma que ya tenía. No cuenta como intento: quien pregunta ya demostró quién es. */
export async function isCurrentPassword(account: Account, password: string, ip: string): Promise<boolean> {
  const stored = account.passwordHash ?? account.legacyPasswordHash;
  return stored !== null && (await inLine(networkOf(ip), () => verifyWordPressPassword(password, stored))).ok;
}

/** Lo que cambia en la cuenta al ponerle otra contraseña. Cierra las sesiones abiertas. */
export async function passwordChange(password: string, ip: string) {
  return {
    passwordHash: await inLine(networkOf(ip), () => hashApplicationPassword(password)),
    legacyPasswordHash: null,
    legacyPasswordAlgo: null,
    tokenVersion: { increment: 1 }
  } satisfies Prisma.UserUpdateManyMutationInput;
}

/** Lo primero que probaría cualquiera. */
const OBVIOUS = new Set(
  (
    "12345678 123456789 1234567890 0123456789 87654321 987654321 12341234 11223344 password password1 contraseña " +
    "contrasena contraseña1 contrasena1 qwertyui qwertyuiop qwerty123 asdfghjk abcdefgh abcd1234 abc12345 a1234567 " +
    "seguridad seguridad1 guardia1 guardia123 guardias tsc12345 tsc123456 capacitacion capacitación mexico123 " +
    "teamo123 tequiero"
  ).split(" ")
);

/** Rechaza las que se adivinan solas: las de siempre, un mismo carácter o sus propios datos. */
export function assertGoodPassword(password: string, person: Identity, field: string): void {
  const typed = password.toLowerCase();
  const own = [person.email, person.email?.split("@")[0], person.phone, person.employeeCode];
  if (OBVIOUS.has(typed) || /^(.)\1*$/.test(typed) || own.some((value) => value?.toLowerCase() === typed)) {
    const message = "Esa contraseña es muy fácil de adivinar. Elige otra.";
    throw badRequest(message, { [field]: message });
  }
}

/** Se escriben como suenan: sin acentos, sin letras que se confunden y sin nombres de números. */
const WORDS = (
  "agua amigo animal arena armario arte atleta campo canela carne carpeta carta casa coco color comida corona cuadro " +
  "cuento dado dama dedo diente dinero disco domingo elefante escalera escuela espada espuma estufa falda familia " +
  "farol flor foca foto fruta fuego futuro gato gorra grande grupo guitarra idea iglesia isla lago lata leche limonada " +
  "loma lona luna lunes madera maestro maleta mango mano mapa marco martes mesa metal minuto moneda motor nido norte " +
  "nota oro oso palma pan papel parque pasto patio pato pelota perla piedra pino pista pluma poeta polo puente puerta " +
  "puma punta rama remo risa rosa ruta salto semana sol sopa suelo tarde teatro tela tigre tomate toro torre trigo tronco"
).split(" ");

/** Tres palabras comunes y cuatro números: se dicta por teléfono y no se adivina. */
export function temporaryPassword(): string {
  const words = Array.from({ length: 3 }, () => WORDS[randomInt(WORDS.length)]);
  return `${words.join("-")}-${randomInt(1000, 10_000)}`;
}
