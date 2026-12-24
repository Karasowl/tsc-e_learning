"use client";

/**
 * Tablero. Contesta "¿qué tengo que atender hoy?" y después "¿cómo vamos?". Es una dirección con
 * tres pantallas: la del instructor con lo suyo, la de administración con toda la operación y la
 * del superadministrador, que además ve clientes, instructores y si la app está funcionando.
 */
import type { ReactNode } from "react";
import type { AdminDashboard, InstructorDashboard, SuperadminDashboard } from "@/lib/contract";
import { useApi } from "@/lib/data";
import { dateWeekday, firstName } from "@/lib/format";
import { useNow } from "@/lib/hooks";
import { useQuery } from "@/lib/router";
import { hasRole, isAdmin, isSuperAdmin, useMe } from "@/lib/session";
import { Bones, Loaded, Page, PageHeader, Segments } from "@/ui";
import { AdminBoard } from "./AdminBoard";
import { InstructorBoard } from "./InstructorBoard";
import styles from "./dashboards.module.css";

const MINUTE = 60_000;

export default function Dashboard() {
  const me = useMe();
  const [{ vista }, setQuery] = useQuery({ vista: "todo" });
  const today = dateWeekday(new Date(useNow(MINUTE)).toISOString());
  // Quien administra y además da cursos ve por separado lo suyo.
  const both = isAdmin(me) && hasRole(me, "TEACHER");
  const teaching = !isAdmin(me) || (both && vista === "mio");
  return (
    <Page width="wide">
      <PageHeader
        title={`Hola, ${firstName(me.name)}`}
        lead={today.charAt(0).toUpperCase() + today.slice(1)}
        actions={
          both ? (
            <Segments
              label="Qué ver"
              value={teaching ? "mio" : "todo"}
              onChange={(next) => setQuery({ vista: next })}
              items={[
                { key: "todo", label: "Toda la operación" },
                { key: "mio", label: "Lo que imparto" }
              ]}
            />
          ) : null
        }
      />
      {teaching ? (
        <Board<InstructorDashboard> path="/dashboard/instructor">{(board) => <InstructorBoard board={board} />}</Board>
      ) : (
        <Board<AdminDashboard | SuperadminDashboard> path={isSuperAdmin(me) ? "/dashboard/superadmin" : "/dashboard/admin"}>
          {(board) => <AdminBoard board={board} />}
        </Board>
      )}
    </Page>
  );
}

function Board<T>({ path, children }: { path: string; children: (board: T) => ReactNode }) {
  const board = useApi<T>(path, undefined, { every: MINUTE });
  return (
    <Loaded
      of={board}
      loading={
        <div className={styles.board}>
          <div className={styles.pair}>
            <Bones rows={6} />
            <Bones rows={2} height={240} />
          </div>
        </div>
      }
    >
      {children}
    </Loaded>
  );
}
