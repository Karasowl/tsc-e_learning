/**
 * Un intento mientras se presenta: quién lo puede ver, qué se lee antes de empezar, cómo se
 * abre, cómo llega al teléfono y cómo se va guardando. Cerrarlo es de lib/exam-closing.
 */
import type { AttemptStatus, Prisma } from "@prisma/client";
import { getPrisma } from "@tsc-capacita/db";
import type { ExamAttempt, ExamIntro, SavedAnswers } from "../contract.js";
import { assetLinkSelect, assetUrl } from "./asset-urls.js";
import { isStaff, type AuthContext } from "./auth.js";
import { closeAttempt, closeExpiredAttempts, holdExam, isOver, type AnswerSheet } from "./exam-closing.js";
import { answersForPhone, loadSeal, questionsForPhone, readAnswers, readDraft, sealExam, sealSelect } from "./exam-seal.js";
import { conflict, gone, notFound, type HttpError } from "./http.js";
import { examCard } from "./learner-state.js";
import { transaction, type Db } from "./notify.js";
import type { RulesSnapshot } from "./rules-snapshot.js";
import { canSeeCourseResults, enrollmentScope } from "./scope.js";
import { normalizeText } from "./search.js";
import { courseRef, courseSelect, iso, isoOrNull, personRef, personSelect } from "./views.js";

const NO_EXAM = "No encontramos ese examen.";

// ---------------------------------------------------------------------------
// Quién lo ve
// ---------------------------------------------------------------------------

export type AttemptAccess = { id: string; status: AttemptStatus; dueAt: Date | null; mine: boolean };

/**
 * Lo lee su dueño, quien ve los resultados del curso y quien es responsable del servicio de
 * esa persona. Para los demás no existe.
 */
export async function findAttempt(auth: AuthContext, id: string): Promise<AttemptAccess> {
  const attempt = await getPrisma().quizAttempt.findUnique({
    where: { id },
    select: { userId: true, status: true, dueAt: true, quiz: { select: { courseId: true, course: { select: { teacherId: true } } } } }
  });
  if (attempt) {
    const { userId, status, dueAt, quiz } = attempt;
    const mine = userId === auth.userId;
    if (mine || canSeeCourseResults(auth, quiz.course) || (await isResponsible(auth, userId, quiz.courseId))) {
      return { id, status, dueAt, mine };
    }
  }
  throw notFound("No encontramos ese intento.");
}

async function isResponsible(auth: AuthContext, userId: string, courseId: string): Promise<boolean> {
  if (!isStaff(auth)) {
    return false;
  }
  const found = await getPrisma().enrollment.count({ where: { AND: [{ userId, courseId }, enrollmentScope(auth)] } });
  return found > 0;
}

/** Un intento anulado no cuenta: ni se contesta ni tiene resultado. */
export const voidedError = (): HttpError =>
  gone("Este intento se anuló y no cuenta. Vuelve a abrir el examen desde tu curso.", "VOIDED");

const finishedError = () => conflict("Este examen ya se entregó. Revisa tu resultado.", "FINISHED");

/** Falla si ya no se puede contestar. Si se le acaba de ir el tiempo, lo cierra. */
export async function assertOpen(attempt: AttemptAccess, now: Date): Promise<void> {
  if (attempt.status === "VOIDED") {
    throw voidedError();
  }
  if (attempt.status === "IN_PROGRESS") {
    if (!isOver(attempt.dueAt, now)) {
      return;
    }
    await closeAttempt({ attemptId: attempt.id, now });
  }
  throw finishedError();
}

// ---------------------------------------------------------------------------
// Antes de empezar
// ---------------------------------------------------------------------------

/**
 * Lo que se lee antes de tocar Comenzar. Al personal que no lo tiene asignado, o que lo
 * está armando, se le ofrece en vista previa. Quien también lo lleva la tiene que pedir, y solo
 * si no dejó empezado el de verdad.
 */
