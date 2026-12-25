/** Solo llega aquí un archivo que no existe. Las direcciones de la app las resuelve src/root.tsx. */
export default function NotFound() {
  return (
    <main style={{ display: "grid", placeContent: "center", justifyItems: "center", gap: 16, minHeight: "100dvh", padding: 24, textAlign: "center" }}>
      <h1>Esta página no existe</h1>
      <p>El enlace está incompleto o lo que buscas cambió de lugar.</p>
      <a href="/" style={{ color: "var(--red-text)", fontWeight: 600, textDecoration: "underline" }}>
        Ir al inicio
      </a>
    </main>
  );
}
