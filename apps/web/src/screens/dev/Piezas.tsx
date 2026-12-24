"use client";

import { useState } from "react";
import type { AssignmentRow, CourseCard, ExamAnswer, ExamQuestion, ReinforcementRow, ServiceRow, SessionRow } from "@/lib/contract";
import { Button, Card, Grid, List, Menu, Page, Section, Segments, Stack } from "@/ui";
import { AccessDialog } from "@/parts/access";
import { AssignDialog, AssignmentsTable, useAssignmentActions } from "@/parts/assignments";
import { CertificateFace } from "@/parts/certificate";
import { CourseTile } from "@/parts/course";
import { Files } from "@/parts/files";
import { QuestionResult, QuestionView } from "@/parts/question";
import { ActivityList, CertificateItem, ReinforcementItem, ServiceItem, SessionItem, TaskList } from "@/parts/rows";

const now = Date.now();
const day = (n: number) => new Date(now + n * 86_400_000).toISOString();
const course: CourseCard = {
  id: "c1", title: "Conato de incendio y uso del extintor en planta", excerpt: null, kind: "COURSE", coverUrl: null, status: "IN_PROGRESS", locked: false, lockReason: null,
  overdue: false, progressPercent: 50, lessonsDone: 3, lessonsTotal: 6, exams: 1, minutes: 45, dueAt: day(3), daysLeft: 3, accreditedUntil: null, scorePercent: null,
  instructorName: "Mario Salas", serviceName: null, certificateId: null, next: { kind: "LESSON", label: "Seguir con la clase 4", href: "/cursos/c1" }
};
const courses: CourseCard[] = [
  course,
  { ...course, id: "c2", title: "Consignas de Planta Nevado", kind: "SITE_ORDERS", serviceName: "Planta Nevado", status: "OVERDUE", overdue: true, daysLeft: -2, lessonsDone: 0, next: { kind: "LESSON", label: "Empezar", href: "/" } },
  { ...course, id: "c3", title: "Rondines", status: "COMPLETED", lessonsDone: 6, accreditedUntil: day(300), scorePercent: 92, daysLeft: null },
  { ...course, id: "c4", title: "Primeros auxilios básicos", status: "NOT_STARTED", lessonsDone: 0, locked: true, lockReason: "Termina antes Rondines" }
];
const person = { id: "p1", name: "María Fernanda Hernández de la Cruz", jobTitle: "Jefa de turno", photoUrl: null, employeeCode: "TSC-014", phone: "7221234567" };
const service = { id: "s1", name: "Planta Nevado", clientId: "k1", clientName: "Industrias del Nevado" };
const rows: AssignmentRow[] = (["IN_PROGRESS", "OVERDUE", "REINFORCEMENT", "COMPLETED", "SUSPENDED"] as const).map((status, i) => ({
  id: `a${i}`, person: { ...person, id: `p${i}`, name: ["María Fernanda Hernández de la Cruz", "Luis Pérez", "Ana Sol", "José Ramírez", "Iván Cruz"][i]! }, course: { id: "c1", title: courses[i % 4]!.title, kind: "COURSE" }, service,
  status, overdue: i === 1 || i === 2, accredited: i === 3, progressPercent: [40, 10, 100, 100, 0][i]!, lastScorePercent: i === 2 ? 62.5 : null, scorePercent: i === 3 ? 92 : null, assignedAt: day(-20), dueAt: day([2, -3, -1, 0, 9][i]!), dueDays: 15,
  trainedAt: null, completedAt: null, accreditedUntil: i === 3 ? day(200) : null, cycle: 1, lastActivityAt: null, pauseText: i === 4 ? "Ya no trabaja en el servicio que lo pedía." : null, requiredText: null
}));
const session: SessionRow = { id: "t1", title: "Práctica de extintores", course: null, service, instructor: person, place: "Patio de maniobras", meetingUrl: null, startsAt: day(4), durationMin: 120, capacity: 20, topics: [], status: "SCHEDULED", people: 12, attended: 0 };
const reinforcement: ReinforcementRow = { id: "r1", status: "PENDING", person, service, course: { id: "c1", title: "Conato de incendio", kind: "COURSE" }, quiz: { id: "q", title: "Examen" }, attemptId: "x", scorePercent: 62, passingPercent: 80, topics: [{ topic: "Tipos de fuego", correct: 1, total: 4, percent: 25 }, { topic: "Uso del extintor", correct: 2, total: 3, percent: 66 }], assignee: null, scheduledFor: null, createdAt: day(-8), daysOpen: 8, attempts: 1, resolvedAt: null, resolvedByName: null, method: null, notes: null };
const serviceRow = (light: ServiceRow["compliance"]["light"], percent: number): ServiceRow => ({ id: `s${light}`, name: "Planta Nevado, acceso norte", client: { id: "k", name: "Industrias del Nevado" }, address: null, city: null, serviceLine: null, notes: null, status: "ACTIVE", managers: [], people: 24, ready: 20, siteOrders: light === "RED" ? "MISSING" : "PUBLISHED", compliance: { assigned: 40, accredited: 36, percent, light } });
const questions: ExamQuestion[] = [
  { id: "q1", type: "SINGLE_CHOICE", prompt: "Llega un proveedor sin cita y dice que ya lo conocen en almacén. ¿Qué haces primero?", description: null, imageUrl: null, points: 1, options: [{ id: "a", label: "Lo dejo pasar si trae credencial de su empresa" }, { id: "b", label: "Le pido identificación y llamo a almacén para confirmar" }, { id: "c", label: "Le digo que regrese otro día" }], matchPool: [], gaps: 0 },
  { id: "q2", type: "TRUE_FALSE", prompt: "La bitácora se puede llenar al final del turno.", description: null, imageUrl: null, points: 1, options: [{ id: "a", label: "Verdadero" }, { id: "b", label: "Falso" }], matchPool: [], gaps: 0 },
  { id: "q3", type: "MULTIPLE_CHOICE", prompt: "¿Qué datos van en una novedad?", description: null, imageUrl: null, points: 1, options: [{ id: "a", label: "Hora" }, { id: "b", label: "Lugar" }, { id: "c", label: "Tu opinión" }], matchPool: [], gaps: 0 },
  { id: "q4", type: "FILL_IN_THE_BLANK", prompt: "El extintor se apunta a la ___ del fuego y se barre de ___ a lado.", description: null, imageUrl: null, points: 1, options: [], matchPool: [], gaps: 2 },
  { id: "q5", type: "MATCHING", prompt: "Relaciona cada clase de fuego con lo que se quema.", description: null, imageUrl: null, points: 1, options: [{ id: "a", label: "Clase A" }, { id: "b", label: "Clase B" }], matchPool: ["Papel y madera", "Gasolina"], gaps: 0 },
  { id: "q6", type: "ORDERING", prompt: "Pon en orden los pasos para usar el extintor.", description: null, imageUrl: null, points: 1, options: [{ id: "a", label: "Apretar la manija" }, { id: "b", label: "Jalar el seguro" }, { id: "c", label: "Apuntar a la base del fuego" }], matchPool: [], gaps: 0 }
];

