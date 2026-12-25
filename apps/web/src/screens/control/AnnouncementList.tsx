"use client";

/** Los anuncios: los borradores primero y, de los publicados, cuántos lo recibieron y cuántos lo leyeron. */
import { Megaphone } from "lucide-react";
import { api } from "@/lib/api";
import type { AnnouncementRow, Ok, Page } from "@/lib/contract";
import { useAction, type Loadable } from "@/lib/data";
import { agoText } from "@/lib/format";
import { useQuery } from "@/lib/router";
import { Button, confirmAction, DataTable, Empty, Loaded, Meter, Pager, Pill, Refreshing, Stack, Strong } from "@/ui";
import { AnnouncementDetail } from "./AnnouncementDetail";
import { AnnouncementEditor } from "./AnnouncementEditor";
import { peopleText, readText, refreshAnnouncements, SCOPE } from "./announcement-words";
import styles from "./announcements.module.css";
import control from "./control.module.css";

/** El anuncio abierto. "new" es uno por escribir. */
export type Opened = AnnouncementRow | "new" | null;

export function AnnouncementList({ list, opened, onOpen }: { list: Loadable<Page<AnnouncementRow>>; opened: Opened; onOpen: (next: Opened) => void }) {
  const [, setQuery] = useQuery({ vista: "", page: "1" });
  const remove = useAction((row: AnnouncementRow) => api.delete<Ok>(`/announcements/${row.id}`), {
    ok: "Anuncio borrado.",
    onDone: () => {
      refreshAnnouncements();
      onOpen(null);
    }
  });
  const askRemove = async (row: AnnouncementRow) => {
    const sure = await confirmAction({
      title: `¿Borrar ${row.published ? "el anuncio" : "el borrador"} "${row.title}"?`,
      body: !row.published ? "Es un borrador y nadie lo ha visto." : row.reached > 0 ? `Desaparece también de la app de quienes ya lo recibieron: ${peopleText(row.reached)}.` : "No le llegó a nadie.",
      confirm: row.published ? "Borrar anuncio" : "Borrar borrador",
      danger: true
    });
    if (sure) {
      await remove.run(row);
    }
  };
  // Al corregirlo se ve lo nuevo sin cerrar la ventana.
  const current = opened && opened !== "new" ? (list.data?.items.find((row) => row.id === opened.id) ?? opened) : null;
  return (
    <>
      <Loaded
        of={list}
        empty={({ total }) =>
          total === 0 && (
            <Empty
              icon={Megaphone}
              title="Todavía no hay anuncios"
              action={
                <Button variant="primary" icon={Megaphone} onClick={() => onOpen("new")}>
                  Escribir anuncio
                </Button>
              }
            >
              Sirven para avisar de un cambio o de una fecha. Le llegan a la gente a su teléfono, y aquí ves cuántos ya lo leyeron.
            </Empty>
          )
        }
      >
        {(data) => (
          <Refreshing on={list.refreshing}>
            <Stack gap={4}>
              <DataTable
                label="Anuncios"
                rows={data.items}
                rowKey={(row) => row.id}
                onOpen={onOpen}
                columns={[
                  {
                    key: "title",
                    title: "Anuncio",
                    main: true,
                    cell: (row) => (
                      <span className={control.lines}>
                        <Strong>{row.title}</Strong>
                        <small>{[row.authorName, agoText(row.date)].filter(Boolean).join(" · ")}</small>
                      </span>
                    )
                  },
                  { key: "scope", title: "Para quién", bare: true, full: true, cell: (row) => <Scope of={row} /> },
                  {
                    key: "read",
                    title: "Lectura",
                    bare: true,
                    full: true,
                    cell: (row) =>
                      !row.published ? (
                        <Pill>Borrador</Pill>
                      ) : row.reached === 0 ? (
                        <Pill tone="warn">{readText(row)}</Pill>
                      ) : (
                        <Meter tone="blue" value={(row.read / row.reached) * 100} label={readText(row)} text={null} />
                      )
                  }
                ]}
              />
              <Pager of={data} onPage={(next) => setQuery({ page: String(next) })} noun={["anuncio", "anuncios"]} />
            </Stack>
          </Refreshing>
        )}
      </Loaded>
      {opened === "new" ? <AnnouncementEditor row={null} onClose={() => onOpen(null)} onRemove={() => onOpen(null)} /> : null}
      {current?.published ? <AnnouncementDetail row={current} onClose={() => onOpen(null)} onRemove={() => void askRemove(current)} /> : null}
      {current && !current.published ? <AnnouncementEditor key={current.id} row={current} onClose={() => onOpen(null)} onRemove={() => void askRemove(current)} /> : null}
    </>
  );
}

function Scope({ of: { scope, scopeLabel } }: { of: AnnouncementRow }) {
  const { icon: Icon, kind } = SCOPE[scope];
  return (
    <span className={styles.scope}>
      <Icon aria-hidden />
      <span className={control.lines}>
        {scope === "GLOBAL" ? kind : scopeLabel}
        {scope === "GLOBAL" ? null : <small>{kind}</small>}
      </span>
    </span>
  );
}
