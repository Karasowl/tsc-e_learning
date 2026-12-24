"use client";

/**
 * Inicio. Contesta "¿qué tengo que hacer ahora?": arriba va una sola cosa, la que más urge, y
 * debajo cómo va la persona y lo que viene. Un bloque sin nada no sale.
 */
import type { LearnerHome } from "@/lib/contract";
import { useApi } from "@/lib/data";
import { firstName } from "@/lib/format";
import { useMedia } from "@/lib/hooks";
import { useMe } from "@/lib/session";
import { Bones, Loaded, Page, PageHeader, Split, Stack } from "@/ui";
import { Expiring, News, Progress, Rank, Sessions, ToDo } from "./HomeBlocks";
import { HomeNext, useHomeAhead } from "./HomeNext";
import { UpToDate } from "./UpToDate";
import { Welcome } from "./Welcome";
import { dots } from "./words";
import styles from "./home.module.css";

export default function Home() {
  const me = useMe();
  const home = useApi<LearnerHome>("/me/home");
  return (
    <Page>
      <PageHeader title={`Hola, ${firstName(me.name)}`} lead={dots(me.service?.position ?? me.jobTitle, me.service?.name)} />
      <Loaded of={home} loading={<Bones rows={3} height={150} />}>
        {(data) => <Blocks home={data} />}
      </Loaded>
    </Page>
  );
}

function Blocks({ home: known }: { home: LearnerHome }) {
  const home = useHomeAhead(known);
  const wide = useMedia("(min-width: 1024px)");
  const { next } = home;
  const first = !next ? <Welcome /> : next.kind === "DONE" ? <UpToDate next={next} /> : <HomeNext next={next} courses={home.courses} />;
  // Sin cursos no hay avance ni rango que contar.
  const status = next ? (
    <>
      <Progress summary={home.summary} />
      <Rank rank={home.rank} streak={home.streak} canStudy={next.kind === "LESSON" || next.kind === "EXAM_READY"} />
    </>
  ) : null;
  const courses = <ToDo courses={home.courses} next={next} />;
  const coming = (
    <>
      <Sessions sessions={home.sessions} courses={home.courses} />
      <News items={home.announcements} />
      <Expiring items={home.expiring} next={next} courses={home.courses} />
    </>
  );
  return wide ? (
    <Split
      width={350}
      side={
        <Stack gap={6}>
          {status}
          {coming}
        </Stack>
      }
    >
      <Stack gap={8}>
        {first}
        {courses}
      </Stack>
    </Split>
  ) : (
    <Stack gap={6}>
      {first}
      {status ? <div className={styles.pair}>{status}</div> : null}
      {courses}
      <div className={styles.coming}>{coming}</div>
    </Stack>
  );
}