export async function examIntro(auth: AuthContext, input: { quizId: string; preview: boolean }, now: Date): Promise<ExamIntro> {
  const prisma = getPrisma();
  const { quizId } = input;
  const { userId } = auth;
  await closeExpiredAttempts(now, userId);
  const [quiz, assigned, person] = await Promise.all([
    prisma.quiz.findUnique({
      where: { id: quizId },
      select: {
        instructions: true,
        lockOnFail: true,
        course: { select: { ...courseSelect, teacherId: true } },
        questions: { where: { archivedAt: null }, orderBy: { position: "asc" }, select: { topic: true } }
      }
    }),
    prisma.enrollment.count({ where: { userId, course: { quizzes: { some: { id: quizId } } } } }),
    prisma.user.findUniqueOrThrow({ where: { id: userId }, select: { ...personSelect, employeeCode: true } })
  ]);
  if (!quiz) {
    throw notFound(NO_EXAM);
  }
  const real = assigned > 0 ? await examCard(prisma, { userId, quizId }) : null;
  const tries = (real === null || (input.preview && real.state !== "IN_PROGRESS")) && canSeeCourseResults(auth, quiz.course);
  const card = tries ? await examCard(prisma, { userId, quizId, preview: true }) : real;
  if (!card) {
    throw notFound(NO_EXAM);
  }
  const topics = quiz.questions.flatMap(({ topic }) => topic?.trim() || []);
  return {
    ...card,
    course: courseRef(quiz.course),
    instructions: quiz.instructions,
    topics: topics.filter((topic, index) => topics.findIndex((other) => normalizeText(other) === normalizeText(topic)) === index),
    lockOnFail: quiz.lockOnFail,
    person: { ...personRef(person), employeeCode: person.employeeCode },
    preview: tries
  };
}

// ---------------------------------------------------------------------------
// Abrir
// ---------------------------------------------------------------------------

