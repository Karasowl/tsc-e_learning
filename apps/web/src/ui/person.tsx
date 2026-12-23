"use client";

import { useState, type ReactNode } from "react";
import { fileUrl } from "@/lib/api";
import type { PersonRef } from "@/lib/contract";
import { initials } from "@/lib/format";
import styles from "./person.module.css";

type Who = Pick<PersonRef, "name" | "photoUrl">;

/** Foto, o sus iniciales si no tiene. */
export function Avatar({ person, size = 40 }: { person: Who; size?: number }) {
  const url = fileUrl(person.photoUrl);
  const [failed, setFailed] = useState<string | null>(null);
  return (
    <span className={styles.avatar} style={{ width: size, height: size, fontSize: Math.max(12, Math.round(size * 0.36)) }} aria-hidden>
      {url && failed !== url ? (
        <img src={url} alt="" width={size} height={size} loading="lazy" onError={() => setFailed(url)} />
      ) : (
        initials(person.name)
      )}
    </span>
  );
}

/** Foto, nombre y un dato. `detail` de costumbre es su puesto. */
export function PersonLine({
  person,
  detail,
  size = 40
}: {
  person: Who & { jobTitle?: string | null };
  detail?: ReactNode;
  size?: number;
}) {
  const second = detail === undefined ? person.jobTitle : detail;
  return (
    <span className={styles.line}>
      <Avatar person={person} size={size} />
      <span className={styles.text}>
        <strong>{person.name}</strong>
        {second ? <small>{second}</small> : null}
      </span>
    </span>
  );
}

/** Varias personas encimadas, para decir quiénes sin ocupar un renglón cada una. */
export function Avatars({ people, max = 4 }: { people: Who[]; max?: number }) {
  const rest = people.length - max;
  return (
    <span className={styles.group} role="img" aria-label={people.map((person) => person.name).join(", ")}>
      {people.slice(0, max).map((person, index) => (
        <Avatar key={index} person={person} size={32} />
      ))}
      {rest > 0 ? (
        <span className={styles.avatar} style={{ width: 32, height: 32, fontSize: 12 }}>
          +{rest}
        </span>
      ) : null}
    </span>
  );
}
