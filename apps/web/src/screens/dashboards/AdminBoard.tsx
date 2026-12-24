"use client";

/** El tablero de administración. El del superadministrador es el mismo, con más bloques. */
import type { AdminDashboard, SuperadminDashboard } from "@/lib/contract";
import { useMedia } from "@/lib/hooks";
import { cx, Stack } from "@/ui";
import { Instructors } from "./Instructors";
import { Clients, Recent, Services, Sessions } from "./Lists";
import { Overview } from "./Overview";
import { Altered, System, Usage } from "./Platform";
import { Results } from "./Results";
import { Start } from "./Start";
import { Tasks } from "./Tasks";
import styles from "./dashboards.module.css";

/** Con menos pendientes que esto, junto a la gráfica quedaría un hueco: van arriba, a todo lo ancho. */
const SIDE_BY_SIDE = 5;

export function AdminBoard({ board }: { board: AdminDashboard | SuperadminDashboard }) {
  const wide = useMedia("(min-width: 1024px)");
  const { tasks, compliance, months, services, courses, topics, sessions, recent } = board;
  const top = "status" in board ? board : null;
  const started = compliance.assigned > 0;
  const rows = wide ? 5 : 3;
  // Mientras no hay nada asignado, la guía dice por dónde empezar: los bloques vacíos solo estorban.
  const has = (items: unknown[]) => started || items.length > 0;
  const alike = (a: unknown[], b: unknown[]) => Math.abs(Math.min(a.length, rows) - Math.min(b.length, rows)) <= 2;

  const next = has(sessions) ? <Sessions sessions={sessions} /> : null;
  const last = has(recent) ? <Recent items={recent} shown={top ? rows + 1 : rows} /> : null;
  return (
    <div className={styles.board}>
      {top ? <Altered certificates={top.status.certificates} /> : null}
      {started ? null : <Start />}
      <div className={tasks.length >= SIDE_BY_SIDE ? cx(styles.pair, styles.even) : styles.stacked}>
        {has(tasks) ? <Tasks tasks={tasks} shown={wide ? 7 : 5} /> : null}
        {started ? <Overview compliance={compliance} title="Cumplimiento general" months={months} /> : null}
      </div>
      <div className={cx(styles.pair, top && alike(services, top.clients) && styles.even)}>
        {has(services) ? <Services services={services} shown={rows} /> : null}
        {top ? (
          has(top.clients) ? <Clients clients={top.clients} shown={rows} /> : null
        ) : (
          <Stack gap={8}>
            {next}
            {last}
          </Stack>
        )}
      </div>
      <Results courses={courses} topics={topics} wide={wide} />
      {top ? (
        <>
          {has(top.instructors) ? <Instructors rows={top.instructors} shown={wide ? 10 : 3} /> : null}
          {recent.length >= rows ? (
            <>
              <div className={styles.pair}>
                {last}
                <Stack gap={8}>
                  {next}
                  <Usage usage={top.usage} people={top.people} />
                </Stack>
              </div>
              <System status={top.status} />
            </>
          ) : (
            <>
              <div className={styles.pair}>
                {last}
                {next}
              </div>
              <div className={styles.pair}>
                <Usage usage={top.usage} people={top.people} />
                <System status={top.status} />
              </div>
            </>
          )}
        </>
      ) : null}
    </div>
  );
}
