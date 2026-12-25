/** Los ajustes de la plataforma, dichos en una frase cada uno. */
import { Award, BellOff, CalendarClock, ClipboardCheck, Gauge, LifeBuoy, MessageSquareText, type LucideIcon } from "lucide-react";
import type { OrgSettings } from "@/lib/contract";
import { listText, minutesText, percentText, phoneText, plural } from "@/lib/format";
import { hourText } from "./quiet";

export type SettingKey = keyof OrgSettings;

export const daysText = (days: number) => plural(days, "día", "días");
/** "5 días antes", "el mismo día". */
export const beforeText = (days: number) => (days === 0 ? "el mismo día" : `${daysText(days)} antes`);

export const SETTINGS: { [K in SettingKey]: { title: string; icon: LucideIcon; now: (value: OrgSettings[K]) => string } } = {
  exam: {
    title: "Exámenes nuevos",
    icon: ClipboardCheck,
    now: ({ passingPercent, timeLimitMin, lockOnFail, maxAttempts }) =>
      `Se aprueban con ${percentText(passingPercent)} y duran ${minutesText(timeLimitMin)}. ${
        lockOnFail ? "Al reprobar se cierran hasta que alguien lo refuerce." : `Se pueden presentar ${plural(maxAttempts, "vez", "veces")}.`
      }`
  },
  light: {
    title: "Semáforo",
    icon: Gauge,
    now: ({ green, yellow }) => `Verde desde ${percentText(green)}, amarillo desde ${percentText(yellow)} y rojo abajo de eso.`
  },
  deadlines: {
    title: "Plazos y recordatorios",
    icon: CalendarClock,
    now: ({ defaultDueDays, remindDaysBefore }) =>
      `${daysText(defaultDueDays)} para terminar un curso nuevo. ${
        remindDaysBefore.length > 0 ? `Se recuerda ${listText([...remindDaysBefore].sort((a, b) => b - a).map(beforeText), 5)}.` : "No se manda recordatorio."
      }`
  },
  certificates: {
    title: "Constancias",
    icon: Award,
    now: ({ expiringDays, showScore }) => `Se avisa ${daysText(expiringDays)} antes de que venzan. ${showScore ? "La hoja lleva la calificación." : "La hoja va sin calificación."}`
  },
  surveys: {
    title: "Encuesta a instructores",
    icon: MessageSquareText,
    now: ({ enabled, everyDays, questionsPerSurvey }) =>
      enabled ? `${plural(questionsPerSurvey, "pregunta", "preguntas")} al terminar un examen${everyDays > 0 ? `, máximo una vez cada ${daysText(everyDays)}` : ""}.` : "Apagada. A nadie se le pregunta."
  },
  quietHours: {
    title: "Horario de descanso",
    icon: BellOff,
    now: ({ enabled, from, to }) => (enabled && from !== to ? `El teléfono no suena de ${hourText(from)} a ${hourText(to)}` : "Apagado. El teléfono suena a cualquier hora.")
  },
  support: {
    title: "A quién pedir ayuda",
    icon: LifeBuoy,
    now: ({ name, whatsapp, email }) => {
      // El teléfono no se parte entre dos renglones.
      const ways = [whatsapp && `por WhatsApp al ${phoneText(whatsapp).replaceAll(" ", "\u00a0")}`, email && `por correo a ${email}`].filter(Boolean);
      return ways.length > 0 ? `${name}, ${ways.join(" o ")}.` : `${name}, sin WhatsApp ni correo donde escribirle.`;
    }
  }
};
