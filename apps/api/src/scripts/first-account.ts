/**
 * La primera cuenta de una instalación nueva, con el rol de superadministración. Enseña el enlace para
 * que esa persona elija su contraseña. Si ya hay cuentas no hace nada: las demás se dan de alta en la app.
 *
 *   node dist/scripts/first-account.js "Nombre Completo" correo@empresa.mx
 */
import { getPrisma } from "@tsc-capacita/db";
import { z } from "zod";
import { createLinks, LINK_LIFETIME } from "../lib/access-links.js";
import { transaction } from "../lib/notify.js";

const [name = "", email = ""] = process.argv.slice(2).map((text) => text.trim());
try {
  if (name.length < 3 || !z.email().safeParse(email).success) {
    throw new Error('Faltan los datos. Se usa así: first-account.js "Nombre Completo" correo@empresa.mx');
  }
  const link = await transaction(async (tx) => {
    // Con dos a la vez, la segunda espera y encuentra la cuenta de la primera.
    await tx.$executeRaw`LOCK TABLE "User" IN SHARE ROW EXCLUSIVE MODE`;
    // Quien activó tarde pide otro enlace repitiendo el comando con el mismo correo.
    const people = await tx.user.findMany({ take: 2, select: { id: true, email: true, status: true } });
    const [only] = people;
    const again = people.length === 1 && only!.status === "INVITED" && only!.email === email.toLowerCase();
    if (only && !again) {
      throw new Error("Ya hay cuentas en esta instalación. Las nuevas se dan de alta dentro de la app.");
    }
    const { id } =
      only ??
      (await tx.user.create({
        data: { displayName: name, email: email.toLowerCase(), status: "INVITED", roles: { create: { role: "SUPERADMIN" } } },
        select: { id: true }
      }));
    const links = await createLinks(tx, { userIds: [id], purpose: "ACTIVATION", lifetime: LINK_LIFETIME.ACTIVATION, createdById: id, now: new Date() });
    return links.get(id)!;
  });
  console.log(`Abre este enlace para elegir la contraseña de ${email}. Sirve una sola vez y vence en siete días:\n\n${link.url}`);
} catch (error) {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
} finally {
  await getPrisma().$disconnect();
}
