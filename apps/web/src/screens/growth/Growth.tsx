"use client";

/**
 * Mi crecimiento. Contesta "¿cómo voy y qué me falta para subir?": arriba el rango y la ruta de
 * puestos, y después lo que ya sabe, lo que ha ganado y su historia.
 */
import type { Growth as GrowthData, LearnerHome } from "@/lib/contract";
import { useApi } from "@/lib/data";
import { numberText, percentText } from "@/lib/format";
import { useMedia } from "@/lib/hooks";
import { isStaff, useMe } from "@/lib/session";
import { Bones, Loaded, Page, PageHeader, Section, Split, Stack, Stat, Stats } from "@/ui";
import { Badges } from "./Badges";
import { ExamProgress } from "./ExamProgress";
import { FirstCourse, WhatIsNext } from "./FirstSteps";
import { firstToStart, JobPath } from "./JobPath";
import { RankCard } from "./RankCard";
import { Story } from "./Story";

export default function Growth() {
  const growth = useApi<GrowthData>("/me/growth");
  return (
    <Page>
      <PageHeader title="Mi crecimiento" />
      <Loaded of={growth} loading={<Bones rows={3} height={220} />}>
        {(data) => <Blocks growth={data} />}
      </Loaded>
    </Page>
  );
}

/** Cada bloque sale cuando tiene algo que decir. Quien todavía no gana nada ve qué sigue y qué va a ir apareciendo, no puros ceros. */
function Blocks({ growth }: { growth: GrowthData }) {
  const me = useMe();
  const wide = useMedia("(min-width: 1024px)");
  const { rank, ranks, streak, stats, scores, badges, path, timeline } = growth;
  const starting = stats.accredited + stats.hours + stats.examsPassed === 0;

  // La misma regla que en su expediente: es de quien está en ella o apenas empieza, no del personal de oficina.
  const onRoute = path.some((step) => step.state === "CURRENT") || (path.length > 0 && !isStaff(me));
  // Si todavía no le asignan nada, lo que puede hacer ya es empezar un curso de su ruta.
  const home = useApi<LearnerHome>(starting ? "/me/home" : null);
  const unassigned = home.data?.next === null;

  const top = (
    <RankCard
      rank={rank}
      ranks={ranks}
      streak={streak}
      action={starting ? <FirstCourse home={home} canPick={onRoute && firstToStart(path) !== undefined} /> : null}
    />
  );
  const job = onRoute ? <JobPath path={path} calm={starting && !unassigned} /> : null;
  const exams = <ExamProgress growth={growth} />;
  const numbers = starting ? <WhatIsNext tested={scores.length > 0} /> : <Numbers stats={stats} />;
  const medals = <Badges badges={badges} streakDays={streak.days} accredited={stats.accredited} />;
  const story = timeline.length > 0 ? <Story moments={timeline} /> : null;
  // Con ruta y gráfica el centro ya es largo. Si falta una, la historia va ahí y las columnas quedan parejas.
  const storyAside = onRoute && scores.length > 1;

  return wide ? (
    <Stack gap={8}>
      {top}
      <Split
        width={352}
        side={
          <Stack gap={8}>
            {numbers}
            {medals}
            {storyAside ? story : null}
          </Stack>
        }
      >
        <Stack gap={8}>
          {job}
          {exams}
          {storyAside ? null : story}
        </Stack>
      </Split>
    </Stack>
  ) : (
    <Stack gap={8}>
      {top}
      {job}
      {exams}
      {numbers}
      {medals}
      {story}
    </Stack>
  );
}

/** Un curso sin duración o sin examen no suma aquí, y un cero no dice nada bueno de quien sí lo acreditó. */
function Numbers({ stats: { accredited, hours, averageScore, examsPassed } }: { stats: GrowthData["stats"] }) {
  return (
    <Section title="Tus números">
      <Stats>
        {accredited > 0 ? <Stat label="Cursos" value={numberText(accredited)} hint={accredited === 1 ? "acreditado" : "acreditados"} /> : null}
        {hours > 0 ? <Stat label="Horas" value={numberText(hours)} hint="de capacitación" /> : null}
        {averageScore === null ? null : <Stat label="Promedio" value={percentText(averageScore)} hint="en tus exámenes" />}
        {examsPassed > 0 ? <Stat label="Exámenes" value={numberText(examsPassed)} hint={examsPassed === 1 ? "aprobado" : "aprobados"} /> : null}
      </Stats>
    </Section>
  );
}
