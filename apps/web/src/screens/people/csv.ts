/** Un archivo que Excel abre bien: con acentos y con cada dato en su celda. */
export function toCsv(rows: string[][]): Blob {
  const text = rows.map((row) => row.map(cell).join(",")).join("\r\n");
  // Sin esta marca al principio, Excel cambia los acentos por otras letras.
  return new Blob(["\uFEFF", text], { type: "text/csv;charset=utf-8" });
}

function cell(value: string): string {
  // Un texto que empieza así, Excel lo toma como fórmula y lo ejecuta.
  const safe = /^[=+\-@\t\r]/.test(value) ? `'${value}` : value;
  return /[",\r\n]/.test(safe) ? `"${safe.replaceAll('"', '""')}"` : safe;
}
