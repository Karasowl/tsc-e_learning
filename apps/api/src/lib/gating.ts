/**
 * Lo que se va abriendo conforme la persona avanza: cursos, clases, examen y racha.
 * No leen la base: reciben los datos y regresan la respuesta.
 */
import { daysUntil } from "./time.js";

// ---------------------------------------------------------------------------
// Curso que pide otro antes
// ---------------------------------------------------------------------------
export type CoursePrereq = { requiresId: string; requiresTitle: string };

export type CourseLock = { locked: boolean; lockReason: string | null };

/** `completedCourseIds`: los cursos que la persona ya acreditó. */
export function computeCourseLock(prerequisites: CoursePrereq[], completedCourseIds: ReadonlySet<string>): CourseLock {
  const titles = prerequisites
    .filter((prereq) => !completedCourseIds.has(prereq.requiresId))
    .map((prereq) => prereq.requiresTitle);
  if (titles.length === 0) {
    return { locked: false, lockReason: null };
  }
  return {
    locked: true,
    lockReason:
      titles.length === 1
        ? `Completa antes el curso "${titles[0]}" para desbloquear este.`
        : `Completa antes estos cursos para desbloquear este: ${titles.join(", ")}.`
  };
}

// ---------------------------------------------------------------------------
// Clases en orden
// ---------------------------------------------------------------------------
/**
 * Una clase se abre cuando ya están vistas todas las anteriores. Lo que la persona ya
 * vio se queda abierto siempre, para poder consultarlo, aunque después agreguen una
 * clase antes. `items` viene en el orden del curso.
 */
export function computeSequentialLessons<T extends { id: string; completed: boolean }>(
  items: T[]
): Array<T & { available: boolean; locked: boolean }> {
  let previousAllComplete = true;
  return items.map((item) => {
    const available = previousAllComplete || item.completed;
    previousAllComplete &&= item.completed;
    return { ...item, available, locked: !available };
  });
}

// ---------------------------------------------------------------------------
// Examen
// ---------------------------------------------------------------------------
/** El examen se abre al terminar todas las clases. Sin clases no hay nada que esperar. */
export function computeExamLocked(totalLessons: number, completedLessons: number): boolean {
  return totalLessons > 0 && completedLessons < totalLessons;
}

// ---------------------------------------------------------------------------
// Racha: días seguidos con alguna actividad, en días de México
// ---------------------------------------------------------------------------
export type StreakState = {
  lastActiveDate: Date | null;
  currentStreak: number;
  now: Date;
};

export type StreakResult = {
  currentStreak: number;
  lastActiveDate: Date;
  /** Verdadero si hay algo nuevo que guardar. */
  changed: boolean;
};

/**
 * Racha después de una actividad en `now`. Otra el mismo día no suma, un día después
 * suma uno, y con un día en blanco (o un reloj movido) empieza otra vez en 1.
 */
export function computeStreak({ lastActiveDate, currentStreak, now }: StreakState): StreakResult {
  const gap = lastActiveDate ? daysUntil(now, lastActiveDate) : null;
  if (lastActiveDate && gap === 0 && currentStreak > 0) {
    return { currentStreak, lastActiveDate, changed: false };
  }
  return { currentStreak: gap === 1 ? currentStreak + 1 : 1, lastActiveDate: now, changed: true };
}

/** Racha que se le enseña: si ayer y hoy no hizo nada, ya se perdió aunque la base guarde la anterior. */
export function visibleStreak({ lastActiveDate, currentStreak, now }: StreakState): { days: number; activeToday: boolean } {
  const gap = lastActiveDate ? daysUntil(now, lastActiveDate) : null;
  return gap === 0 || gap === 1 ? { days: currentStreak, activeToday: gap === 0 } : { days: 0, activeToday: false };
}
