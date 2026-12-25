"use client";

/** Expediente, historia: quién le hizo qué cambio y cuándo. */
import { History } from "lucide-react";
import type { AuditRow, Page } from "@/lib/contract";
import { useApi } from "@/lib/data";
import { agoText } from "@/lib/format";
import { useQuery } from "@/lib/router";
import { Card, Empty, List, ListItem, Loaded, Pager, Refreshing, Stack } from "@/ui";

export function PersonHistory({ personId }: { personId: string }) {
  const [query, setQuery] = useQuery({ page: "1" });
  const history = useApi<Page<AuditRow>>("/audit", { targetId: personId, page: query.page }, { keep: true });
  return (
    <Loaded
      of={history}
      empty={(page) =>
        page.total === 0 && (
          <Empty icon={History} title="Todavía no hay cambios anotados">
            Aquí queda cada cambio que alguien le haga a su cuenta, sus cursos o sus constancias.
          </Empty>
        )
      }
    >
      {(page) => (
        <Refreshing on={history.refreshing}>
          <Stack gap={4}>
            <Card flush>
              <List label="Cambios">
                {page.items.map((row) => (
                  <ListItem
                    key={row.id}
                    title={row.actionLabel}
                    detail={
                      <>
                        {row.summary}
                        <br />
                        {row.actorName ?? "La plataforma"}, {agoText(row.date)}
                      </>
                    }
                  />
                ))}
              </List>
            </Card>
            <Pager of={page} onPage={(next) => setQuery({ page: String(next) })} noun={["cambio", "cambios"]} />
          </Stack>
        </Refreshing>
      )}
    </Loaded>
  );
}
