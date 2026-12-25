/** Qué correos salen solos, cuándo, y qué recibe cada quien. */
import type { EmailEvent, EmailLogRow } from "@/lib/contract";
import { daysUntil } from "@/lib/format";

export type Email = {
  event: EmailEvent;
  label: string;
  when: string;
  /** Qué le llega a la persona. */
  person: string;
  /** Qué trae la copia, si no es la noticia de una sola persona. */
  copy?: string;
};

const OWN = "Le llega el suyo si tiene correo y no los apagó en su perfil.";
const DIGEST = "Un solo correo al día con toda la gente a la que le pasó.";

/** En el orden en que le pasan a alguien. */
export const EMAILS: readonly Email[] = [
  { event: "COURSE_ASSIGNED", label: "Curso asignado", when: "Al asignarle un curso.", person: OWN },
  { event: "DEADLINE_SOON", label: "Plazo por vencer", when: "Unos días antes de su fecha límite.", person: OWN, copy: DIGEST },
  { event: "DEADLINE_MISSED", label: "Plazo vencido", when: "Al pasarse su fecha límite sin acreditar.", person: OWN, copy: DIGEST },
  { event: "QUIZ_FAILED", label: "Examen reprobado", when: "Al reprobar un examen.", person: OWN },
  { event: "EXAM_RELEASED", label: "Examen liberado", when: "Al abrirle otro intento después de reforzarlo.", person: OWN },
  { event: "QUIZ_PASSED", label: "Examen aprobado", when: "Al aprobar un examen.", person: "Le llega el suyo, salvo que con ese examen haya acreditado el curso: entonces recibe solo la noticia de que lo acreditó." },
  { event: "COURSE_COMPLETED", label: "Curso acreditado", when: "Al acreditar un curso.", person: "Le llega el suyo si el curso no da constancia. Si la da, recibe el de la constancia." },
  { event: "CERTIFICATE_ISSUED", label: "Constancia emitida", when: "Al salir su constancia.", person: OWN },
  { event: "CERTIFICATE_EXPIRING", label: "Acreditación por vencer", when: "Cuando a lo que acreditó le queda poco.", person: OWN, copy: DIGEST },
  { event: "ANNOUNCEMENT_PUBLISHED", label: "Anuncio publicado", when: "Al publicar un anuncio.", person: "No recibe correo: lo lee en la app.", copy: "El anuncio completo y a cuántas personas les llegó." }
];

/** De los últimos 7 días, los mismos que cuenta el tablero. Los de antes ya no se dan por pendientes. */
export const isRecent = ({ date }: EmailLogRow) => daysUntil(date) > -7;
