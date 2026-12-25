/** El texto de un diseño: lo que ya trae la hoja y los datos que se pueden poner dentro de una frase. */
import type { TemplateBody } from "@/lib/contract";

/** El que usan los cursos que no escogieron otro. Dice lo mismo que el de costumbre de la API. */
export const STANDARD: TemplateBody = {
  title: "Constancia de capacitación",
  legend: "Por haber concluido satisfactoriamente la capacitación interna",
  backgroundAssetId: null
};

/** Cómo se llama en la pantalla cada dato que la API pone sola, en el orden en que se ofrecen. */
export const VARIABLES = {
  persona: "Nombre de la persona",
  curso: "Curso",
  horas: "Horas",
  calificacion: "Calificación",
  fecha: "Fecha de emisión",
  folio: "Folio"
} as const;
export type Variable = keyof typeof VARIABLES;

export const TITLE_MAX = 80;
export const LEGEND_MAX = 500;
export const LEGEND_LINES = 6;
