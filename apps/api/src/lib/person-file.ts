/** Expediente: lo que TSC sabe de una persona, reunido en una sola respuesta. */
import { getPrisma } from "@tsc-capacita/db";
import type { PersonFile } from "../contract.js";
import { auditAboutPerson, auditRow, auditSelect } from "./audit.js";
import { can, type AuthContext } from "./auth.js";
import { changeableRoles, isManaged, personRows, personRowSelect, rolesOf, whyNotManage } from "./people.js";
import { jobPath, personStats } from "./person-progress.js";
import { topicsOf } from "./topics.js";
import {
  assignmentRow,
  assignmentSelect,
  attemptRow,
  attemptSelect,
  certificateRows,
  certificateSelect,
  courseRef,
  externalCertificate,
  externalCertificateSelect,
  iso,
  isoOrNull,
  reinforcementRows,
  reinforcementSelect,
  serviceRef,
  serviceSelect
} from "./views.js";

/** Nadie llega a tantos renglones. Es el tope para que un expediente raro no pese de más. */
const MANY = 300;
const HISTORY = 50;

/** Quien la llama ya comprobó que `auth` puede ver a esta persona. */
export async function personFile(auth: AuthContext, id: string, now: Date): Promise<PersonFile> {
  const prisma = getPrisma();
  const mine = { where: { userId: id }, take: MANY };
  const [managed, person, stats, path, topics, assignments, attempts, reinforcements, certificates, external, services, sessions, history] =
    await Promise.all([
      isManaged(auth, id),
      prisma.user.findUniqueOrThrow({
        where: { id },
        select: {
          ...personRowSelect,
          hiredAt: true,
          bio: true,
          createdAt: true,
          mustChangePassword: true,
          permissions: true,
          permissionsSetAt: true,
          jobProfile: { select: { id: true, name: true, level: true } }
        }
      }),
      personStats(id, now),
      jobPath(id, now),
      topicsOf({ userId: id }),
      prisma.enrollment.findMany({ ...mine, orderBy: [{ enrolledAt: "desc" }, { id: "asc" }], select: assignmentSelect }),
      prisma.quizAttempt.findMany({
        where: { userId: id, preview: false },
        orderBy: [{ startedAt: "desc" }, { id: "asc" }],
        take: MANY,
        select: attemptSelect
      }),
      prisma.reinforcement.findMany({ ...mine, orderBy: [{ createdAt: "desc" }, { id: "asc" }], select: reinforcementSelect }),
      prisma.certificate.findMany({ ...mine, orderBy: [{ issuedAt: "desc" }, { id: "asc" }], select: certificateSelect }),
      prisma.externalCertificate.findMany({ ...mine, orderBy: [{ createdAt: "desc" }, { id: "asc" }], select: externalCertificateSelect }),
      prisma.serviceAssignment.findMany({
        ...mine,
        orderBy: [{ startedAt: "desc" }, { id: "asc" }],
        select: { id: true, position: true, startedAt: true, endedAt: true, service: { select: serviceSelect } }
      }),
      prisma.trainingAttendance.findMany({
        where: { userId: id, session: { status: { not: "CANCELLED" } } },
        orderBy: [{ session: { startsAt: "desc" } }, { id: "asc" }],
        take: MANY,
        select: {
          attended: true,
          practiceOk: true,
          notes: true,
          session: { select: { id: true, title: true, startsAt: true, instructor: { select: { displayName: true } } } }
        }
      }),
      can(auth, "AUDIT_VIEW")
        ? prisma.auditEvent.findMany({
            where: auditAboutPerson(id),
            orderBy: [{ createdAt: "desc" }, { id: "desc" }],
            take: HISTORY,
            select: auditSelect
          })
        : null
    ]);
  const [rows, reinforcementList, certificateList] = await Promise.all([
    personRows([person], now),
    reinforcementRows(reinforcements, now),
    certificateRows(certificates, now)
  ]);
  const account = { ...person, roles: rolesOf(person) };
  const next = path.find((profile) => profile.state === "NEXT");

  return {
    person: {
      ...rows[0]!,
      hiredAt: isoOrNull(person.hiredAt),
      bio: person.bio,
      createdAt: iso(person.createdAt),
      jobProfile: person.jobProfile,
      mustChangePassword: person.mustChangePassword,
      canEdit: can(auth, "PEOPLE_MANAGE") && managed && whyNotManage(auth, account) === null,
      grantableRoles: changeableRoles(auth, account)
    },
    growth: {
      xp: stats.rank.xp,
      rankName: stats.rank.name,
      streak: stats.streak.days,
      averageScore: stats.averageScore,
      hours: stats.hours
    },
    topics,
    assignments: assignments.map((row) => assignmentRow(row, now)),
    attempts: attempts.map(attemptRow),
    reinforcements: reinforcementList,
    certificates: certificateList,
    externalCertificates: external.map(externalCertificate),
    services: services.map((item) => ({
      id: item.id,
      service: serviceRef(item.service),
      position: item.position,
      startedAt: iso(item.startedAt),
      endedAt: isoOrNull(item.endedAt)
    })),
    sessions: sessions.map(({ session, ...item }) => ({
      ...item,
      id: session.id,
      title: session.title,
      startsAt: iso(session.startsAt),
      instructorName: session.instructor?.displayName ?? null
    })),
    nextProfile: next
      ? {
          id: next.id,
          name: next.name,
          done: next.done,
          total: next.total,
          missing: next.courses.filter((course) => !course.accredited).map(courseRef)
        }
      : null,
    history: history && history.map(auditRow)
  };
}
