"use client";

/** El tablero de administración. El del superadministrador es el mismo, con más bloques. */
import type { AdminDashboard, SuperadminDashboard } from "@/lib/contract";
import { useMedia } from "@/lib/hooks";
import { cx, MonthsChart, Stack } from "@/ui";
import { Instructors } from "./Instructors";
import { Clients, Recent, Services, Sessions } from "./Lists";
import { Overview } from "./Overview";
import { Altered, System, Usage } from "./Platform";
import { Results } from "./Results";
import { Start } from "./Start";
import { Tasks } from "./Tasks";
import styles from "./dashboards.module.css";

export function AdminBoard({ board }: { board: AdminDashboard | SuperadminDashboard }) {
  const wide = useMedia("(min-width: 1024px)");
  const { tasks, compliance, months, services, courses, topics, sessions, recent } = board;
  const top = "status" in board ? board : null;
  const started = compliance.assigned > 0;
  const rows = wide ? 5 : 3;
  const alike = (a: number, b: number) => Math.abs(Math.min(a, rows) - Math.min(b, rows)) <= 2;
  return (
    <div className={styles.board}>
      {top ? <Altered certificates={top.status.certificates} /> : null}
      {started ? null : <Start />}
      {started || tasks.length > 0 ? (
        <div className={cx(styles.pair, tasks.length > 4 && styles.even)}>
          <Tasks tasks={tasks} shown={wide ? 7 : 5} />
          <Overview compliance={compliance} title="Cumplimiento general">
            <MonthsChart months={months} />
          </Overview>
        </div>
      ) : null}
      <div className={cx(styles.pair, top && alike(services.length, top.clients.length) && styles.even)}>
        <Services services={services} shown={rows} />
        {top ? (
          <Clients clients={top.clients} shown={rows} />
        ) : (
          <Stack gap={8}>
            <Sessions sessions={sessions} />
            <Recent items={recent} shown={rows} />
          </Stack>
        )}
      </div>
      <Results courses={courses} topics={topics} wide={wide} />
      {top ? (
        <>
          <Instructors rows={top.instructors} shown={wide ? 10 : 3} />
          <div className={styles.pair}>
            <Recent items={recent} shown={rows + 1} />
            <Stack gap={8}>
              <Sessions sessions={sessions} />
              <Usage usage={top.usage} people={top.people} />
            </Stack>
          </div>
          <System status={top.status} />
        </>
      ) : null}
    </div>
  );
}
