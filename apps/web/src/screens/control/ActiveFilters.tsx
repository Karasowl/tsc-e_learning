/** Los filtros puestos, como fichas que se quitan una por una o todas juntas. */
import { X } from "lucide-react";
import { Button, Row } from "@/ui";

export type ActiveFilter = { key: string; label: string; onRemove: () => void };

export function ActiveFilters({ items, onClear }: { items: Array<ActiveFilter | false>; onClear: () => void }) {
  const on = items.filter((item) => item !== false);
  return on.length > 0 ? (
    <Row gap={2}>
      {on.map(({ key, label, onRemove }) => (
        <Button key={key} size="sm" iconEnd={X} aria-label={`Quitar el filtro ${label}`} onClick={onRemove}>
          {label}
        </Button>
      ))}
      {on.length > 1 ? (
        <Button variant="quiet" size="sm" onClick={onClear}>
          Quitar filtros
        </Button>
      ) : null}
    </Row>
  ) : null;
}
