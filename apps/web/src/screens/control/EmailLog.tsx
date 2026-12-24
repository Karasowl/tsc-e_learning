"use client";

/** Los correos que mandó la app. Abre en los que no salieron, con su motivo y con qué hacer. */
import { useState } from "react";
import { MailCheck, RotateCw, UserRound } from "lucide-react";
import { api } from "@/lib/api";
import type { EmailLogPage, EmailLogRow } from "@/lib/contract";
import { asProblem, refresh, useAction, useApi } from "@/lib/data";
import { agoText, listText, numberText } from "@/lib/format";
import { useQuery } from "@/lib/router";
import { can, useMe } from "@/lib/session";
import { Button, DataTable, EMAIL, EmailPill, Empty, Loaded, Pager, Refreshing, Row, Soft, Stack, Strong, toast } from "@/ui";
import styles from "./control.module.css";
import { isRecent } from "./email-words";
import { StateFilter } from "./StateFilter";

type Status = EmailLogRow["status"] | "ALL";
const STATES: ReadonlyArray<{ key: Status; label: string; none: string }> = [
  { key: "FAILED", label: "No salieron", none: "No hay correos sin salir" },
  { key: "SKIPPED", label: "Sin destinatario", none: "Ninguno se quedó sin a quién mandárselo" },
  { key: "PENDING", label: "Por enviar", none: "No hay correos por enviar" },
  { key: "SENT", label: "Enviados", none: "Todavía no sale ninguno" },
  { key: "ALL", label: "Todos", none: "Todavía no sale ninguno" }
];
/** Los que se pueden volver a mandar. */
const stuck = ({ status }: EmailLogRow) => status === "FAILED" || status === "SKIPPED";

export function EmailLog() {
  const me = useMe();
  const [{ status, page }, setQuery] = useQuery({ vista: "", status: "FAILED", page: "1" });
  const log = useApi<EmailLogPage>("/email-log", { status: status === "ALL" ? "" : status, page }, { keep: true });
  const counts = log.data?.counts;
  /** El que se está mandando y cuántos van. */
  const [now, setNow] = useState<{ id: string; done: number; of: number } | null>(null);
  const retry = useAction(async (rows: EmailLogRow[]) => {
    const left: string[] = [];
    try {
      for (const [done, row] of rows.entries()) {
        setNow({ id: row.id, done, of: rows.length });
        try {
          const after = await api.post<EmailLogRow>(`/email-log/${row.id}/retry`);
          if (after.status !== "SENT") {
            left.push(after.problem ?? "Todavía no sale.");
          }
        } catch (error) {
          const problem = asProblem(error);
          // Que alguien no tenga correo es de ese renglón. Lo demás les pasaría igual a los que siguen.
          if (problem.code !== "NO_RECIPIENT") {
            throw problem;
          }
          left.push(problem.message);
        }
      }
    } finally {
      setNow(null);
      refresh("/email-log", "/dashboard", "/settings");
    }
    const [first] = left;
    if (!first) {
      toast.ok(rows.length === 1 ? `Ya salió: ${rows[0]?.subject}` : `Ya salieron los ${numberText(rows.length)}.`);
    } else {
      toast.error(rows.length === 1 ? first : `Salieron ${numberText(rows.length - left.length)} de ${numberText(rows.length)}. Los que siguen aquí dicen por qué.`);
    }
  });
  const state = STATES.find(({ key }) => key === status) ?? STATES[0];
  const all = counts && Object.values(counts).reduce((sum, count) => sum + count, 0);
  return (
    <Stack gap={4}>
      <StateFilter
        label="Estado de los correos"
        value={status}
        onChange={(next) => setQuery({ status: next })}
        items={STATES.map(({ key, label }) => (key === "ALL" ? { key, label, count: all } : { key, label, look: EMAIL[key], count: counts?.[key] }))}
      />
      <Loaded
        of={log}
        empty={({ total }) =>
          total === 0 && (
            <Empty icon={MailCheck} title={state?.none ?? ""} {...(status !== "ALL" && all ? { action: <Button onClick={() => setQuery({ status: "ALL" })}>Ver todos</Button> } : {})}>
              {status === "FAILED" ? "Si alguno falla, aquí sale con su motivo para volver a mandarlo." : null}
            </Empty>
          )
        }
      >
        {(data) => {
          const again = data.items.filter(stuck);
          const recent = data.items.filter(isRecent).length;
          return (
            <Refreshing on={log.refreshing}>
              <Stack gap={4}>
                {status === "FAILED" && again.length > 1 ? (
                  <Row between>
                    <Soft>
                      {recent < data.total ? `${recent === 0 ? "Ninguno es" : recent === 1 ? "Solo 1 es" : `Solo ${numberText(recent)} son`} de los últimos 7 días. ` : null}
                      Al reintentar se usa el correo que la persona tenga hoy.
                    </Soft>
                    <Button icon={RotateCw} busy={retry.busy && (now?.of ?? 0) > 1} disabled={retry.busy} onClick={() => void retry.run(again)}>
                      {now && now.of > 1 ? `Mandando ${now.done + 1} de ${now.of}` : `Reintentar los ${numberText(again.length)}${data.total > again.length ? " de esta página" : ""}`}
                    </Button>
                  </Row>
                ) : null}
                <DataTable
                  label="Correos"
                  rows={data.items}
                  rowKey={(row) => row.id}
                  columns={[
                    {
                      key: "subject",
                      title: "Correo",
                      main: true,
                      cell: (row) => (
                        <span className={styles.lines}>
                          <Strong>{row.subject}</Strong>
                          {row.to.length > 0 ? <small>Para {listText(row.to, 3)}</small> : null}
                          <small>
                            {row.eventLabel} · {agoText(row.date)}
                          </small>
                        </span>
                      )
                    },
                    {
                      key: "status",
                      title: "Estado",
                      bare: true,
                      full: true,
                      cell: (row) => (
                        <span className={styles.lines}>
                          <EmailPill of={row.status} />
                          {row.problem ? <small>{row.problem}</small> : null}
                          {row.attempts > 1 ? <small>Se intentó {numberText(row.attempts)} veces.</small> : null}
                        </span>
                      )
                    }
                  ]}
                  {...(data.items.some(stuck)
                    ? {
                        actions: (row: EmailLogRow) =>
                          stuck(row) ? (
                            <Row gap={2} tight end>
                              {row.personId === null ? (
                                <Button size="sm" variant="quiet" href="/gestion/avisos?vista=reglas">
                                  Corregir la copia
                                </Button>
                              ) : can(me, "PEOPLE_MANAGE") ? (
                                <Button size="sm" variant="quiet" icon={UserRound} href={`/gestion/personas/${row.personId}`}>
                                  Ver su expediente
                                </Button>
                              ) : null}
                              <Button size="sm" busy={now?.id === row.id} disabled={retry.busy} aria-label={`Reintentar: ${row.subject}`} onClick={() => void retry.run([row])}>
                                Reintentar
                              </Button>
                            </Row>
                          ) : null
                      }
                    : {})}
                />
                <Pager of={data} onPage={(next) => setQuery({ page: String(next) })} noun={["correo", "correos"]} />
              </Stack>
            </Refreshing>
          );
        }}
      </Loaded>
    </Stack>
  );
}
