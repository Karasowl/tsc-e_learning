"use client";

/** Las constancias en renglones: de quién es, de qué curso, hasta cuándo vale y en qué va su papel. */
import type { CertificateRow } from "@/lib/contract";
import { dateShort } from "@/lib/format";
import { courseName } from "@/parts/course";
import { DataTable, PersonLine, Pill } from "@/ui";
import { CertificateState, validity } from "./CertificateState";
import styles from "./certificates.module.css";

export function CertificateTable({
  rows,
  onOpen,
  selected,
  onSelect
}: {
  rows: CertificateRow[];
  onOpen: (row: CertificateRow) => void;
  /** Solo para quien puede imprimirlas y marcarlas. */
  selected?: ReadonlySet<string>;
  onSelect?: (ids: Set<string>) => void;
}) {
  return (
    <DataTable
      label="Constancias"
      rows={rows}
      rowKey={(row) => row.id}
      onOpen={onOpen}
      {...(selected && onSelect ? { selected, onSelect, canSelect: (row: CertificateRow) => row.status === "ISSUED" } : {})}
      columns={[
        {
          key: "person",
          title: "Persona",
          main: true,
          cell: (row) => <PersonLine person={row.person} detail={[row.person.employeeCode, row.service?.name].filter(Boolean).join(" · ") || row.person.jobTitle} />
        },
        {
          key: "course",
          title: "Curso",
          bare: true,
          full: true,
          cell: (row) => {
            const { text, late } = validity(row);
            return (
              <span className={styles.lines}>
                {courseName(row.course.title)}
                <small className={late ? styles.bad : undefined}>{row.status === "ISSUED" && !row.current ? "Ya tiene otra más nueva" : text}</small>
              </span>
            );
          }
        },
        {
          key: "folio",
          title: "Folio",
          bare: true,
          full: true,
          cell: (row) => (
            <span className={styles.lines}>
              <span className={styles.folio}>{row.folio}</span>
              <small>Emitida el {dateShort(row.issuedAt)}</small>
            </span>
          )
        },
        {
          key: "state",
          title: "En qué va",
          bare: true,
          full: true,
          cell: (row) => (
            <span className={styles.states}>
              <CertificateState of={row} />
              {row.clientSharedAt ? <Pill>Compartida con el cliente</Pill> : null}
            </span>
          )
        }
      ]}
    />
  );
}
