import assert from "node:assert/strict";
import { test } from "node:test";
import { readQuestions } from "./question-import.js";

const NAMES: Record<string, string> = {
  SINGLE_CHOICE: "única",
  MULTIPLE_CHOICE: "varias",
  TRUE_FALSE: "verdad",
  FILL_IN_THE_BLANK: "hueco",
  SHORT_TEXT: "corta"
};

/** Cada pregunta en un renglón: "única: ¿Qué haces? | *Avisar | Correr". Con asterisco, las correctas. */
const read = (text: string): string[] =>
  readQuestions(text).map((question) =>
    [
      `${NAMES[question.type]}: ${question.prompt}`,
      ...question.options.map((option) => `${option.correct ? "*" : ""}${option.label}`),
      ...(question.topic ? [`tema: ${question.topic}`] : []),
      ...(question.explanation ? [`explica: ${question.explanation}`] : []),
      ...(question.problem ? [`falta: ${question.problem}`] : [])
    ].join(" | ")
  );

test("un examen copiado de un documento, con cada pregunta escrita de otra forma", () => {
  const text = `EXAMEN DE CONSIGNAS GENERALES

Nombre: ______________________   Fecha: __________
Instrucciones: Subraye la respuesta correcta.

1. ¿Qué debe hacer el guardia al recibir el turno?
a) Firmar la bitácora y revisar el equipo
b) Irse a su puesto sin hablar con nadie
Respuesta: A

2.- ¿Cuál es el número de emergencias?
A. 066
B. 911*
C. 060

3) El guardia puede abandonar su puesto si nadie lo ve.
( ) Verdadero
(x) Falso

4. Complete: El reporte se entrega al ______ de turno.
R: supervisor

5.\t¿Qué revisa en un rondín? (marque todas)
[x] Puertas
[ ] Su teléfono personal
[x] Extintores

6. ¿A quién se le entrega la bitácora?
R= Jefe de turno / Supervisor

7- ¿Quién abre la pluma? a) El guardia (correcta) b) El chofer c) El vecino

8. ¿Qué horario tiene la caseta?
\u00b7\t7:00 a 19:00 ✔
\u00b7\t24 horas
\u00b7\t911: emergencias`;
  assert.deepEqual(read(text), [
    "única: ¿Qué debe hacer el guardia al recibir el turno? | *Firmar la bitácora y revisar el equipo | Irse a su puesto sin hablar con nadie",
    "única: ¿Cuál es el número de emergencias? | 066 | *911 | 060",
    "verdad: El guardia puede abandonar su puesto si nadie lo ve. | Verdadero | *Falso",
    "hueco: Complete: El reporte se entrega al ___ de turno. | *supervisor",
    "varias: ¿Qué revisa en un rondín? (marque todas) | *Puertas | Su teléfono personal | *Extintores",
    "corta: ¿A quién se le entrega la bitácora? | *Jefe de turno | *Supervisor",
    "única: ¿Quién abre la pluma? | *El guardia | El chofer | El vecino",
    "única: ¿Qué horario tiene la caseta? | *7:00 a 19:00 | 24 horas | 911: emergencias"
  ]);
});

test("varios mensajes de un chat, con sus fechas, sus nombres y sus avisos", () => {
  const text = `[10:15 a. m., 12/3/2026] Ing. Prueba: 1- Que clave se usa para enterado?
a- 10-4 ✅
b- 10-7
[10:16 a. m., 12/3/2026] Ing. Prueba: <Multimedia omitido>
[10:18 a. m., 12/3/2026] Ing. Prueba: 2- El radio se puede prestar
R: Falso
12/03/26, 10:20 - Ing. Prueba: 3. *¿Dónde está el botiquín?*
12/03/26, 10:21 - Ing. Prueba: a) En la caseta *
12/03/26, 10:21 - Ing. Prueba: b) En el comedor
4️⃣ ¿Qué haces primero?
✅ Avisar
❌ Correr`;
  assert.deepEqual(read(text), [
    "única: Que clave se usa para enterado? | *10-4 | 10-7",
    "verdad: El radio se puede prestar | Verdadero | *Falso",
    "única: ¿Dónde está el botiquín? | *En la caseta | En el comedor",
    "única: ¿Qué haces primero? | *Avisar | Correr"
  ]);
});

test("las respuestas pueden venir todas juntas al final", () => {
  const questions = `1. ¿Cada cuánto se hace un rondín?
a) Cada hora
b) Cada semana
2. ¿Qué se anota?
a) La hora
b) El clima
c) La placa
3. La bitácora se puede tachar.
4. ¿Con qué clave pides apoyo?`;
  const expected = [
    "única: ¿Cada cuánto se hace un rondín? | *Cada hora | Cada semana",
    "varias: ¿Qué se anota? | *La hora | El clima | *La placa",
    "verdad: La bitácora se puede tachar. | Verdadero | *Falso",
    "corta: ¿Con qué clave pides apoyo? | *10-13"
  ];
  assert.deepEqual(read(`${questions}\n\nRESPUESTAS\n1. a\n2. a y c\n3. F\n4. 10-13`), expected);
  assert.deepEqual(read(`${questions}\n\nClave de respuestas:\n1) a) Cada hora\n2) a, c\n3) Falso\n4) 10-13`), expected);
});

