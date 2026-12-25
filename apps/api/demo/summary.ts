/** Cómo quedó la base, para saber de un vistazo si los datos sirven. */
import type { AdminDashboard, AssignmentsPage } from "../src/contract.js";
import { PASSWORD, STAFF, SUPERADMIN } from "./cast.js";
import { need, type World } from "./world.js";

export async function summary({ api, people, prisma }: World): Promise<string> {
  const karla = api.as(need(people, "karla"));
  const [{ counts }, { services, compliance, tasks }, attempts, certificates, notices] = await Promise.all([
    karla.get<AssignmentsPage>("/assignments"),
    karla.get<AdminDashboard>("/dashboard/admin"),
    prisma.quizAttempt.count(),
    prisma.certificate.count(),
    prisma.notification.count()
  ]);
  const percent = (value: number | null) => (value === null ? "sin datos" : `${value} %`);
  return [
    `${people.size} personas, ${attempts} exámenes, ${certificates} constancias y ${notices} avisos.`,
    `Asignaciones: ${Object.entries(counts).map(([status, count]) => `${status} ${count}`).join(", ")}.`,
    `Cumplimiento general: ${percent(compliance.percent)}.`,
    ...services.map((service) => `  ${service.name}: ${percent(service.compliance.percent)} (${service.compliance.light}), ${service.ready} de ${service.people} listos`),
    "Por atender:",
    ...tasks.map((task) => `  ${task.label}: ${task.count}`),
    "",
    `Todas las cuentas entran con ${PASSWORD}`,
    ...[SUPERADMIN, ...STAFF].map(({ email, name, jobTitle }) => `  ${email}  ${name}, ${jobTitle}`),
    "  guardia@tsc.local  Luis Pérez Aguilar, guardia"
  ].join("\n");
}
