/**
 * Con qué nace un curso, para que nadie empiece con la hoja en blanco.
 *
 * Las consignas de un servicio traen una clase por apartado con una guía de qué escribir.
 * La guía no es contenido: mientras quede algo de ella en una clase, el curso no se puede
 * publicar (ver lib/course-check.ts).
 */
import type { CourseKind } from "../contract.js";

/** Así empieza cada guía. Quien arma un curso también la puede poner a mano donde le falte algo. */
const GUIDE_MARK = "[Por escribir]";

/** Secciones de costumbre. Su nombre no dice de qué trata el curso, y por eso no sale en la constancia. */
export const COURSE_SECTIONS = ["Introducción", "Desarrollo", "Antes del examen"];

/** Le hablan a quien escribe las consignas, no al guardia. */
const SITE_ORDERS = [
  {
    title: "Accesos y horarios",
    intro: "Explica por dónde entra y sale cada quien y en qué horario.",
    points: [
      "Di qué puerta, pluma o caseta usa el personal, las visitas y los proveedores.",
      "Anota a qué hora abre y cierra cada acceso, también en fin de semana y días festivos.",
      "Explica qué se registra al entrar y al salir, y en dónde."
    ]
  },
  {
    title: "Quién autoriza entradas",
    intro: "Di quién puede autorizar que alguien entre y cómo se comprueba.",
    points: [
      "Escribe el puesto de cada persona que autoriza y a qué áreas.",
      "Explica qué hacer si quien autoriza no contesta.",
      "Aclara a quién no se le da el paso aunque insista."
    ]
  },
  {
    title: "A quién se reporta",
    intro: "Di a quién le avisa el guardia, en qué orden y por qué medio.",
    points: [
      "Pon primero al jefe de turno o de servicio y después a quien sigue.",
      "Separa lo que se reporta al momento de lo que puede esperar al cambio de turno.",
      "Indica el medio: radio, llamada o bitácora."
    ]
  },
  {
    title: "Quién no puede darle órdenes",
    intro: "Aclara quién puede darle instrucciones al guardia y quién no.",
    points: [
      "Nombra los puestos del cliente que sí le pueden pedir algo, y qué le pueden pedir.",
      "Escribe qué contestar cuando alguien más le dé una orden.",
      "Explica a quién avisar si esa persona se molesta o lo amenaza."
    ]
  },
  {
    title: "Emergencias y teléfonos",
    intro: "Escribe qué se hace primero en cada emergencia y a quién se llama.",
    points: [
      "Cubre al menos incendio, robo, accidente y una persona agresiva.",
      "Pon los teléfonos completos y di dónde los tiene a la mano.",
      "Señala salidas, extintores, botiquín y punto de reunión."
    ]
  },
  {
    title: "Trato y frases exactas",
    intro: "Escribe cómo se saluda, cómo se niega un acceso y qué no se dice nunca.",
    points: [
      "Pon las frases tal como las quiere el cliente.",
      "Agrega qué decirle a una persona molesta.",
      "Explica cómo se contesta el teléfono y el radio."
    ]
  },
  {
    title: "Tareas que no le tocan",
    intro: "Haz la lista de lo que el guardia no debe hacer en este servicio.",
    points: [
      "Incluye lo que le suelen pedir: cargar cosas, mover autos, recibir dinero o guardar llaves.",
      "Escribe cómo decir que no sin quedar mal con el cliente.",
      "Di a quién avisar si le insisten."
    ]
  },
  {
    title: "Consignas temporales",
    intro: "Escribe lo que vale solo por unos días, con su fecha de inicio y de fin.",
    points: [
      "Di quién lo pidió y quién lo autorizó.",
      "Revisa este apartado cada semana y quita lo que ya pasó.",
      "Si hoy no hay ninguna, dilo, para que nadie se quede con la duda."
    ]
  }
];

type CourseTemplate = {
  sections: Array<{ title: string; lessons: Array<{ title: string; body: string }> }>;
  /** Examen en borrador con el que nace. */
  examTitle: string | null;
};

export const COURSE_TEMPLATES: Record<CourseKind, CourseTemplate> = {
  COURSE: { sections: COURSE_SECTIONS.map((title) => ({ title, lessons: [] })), examTitle: null },
  SITE_ORDERS: {
    sections: [
      {
        title: "Consignas",
        lessons: SITE_ORDERS.map(({ title, intro, points }) => ({
          title,
          body: `<p><strong>${GUIDE_MARK}</strong> ${intro}</p><ul>${points.map((point) => `<li>${point}</li>`).join("")}</ul>`
        }))
      }
    ],
    examTitle: "Examen de consignas"
  }
};

const GUIDE_TEXTS = [GUIDE_MARK, ...SITE_ORDERS.flatMap(({ intro, points }) => [intro, ...points])];

/** Una clase que todavía trae la guía, completa o un pedazo que se quedó olvidado. */
export function hasGuide(body: string | null): boolean {
  return body !== null && GUIDE_TEXTS.some((text) => body.includes(text));
}