test("verdadero o falso, como lo escribe cada quien", () => {
  const text = `VERDADERO O FALSO
1. El guardia puede dormir en su turno. F
2. (V) El radio se usa para emergencias.
3. El uniforme debe estar limpio. (Verdadero)
4. El arma se presta al compañero. R: Falso
5. ¿Verdadero o falso? El extintor se revisa cada mes. R: Verdadero
6. El guardia firma por otros. V ( ) F (x)
7. ____ Se puede fumar en la caseta. Respuesta: F, porque está prohibido.`;
  assert.deepEqual(read(text), [
    "verdad: El guardia puede dormir en su turno. | Verdadero | *Falso",
    "verdad: El radio se usa para emergencias. | *Verdadero | Falso",
    "verdad: El uniforme debe estar limpio. | *Verdadero | Falso",
    "verdad: El arma se presta al compañero. | Verdadero | *Falso",
    "verdad: El extintor se revisa cada mes. | *Verdadero | Falso",
    "verdad: El guardia firma por otros. | Verdadero | *Falso",
    "verdad: Se puede fumar en la caseta. | Verdadero | *Falso | explica: porque está prohibido."
  ]);
});

test("temas, explicaciones y huecos, también en renglones partidos o a doble espacio", () => {
  const split = `Tema: Radio
1. Llega una persona sin cita y pide
entrar a la planta. ¿Qué haces
primero?
a) Le pides que espere y avisas al
supervisor de turno
b) La dejas pasar
Correcta: a
Explicación: Nadie entra
sin autorización.
Tema: Bitácora
2. El guardia entrega su _____ y su _____ al terminar.
Respuesta: radio, gafete`;
  assert.deepEqual(read(split), [
    "única: Llega una persona sin cita y pide entrar a la planta. ¿Qué haces primero? | *Le pides que espere y avisas al supervisor de turno | La dejas pasar | tema: Radio | explica: Nadie entra sin autorización.",
    "hueco: El guardia entrega su ___ y su ___ al terminar. | *radio | *gafete | tema: Bitácora"
  ]);

  const topicAfter = "1. ¿Qué es 10-4?\na) Enterado\nb) Apoyo\nLa respuesta correcta es la a.\nTema: Radio\n2. ¿Quién firma?\nR: El que recibe\nTema: Bitácora";
  assert.deepEqual(read(topicAfter), [
    "única: ¿Qué es 10-4? | *Enterado | Apoyo | tema: Radio",
    "corta: ¿Quién firma? | *El que recibe | tema: Bitácora"
  ]);

  const doubled = "1. ¿Qué haces si se va la luz?\n\na) Prender la planta\n\nb) Avisar al supervisor *\n\n2. ¿Quién abre?\n\na) El guardia *\n\nb) Nadie";
  assert.deepEqual(read(doubled), [
    "única: ¿Qué haces si se va la luz? | Prender la planta | *Avisar al supervisor",
    "única: ¿Quién abre? | *El guardia | Nadie"
  ]);

  const withoutNumbers = `## Control de accesos

**¿Qué pides a una visita?**

- [ ] Dinero
- [x] Identificación

¿Quién autoriza la entrada?
El guardia
El cliente ✅`;
  assert.deepEqual(read(withoutNumbers), [
    "única: ¿Qué pides a una visita? | Dinero | *Identificación",
    "única: ¿Quién autoriza la entrada? | El guardia | *El cliente"
  ]);
});

test("lo que falta se dice y nunca se inventa una respuesta", () => {
  const text = `1. ¿Qué haces primero?
a) Correr
b) Avisar
2. ¿Quién es tu jefe directo?
3. El guardia puede dormir. (V/F)
4. El guardia lleva su ____ y su ____.
R: gafete`;
  assert.deepEqual(read(text), [
    "única: ¿Qué haces primero? | Correr | Avisar | falta: Marca cuál es la respuesta correcta.",
    "corta: ¿Quién es tu jefe directo? | falta: Escribe al menos una respuesta que se acepte.",
    "verdad: El guardia puede dormir. | Verdadero | Falso | falta: Marca cuál es la respuesta correcta.",
    "hueco: El guardia lleva su ___ y su ___. | *gafete | falta: Tiene 2 espacios y 1 respuesta: tiene que haber una por espacio."
  ]);
  assert.deepEqual(read("Buenos días a todos.\nMañana hay junta a las 9:00 en la oficina."), []);
  assert.deepEqual(read(" \n\t\n"), []);
});

test("un manual pegado completo no se cuela en las preguntas ni atora la plataforma", { timeout: 10_000 }, () => {
  const manual = "El guardia llega quince minutos antes y firma la bitácora con letra clara.\n".repeat(400);
  assert.deepEqual(read(`MANUAL\n${manual}¿Qué se firma?\na) La bitácora *\nb) Un cheque`), [
    "única: ¿Qué se firma? | *La bitácora | Un cheque"
  ]);
  for (const line of ["a", "¿b?", "a) b", "( ) ", "1. a", "R: d", "1 a, 2 b", "[", "- ¿c?"]) {
    readQuestions(`1. x\n${`${line}\n`.repeat(100_000 / (line.length + 1))}`);
    readQuestions(line.repeat(100_000 / line.length));
  }
  for (const mark of ["<- ", "✅ ", "(x) ", "[correcta "]) {
    readQuestions(`1. x${mark.repeat(3990 / mark.length)}!\n`.repeat(25));
  }
});
