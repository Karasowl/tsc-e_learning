/** La lista de asignaciones: primero quien necesita que se haga algo, y en cada estado lo que más urge. */
import type { Prisma } from "@prisma/client";
import { getPrisma } from "@tsc-capacita/db";
import type { AssignmentsPage } from "../contract.js";
import { pageArgs, pageResult, type PageQuery } from "./http.js";
import { trainingStatusWhere, type TrainingStatus } from "./training-status.js";
import { assignmentRow, assignmentSelect } from "./views.js";

type Order = Prisma.EnrollmentOrderByWithRelationInput;

const SOONEST: Order = { expiresAt: { sort: "asc", nulls: "last" } };

const BY_URGENCY: ReadonlyArray<readonly [TrainingStatus, Order]> = [
  ["OVERDUE", SOONEST],
  ["REINFORCEMENT", SOONEST],
  ["EXPIRED", { accreditedUntil: "asc" }],
  ["WAITING_SESSION", { enrolledAt: "asc" }],
  ["NOT_STARTED", SOONEST],
  ["IN_PROGRESS", SOONEST],
  ["COMPLETED", { completedAt: { sort: "desc", nulls: "last" } }],
  ["SUSPENDED", { enrolledAt: "desc" }]
];

/** Al buscar lo que se vence, lo que se vence antes, sin importar en qué estado va. */
const BY_DUE = {
  WEEK: SOONEST,
  EXPIRING: { accreditedUntil: "asc" }
} satisfies Record<string, Order>;

export async function assignmentsPage(
  where: Prisma.EnrollmentWhereInput,
  query: PageQuery & { status?: TrainingStatus | undefined; due?: keyof typeof BY_DUE | undefined },
  now: Date
): Promise<AssignmentsPage> {
  const prisma = getPrisma();
  const inStatus = (status: TrainingStatus): Prisma.EnrollmentWhereInput => ({ AND: [where, trainingStatusWhere(status, now)] });
  const find = (chosen: Prisma.EnrollmentWhereInput, order: Order, skip: number, take: number) =>
    prisma.enrollment.findMany({ where: chosen, orderBy: [order, { id: "asc" }], skip, take, select: assignmentSelect });

  const counts: AssignmentsPage["counts"] = {
    NOT_STARTED: 0,
    IN_PROGRESS: 0,
    WAITING_SESSION: 0,
    REINFORCEMENT: 0,
    OVERDUE: 0,
    COMPLETED: 0,
    EXPIRED: 0,
    SUSPENDED: 0
  };
  await Promise.all(
    BY_URGENCY.map(async ([status]) => {
      counts[status] = await prisma.enrollment.count({ where: inStatus(status) });
    })
  );
  const shown = BY_URGENCY.filter(([status]) => !query.status || status === query.status);
  // Los estados no se enciman y no dejan a nadie fuera: juntos son el total.
  const total = shown.reduce((sum, [status]) => sum + counts[status], 0);

  const { skip, take } = pageArgs(query);
  const rows: Awaited<ReturnType<typeof find>> = [];
  if (query.due) {
    rows.push(...(await find(query.status ? inStatus(query.status) : where, BY_DUE[query.due], skip, take)));
  } else {
    // La página puede empezar a la mitad de un estado y terminar en otro.
    let before = skip;
    for (const [status, order] of shown) {
      if (before < counts[status] && rows.length < take) {
        rows.push(...(await find(inStatus(status), order, before, take - rows.length)));
      }
      before = Math.max(0, before - counts[status]);
    }
  }
  return { ...pageResult(rows.map((row) => assignmentRow(row, now)), total, query), counts };
}
