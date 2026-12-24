/** Servicios, gente y acreditaciones en días contados desde hoy, para las pruebas de reportes a clientes. */
import type { ClientReportOptions } from "../contract.js";
import type { TestApp, TestUser } from "./harness.js";

/** Con todo encendido. */
export const FULL_REPORT: ClientReportOptions = {
  summary: true,
  courses: true,
  people: true,
  scores: true,
  certificates: true,
  topics: true,
  sessions: true,
  pending: true,
  pendingNames: true,
  activeOnly: false
};

export function reportFixtures({ prisma, enroll, service }: TestApp) {
  const now = new Date();
  const at = (days: number) => new Date(now.getTime() + days * 86_400_000);

  const accredit = async (
    user: TestUser,
    course: { id: string; title: string },
    input: { on: number; score: number; folio: string; revoked?: boolean; until?: number }
  ) => {
    const done = at(input.on);
    const validUntil = input.until === undefined ? null : at(input.until);
    await enroll(user.id, course.id, {
      status: "COMPLETED",
      progressPercent: 100,
      enrolledAt: at(input.on - 5),
      completedAt: done,
      accreditedAt: done,
      accreditedUntil: validUntil,
      scorePercent: input.score,
      lastScorePercent: input.score
    });
    await prisma.certificate.create({
      data: {
        userId: user.id,
        courseId: course.id,
        folio: input.folio,
        verificationCode: input.folio,
        pdfStorageKey: "",
        issuedAt: done,
        validUntil,
        scorePercent: input.score,
        status: input.revoked ? "REVOKED" : "ISSUED",
        snapshot: { personName: user.displayName, courseTitle: course.title, hours: 1.5, topics: [], scorePercent: input.score }
      }
    });
  };

  /** Servicio que pide esos cursos desde hace cien días. */
  const site = async (input: { name: string; clientName: string; courses: Array<{ id: string }>; managerIds?: string[] }) => {
    const created = await service({
      name: input.name,
      clientName: input.clientName,
      courseIds: input.courses.map((course) => course.id),
      managerIds: input.managerIds ?? []
    });
    await prisma.serviceCourse.updateMany({ where: { serviceId: created.id }, data: { createdAt: at(-100) } });
    return created;
  };

  const place = (user: TestUser, serviceId: string, from = -100, until?: number, position = "Guardia") =>
    prisma.serviceAssignment.create({
      data: { userId: user.id, serviceId, position, startedAt: at(from), endedAt: until === undefined ? null : at(until) }
    });

  return { now, at, accredit, site, place };
}
