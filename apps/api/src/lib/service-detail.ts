/** Un servicio por dentro: su gente, los cursos que pide, sus sesiones y quién más lo puede cubrir. */
import { getPrisma } from "@tsc-capacita/db";
import type { CoveragePerson, ServiceCourseRow, ServiceDetail, ServicePerson } from "../contract.js";
import { can, type AuthContext } from "./auth.js";
import { activeCollaborators } from "./collaborators.js";
import { courseAppliesTo, serviceStats, toCompliance } from "./compliance.js";
import { notFound } from "./http.js";
import { serviceRows } from "./rows.js";
import { serviceScope } from "./scope.js";
import { peopleMatching } from "./search.js";
import { getSettings } from "./settings.js";
import { accreditedWhere } from "./training-status.js";
import {
  activeServicesSelect,
  courseRef,
  courseSelect,
  currentService,
  iso,
  isoOrNull,
  personRef,
  personSelect,
  sessionRow,
  sessionSelect
} from "./views.js";

/** Las capacitaciones más recientes. Las demás están en su propia pantalla, filtradas por servicio. */
const SESSIONS_SHOWN = 20;
const COVERAGE_SHOWN = 50;

/** 404 si no existe o no le toca a quien pregunta. */
export async function serviceDetail(auth: AuthContext, id: string, now: Date): Promise<ServiceDetail> {
  const prisma = getPrisma();
  const where = { AND: [{ id }, serviceScope(auth)] };
  const [rows, stats, sessions, settings] = await Promise.all([
    serviceRows(where, now),
    serviceStats(where, now),
    prisma.trainingSession.findMany({
      where: { serviceId: id },
      orderBy: [{ startsAt: "desc" }, { id: "asc" }],
      take: SESSIONS_SHOWN,
      select: sessionSelect
    }),
    getSettings()
  ]);
  const row = rows[0];
  const mine = stats.get(id);
  if (!row || !mine) {
    throw notFound("No encontramos ese servicio.");
  }

  const [people, courses] = await Promise.all([
    prisma.user.findMany({
      where: { id: { in: mine.people.map((person) => person.userId) } },
      orderBy: [{ displayName: "asc" }, { id: "asc" }],
      select: { ...personSelect, employeeCode: true, phone: true }
    }),
    prisma.course.findMany({
      where: { id: { in: mine.courses.map((course) => course.courseId) } },
      select: { ...courseSelect, status: true, version: true, approvedByName: true, approvedAt: true }
    })
  ]);
  const statsOf = new Map(mine.people.map((person) => [person.userId, person]));
  const courseOf = new Map(courses.map((course) => [course.id, course]));

  return {
    ...row,
    peopleList: people.map((person): ServicePerson => {
      const his = statsOf.get(person.id)!;
      return {
        ...personRef(person),
        employeeCode: person.employeeCode,
        phone: person.phone,
        position: his.position,
        startedAt: iso(his.startedAt),
        ready: his.ready,
        accredited: his.accredited.length,
        required: his.required.length,
        missing: his.missing.map((item) => ({
          course: courseRef(courseOf.get(item.courseId)!),
          status: item.status,
          dueAt: isoOrNull(item.dueAt)
        }))
      };
    }),
    courses: mine.courses.map((item): ServiceCourseRow => {
      const course = courseOf.get(item.courseId)!;
      return {
        course: {
          ...courseRef(course),
          status: course.status,
          version: course.version,
          approvedByName: course.approvedByName,
          approvedAt: isoOrNull(course.approvedAt)
        },
        dueDays: item.dueDays,
        positions: item.positions,
        compliance: toCompliance(item, settings.light)
      };
    }),
    sessions: sessions.map(sessionRow),
    canManage: can(auth, "CLIENTS_MANAGE") || can(auth, "ASSIGNMENTS_MANAGE")
  };
}

/**
 * Quién más puede cubrir un servicio, primero quien ya tiene más de lo que se pide ahí para
 * su puesto. Un instructor ve también a gente que no lleva, porque es para pedir apoyo.
 */
export async function serviceCoverage(serviceId: string, search: string | undefined, now: Date): Promise<CoveragePerson[]> {
  const prisma = getPrisma();
  const links = await prisma.serviceCourse.findMany({
    where: { serviceId, course: { status: "PUBLISHED" } },
    orderBy: { createdAt: "asc" },
    select: { positions: true, course: { select: courseSelect } }
  });
  const candidates = {
    AND: [activeCollaborators, { serviceAssignments: { none: { serviceId, endedAt: null } } }, await peopleMatching(search)]
  };
  const [people, accredited] = await Promise.all([
    prisma.user.findMany({
      where: candidates,
      orderBy: [{ displayName: "asc" }, { id: "asc" }],
      select: { id: true, jobProfile: { select: { name: true } }, ...activeServicesSelect }
    }),
    prisma.enrollment.findMany({
      where: { ...accreditedWhere(now), courseId: { in: links.map((link) => link.course.id) }, user: candidates },
      select: { userId: true, courseId: true }
    })
  ]);

  const has = new Set(accredited.map((item) => `${item.userId}:${item.courseId}`));
  const ranked = people
    .map((person) => {
      const position = currentService(person)?.position ?? person.jobProfile?.name;
      const required = links.filter((link) => courseAppliesTo(link.positions, position)).map((link) => link.course);
      const missing = required.filter((course) => !has.has(`${person.id}:${course.id}`));
      const done = required.length - missing.length;
      return { id: person.id, serviceName: currentService(person)?.name ?? null, required: required.length, done, missing };
    })
    .sort((a, b) => b.done / (b.required || 1) - a.done / (a.required || 1) || b.done - a.done)
    .slice(0, COVERAGE_SHOWN);

  const details = await prisma.user.findMany({
    where: { id: { in: ranked.map((person) => person.id) } },
    select: { ...personSelect, employeeCode: true, phone: true }
  });
  const detailOf = new Map(details.map((person) => [person.id, person]));
  return ranked.map((person) => {
    const detail = detailOf.get(person.id)!;
    return {
      ...personRef(detail),
      employeeCode: detail.employeeCode,
      phone: detail.phone,
      serviceName: person.serviceName,
      accredited: person.done,
      required: person.required,
      missing: person.missing.map(courseRef)
    };
  });
}
