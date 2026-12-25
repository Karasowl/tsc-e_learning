"use client";

/** Un escalón de la ruta de puestos. */
import { EyeOff, Pencil, RotateCcw, Trash2, TrendingUp, UserCheck, Users } from "lucide-react";
import { api } from "@/lib/api";
import type { JobProfile, Ok, ProfileReadiness } from "@/lib/contract";
import { useAction, useApi } from "@/lib/data";
import { plural } from "@/lib/format";
import { Link } from "@/lib/router";
import { can, useMe } from "@/lib/session";
import { Avatars, Button, Card, confirmAction, CoursePill, Menu, type MenuItem, Row, Soft } from "@/ui";
import { candidates, isReady, openCourses, stepBefore } from "./job-profile-words";
import { refreshProfiles } from "./JobProfileForm";
import styles from "./job-profiles.module.css";

/** Dejar de usarlo, volver a usarlo o eliminarlo. */
function useProfileActions(profile: JobProfile) {
  const { id, name, description, level, courses, people } = profile;
  const use = useAction(
    (active: boolean) => api.put<JobProfile>(`/job-profiles/${id}`, { name, description, level, active, courseIds: courses.map((course) => course.id) }),
    { ok: (saved) => (saved.active ? `${name} ya está otra vez en la ruta.` : `${name} ya no se usa.`), onDone: refreshProfiles }
  );
  const remove = useAction(() => api.delete<Ok>(`/job-profiles/${id}`), { ok: `Se eliminó el puesto ${name}.`, onDone: refreshProfiles });
  const stop = async () => {
    const sure = await confirmAction({
      title: `¿Dejar de usar ${name}?`,
      body: `Ya no sale en la ruta ni al dar de alta.${
        people > 0 ? ` ${people === 1 ? "La persona que lo tiene conserva" : `Las ${people} personas que lo tienen conservan`} su puesto y sus cursos.` : ""
      } Lo puedes volver a usar cuando quieras.`,
      confirm: "Dejar de usar"
    });
    if (sure) {
      await use.run(false);
    }
  };
  const erase = async () => {
    const sure = await confirmAction({
      title: `¿Eliminar el puesto ${name}?`,
      body: "Se borra con su lista de cursos. Los cursos no se borran.",
      confirm: "Eliminar puesto",
      danger: true
    });
    if (sure) {
      await remove.run();
    }
  };
  // Con gente adentro no se puede eliminar: la API lo vuelve a comprobar, contando a las suspendidas.
  const eraseItem: MenuItem = people === 0 && { label: "Eliminar puesto", hint: "Si se agregó por error", icon: Trash2, danger: true, onSelect: () => void erase() };
  return { busy: use.busy || remove.busy, stop, restore: () => use.run(true), eraseItem };
}

export function JobProfileStep({ profile, all, onEdit }: { profile: JobProfile; all: JobProfile[]; onEdit: () => void }) {
  const me = useMe();
  const { stop, eraseItem } = useProfileActions(profile);
  const { name, description, level, courses, people } = profile;
  return (
    <li className={styles.step}>
      <span className={styles.level} aria-label={`Escalón ${level}`} role="img">
        {level}
      </span>
      <Card>
        <div className={styles.head}>
          <div>
            <h2>{name}</h2>
            {description ? <p>{description}</p> : null}
          </div>
          <Menu
            label={`Acciones para ${name}`}
            items={[
              { label: "Editar puesto", icon: Pencil, onSelect: onEdit },
              { label: "Dejar de usar", icon: EyeOff, onSelect: () => void stop() },
              eraseItem
            ]}
          />
        </div>
        <div className={styles.body}>
          <div>
            <h3>{courses.length > 0 ? `Pide ${plural(courses.length, "curso", "cursos")}` : "Todavía no pide cursos"}</h3>
            <ul className={styles.courses}>
              {courses.map((course) => (
                <li key={course.id}>
                  {course.title}
                  {course.status === "PUBLISHED" ? null : <CoursePill of={course.status} />}
                </li>
              ))}
            </ul>
            <Button size="sm" icon={Pencil} onClick={onEdit}>
              {courses.length > 0 ? "Cambiar cursos" : "Escoger cursos"}
            </Button>
          </div>
          {can(me, "PEOPLE_VIEW") ? (
            <div className={styles.people}>
              <h3>Su gente</h3>
              {people > 0 ? (
                <Link href={`/gestion/personas?jobProfileId=${profile.id}`} className={styles.count}>
                  <Users size={18} aria-hidden />
                  {plural(people, "persona", "personas")}
                </Link>
              ) : (
                <Soft>Nadie tiene este puesto todavía.</Soft>
              )}
              <Ready profile={profile} all={all} />
            </div>
          ) : null}
        </div>
      </Card>
    </li>
  );
}