/** Uno por uno lo que le abre o le cierra un examen a una persona, para que dos toques no abran dos intentos. */
export async function takeExamTurn(tx: Db, userId: string, quizId: string): Promise<void> {
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${`examen:${userId}:${quizId}`}, 0))`;
}

/** Regresa el intento que ya tenía abierto o, si puede presentarlo, uno nuevo. */
export async function openAttempt(auth: AuthContext, input: { quizId: string; preview: boolean }, now: Date): Promise<string> {
  const { userId } = auth;
  const { quizId, preview } = input;
  const quiz = await getPrisma().quiz.findUnique({
    where: { id: quizId },
    select: { courseId: true, course: { select: { teacherId: true, updatedAt: true } } }
  });
  const seesInside = quiz !== null && canSeeCourseResults(auth, quiz.course);
  if (!quiz || (preview && !seesInside)) {
    throw notFound(NO_EXAM);
  }
  await closeExpiredAttempts(now, userId);

  return transaction(async (tx) => {
    await takeExamTurn(tx, userId, quizId);
    // Si en este instante le renuevan el curso, el intento es de la vuelta nueva o se anula con la vieja.
    await holdExam(tx, { userId, quizId, courseId: quiz.courseId });
    const enrollment = await tx.enrollment.findUnique({
      where: { userId_courseId: { userId, courseId: quiz.courseId } },
      select: { cycle: true }
    });
    const cycle = enrollment?.cycle ?? 1;
    // Primero el que ya empezó: aunque hayan pausado el curso o cambiado el examen, su
    // reloj sigue corriendo.
    const open = await tx.quizAttempt.findFirst({
      where: { userId, quizId, preview, status: "IN_PROGRESS", ...(preview ? {} : { cycle }) },
      orderBy: [{ startedAt: "desc" }, { id: "desc" }],
      select: { id: true, startedAt: true }
    });
    // Quien arma el examen lo prueba después de corregirlo: la prueba de antes ya no le sirve.
    if (open && preview && open.startedAt < quiz.course.updatedAt) {
      await tx.quizAttempt.delete({ where: { id: open.id } });
    } else if (open) {
      return open.id;
    }
    const card = enrollment || seesInside ? await examCard(tx, { userId, quizId, preview }) : null;
    if (!card) {
      throw notFound(NO_EXAM);
    }
    if (card.state !== "READY") {
      throw conflict(card.stateText, card.state);
    }

    const exam = await tx.quiz.findUniqueOrThrow({ where: { id: quizId }, select: sealSelect });
    // El reloj arranca aquí y no al llegar la petición, que pudo esperar su turno.
    const startedAt = new Date();
    const seal = sealExam(exam, { passingPercent: card.passingPercent, now: startedAt });
    if (!seal) {
      throw conflict("Este examen todavía no tiene preguntas que se puedan contestar. Avísale a tu supervisor.", "UNAVAILABLE");
    }
    const attempt = await tx.quizAttempt.create({
      data: {
        quizId,
        userId,
        preview,
        cycle,
        startedAt,
        dueAt: seal.timeLimitSec === null ? null : new Date(startedAt.getTime() + seal.timeLimitSec * 1000),
        passingPercent: seal.passingScorePercent,
        totalQuestions: seal.questions.length,
        totalMarks: seal.totalMarks,
        questionOrder: seal.questions.map((question) => question.id),
        rulesSnapshot: seal,
        rulesVersion: seal.courseVersion
      },
      select: { id: true }
    });
    return attempt.id;
  });
}

// ---------------------------------------------------------------------------
// Presentar
// ---------------------------------------------------------------------------

const servedSelect = {
  id: true,
  quizId: true,
  startedAt: true,
  dueAt: true,
  preview: true,
  leftCount: true,
  totalQuestions: true,
  draftAnswers: true,
  rulesSnapshot: true,
  quiz: { select: { title: true, hideTimeDisplay: true, course: { select: courseSelect } } }
} satisfies Prisma.QuizAttemptSelect;

/** Un sello dañado ya no se puede contestar ni calificar: ese intento se anula y se abre otro. */
async function loadServed(id: string, now: Date) {
  const attempt = await getPrisma().quizAttempt.findUniqueOrThrow({ where: { id }, select: servedSelect });
  const seal = await loadSeal(getPrisma(), attempt);
  if (!seal) {
    await closeAttempt({ attemptId: id, now });
    throw voidedError();
  }
  return { attempt, seal };
}

/** Lo que recibe el teléfono: las preguntas de su sello, sin nada que diga la respuesta. */
export async function serveAttempt(id: string, now: Date): Promise<ExamAttempt> {
  const { attempt, seal } = await loadServed(id, now);
  const { quiz } = attempt;
  const images = await questionImages(seal);
  return {
    id,
    quizId: attempt.quizId,
    quizTitle: quiz.title,
    course: courseRef(quiz.course),
    startedAt: iso(attempt.startedAt),
    dueAt: isoOrNull(attempt.dueAt),
    serverNow: iso(new Date()),
    passingPercent: seal.passingScorePercent,
    hideTimer: quiz.hideTimeDisplay,
    questions: questionsForPhone(id, seal, (assetId) => images.get(assetId) ?? null),
    answers: answersForPhone(id, readDraft(id, seal, attempt.draftAnswers)),
    preview: attempt.preview
  };
}

async function questionImages(seal: RulesSnapshot): Promise<Map<string, string>> {
  const assets = await getPrisma().asset.findMany({
    where: { id: { in: seal.questions.flatMap((question) => question.imageAssetId ?? []) } },
    select: assetLinkSelect
  });
  return new Map(assets.map((asset) => [asset.id, assetUrl(asset)]));
}

/** Guarda todo lo contestado hasta ahora. Con esto se califica si se acaba el tiempo. */
export async function saveAnswers(id: string, input: AnswerSheet, now: Date): Promise<SavedAnswers> {
  const prisma = getPrisma();
  const { attempt, seal } = await loadServed(id, now);
  const { count } = await prisma.quizAttempt.updateMany({
    // Uno que se atoró en el camino no pisa al que ya se guardó después.
    where: { id, status: "IN_PROGRESS", OR: [{ draftSavedAt: null }, { draftSavedAt: { lte: now } }] },
    data: {
      draftAnswers: readAnswers(id, seal, input.answers),
      draftSavedAt: now,
      leftCount: Math.max(attempt.leftCount, input.leftCount)
    }
  });
  const saved = count === 1 ? now : await savedLater(id);
  return { savedAt: iso(saved), serverNow: iso(new Date()), dueAt: isoOrNull(attempt.dueAt) };
}

/** No se guardó: o ya lo cerraron, o hay algo más nuevo. */
async function savedLater(id: string): Promise<Date> {
  const { status, draftSavedAt } = await getPrisma().quizAttempt.findUniqueOrThrow({
    where: { id },
    select: { status: true, draftSavedAt: true }
  });
  if (status !== "IN_PROGRESS" || !draftSavedAt) {
    throw finishedError();
  }
  return draftSavedAt;
}
