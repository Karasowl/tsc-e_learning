import assert from "node:assert/strict";
import { test } from "node:test";
import type { EnrollmentStatus, Prisma } from "@prisma/client";
import { startApp } from "../test/harness.js";
import {
  TRAINING_STATUSES,
  accreditedWhere,
  compliancePercent,
  isAccredited,
  trainingFactsSelect,
  trainingStatus,
  trainingStatusWhere
} from "./training-status.js";

test("sin nadie asignado no hay porcentaje", () => {
  assert.equal(compliancePercent(0, 0), null);
  assert.equal(compliancePercent(1, 3), 33);
  assert.equal(compliancePercent(43, 48), 89, "89.58 no llega a 90");
  assert.equal(compliancePercent(29, 50), 58);
});

const app = await startApp();
if (app) {
  test("el estado calculado y el filtro de la base dicen siempre lo mismo", async () => {
    const now = new Date("2026-12-23T18:00:00Z");
    const past = new Date("2026-12-01T00:00:00Z");
    const future = new Date("2027-02-01T00:00:00Z");
    const open = await app.course({ lessons: 0 });
    const withSession = await app.course({ lessons: 0, requiresSession: true });

    // Todas las combinaciones posibles, una persona por cada una.
    const statuses: EnrollmentStatus[] = ["ACTIVE", "COMPLETED", "SUSPENDED", "EXPIRED"];
    const rows: Array<Omit<Prisma.EnrollmentCreateManyInput, "userId">> = [];
    for (const status of statuses) {
      for (const expiresAt of [null, past, future]) {
        for (const reinforcementPending of [false, true]) {
          for (const touched of [false, true]) {
            for (const accreditedUntil of [null, past, future]) {
              for (const course of [open, withSession]) {
                for (const trainedAt of [null, past]) {
                  rows.push({
                    courseId: course.id,
                    status,
                    expiresAt,
                    reinforcementPending,
                    progressPercent: touched ? 40 : 0,
                    lastActivityAt: touched ? past : null,
                    accreditedAt: accreditedUntil || status === "COMPLETED" ? past : null,
                    accreditedUntil,
                    trainedAt
                  });
                }
              }
            }
          }
        }
      }
    }
    await app.prisma.user.createMany({ data: rows.map((_, index) => ({ id: `combinacion-${index}`, displayName: `Persona ${index}` })) });
    await app.prisma.enrollment.createMany({ data: rows.map((row, index) => ({ ...row, userId: `combinacion-${index}` })) });

    const all = await app.prisma.enrollment.findMany({ select: { id: true, ...trainingFactsSelect } });
    assert.equal(all.length, rows.length);
    const found = new Set<string>();
    for (const status of TRAINING_STATUSES) {
      const filtered: Array<{ id: string }> = await app.prisma.enrollment.findMany({ where: trainingStatusWhere(status, now), select: { id: true } });
      const expected = all.filter((row) => trainingStatus(row, now) === status).map((row) => row.id);
      assert.deepEqual(filtered.map((row) => row.id).sort(), expected.sort(), status);
      assert.ok(expected.length > 0, `falta un caso de ${status}`);
      filtered.forEach((row) => found.add(row.id));
    }
    assert.equal(found.size, all.length, "ninguna asignación se queda sin estado");

    const accredited = await app.prisma.enrollment.findMany({ where: accreditedWhere(now), select: { id: true } });
    assert.deepEqual(
      accredited.map((row) => row.id).sort(),
      all.filter((row) => isAccredited(row, now)).map((row) => row.id).sort()
    );
  });
}
