/** Un cambio en varias asignaciones, contado a quien lo hizo y anotado en la bitácora. */
import type { AssignmentAction } from "../contract.js";
import type { ActionInput, Outcome, Target } from "./assignment-actions.js";
import { listText, plural } from "./text.js";
import { formatLongDate, formatShortDate } from "./time.js";

/** Por qué algunas se quedaron igual. */
const RULES: Record<AssignmentAction, string> = {
  EXTEND: "Lo acreditado y lo que está en pausa no cambia de fecha.",
  PAUSE: "Solo se pone en pausa lo que sigue abierto.",
  RESUME: "Solo se retoma lo que está en pausa, si el curso sigue publicado.",
  REMOVE: "Lo que ya tiene avance o constancia se conserva.",
  RENEW: "Solo se renueva lo que ya se acreditó, si el curso sigue publicado.",
  REMIND: "Cada curso abierto se recuerda una vez al día, menos a quien espera refuerzo.",
  MARK_TRAINED: "Solo se registra en lo que sigue abierto."
};

const peopleIn = (rows: Target[]) => new Set(rows.map((row) => row.user.id)).size;

function doneText(action: AssignmentAction, rows: Target[], input: ActionInput): string {
  const count = rows.length;
  switch (action) {
    case "EXTEND":
      return `${plural(count, "asignación tiene", "asignaciones tienen")} nueva fecha límite: ${formatLongDate(input.dueAt!)}.`;
    case "PAUSE":
      return `${plural(count, "asignación quedó", "asignaciones quedaron")} en pausa.`;
    case "RESUME":
      return `${plural(count, "asignación se retomó", "asignaciones se retomaron")}.`;
    case "REMOVE":
      return `${plural(count, "asignación se quitó", "asignaciones se quitaron")}.`;
    case "RENEW":
      return `${plural(count, "asignación empieza", "asignaciones empiezan")} otra vuelta.`;
    case "REMIND":
      return `Se le recordó a ${plural(peopleIn(rows), "persona", "personas")}.`;
    case "MARK_TRAINED":
      return `Quedó registrada la capacitación de ${plural(peopleIn(rows), "persona", "personas")}.`;
  }
}

/** Lo que lee quien hizo el cambio. */
export function actionMessage(action: AssignmentAction, outcome: Outcome, skipped: number, input: ActionInput): string {
  const { done, paused, own } = outcome;
  const changed = [
    ...(done.length > 0 ? [doneText(action, done, input)] : []),
    ...(paused.length > 0 ? [`${plural(paused.length, "ya tenía avance y quedó", "ya tenían avance y quedaron")} en pausa.`] : [])
  ];
  const same = skipped - own;
  const count = changed.length > 0 ? `${plural(same, "se quedó igual", "se quedaron igual")}. ` : "";
  return [
    ...(changed.length > 0 ? changed : ["No cambió nada."]),
    ...(same > 0 ? [`${count}${RULES[action]}`] : []),
    ...(own > 0 ? ["Lo tuyo lo cambia otra persona del equipo."] : [])
  ].join(" ");
}

/** "Ana Paz en Rondines" o "12 personas en Rondines y Radio". */
function about(rows: Target[]): string {
  const people = peopleIn(rows);
  const courses = [...new Set(rows.map((row) => row.course.title))];
  return `${people === 1 ? rows[0]!.user.displayName : `${people} personas`} en ${listText(courses, 3)}`;
}

/** El valor de antes solo se puede decir cuando es una. */
function dateChange(rows: Target[], before: Date | null, after: Date): string {
  const now = `ahora ${formatShortDate(after)}`;
  return rows.length === 1 ? `antes ${before ? formatShortDate(before) : "sin fecha"}, ${now}` : now;
}

function changeText(action: AssignmentAction, rows: Target[], input: ActionInput): string {
  const who = about(rows);
  switch (action) {
    case "EXTEND":
      return `Cambió la fecha límite de ${who}: ${dateChange(rows, rows[0]!.expiresAt, input.dueAt!)}.`;
    case "PAUSE":
      return `Puso en pausa a ${who}.`;
    case "RESUME":
      return `Quitó la pausa a ${who}.`;
    case "REMOVE":
      return `Retiró a ${who}.`;
    case "RENEW":
      return `Pidió otra vuelta a ${who}${input.dueAt ? `, con fecha límite ${formatShortDate(input.dueAt)}` : ""}.`;
    case "REMIND":
      return `Recordó lo pendiente a ${who}.`;
    case "MARK_TRAINED":
      return `Registró la capacitación en sitio de ${who}: ${dateChange(rows, rows[0]!.trainedAt, input.trainedAt)}.`;
  }
}

/** Lo que queda en la bitácora. */
export function actionSummary(action: AssignmentAction, { done, paused }: Outcome, input: ActionInput): string {
  return [
    ...(done.length > 0 ? [changeText(action, done, input)] : []),
    ...(paused.length > 0 ? [`Puso en pausa a ${about(paused)}, porque ya había avance.`] : []),
    ...(input.reason ? [`Motivo: ${input.reason}`] : [])
  ].join(" ");
}
