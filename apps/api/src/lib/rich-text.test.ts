import assert from "node:assert/strict";
import { test } from "node:test";
import { readConfig, setConfig } from "./config.js";
import { assetIdsIn, cleanHtml, excerpt, isEmptyHtml, plainText, renderHtml } from "./rich-text.js";

setConfig(readConfig({ DATABASE_URL: "postgresql://local/prueba", API_PUBLIC_URL: "https://api.pruebas.local/" }));

test("quita el código que alguien quiera meter en una clase", () => {
  const dirty = [
    '<p onclick="robar()">Hola</p>',
    "<script>robar()</script>",
    '<img src="x" onerror="robar()">',
    '<a href="javascript:robar()">Ver</a>',
    '<iframe src="https://sitio-malo.example/x"></iframe>',
    '<iframe srcdoc="<script>robar()</script>"></iframe>',
    '<svg onload="robar()"><circle/></svg>',
    '<form action="https://sitio-malo.example"><input name="clave"></form>'
  ].join("");
  const clean = cleanHtml(dirty) ?? "";
  assert.doesNotMatch(clean, /robar|script|onerror|onclick|javascript|sitio-malo|svg|form|input/);
  assert.match(clean, /<p>Hola<\/p>/);
});

test("conserva el formato, las tablas, los videos y la alineación", () => {
  const html =
    '<h2 style="text-align:center;color:red">Rondín</h2><ul><li>Uno</li></ul><table><tbody><tr><td colspan="2">A</td></tr></tbody></table><iframe src="https://www.youtube.com/embed/abc" allowfullscreen></iframe>';
  const clean = cleanHtml(html) ?? "";
  assert.match(clean, /<h2 style="text-align:center">Rondín<\/h2>/);
  assert.match(clean, /<li>Uno<\/li>/);
  assert.match(clean, /<td colspan="2">A<\/td>/);
  assert.match(clean, /<iframe src="https:\/\/www\.youtube\.com\/embed\/abc"/);
});

test("las imágenes propias se guardan sin dominio y se entregan completas", () => {
  const stored = cleanHtml('<p><img src="http://localhost:4000/assets/abc123/file?e=1&s=2" alt="Caseta"></p>');
  assert.match(stored ?? "", /src="\/assets\/abc123\/file"/);
  assert.match(renderHtml(stored) ?? "", /src="https:\/\/api\.pruebas\.local\/assets\/abc123\/file"/);
  assert.deepEqual(assetIdsIn(stored), ["abc123"]);
});

test("un texto sin formato se vuelve párrafos y sus signos no se pierden", () => {
  assert.equal(cleanHtml("Regla 1: 3 < 5\nsigue igual\n\nRegla 2"), "<p>Regla 1: 3 &lt; 5<br />sigue igual</p><p>Regla 2</p>");
});

test("lo que se ve vacío se guarda vacío", () => {
  assert.equal(cleanHtml("<p> </p><p><br></p>"), null);
  assert.equal(cleanHtml("   "), null);
  assert.equal(isEmptyHtml('<p><img src="/assets/a/file"></p>'), false);
});

test("el texto plano separa los renglones y recorta en palabras completas", () => {
  assert.equal(plainText("<p>Uno &amp; dos</p><p>Tres</p>"), "Uno & dos Tres");
  assert.equal(excerpt("<p>Revisa la bitácora antes de recibir el turno</p>", 24), "Revisa la bitácora…");
});

test("un texto lleno de etiquetas a medio abrir no traba la API", { timeout: 8000 }, () => {
  for (const piece of ["<a", "<p "]) {
    const text = piece.repeat(200_000 / piece.length);
    cleanHtml(text);
    plainText(text);
  }
});