export default function Piezas() {
  const [answers, setAnswers] = useState<Record<string, ExamAnswer>>({});
  const [open, setOpen] = useState<"" | "asignar" | "acceso">("");
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [part, setPart] = useState<"uno" | "dos" | "tres">(() => (typeof location === "undefined" ? "uno" : ((new URLSearchParams(location.search).get("parte") as "uno") ?? "uno")));
  const actions = useAssignmentActions();
  return (
    <Page width="wide">
      <Segments label="Parte" value={part} onChange={setPart} items={[{ key: "uno", label: "Cursos" }, { key: "dos", label: "Examen" }, { key: "tres", label: "Constancia" }]} />
      {part === "uno" ? (
        <>
          <Section title="Cursos">
            <Grid min={300}>{courses.map((item) => <CourseTile key={item.id} course={item} />)}</Grid>
          </Section>
          <Section title="Asignaciones" action={<><Button onClick={() => setOpen("asignar")}>Asignar</Button><Button onClick={() => setOpen("acceso")}>Acceso</Button></>}>
            <AssignmentsTable rows={rows} selected={picked} onSelect={setPicked} menu={(row) => <Menu label="Acciones" items={actions.menu([row])} />} />
            <AssignmentsTable rows={rows} hide={["person"]} />
          </Section>
          <Grid min={340}>
            <Section title="Qué atender"><Card flush><TaskList tasks={[{ key: "reinforcements", label: "Por reforzar", detail: "Reprobaron y esperan a que alguien los apoye", count: 7, tone: "RED", href: "/" }, { key: "overdue", label: "Fuera de plazo", detail: "Se les pasó la fecha límite", count: 12, tone: "YELLOW", href: "/" }]} /></Card></Section>
            <Section title="Sesiones"><Card flush><List><SessionItem session={session} href="/" /><SessionItem session={{ ...session, id: "t2", status: "DONE" }} href="/" /></List></Card></Section>
            <Section title="Refuerzos"><Card flush><List><ReinforcementItem row={reinforcement} /><ReinforcementItem row={{ ...reinforcement, daysOpen: 1 }} hidePerson /></List></Card></Section>
            <Section title="Servicios"><Card flush><List><ServiceItem service={serviceRow("RED", 71)} /><ServiceItem service={serviceRow("YELLOW", 87.4)} /><ServiceItem service={serviceRow("GREEN", 100)} /></List></Card></Section>
            <Section title="Lo último"><Card flush><ActivityList items={[{ id: "1", date: day(0), title: "Luis Pérez aprobó Rondines", detail: "Con 92%", href: "/", tone: "GREEN" }, { id: "2", date: day(-1), title: "Ana Sol reprobó Conato de incendio", detail: null, href: "/", tone: "RED" }]} /></Card></Section>
            <Section title="Documentos"><Files files={[{ id: "f", title: "Formato de bitácora", url: "/x", mimeType: "application/pdf", sizeBytes: 230_000 }]} /></Section>
          </Grid>
        </>
      ) : part === "dos" ? (
        <Stack gap={8}>
          {questions.map((question, index) => (
            <QuestionView key={question.id} question={question} answer={answers[question.id]} onChange={(answer) => setAnswers({ ...answers, [question.id]: answer })} kicker={`Pregunta ${index + 1} de ${questions.length}`} />
          ))}
          <Card flush>
            <QuestionResult number={3} mine question={{ prompt: questions[0]!.prompt, topic: "Visitantes", correct: false, given: "Lo dejo pasar si trae credencial", expected: "Le pido identificación y llamo a almacén", explanation: "Nadie entra sin que alguien de adentro lo confirme." }} />
          </Card>
        </Stack>
      ) : (
        <Stack gap={6}>
          <CertificateFace verifyUrl="https://example.com/verificar/ABC" of={{ folio: "TSC-2026-000123", personName: "María Fernanda Hernández de la Cruz", issuedAt: day(-3), validUntil: day(360), hours: 4, topics: ["Tipos de fuego", "Uso del extintor", "Evacuación"], signatories: [{ name: "Mario Salas", jobTitle: "Instructor" }, { name: "Rosa Beltrán", jobTitle: "Recursos Humanos" }], courseTitle: "Conato de incendio y uso del extintor" }} />
          <CertificateFace stamp="Revocada" of={{ folio: "TSC-2026-000123", personName: "Luis Pérez", issuedAt: day(-3), validUntil: null, hours: null, topics: [], signatories: [], courseTitle: "Rondines" }} />
          <Card flush><List><CertificateItem certificate={{ id: "x", status: "ISSUED", revokeReason: null, folio: "TSC-2026-000123", verificationCode: "x", verifyUrl: "", personName: "Luis", course: { id: "c", title: "Rondines", kind: "COURSE" }, issuedAt: day(-3), validUntil: day(20), daysLeft: 20, hours: 2, topics: [], scorePercent: 90, signatories: [], current: true }} /></List></Card>
        </Stack>
      )}
      {open === "asignar" ? <AssignDialog onClose={() => setOpen("")} /> : null}
      {open === "acceso" ? <AccessDialog name={person.name} onClose={() => setOpen("")} access={{ url: "https://example.com/activar/abcdefghijklmnopqrstuvwxyz0123456789", expiresAt: day(3), message: "Hola", whatsappUrl: "https://wa.me/521", emailSent: true }} /> : null}
      {actions.dialog}
    </Page>
  );
}
