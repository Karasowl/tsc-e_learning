"use client";

import { useEffect, useRef, useState, type RefObject } from "react";
import { MapPin, PencilLine, Save, TriangleAlert } from "lucide-react";
import { api } from "@/lib/api";
import type { ClientReportDetail, ClientReportInput, ServiceRow } from "@/lib/contract";
import { refresh, useAction, useApi } from "@/lib/data";
import { useDirtyGuard, useForm } from "@/lib/form";
import { plural } from "@/lib/format";
import { useDebounced } from "@/lib/hooks";
import { navigate, useQuery } from "@/lib/router";
import { can, useMe } from "@/lib/session";
import { Button, Card, Empty, Loaded, Page, PageHeader, Problem, Section, Stack, TextArea, TextField } from "@/ui";
import { useBeside } from "./pieces";
import { BLANK, draftFrom, periodOf, placeOf, toInput, WHERE, type Draft } from "./report-draft";
import { ReportOptions, type ReportOption } from "./ReportOptions";
import { ReportPreview, type Turned } from "./ReportPreview";
import { ReportScope } from "./ReportScope";
import type { SheetPart } from "./ReportSheet";
import { needsFix, usePreview } from "./usePreview";
import { reportTitle } from "./words";
import styles from "./clients.module.css";

const LIST = "/gestion/reportes/clientes";

export default function ReportForm() {
  const manage = can(useMe(), "CLIENTS_MANAGE");
  const [{ base }] = useQuery(WHERE);
  const services = useApi<ServiceRow[]>("/services");
  return (
    <Page width="wide">
      <PageHeader
        title="Reporte nuevo"
        back={{ href: LIST, label: "Reportes a clientes" }}
        lead="¿Qué le quieres contar al cliente? Escógelo y mira cómo queda. Al guardarlo, sus números ya no cambian."
      />
      <Loaded
        of={services}
        empty={(rows) =>
          rows.length === 0 && (
            <Empty
              icon={MapPin}
              title="Todavía no hay servicios"
              action={
                manage ? (
                  <Button variant="primary" href="/gestion/servicios">
                    Ir a servicios
                  </Button>
                ) : null
              }
            >
              Un reporte cuenta cómo va la gente de un servicio. Primero hay que registrarlo y ponerle a su gente.
            </Empty>
          )
        }
      >
        {(rows) => (base ? <FromSaved key={base} id={base} services={rows} /> : <Compose services={rows} start={BLANK} />)}
      </Loaded>
    </Page>
  );
}

/** Empieza con lo mismo que llevó otro reporte. */
function FromSaved({ id, services }: { id: string; services: ServiceRow[] }) {
  const report = useApi<ClientReportDetail>(`/client-reports/${id}`);
  return <Loaded of={report}>{(data) => <Compose services={services} start={draftFrom(data)} />}</Loaded>;
}

/** En qué apartado de la hoja se nota cada interruptor. */
const PART: Record<ReportOption, SheetPart> = {
  summary: "summary",
  courses: "courses",
  scores: "courses",
  people: "people",
  activeOnly: "people",
  certificates: "certificates",
  topics: "topics",
  sessions: "sessions",
  pending: "pending",
  pendingNames: "pending"
};

