import assert from "node:assert/strict";
import { test } from "node:test";
import type { NotificationEventType } from "@prisma/client";
import { startApp } from "../test/harness.js";
import { EMAIL_EVENT_LABELS, emailText, payloadOf, type EmailText } from "./email-texts.js";
import {
  accreditationsExpiring,
  certificateIssued,
  courseAccredited,
  coursesAssigned,
  deadlineSoon,
  deadlinesMissed,
  examGraded,
  examReleased,
  queueStaffEmail
} from "./events.js";
import { transaction, type Db } from "./notify.js";
import { fromLocal } from "./time.js";

const read = (text: EmailText) => [text.subject, text.heading, ...text.paragraphs, `${text.action.label} → ${text.action.path}`];
const write = (eventType: NotificationEventType, payload: Record<string, unknown>) => ({
  eventType,
  userId: "ana",
  courseId: "curso",
  payload: JSON.parse(JSON.stringify(payload))
});

const app = await startApp();
if (app) {
  const { prisma } = app;
  const now = fromLocal(2026, 12, 23, 12);
  const dueAt = fromLocal(2027, 1, 8, 23, 59);

  /** Lo que dicen los correos que deja un suceso de verdad: el de la persona y la copia de TSC. */
  async function emailsOf(run: (tx: Db) => Promise<void>) {
    await prisma.notificationLog.deleteMany();
    await transaction(run);
    const result: Record<string, string[]> = {};
    for (const log of await prisma.notificationLog.findMany()) {
      const audience = payloadOf(log.payload).audience === "PERSON" ? "PERSON" : "STAFF";
      result[`${log.eventType} ${audience}`] = read(emailText(log, audience));
    }
    return result;
  }

  test("a la persona se le habla de tú y a TSC se le cuenta quién, qué curso y qué sigue", async () => {
    await prisma.notificationRule.createMany({
      data: (Object.keys(EMAIL_EVENT_LABELS) as NotificationEventType[]).map((eventType) => ({
        eventType,
        recipients: ["rh@pruebas.local"],
        subject: EMAIL_EVENT_LABELS[eventType]
      }))
    });
    const [ana, beto] = [await app.user({ name: "Ana López" }), await app.user({ name: "Beto Ruiz" })];
    const course = { id: "rondines", title: "Rondines" };
    const about = { courseId: course.id, courseTitle: course.title };
    const certificate = { id: "constancia", folio: "TSC-0012", verificationCode: "ABCD" };
    const seen = new Set<string>();
    const check = async (run: (tx: Db) => Promise<void>, expected: Record<string, string[]>) => {
      assert.deepEqual(await emailsOf(run), expected);
      Object.keys(expected).forEach((key) => seen.add(key));
    };

    await check((tx) => coursesAssigned(tx, { userIds: [ana.id], courses: [{ ...course, dueAt }], now }), {
      "COURSE_ASSIGNED PERSON": [
        "Curso nuevo: Rondines",
        "Tienes un curso nuevo",
        "Hola, Ana López.",
        "Te asignaron Rondines.",
        "Tienes hasta el 8 de enero de 2027 para acreditarlo.",
        "Empezar el curso → /cursos/rondines"
      ],
      "COURSE_ASSIGNED STAFF": [
        "Se asignó a Ana López: Rondines",
        "Se asignó a Ana López",
        "• Rondines",
        "La primera fecha límite es el 8 de enero de 2027.",
        `Ver su expediente → /gestion/personas/${ana.id}`
      ]
    });

    const two = [
      { ...course, dueAt: null },
      { id: "extintor", title: "Extintor", dueAt: null }
    ];
    const assigned = await emailsOf((tx) => coursesAssigned(tx, { userIds: [ana.id, beto.id], courses: two, now }));
    assert.deepEqual(assigned["COURSE_ASSIGNED PERSON"]!.slice(0, 2), ["Tienes 2 cursos nuevos", "Tienes 2 cursos nuevos"]);
    assert.deepEqual(assigned["COURSE_ASSIGNED PERSON"]!.slice(3), ["Te asignaron:\n• Rondines\n• Extintor", "Ver mis cursos → /cursos"]);
    assert.deepEqual(assigned["COURSE_ASSIGNED STAFF"], [
      "Se asignó a 2 personas: 2 cursos",
      "Se asignó a 2 personas",
      "• Rondines\n• Extintor",
      "Sin fecha límite.",
      "Ver asignaciones → /gestion/asignaciones"
    ]);

    await check((tx) => deadlineSoon(tx, { items: [{ userId: ana.id, ...about, dueAt }], daysLeft: 5, now }), {
      "DEADLINE_SOON PERSON": [
        "Vence el 8 ene 2027: Rondines",
        "Se acerca tu fecha límite",
        "Hola, Ana López.",
        "Tienes hasta el 8 de enero de 2027 para acreditar Rondines.",
        "Continuar el curso → /cursos/rondines"
      ],
      "DEADLINE_SOON STAFF": [
        "1 persona tiene un plazo por vencer",
        "1 persona tiene un plazo por vencer",
        "Se les acerca la fecha límite y todavía no acreditan:\n• Ana López: Rondines, 8 ene 2027",
        "Ver asignaciones → /gestion/asignaciones?due=WEEK"
      ]
    });

    const late = [ana, beto].map((person) => ({ userId: person.id, ...about, dueAt: now }));
    const missed = await emailsOf((tx) => deadlinesMissed(tx, { items: late, now }));
    assert.deepEqual(missed, {
      "DEADLINE_MISSED PERSON": [
        "Se pasó el plazo de Rondines",
        "Se pasó tu fecha límite",
        missed["DEADLINE_MISSED PERSON"]![2],
        "Tenías hasta el 23 de diciembre de 2026 para acreditar Rondines.",
        "Todavía lo puedes terminar. Hazlo cuanto antes.",
        "Terminar el curso → /cursos/rondines"
      ],
      "DEADLINE_MISSED STAFF": [
        "2 personas se pasaron del plazo",
        "2 personas se pasaron del plazo",
        "Llegó su fecha límite y no acreditaron. Todavía pueden terminar:\n• Ana López: Rondines, 23 dic 2026\n• Beto Ruiz: Rondines, 23 dic 2026",
        "Ver asignaciones → /gestion/asignaciones?status=OVERDUE"
      ]
    });
    Object.keys(missed).forEach((key) => seen.add(key));

    const exam = {
      attemptId: "intento",
      userId: ana.id,
      ...about,
      quizTitle: "Examen de rondines",
      passingPercent: 80,
      topics: [
        { topic: "Extintores", correct: 1, total: 4, percent: 25 },
        { topic: "Bitácora", correct: 4, total: 4, percent: 100 }
      ],
      completedCourse: false,
      automatic: false,
      now
    };
    await check((tx) => examGraded(tx, { ...exam, passed: false, scorePercent: 62.5, reinforcementId: "refuerzo" }), {
      "QUIZ_FAILED PERSON": [
        "No aprobaste el examen de Rondines",
        "Esta vez no aprobaste el examen de Rondines",
        "Hola, Ana López.",
        'Sacaste 62.5 % en "Examen de rondines" y se necesita 80 %.',
        "Lo que hay que repasar: Extintores.",
        "El examen quedó cerrado hasta que alguien de TSC lo repase contigo. Te avisaremos cuando lo puedas repetir.",
        "Ver mi resultado → /resultado/intento"
      ],
      "QUIZ_FAILED STAFF": [
        "Ana López reprobó Rondines: 62.5 %",
        "Ana López reprobó Rondines",
        'Sacó 62.5 % en "Examen de rondines". Se necesita 80 %.',
        "Temas en los que falló:\n• Extintores",
        "El examen quedó cerrado. Falta reforzarlo y liberarle otro intento.",
        `Ver su expediente → /gestion/personas/${ana.id}`
      ]
    });
    await check((tx) => examGraded(tx, { ...exam, passed: true, scorePercent: 87.5, reinforcementId: null }), {
      "QUIZ_PASSED PERSON": [
        "Aprobaste el examen de Rondines",
        "Aprobaste el examen de Rondines",
        "Hola, Ana López.",
        'Sacaste 87.5 % en "Examen de rondines".',
        "Para no fallar en servicio, repasa Extintores.",
        "Ver mi resultado → /resultado/intento"
      ],
      "QUIZ_PASSED STAFF": [
        "Ana López aprobó Rondines: 87.5 %",
        "Ana López aprobó Rondines",
        'Sacó 87.5 % en "Examen de rondines". Se necesita 80 %.',
        "Temas en los que falló:\n• Extintores",
        `Ver su expediente → /gestion/personas/${ana.id}`
      ]
    });
    await check((tx) => examReleased(tx, { userId: ana.id, ...about, quizTitle: "Examen de rondines", now }), {
      "EXAM_RELEASED PERSON": [
        "Ya puedes repetir el examen de Rondines",
        "Ya puedes repetir el examen de Rondines",
        "Hola, Ana López.",
        'Tienes un intento nuevo en "Examen de rondines".',
        "Repasa lo que fallaste y preséntalo cuando estés listo.",
        "Ir al curso → /cursos/rondines"
      ],
      "EXAM_RELEASED STAFF": [
        "Examen liberado a Ana López: Rondines",
        "Ana López ya puede repetir el examen de Rondines",
        'Se le abrió un intento nuevo en "Examen de rondines".',
        `Ver su expediente → /gestion/personas/${ana.id}`
      ]
    });

    const staffDone = [
      "Ana López acreditó Rondines: 95 %",
      "Ana López acreditó Rondines",
      "Completó el curso con 95 %. Ya quedó en su expediente.",
      `Ver su expediente → /gestion/personas/${ana.id}`
    ];
    await check((tx) => courseAccredited(tx, { userId: ana.id, ...about, scorePercent: 95, certificate: null, now }), {
      "COURSE_COMPLETED PERSON": [
        "Acreditaste Rondines",
        "Acreditaste Rondines",
        "Hola, Ana López.",
        "Completaste el curso con 95 %. Ya quedó en tu expediente.",
        "Ver el curso → /cursos/rondines"
      ],
      "COURSE_COMPLETED STAFF": staffDone
    });
    // Con constancia, a la persona le llega un solo correo.
    await check((tx) => courseAccredited(tx, { userId: ana.id, ...about, scorePercent: 95, certificate, now }), {
      "COURSE_COMPLETED STAFF": staffDone,
      "CERTIFICATE_ISSUED PERSON": [
        "Tu constancia de Rondines",
        "Tu constancia está lista",
        "Hola, Ana López.",
        "Ya puedes ver, descargar y compartir tu constancia de Rondines.",
        "Su folio es TSC-0012.",
        "Ver mi constancia → /constancias/constancia"
      ],
      "CERTIFICATE_ISSUED STAFF": [
        "Constancia de Ana López: Rondines",
        "Se emitió la constancia de Ana López",
        "Curso: Rondines, con 95 %.",
        "Su folio es TSC-0012.",
        "Ya se puede imprimir y firmar.",
        `Ver su expediente → /gestion/personas/${ana.id}`
      ]
    });
    // Emitida a mano: no hay calificación que contar.
    const manual = await emailsOf((tx) => certificateIssued(tx, { userId: ana.id, ...about, certificate, now }));
    assert.equal(manual["CERTIFICATE_ISSUED STAFF"]![2], "Curso: Rondines.");

    await check((tx) => accreditationsExpiring(tx, { items: [{ userId: ana.id, ...about, validUntil: dueAt }], now }), {
      "CERTIFICATE_EXPIRING PERSON": [
        "Renueva Rondines antes del 8 ene 2027",
        "Tu acreditación está por vencer",
        "Hola, Ana López.",
        "Tu acreditación de Rondines vale hasta el 8 de enero de 2027.",
        "Ya la puedes renovar. La que tienes sigue valiendo hasta su fecha.",
        "Renovar → /cursos/rondines"
      ],
      "CERTIFICATE_EXPIRING STAFF": [
        "A 1 persona se le vence una acreditación",
        "A 1 persona se le vence una acreditación",
        "Ya pueden renovar. La que tienen sigue valiendo hasta su fecha:\n• Ana López: Rondines, 8 ene 2027",
        "Ver asignaciones → /gestion/asignaciones?due=EXPIRING"
      ]
    });

    const announcement = { announcementTitle: "Simulacro", body: "Viernes a las 10.\nLleven casco.", authorName: "Carla Díaz", target: "el curso Rondines", peopleCount: 12 };
    await check((tx) => queueStaffEmail(tx, { eventType: "ANNOUNCEMENT_PUBLISHED", userId: null, courseId: null, payload: announcement }), {
      "ANNOUNCEMENT_PUBLISHED STAFF": [
        "Anuncio publicado: Simulacro",
        "Simulacro",
        "Carla Díaz publicó este anuncio para el curso Rondines. Le llegó a 12 personas.",
        "Viernes a las 10.\nLleven casco.",
        "Ver anuncios → /gestion/avisos"
      ]
    });

    // Ninguno se quedó sin probar: los diez para TSC y nueve para la persona, que no recibe los anuncios por correo.
    assert.equal(seen.size, 19);
  });
}

