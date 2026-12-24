"use client";

/** El tablero del instructor, con lo suyo: su gente, sus cursos y sus servicios. Se usa en el teléfono. */
import type { InstructorDashboard } from "@/lib/contract";
import { useMedia } from "@/lib/hooks";
import { Section, Split, Stack } from "@/ui";
import { Courses, Recent, Reinforcements, Services, Sessions } from "./Lists";
import { Overview } from "./Overview";
import { WeakTopics } from "./Results";
import { Start } from "./Start";
import { Survey } from "./Survey";
import { Tasks } from "./Tasks";

export function InstructorBoard({ board }: { board: InstructorDashboard }) {
  const wide = useMedia("(min-width: 1024px)");
  const { tasks, compliance, courses, services, reinforcements, sessions, topics, recent, survey } = board;
  if (tasks.length === 0 && courses.length === 0 && services.length === 0 && compliance.assigned === 0) {
    return <Start teaching />;
  }
  const rows = wide ? 5 : 4;
  const first = (
    <>
      <Tasks tasks={tasks} shown={5} />
      <Reinforcements rows={reinforcements.slice(0, rows)} />
    </>
  );
  const work = (
    <>
      {services.length > 0 ? <Services title="Tus servicios" services={services} shown={rows} /> : null}
      <Courses courses={courses} shown={rows} />
    </>
  );
  const next = <Sessions sessions={sessions} />;
  const progress = <Overview compliance={compliance} title="Cumplimiento de tu gente" />;
  const results = (
    <>
      {courses.length > 0 || survey ? <Survey of={survey} /> : null}
      {topics.length > 0 ? (
        <Section title="Qué les cuesta más">
          <WeakTopics topics={topics} shown={rows} />
        </Section>
      ) : null}
    </>
  );
  const last = <Recent items={recent} shown={rows} />;
  return wide ? (
    <Split
      width={400}
      side={
        <Stack gap={8}>
          {progress}
          {next}
          {results}
        </Stack>
      }
    >
      <Stack gap={8}>
        {first}
        {work}
        {last}
      </Stack>
    </Split>
  ) : (
    <Stack gap={8}>
      {first}
      {next}
      {progress}
      {work}
      {results}
      {last}
    </Stack>
  );
}