function Compose({ services, start }: { services: ServiceRow[]; start: Draft }) {
  const beside = useBeside();
  const [where, setWhere] = useQuery(WHERE);
  const form = useForm<Draft>(start);
  const [turned, setTurned] = useState<Turned | null>(null);
  const [savedId, setSavedId] = useState<string | null>(null);
  const [fields, sheet] = [useRef<HTMLDivElement>(null), useRef<HTMLDivElement>(null)];
  const looking = useInView(sheet);

  const { title, intro, plan, options } = form.values;
  const place = placeOf(services, where);
  const period = periodOf(where);
  const input = toInput(form.values, place, period);
  // Lo que se teclea espera a que la persona deje de escribir. Un interruptor se nota de inmediato.
  const written = { title: useDebounced(title, 500), intro: useDebounced(intro, 500), plan: useDebounced(plan, 500) };
  const preview = usePreview(toInput({ ...form.values, ...written }, place, period));
  const warnings = preview.data?.warnings.length ?? 0;

  const save = useAction((body: ClientReportInput) => api.post<ClientReportDetail>("/client-reports", body), {
    ok: "Reporte guardado",
    inline: true,
    onDone: ({ id }) => {
      refresh("/client-reports", "/clients");
      setSavedId(id);
    }
  });
  // Ya guardado no hay nada que cuidar: se deja de preguntar y entonces se abre.
  useDirtyGuard(form.dirty && savedId === null);
  useEffect(() => {
    if (savedId) {
      void navigate(`${LIST}/${savedId}`, { replace: true });
    }
  }, [savedId]);

  const problems = { ...preview.problem?.fields, ...save.fields };
  const missing = !place.client ? "Escoge un cliente" : !place.name ? "Escoge un servicio" : !period ? "Escoge las fechas" : null;
  const bar = input && !needsFix(preview.problem) ? (
    <div className={styles.bar} role="region" aria-label="Guardar el reporte">
      <Problem of={save.problem} />
      <div>
        {beside ? null : looking ? (
          <Button onClick={() => glide(fields)}>Cambiar algo</Button>
        ) : warnings > 0 ? (
          <Button icon={TriangleAlert} onClick={() => glide(sheet)} aria-label={`Ver ${plural(warnings, "aviso", "avisos")} y la vista previa`}>
            {plural(warnings, "aviso", "avisos")}
          </Button>
        ) : (
          <Button onClick={() => glide(sheet)}>Vista previa</Button>
        )}
        <Button variant="primary" icon={beside ? Save : undefined} busy={save.busy || savedId !== null} onClick={() => void save.run(input)}>
          Guardar reporte
        </Button>
      </div>
    </div>
  ) : null;
  return (
    <>
      <div className={styles.compose}>
        <div ref={fields} className={styles.fields}>
          <ReportScope services={services} place={place} where={where} onWhere={setWhere} form={form} fields={problems} />
          <ReportOptions
            value={options}
            onChange={(next, key, on) => {
              form.set({ options: next });
              setTurned(on ? { part: PART[key] } : null);
            }}
          />
          <Section title="Tus palabras" icon={PencilLine}>
            <Card>
              <Stack gap={5}>
                <TextArea
                  label="Mensaje al cliente"
                  hint="Va al principio del reporte."
                  optional
                  rows={4}
                  maxLength={1500}
                  error={problems.intro}
                  {...form.field("intro")}
                />
                <TextArea
                  label="Plan de trabajo"
                  hint="Qué va a hacer TSC y para cuándo. Sale en su propio apartado."
                  optional
                  rows={4}
                  maxLength={1500}
                  error={problems.plan}
                  {...form.field("plan")}
                />
                <TextField
                  label="Título"
                  hint="Si lo dejas vacío, se pone solo."
                  optional
                  maxLength={120}
                  placeholder={place.name && period ? reportTitle(period.from, period.to, place.name) : ""}
                  error={problems.title}
                  {...form.field("title")}
                />
              </Stack>
            </Card>
          </Section>
          {beside ? bar : null}
        </div>
        <ReportPreview ref={sheet} preview={preview} missing={missing} turned={turned} />
      </div>
      {beside ? null : bar}
    </>
  );
}

const glide = (target: RefObject<HTMLElement | null>) =>
  target.current?.scrollIntoView({ block: "start", behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });

/** Si eso ocupa el centro de la pantalla. */
function useInView(target: RefObject<HTMLElement | null>): boolean {
  const [seen, setSeen] = useState(false);
  useEffect(() => {
    if (!target.current) {
      return;
    }
    const watcher = new IntersectionObserver((entries) => setSeen(entries.at(-1)?.isIntersecting ?? false), { rootMargin: "-45% 0px -45% 0px" });
    watcher.observe(target.current);
    return () => watcher.disconnect();
  }, [target]);
  return seen;
}
