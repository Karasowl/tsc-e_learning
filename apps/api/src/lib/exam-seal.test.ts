import assert from "node:assert/strict";
import { test } from "node:test";
import { Prisma, type QuestionType } from "@prisma/client";
import { readConfig, setConfig } from "./config.js";
import { answersInput, pickQuestions, questionsForPhone, readAnswers, readDraft, sealExam } from "./exam-seal.js";

setConfig(readConfig({ NODE_ENV: "test", DATABASE_URL: "postgresql://local/prueba", JWT_SECRET: "secreto-solo-para-pruebas-automaticas" }));

type Quiz = Parameters<typeof sealExam>[0];
type Question = Quiz["questions"][number];

const question = (id: string, input: { type?: QuestionType; topic?: string; prompt?: string; labels: string[]; match?: string[] }): Question => ({
  id,
  type: input.type ?? "SINGLE_CHOICE",
  prompt: input.prompt ?? `Pregunta ${id}`,
  description: null,
  explanation: null,
  topic: input.topic ?? null,
  points: new Prisma.Decimal(1),
  imageAssetId: null,
  options: input.labels.map((label, index) => ({
    id: `${id}-${index}`,
    label,
    value: label,
    gapMatch: input.match?.[index] ?? null,
    isCorrect: index === 0,
    position: index + 1
  }))
});

const seal = (questions: Question[], quiz: Partial<Quiz> = {}) =>
  sealExam(
    { timeLimitSec: 600, questionsOrder: null, questionsPerAttempt: null, course: { version: 3 }, questions, ...quiz },
    { passingPercent: 80, now: new Date("2026-12-24T18:00:00Z") }
  );

const numbered = (count: number, topic: string) => Array.from({ length: count }, (_, index) => ({ id: `${topic}${index}`, topic }));
const countBy = (items: Array<{ topic: string }>) =>
  items.reduce<Record<string, number>>((counts, { topic }) => ({ ...counts, [topic]: (counts[topic] ?? 0) + 1 }), {});

test("al escoger al azar salen todos los temas, cada uno según cuántas preguntas tiene", () => {
  const seen = new Set<string>();
  for (let round = 0; round < 60; round += 1) {
    const picked = pickQuestions([...numbered(8, "Radio"), ...numbered(4, "Accesos")], 3);
    assert.deepEqual(countBy(picked), { Radio: 2, Accesos: 1 });
    picked.forEach((item) => seen.add(item.id));

    const five = pickQuestions([...numbered(20, "Radio"), ...["a", "b", "c", "d"].flatMap((topic) => numbered(1, topic))], 5);
    assert.deepEqual(countBy(five), { Radio: 1, a: 1, b: 1, c: 1, d: 1 });
  }
  assert.equal(seen.size, 12, "con el tiempo salen todas");
  assert.equal(new Set(pickQuestions(numbered(4, "Radio"), 10).map((item) => item.id)).size, 4, "nunca se repiten ni se inventan");
  assert.equal(pickQuestions([...numbered(2, "a"), ...numbered(9, "b"), ...numbered(2, "c")], 1)[0]!.topic, "b");
});

test("un examen se sella solo con lo que se puede contestar, y Ordenar nunca llega resuelta", () => {
  const steps = question("pasos", { type: "ORDERING", labels: ["Avisar", "Acordonar", "Reportar"] });
  const allAbove = question("todas", { labels: ["Todas las anteriores", "Gafete", "Bitácora"] });
  const broken = question("rota", { labels: ["Sola"] });
  const tagged = question("importada", { prompt: "<p>¿Qué <b>clave</b> usas?</p>", labels: ["R-10", "R-20", "R-30"] });
  const orders = new Set<string>();
  for (let round = 0; round < 120; round += 1) {
    const sealed = seal([steps, allAbove, broken, tagged], { questionsOrder: "rand" })!;
    assert.deepEqual(sealed.questions.map((item) => item.id).sort(), ["importada", "pasos", "todas"]);
    const byId = new Map(sealed.questions.map((item) => [item.id, item]));
    assert.notDeepEqual(byId.get("pasos")!.options.map((option) => option.position), [1, 2, 3]);
    assert.deepEqual(byId.get("todas")!.options.map((option) => option.position), [1, 2, 3], "se entiende solo en su lugar");
    assert.equal(byId.get("importada")!.prompt, "¿Qué clave usas?");
    orders.add(`${sealed.questions.map((item) => item.id).join()} ${byId.get("importada")!.options.map((option) => option.id).join()}`);
  }
  assert.ok(orders.size > 10, "preguntas y opciones salen revueltas");

  const fixed = seal([steps, allAbove, tagged], { timeLimitSec: 0 })!;
  assert.deepEqual(fixed.questions.map((item) => item.id), ["pasos", "todas", "importada"]);
  assert.equal(fixed.timeLimitSec, null, "cero minutos es sin límite");
  assert.equal(seal([broken]), null);
});

test("lo que entra se recorta a lo que el intento preguntó", () => {
  const sealed = seal([
    question("a", { labels: ["Sí", "No"] }),
    question("b", { type: "MATCHING", labels: ["Gafete", "Radio"], match: ["Identifica", "Comunica"] }),
    question("c", { type: "FILL_IN_THE_BLANK", prompt: "El ___ va antes del ___.", labels: ["reporte", "relevo"] })
  ])!;
  const phone = questionsForPhone("intento", sealed, () => null);
  const [a, b] = phone;
  const sent = answersInput.parse([
    { questionId: "a", selectedOptionIds: [a!.options[1]!.id] },
    { questionId: "a", selectedOptionIds: [a!.options[0]!.id, a!.options[0]!.id, b!.options[0]!.id, "de-otro-examen"], text: "sobra" },
    { questionId: "b", matches: [{ optionId: b!.options[0]!.id, value: "Identifica" }, { optionId: "x", value: "Comunica" }] },
    { questionId: "c", texts: ["reporte", "relevo", "sobra"] },
    { questionId: "de-otro-examen", text: "hola" }
  ]);
  const read = readAnswers("intento", sealed, sent);
  assert.deepEqual(read, [
    { questionId: "a", selectedOptionIds: ["a-0"] },
    { questionId: "b", matches: [{ optionId: "b-0", value: "Identifica" }] },
    { questionId: "c", texts: ["reporte", "relevo"] }
  ]);
  assert.deepEqual(readDraft("intento", sealed, read), read, "lo guardado se vuelve a leer igual");
  assert.deepEqual(readDraft("intento", sealed, { roto: true }), []);
  // Los identificadores de otro intento no sirven en este.
  const other = questionsForPhone("otro", sealed, () => null)[0]!;
  assert.deepEqual(readAnswers("intento", sealed, [{ questionId: "a", selectedOptionIds: [other.options[0]!.id] }]), [
    { questionId: "a", selectedOptionIds: [] }
  ]);

  const long = answersInput.parse([{ questionId: "c", texts: ["x".repeat(5000)] }]);
  assert.equal(long[0]!.texts![0]!.length, 1000);
  assert.equal(answersInput.safeParse(Array.from({ length: 501 }, () => ({ questionId: "a" }))).success, false);
});
