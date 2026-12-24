/** Cómo se acomodan los puestos en la ruta y quién puede llegar a cada uno. */
import type { JobProfile, ProfileReadiness } from "@/lib/contract";
import { listText } from "@/lib/format";

const names = (profiles: JobProfile[]) => listText(profiles.map((profile) => profile.name));

/** Los puestos en uso del escalón anterior. Vacío: por este se empieza. */
export function stepBefore(profiles: JobProfile[], level: number): JobProfile[] {
  const below = profiles.filter((profile) => profile.active && profile.level < level);
  const nearest = Math.max(...below.map((profile) => profile.level));
  return below.filter((profile) => profile.level === nearest);
}

function stepAfter(profiles: JobProfile[], level: number): JobProfile[] {
  const above = profiles.filter((profile) => profile.active && profile.level > level);
  const nearest = Math.min(...above.map((profile) => profile.level));
  return above.filter((profile) => profile.level === nearest);
}

/** Dónde queda un puesto con ese escalón: "Entre Guardia y Jefe de servicio." */
export function placeText(others: JobProfile[], level: number): string {
  const same = others.filter((profile) => profile.active && profile.level === level);
  if (same.length > 0) {
    return `Comparte escalón con ${names(same)}.`;
  }
  const [before, after] = [stepBefore(others, level), stepAfter(others, level)];
  if (before.length > 0 && after.length > 0) {
    return `Queda entre ${names(before)} y ${names(after)}.`;
  }
  return before.length > 0 ? `Es el más alto, después de ${names(before)}.` : after.length > 0 ? `Por aquí se empieza, antes de ${names(after)}.` : "Por aquí se empieza.";
}

/** Los cursos que ya se pueden tomar. Los demás no cuentan para subir. */
export const openCourses = (profile: JobProfile) => profile.courses.filter((course) => course.status === "PUBLISHED");

export const isReady = (person: ProfileReadiness) => person.total > 0 && person.done === person.total;

/** Quien puede llegar a este puesto, sin contar a quien ya está en él. */
export const candidates = (people: ProfileReadiness[], profile: JobProfile) => people.filter((person) => person.currentProfile !== profile.name);