test("un registro incompleto o de la versión anterior también se entiende", () => {
  const events = Object.keys(EMAIL_EVENT_LABELS) as NotificationEventType[];
  for (const eventType of events) {
    for (const audience of ["PERSON", "STAFF"] as const) {
      const text = JSON.stringify(emailText(write(eventType, {}), audience));
      assert.doesNotMatch(text, /undefined|null|NaN|Invalid|\[object|—|;/, `${eventType} ${audience}`);
    }
  }
  const old = emailText(write("QUIZ_FAILED", { studentName: "Ana", quizTitle: "Final", courseTitle: "Rondines", scorePercent: 50 }), "STAFF");
  assert.equal(old.subject, "Ana reprobó Rondines: 50 %");
});

test("el asunto cabe en un renglón aunque el nombre del curso sea largo o raro", () => {
  const course = `Uso de <fuerza> & "armas"\r\nBcc: otro@pruebas.local ${"muy largo ".repeat(40)}`;
  const { subject, paragraphs } = emailText(write("COURSE_ASSIGNED", { courseTitles: [course] }), "PERSON");
  assert.ok(subject.startsWith('Curso nuevo: Uso de <fuerza> & "armas" Bcc: otro@pruebas.local muy largo'));
  assert.ok(subject.length <= 150 && !/[\r\n]/.test(subject));
  assert.equal(paragraphs[1], `Te asignaron ${course}.`);

  const items = Array.from({ length: 100 }, (_, index) => ({ personName: `Persona ${index}`, courseTitle: "Rondines" }));
  const digest = emailText(write("DEADLINE_MISSED", { items, peopleCount: 340 }), "STAFF");
  assert.equal(digest.subject, "340 personas se pasaron del plazo");
  assert.equal(digest.paragraphs[1], "La lista completa está en la plataforma.");
});
