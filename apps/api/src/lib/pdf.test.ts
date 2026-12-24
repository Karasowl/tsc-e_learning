import assert from "node:assert/strict";
import { test } from "node:test";
import { PDFDocument } from "pdf-lib";
import { Sheet, cleanText, embedFonts, fitSize, truncate, wrapText } from "./pdf.js";

test("el texto se limpia y se acomoda al ancho sin perder letras", async () => {
  const doc = await PDFDocument.create();
  const { regular, script } = await embedFonts(doc, ["regular", "script"]);

  // Acento separado de su letra, salto de renglón y emoji.
  assert.equal(cleanText(regular, "Jose\u0301 Nún\u0303ez\n  Güemes 🎓"), "José Núñez Güemes");
  assert.equal(cleanText(script, "Ángel Íñiguez"), "Ángel Íñiguez");

  const long = "Procedimiento de control de accesos para personal y visitantes";
  assert.ok(wrapText(regular, long, 10, 120).every((line) => regular.widthOfTextAtSize(line, 10) <= 120));
  assert.equal(wrapText(regular, long, 10, 120).join(" "), long);
  // Una palabra más ancha que el renglón se parte en vez de salirse de la hoja.
  const word = "x".repeat(200);
  assert.equal(wrapText(regular, word, 10, 100).join(""), word);
  assert.ok(wrapText(regular, long, 10, 120, 2).at(-1)!.endsWith("…"));

  assert.equal(fitSize(regular, "Ana", 20, 300), 20);
  assert.ok(regular.widthOfTextAtSize(long, fitSize(regular, long, 20, 300)) <= 300.01);
  assert.ok(regular.widthOfTextAtSize(truncate(regular, long, 10, 100), 10) <= 100);
});

test("todas las letras escriben un texto con espacios, también la de los folios", async () => {
  const doc = await PDFDocument.create();
  const fonts = await embedFonts(doc, ["regular", "semibold", "bold", "display", "mono", "script"]);
  const page = doc.addPage();
  for (const font of Object.values(fonts)) {
    assert.ok(font.widthOfTextAtSize("TSC 7", 10) > font.widthOfTextAtSize("TSC7", 10));
    page.drawText("TSC 7", { font, size: 10 });
  }
  await doc.save();
});

test("una tabla larga pasa de página sola", async () => {
  const sheet = await Sheet.create({ title: "Reporte de prueba", eyebrow: "Capacitación", lines: ["Del 1 al 31 de diciembre"], footer: "Prueba" });
  sheet
    .section("Resumen", "Nota corta")
    .stats([{ label: "Personas", value: "120" }, { label: "Cumplimiento", value: "91%", tone: "GREEN" }])
    .bars([{ label: "Control de accesos", percent: 91.8, tone: "GREEN", detail: "110 de 120" }, { label: "Sin datos", percent: null }])
    .table(
      [{ label: "Nombre", width: 3 }, { label: "Folio", width: 2 }, { label: "Resultado", width: 1, align: "right" }],
      Array.from({ length: 120 }, (_, index) => [
        { text: `Persona ${index + 1}`, detail: "Guardia" },
        { text: "TSC-20261223-7KQ4MX", mono: true },
        { text: "Acreditado", tone: "GREEN" as const }
      ])
    )
    .signatures([{ name: "Nombre de prueba", jobTitle: "Capital Humano" }]);
  const doc = await PDFDocument.load(await sheet.save(), { updateMetadata: false });
  assert.ok(doc.getPageCount() >= 5, `salieron ${doc.getPageCount()} páginas`);
  // Lo que se lee en las propiedades del archivo, que también le llega al cliente.
  assert.deepEqual(new Set([doc.getAuthor(), doc.getCreator(), doc.getProducer()]), new Set(["TSC Private Security Consulting"]));
});
