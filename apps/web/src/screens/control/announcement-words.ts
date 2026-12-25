/** Lo que se dice de un anuncio al escribirlo, en la lista y en su detalle. */
import { BookOpen, MapPin, Users, type LucideIcon } from "lucide-react";
import type { AnnouncementRow, AnnouncementScope } from "@/lib/contract";
import { refresh } from "@/lib/data";
import { numberText, plural } from "@/lib/format";

export const SCOPE: Record<AnnouncementScope, { label: string; hint: string; icon: LucideIcon; kind: string }> = {
  GLOBAL: { label: "Para todos", hint: "Toda la gente con cuenta activa.", icon: Users, kind: "Toda la gente" },
  COURSE: { label: "Para un curso", hint: "Quienes lo llevan y quien lo da.", icon: BookOpen, kind: "Curso" },
  SERVICE: { label: "Para un servicio", hint: "Quienes trabajan ahí y sus responsables.", icon: MapPin, kind: "Servicio" }
};

export const peopleText = (count: number) => plural(count, "persona", "personas");

/** "Lo leyeron 12 de 40". */
export function readText({ reached, read }: Pick<AnnouncementRow, "reached" | "read">): string {
  if (reached === 0) {
    return "No le llegó a nadie";
  }
  if (read === 0) {
    return "Nadie lo ha leído todavía";
  }
  return read === reached ? "Ya lo leyeron todos" : `Lo ${read === 1 ? "leyó" : "leyeron"} ${numberText(read)} de ${numberText(reached)}`;
}

export const refreshAnnouncements = () => refresh("/announcements", "/me/announcements", "/me/notices");
