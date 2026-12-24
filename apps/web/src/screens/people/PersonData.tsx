"use client";

/** Los datos de una persona: cómo encontrarla y desde cuándo está. */
import { Camera, MessageCircle, Pencil } from "lucide-react";
import { upload } from "@/lib/api";
import type { PersonFile } from "@/lib/contract";
import { refresh, useAction } from "@/lib/data";
import { agoText, dateShort, numberText, phoneText } from "@/lib/format";
import { can, isSuperAdmin, useMe } from "@/lib/session";
import { ACCEPT, Avatar, Button, Facts, FileButton, IconButton, Row, shrinkImage, Stack } from "@/ui";
import styles from "./person.module.css";

export function PersonData({ file: { person, growth }, onEdit }: { file: PersonFile; onEdit: (() => void) | null }) {
  const me = useMe();
  const photo = useAction(async (picture: File) => upload<{ photoUrl: string }>(`/people/${person.id}/photo`, await shrinkImage(picture, 800)), {
    ok: "Foto guardada.",
    onDone: () => refresh("/people", "/staff")
  });
  const learns = person.roles.includes("STUDENT");
  const permissions =
    isSuperAdmin(me) && person.roles.some((role) => role === "ADMIN" || role === "SUPERADMIN")
      ? `/gestion/equipo?ver=${person.id}`
      : can(me, "INSTRUCTORS_MANAGE") && person.roles.includes("TEACHER") && !person.roles.includes("ADMIN")
        ? `/gestion/instructores?ver=${person.id}`
        : null;
  return (
    <Stack gap={4}>
      <Row between tight>
        <Row gap={3} tight>
          <Avatar person={person} size={52} />
          {person.canEdit ? (
            <FileButton accept={ACCEPT.image} icon={Camera} size="sm" busy={photo.busy} onFiles={([picture]) => picture && void photo.run(picture)}>
              {person.photoUrl ? "Cambiar foto" : "Poner foto"}
            </FileButton>
          ) : null}
        </Row>
        {onEdit ? <IconButton boxed icon={Pencil} label="Editar datos" onClick={onEdit} /> : null}
      </Row>
      {person.bio ? <p className={styles.bio}>{person.bio}</p> : null}
      <Facts
        items={[
          [
            "Celular",
            person.phone ? (
              <span className={styles.contact}>
                <a href={`tel:+52${person.phone}`}>{phoneText(person.phone)}</a>
                <a href={`https://wa.me/52${person.phone}`} target="_blank" rel="noopener noreferrer" aria-label={`Escribirle a ${person.name} por WhatsApp`}>
                  <MessageCircle aria-hidden />
                </a>
              </span>
            ) : null
          ],
          ["Correo", person.email ? <a href={`mailto:${person.email}`}>{person.email}</a> : null],
          ["Número de empleado", person.employeeCode ? <span className="mono">{person.employeeCode}</span> : null],
          ["Puesto", person.jobTitle],
          ["Ingreso", person.hiredAt && dateShort(person.hiredAt)],
          ["Última vez que entró", person.lastLoginAt ? agoText(person.lastLoginAt) : "Nunca ha entrado"],
          ["Contraseña", person.mustChangePassword ? "Temporal, la cambia al entrar" : null],
          learns && ["Puntos", `${numberText(growth.xp)}, rango ${growth.rankName}`],
          ["Cuenta creada", dateShort(person.createdAt)]
        ]}
      />
      {permissions ? (
        <Button size="sm" href={permissions}>
          Ver sus permisos
        </Button>
      ) : null}
    </Stack>
  );
}
