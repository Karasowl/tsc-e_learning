/** Lo que se escribe al programar una capacitación en sitio, y cómo se manda. */
import type { CourseRef, IsoDate, Me, PersonOption, SessionDetail, SessionInput } from "@/lib/contract";
import { isAdmin } from "@/lib/session";

export type SessionDraft = {
  course: CourseRef | null;
  /** Vacío: se llama como el curso. */
  title: string;
  serviceId: string;
  startsAt: IsoDate | null;
  /** Minutos, como los guarda la lista de opciones. Vacío: sin definir. */
  duration: string;
  place: string;
  meetingUrl: string;
  instructor: PersonOption | null;
  capacity: number | null;
  topics: string[];
  notes: string;
  people: PersonOption[];
};

export const asOption = (person: Omit<PersonOption, "serviceName">): PersonOption => ({
  id: person.id,
  name: person.name,
  jobTitle: person.jobTitle,
  photoUrl: person.photoUrl,
  employeeCode: person.employeeCode,
  serviceName: null
});

/** Quien da capacitaciones casi siempre programa las suyas. */
export const blankDraft = (me: Me, course: CourseRef | null, serviceId: string): SessionDraft => ({
  course,
  title: "",
  serviceId,
  startsAt: null,
  duration: "",
  place: "",
  meetingUrl: "",
  instructor: isAdmin(me) ? null : asOption(me),
  capacity: null,
  topics: [],
  notes: "",
  people: []
});

export const draftOf = (session: SessionDetail): SessionDraft => ({
  course: session.course,
  title: session.title === session.course?.title ? "" : session.title,
  serviceId: session.service?.id ?? "",
  startsAt: session.startsAt,
  duration: session.durationMin === null ? "" : String(session.durationMin),
  place: session.place ?? "",
  meetingUrl: session.meetingUrl ?? "",
  instructor: session.instructor ? asOption({ ...session.instructor, employeeCode: null }) : null,
  capacity: session.capacity,
  topics: session.topics,
  notes: session.notes ?? "",
  people: session.attendances.map((item) => asOption(item.person))
});

/** Quien pega "meet.google.com/abc" quiso decir la dirección completa. */
const webAddress = (text: string) => (text && !/^\w+:\/\//.test(text) ? `https://${text}` : text);

/** Qué falta para poder guardarla, por campo. */
export function missingIn(draft: SessionDraft): Record<string, string> {
  return {
    ...(!draft.course && !draft.title.trim() ? { title: "Ponle nombre o escoge un curso." } : {}),
    ...(!draft.startsAt ? { startsAt: "Escoge el día y la hora." } : {})
  };
}

export const toSessionInput = (draft: SessionDraft, startsAt: IsoDate): SessionInput => ({
  title: draft.title.trim() || (draft.course?.title ?? ""),
  courseId: draft.course?.id ?? null,
  serviceId: draft.serviceId || null,
  instructorId: draft.instructor?.id ?? null,
  place: draft.place.trim() || null,
  meetingUrl: webAddress(draft.meetingUrl.trim()) || null,
  startsAt,
  durationMin: draft.duration ? Number(draft.duration) : null,
  capacity: draft.capacity,
  topics: draft.topics,
  notes: draft.notes.trim() || null,
  userIds: draft.people.map((person) => person.id)
});
