/** Resultado por tema: en qué anda bien una persona, un servicio o la empresa, y qué hay que reforzar. */
import { Prisma } from "@prisma/client";
import { getPrisma } from "@tsc-capacita/db";
import type { TopicScore } from "./events.js";

/** Preguntas a las que nadie les puso tema, en un examen donde otras sí lo tienen. */
const OTHER = "Otros temas";

/** Hacia abajo: 199 de 200 no es 100 %. */
export function topicPercent(correct: number, total: number): number {
  return total > 0 ? Math.floor((correct * 100) / total) : 0;
}

/** Agrupa por tema lo que se contestó. Un examen sin temas no regresa nada. */
export function topicScores(items: Array<{ topic: string | null; correct: boolean }>): TopicScore[] {
  if (!items.some((item) => item.topic)) {
    return [];
  }
  return mergeTopics([
    items.map((item) => ({ topic: item.topic ?? OTHER, correct: item.correct ? 1 : 0, total: 1, percent: 0 }))
  ]);
}

/** Suma varios resultados. Del tema más flojo al mejor. No distingue mayúsculas ni espacios de más. */
export function mergeTopics(lists: TopicScore[][]): TopicScore[] {
  const byKey = new Map<string, TopicScore>();
  for (const item of lists.flat()) {
    const topic = item.topic.trim().replace(/\s+/g, " ");
    const current = byKey.get(topic.toLowerCase()) ?? { topic, correct: 0, total: 0, percent: 0 };
    current.correct += item.correct;
    current.total += item.total;
    byKey.set(topic.toLowerCase(), current);
  }
  return [...byKey.values()]
    .map((item) => ({ ...item, percent: topicPercent(item.correct, item.total) }))
    .sort((a, b) => a.percent - b.percent || b.total - a.total || a.topic.localeCompare(b.topic, "es"));
}

/** Lee los temas guardados en un intento o en un refuerzo. */
export function readTopics(value: unknown): TopicScore[] {
  if (!Array.isArray(value)) {
    return [];
  }
  return value.flatMap((item): TopicScore[] => {
    const record = item && typeof item === "object" ? (item as Record<string, unknown>) : {};
    const { topic, correct, total } = record;
    return typeof topic === "string" && topic.trim() && typeof correct === "number" && typeof total === "number"
      ? [{ topic, correct, total, percent: topicPercent(correct, total) }]
      : [];
  });
}

/** Temas de muchos exámenes juntos. Cuenta el último resultado de cada persona en cada examen. */
export async function topicsOf(where: Prisma.QuizAttemptWhereInput): Promise<TopicScore[]> {
  const attempts = await getPrisma().quizAttempt.findMany({
    where: {
      AND: [where, { status: { in: ["PASSED", "FAILED"] }, preview: false, topicScores: { not: Prisma.DbNull } }]
    },
    orderBy: { submittedAt: "desc" },
    distinct: ["userId", "quizId"],
    select: { topicScores: true },
    take: 5000
  });
  return mergeTopics(attempts.map((attempt) => readTopics(attempt.topicScores)));
}
