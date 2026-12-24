import assert from "node:assert/strict";
import { test } from "node:test";
import { DEFAULT_TEMPLATE, fillTemplate, readTemplate, templateProblem, type TemplateValues } from "./certificate-template.js";

const values: TemplateValues = {
  persona: "Ana Peña",
  curso: "Control de accesos",
  horas: "8 horas",
  fecha: "23 de diciembre de 2026",
  folio: "TSC-20261223-7KQ4MX",
  calificacion: "92.5 %"
};

test("las variables se llenan, y la frase de un dato que no hay no deja un hueco", () => {
  const legend = "Por haber concluido {{curso}} con una duración de {{ horas }} horas y calificación de {{Calificación}}.";
  assert.equal(fillTemplate(legend, values), "Por haber concluido Control de accesos con una duración de 8 horas y calificación de 92.5 %.");
  assert.equal(fillTemplate(legend, { ...values, calificacion: null }), "Por haber concluido Control de accesos con una duración de 8 horas.");
  assert.equal(fillTemplate(legend, { ...values, horas: null, calificacion: null }), "Por haber concluido Control de accesos.");
  assert.equal(fillTemplate("Con duración de {{horas}}, impartido por TSC.", { ...values, horas: null }), "Impartido por TSC.");
  assert.equal(fillTemplate("Curso {{curso}} ({{horas}})", { ...values, horas: null }), "Curso Control de accesos");
  // Sin datos por llenar, el texto queda tal como lo escribieron.
  assert.equal(fillTemplate("Por su esfuerzo, constancia y servicio.\nTSC S.A. de C.V.", values), "Por su esfuerzo, constancia y servicio.\nTSC S.A. de C.V.");
});

test("se rechaza lo que no se podría llenar, y se dice qué se acepta", () => {
  assert.equal(templateProblem("Diplomado en {{ curso }} para {{persona}}"), null);
  assert.match(templateProblem("Otorgado a {{nombre}}")!, /No existe \{\{nombre\}\}.*\{\{persona\}\}, \{\{curso\}\}.*y \{\{calificacion\}\}/);
  assert.match(templateProblem("Otorgado a {persona}")!, /dos llaves/);
  assert.match(templateProblem("Constancia DC-3 de capacitación")!, /constancia interna/);
});

test("un diseño guardado se lee completo aunque sea de la versión anterior", () => {
  assert.deepEqual(readTemplate(null), DEFAULT_TEMPLATE);
  assert.deepEqual(readTemplate({ source: "otro sitio", background: "fondo.jpg" }), DEFAULT_TEMPLATE);
  assert.deepEqual(readTemplate({ title: "Reconocimiento en {{courseTitle}}", legend: "Otorgado a {{studentName}}.", backgroundUrl: "/etc/passwd" }), {
    title: "Reconocimiento en {{curso}}",
    legend: "Otorgado a {{persona}}.",
    backgroundAssetId: null
  });
});
