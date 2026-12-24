"use client";

/** Quién puede qué: una columna por persona y un renglón por permiso. */
import { Fragment } from "react";
import { Check, Minus } from "lucide-react";
import type { PermissionCatalog, StaffRow } from "@/lib/contract";
import { Link } from "@/lib/router";
import { Avatar } from "@/ui";
import styles from "./staff.module.css";
import { byGroup } from "./words";

export function Compare({ people, catalog, href }: { people: StaffRow[]; catalog: PermissionCatalog; href: (person: StaffRow) => string }) {
  return (
    <div className={styles.matrixBox}>
      <table className={styles.matrix}>
        <caption className="sr-only">Qué puede hacer cada quien</caption>
        <thead>
          <tr>
            <th scope="col">
              <span className="sr-only">Permiso</span>
            </th>
            {people.map((person) => (
              <th key={person.id} scope="col">
                <Link href={href(person)} aria-label={person.name}>
                  <Avatar person={person} size={36} />
                  {shortName(person.name)}
                </Link>
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {byGroup(catalog.items).map((group) => (
            <Fragment key={group.name}>
              <tr className={styles.group}>
                <th colSpan={people.length + 1} scope="colgroup">
                  {group.name}
                </th>
              </tr>
              {group.items.map((item) => (
                <tr key={item.key}>
                  <th scope="row">{item.label}</th>
                  {people.map((person) => (
                    <td key={person.id}>
                      {person.permissions.includes(item.key) ? <Check aria-label="Sí" /> : <Minus aria-label="No" className={styles.no} />}
                    </td>
                  ))}
                </tr>
              ))}
            </Fragment>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/** Nombre y primer apellido, para que quepa en una columna. */
const shortName = (name: string) => name.trim().split(/\s+/).slice(0, 2).join(" ");
