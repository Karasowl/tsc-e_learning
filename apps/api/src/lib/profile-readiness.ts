/** Quién está listo para un puesto: la gente del nivel anterior y la que ya lo tiene. */
import type { Prisma } from "@prisma/client";
import { getPrisma } from "@tsc-capacita/db";
import type { CourseRef, ProfileReadiness } from "../contract.js";
import type { AuthContext } from "./auth.js";
import { averageScoreBy } from "./person-progress.js";
import { personScope } from "./scope.js";
import { accreditedWhere } from "./training-status.js";
import { activeServicesSelect, courseRef, currentService, personRef, personSelect } from "./views.js";

const MAX_PEOPLE = 500;

/** Del más listo al menos: por cursos al día, luego por calificación y luego por nombre. */
export async function profileReadiness(
  auth: AuthContext,
  profile: { id: string; level: number; courses: CourseRef[] },
  now: Date
): Promise<ProfileReadiness[]> {
  const prisma = getPrisma();
  const previous = await prisma.jobProfile.findFirst({
    where: { active: true, level: { lt: profile.level } },
    orderBy: { level: "desc" },
    select: { level: true }
  });
  const candidates: Prisma.UserWhereInput = {
    AND: [
      { status: "ACTIVE", roles: { some: { role: "STUDENT" } } },
      personScope(auth),
      // Al primer puesto se llega sin tener ninguno. El personal de oficina tampoco tiene, y no va en esta ruta.
      {
        OR: [
          { jobProfileId: profile.id },
          previous ? { jobProfile: { level: previous.level } } : { jobProfileId: null, roles: { every: { role: "STUDENT" } } }
        ]
      }
    ]
  };
  const accredited = {
    courseId: { in: profile.courses.map((course) => course.id) },
    ...accreditedWhere(now)
  } satisfies Prisma.EnrollmentWhereInput;

  const [everyone, counts, scores] = await Promise.all([
    prisma.user.findMany({ where: candidates, orderBy: [{ displayName: "asc" }, { id: "asc" }], select: { id: true } }),
    prisma.enrollment.groupBy({ by: ["userId"], where: { AND: [accredited, { user: candidates }] }, _count: { _all: true } }),
    averageScoreBy("userId", { user: candidates })
  ]);
  const done = new Map(counts.map((item) => [item.userId, item._count._all]));
  const ids = everyone
    .map((person) => person.id)
    .sort((a, b) => (done.get(b) ?? 0) - (done.get(a) ?? 0) || (scores.get(b) ?? -1) - (scores.get(a) ?? -1))
    .slice(0, MAX_PEOPLE);

  const pairs = async (where: Prisma.EnrollmentWhereInput) => {
    const rows = await prisma.enrollment.findMany({ where: { AND: [where, { userId: { in: ids } }] }, select: { userId: true, courseId: true } });
    return new Set(rows.map((row) => `${row.userId}:${row.courseId}`));
  };
  const [people, has, open] = await Promise.all([
    prisma.user.findMany({ where: { id: { in: ids } }, select: { ...personSelect, ...activeServicesSelect } }),
    pairs(accredited),
    pairs({ courseId: accredited.courseId, status: { in: ["ACTIVE", "EXPIRED"] } })
  ]);
  const place = new Map(ids.map((id, index) => [id, index]));
  return people
    .sort((a, b) => place.get(a.id)! - place.get(b.id)!)
    .map((person) => {
      const missing = profile.courses
        .filter((course) => !has.has(`${person.id}:${course.id}`))
        .map((course) => ({ ...courseRef(course), assigned: open.has(`${person.id}:${course.id}`) }));
      return {
        ...personRef(person),
        currentProfile: person.jobProfile?.name ?? null,
        serviceName: currentService(person)?.name ?? null,
        done: profile.courses.length - missing.length,
        total: profile.courses.length,
        missing,
        averageScore: scores.get(person.id) ?? null
      };
    });
}
