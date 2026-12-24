/**
 * Enseña a quiénes dejó la importación como acreditados sin nada que lo respalde
 * (lib/imported-accreditations.ts), y si se le pide los regresa a "en curso".
 *
 *   node dist/scripts/review-imported.js              solo enseña la lista
 *   node dist/scripts/review-imported.js --corregir   la corrige
 */
import { getPrisma } from "@tsc-capacita/db";
import { reopenUnproven, unprovenAccreditations } from "../lib/imported-accreditations.js";

const fix = process.argv.includes("--corregir");
try {
  const rows = fix ? await reopenUnproven() : await unprovenAccreditations();
  const byCourse = new Map<string, typeof rows>();
  for (const row of rows) {
    byCourse.set(row.courseTitle, [...(byCourse.get(row.courseTitle) ?? []), row]);
  }
  for (const [course, people] of byCourse) {
    console.log(`\n${course} (${people.length})`);
    for (const person of people) {
      const score = person.bestScore === null ? "sin examen" : `mejor calificación ${person.bestScore}`;
      console.log(`  ${person.personName}: ${person.lessonsDone} de ${person.lessons} clases, ${score}`);
    }
  }
  if (rows.length === 0) {
    console.log("Todas las acreditaciones importadas tienen algo que las respalda.");
  } else if (fix) {
    console.log(`\n${rows.length} regresaron a "en curso", sin fecha límite. A nadie se le avisó.`);
  } else {
    console.log(`\n${rows.length} aparecen como acreditadas sin constancia, examen aprobado ni clases vistas.`);
    console.log("No se cambió nada. Para regresarlas a \"en curso\", repite con --corregir.");
  }
} finally {
  await getPrisma().$disconnect();
}
