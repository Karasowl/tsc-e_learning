import assert from "node:assert/strict";
import { test } from "node:test";
import { cutText, hoursText, listText, normalizePhone, percentText, plural, sentence, whatsappUrl } from "./text.js";
import { formatDateTime } from "./time.js";

test("cuenta y enumera como se habla", () => {
  assert.equal(plural(1, "persona", "personas"), "1 persona");
  assert.equal(plural(0, "persona", "personas"), "0 personas");
  assert.equal(listText(["Bitácora", "Rondines"]), "Bitácora y Rondines");
  assert.equal(listText(["A", "B", "C", "D"], 2), "A, B y 2 más");
  assert.deepEqual([0.5, 1, 2.5].map(hoursText), ["media hora", "1 hora", "2.5 horas"]);
});

test("una frase que acaba en una hora no lleva dos puntos finales", () => {
  assert.equal(sentence(`Es el ${formatDateTime(new Date("2026-12-24T23:30:00Z"))}`), "Es el 24 de diciembre a las 5:30 p.m.");
  assert.equal(sentence("Es en la caseta 1"), "Es en la caseta 1.");
});

test("al recortar no queda medio emoji, que la base no acepta", () => {
  assert.equal(cutText("abc", 5), "abc");
  assert.equal(cutText("abcdef", 3), "abc");
  assert.equal(cutText("ab😀", 3), "ab");
  assert.equal(cutText("ab😀", 4), "ab😀");
});

test("un porcentaje nunca se redondea a favor", () => {
  assert.equal(percentText(80), "80%");
  assert.equal(percentText(79.99), "79.9%");
  assert.equal(percentText(66.67), "66.6%");
  assert.equal(percentText(92.3), "92.3%");
});

test("reconoce un celular como lo escriba cada quien", () => {
  for (const written of ["7221234567", "722 123 4567", "(722) 123-4567", "+52 722 123 4567", "5217221234567", "0052 7221234567"]) {
    assert.equal(normalizePhone(written), "7221234567", written);
  }
  assert.equal(normalizePhone("+1 305 555 0100"), "13055550100");
  assert.equal(normalizePhone("123"), null);
  for (const office of ["722 123 4567 ext. 104", "7221234567 Ext104", "722 123 4567 extensión 5", "722-123-4567 x 12"]) {
    assert.equal(normalizePhone(office), null, office);
  }
  assert.equal(normalizePhone(null), null);
});

test("el enlace de WhatsApp lleva la lada de México", () => {
  assert.equal(whatsappUrl("722 123 4567", "Hola, ¿ya?"), "https://wa.me/527221234567?text=Hola%2C%20%C2%BFya%3F");
  assert.equal(whatsappUrl("", "Hola"), null);
  assert.equal(whatsappUrl("722 123 4567 ext. 104", "Hola"), null);
});