/** Cuánta gente ya puede llegar a este puesto. En el primero, quien todavía no tiene ninguno. */
function Ready({ profile, all }: { profile: JobProfile; all: JobProfile[] }) {
  const first = stepBefore(all, profile.level).length === 0;
  const asks = openCourses(profile).length > 0;
  const people = useApi<ProfileReadiness[]>(first || asks ? `/job-profiles/${profile.id}/people` : null);
  if (!first && !asks) {
    return <Soft>Cuando pida cursos publicados, aquí sale quién ya puede subir.</Soft>;
  }
  if (people.problem) {
    return (
      <Row gap={2}>
        <Soft>No se pudo contar quién puede subir.</Soft>
        <Button variant="quiet" size="sm" busy={people.loading} onClick={people.reload}>
          Contar otra vez
        </Button>
      </Row>
    );
  }
  if (!people.data) {
    return <Soft>Contando quién puede subir…</Soft>;
  }
  const waiting = candidates(people.data, profile);
  const ready = first ? waiting : waiting.filter(isReady);
  const close = first ? 0 : waiting.filter((person) => person.missing.length === 1).length;
  const closeText = close === 0 ? "" : close === 1 ? "A una persona le falta un solo curso." : `A ${close} personas les falta un solo curso.`;
  if (waiting.length === 0) {
    return first ? null : <Soft>Todavía no hay nadie en el puesto anterior.</Soft>;
  }
  return (
    <>
      {ready.length > 0 ? (
        <Row gap={2}>
          <Avatars people={ready} max={3} />
          <strong>
            {first ? `${plural(ready.length, "persona", "personas")} sin puesto` : `${plural(ready.length, "persona ya puede", "personas ya pueden")} subir`}
          </strong>
        </Row>
      ) : null}
      {ready.length === 0 || closeText ? <Soft>{[ready.length === 0 ? "Nadie está listo para subir todavía." : "", closeText].filter(Boolean).join(" ")}</Soft> : null}
      <Button size="sm" icon={first ? UserCheck : TrendingUp} href={`/gestion/puestos?ver=${profile.id}`}>
        {!first ? "Ver quién sigue" : ready.length === 1 ? "Darle su puesto" : "Darles su puesto"}
      </Button>
    </>
  );
}

export function UnusedProfile({ profile }: { profile: JobProfile }) {
  const { busy, restore, eraseItem } = useProfileActions(profile);
  return (
    <li>
      <span>
        <strong>{profile.name}</strong>
        <small>
          {[profile.people > 0 ? plural(profile.people, "persona lo conserva", "personas lo conservan") : "Nadie lo tiene", plural(profile.courses.length, "curso", "cursos")].join(" · ")}
        </small>
      </span>
      <Button size="sm" icon={RotateCcw} busy={busy} onClick={() => void restore()}>
        Volver a usar
      </Button>
      {eraseItem ? <Menu label={`Acciones para ${profile.name}`} items={[eraseItem]} /> : null}
    </li>
  );
}
