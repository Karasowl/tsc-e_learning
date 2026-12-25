"use client";

/** Lo que comparten las tablas de instructores y de administradores. */
import type { ReactNode } from "react";
import type { PermissionCatalog, StaffRow } from "@/lib/contract";
import { agoText, phoneText } from "@/lib/format";
import { useMe } from "@/lib/session";
import { type Column, PersonLine, Row, Soft, UserPill } from "@/ui";
import styles from "./staff.module.css";
import { isSuper, powersCount, powersName } from "./words";

/** Quién es. Su cuenta solo se menciona cuando no está activa. */
export const personColumn: Column<StaffRow> = {
  key: "person",
  title: "Persona",
  main: true,
  cell: (row) => <Who person={row} />
};

function Who({ person }: { person: StaffRow }) {
  const me = useMe();
  const detail = [person.id === me.id && "Tú", person.jobTitle, phoneText(person.phone) || person.email].filter(Boolean).join(" · ");
  return (
    <Row gap={2}>
      <PersonLine person={person} detail={detail} />
      {person.status === "ACTIVE" ? null : <UserPill of={person.status} />}
    </Row>
  );
}

export const powersColumn = (catalog: PermissionCatalog | undefined): Column<StaffRow> => ({
  key: "powers",
  title: "Qué puede hacer",
  cell: (row) =>
    catalog ? <Pair main={powersName(catalog, row)} second={isSuper(row) ? "Superadministración" : powersCount(catalog, row)} /> : null
});

export const loginColumn: Column<StaffRow> = { key: "login", title: "Última vez que entró", cell: (row) => <LastLogin person={row} /> };

export function LastLogin({ person }: { person: StaffRow }) {
  const me = useMe();
  if (person.id === me.id) {
    return <>Ahora</>;
  }
  const text = person.lastLoginAt ? agoText(person.lastLoginAt) : "nunca";
  return <>{text.charAt(0).toUpperCase() + text.slice(1)}</>;
}

/** Un dato y, abajo, el que lo acompaña. */
export const Pair = ({ main, second }: { main: ReactNode; second: ReactNode }) => (
  <span className={styles.pair}>
    <span>{main}</span>
    <Soft small>{second}</Soft>
  </span>
);
