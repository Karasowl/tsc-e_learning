"use client";

/** Último recurso: falló la app entera. No usa nada de ella, porque puede ser lo que falló. */
export default function GlobalError() {
  return (
    <html lang="es-MX">
      <body style={{ margin: 0, background: "#121e23", color: "#fff", fontFamily: "system-ui, sans-serif" }}>
        <title>Algo falló · TSC Capacita</title>
        <main style={{ display: "grid", placeContent: "center", justifyItems: "center", gap: 16, minHeight: "100dvh", padding: 24, textAlign: "center" }}>
          <h1 style={{ margin: 0, fontSize: 26 }}>Algo falló al abrir la app</h1>
          <p style={{ maxWidth: 360, margin: 0, lineHeight: 1.5, opacity: 0.8 }}>Lo que ya habías guardado está a salvo. Vuelve a abrirla.</p>
          <button
            type="button"
            onClick={() => location.assign("/")}
            style={{ padding: "14px 28px", border: 0, borderRadius: 999, background: "#a82431", color: "#fff", font: "600 16px system-ui, sans-serif", cursor: "pointer" }}
          >
            Volver a abrir
          </button>
        </main>
      </body>
    </html>
  );
}
