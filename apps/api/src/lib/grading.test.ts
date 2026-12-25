import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { gradeQuizSubmission, type GradingQuestion } from "./grading.js";

const questions: GradingQuestion[] = [
  {
    id: "q1",
    type: "TRUE_FALSE",
    points: 1,
    options: [
      { id: "true", label: "Verdadero", value: "Verdadero", gapMatch: null, isCorrect: true, position: 0 },
      { id: "false", label: "Falso", value: "Falso", gapMatch: null, isCorrect: false, position: 1 }
    ]
  },
  {
    id: "q2",
    type: "MULTIPLE_CHOICE",
    points: 2,
    options: [
      { id: "a", label: "A", value: "A", gapMatch: null, isCorrect: true, position: 0 },
      { id: "b", label: "B", value: "B", gapMatch: null, isCorrect: true, position: 1 },
      { id: "c", label: "C", value: "C", gapMatch: null, isCorrect: false, position: 2 }
    ]
  },
  {
    id: "q3",
    type: "FILL_IN_THE_BLANK",
    points: 1,
    options: [
      { id: "gap", label: "Proteccion", value: "Proteccion", gapMatch: "Proteccion", isCorrect: true, position: 0 }
    ]
  }
];

const matchingQuestion: GradingQuestion = {
  id: "qm",
  type: "MATCHING",
  points: 2,
  options: [
    { id: "m1", label: "", value: "Perro", gapMatch: "Dog", isCorrect: true, position: 0 },
    { id: "m2", label: "", value: "Gato", gapMatch: "Cat", isCorrect: true, position: 1 }
  ]
};

const orderingQuestion: GradingQuestion = {
  id: "qo",
  type: "ORDERING",
  points: 3,
  options: [
    { id: "o1", label: "", value: "Uno", gapMatch: null, isCorrect: false, position: 0 },
    { id: "o2", label: "", value: "Dos", gapMatch: null, isCorrect: false, position: 1 },
    { id: "o3", label: "", value: "Tres", gapMatch: null, isCorrect: false, position: 2 }
  ]
};

describe("quiz grading", () => {
  it("grades true/false, exact multiple-choice sets, and fill-in-the-blank text", () => {
    const result = gradeQuizSubmission(questions, [
      { questionId: "q1", selectedOptionIds: ["true"] },
      { questionId: "q2", selectedOptionIds: ["b", "a"] },
      { questionId: "q3", text: "protección" }
    ]);

    assert.equal(result.totalMarks, 4);
    assert.equal(result.earnedMarks, 4);
    assert.equal(result.scorePercent, 100);
    assert.equal(result.totalAnsweredQuestions, 3);
  });

  it("requires exact option sets for multiple-choice answers", () => {
    const result = gradeQuizSubmission(questions, [{ questionId: "q2", selectedOptionIds: ["a"] }]);

    assert.equal(result.earnedMarks, 0);
    assert.equal(result.results.find((item) => item.questionId === "q2")?.isCorrect, false);
  });

  it("grades matching questions by pair value", () => {
    const ok = gradeQuizSubmission([matchingQuestion], [
      { questionId: "qm", matches: [{ optionId: "m1", value: "dog" }, { optionId: "m2", value: "Cat" }] }
    ]);
    assert.equal(ok.earnedMarks, 2);
    assert.equal(ok.totalAnsweredQuestions, 1);

    const wrong = gradeQuizSubmission([matchingQuestion], [
      { questionId: "qm", matches: [{ optionId: "m1", value: "Cat" }, { optionId: "m2", value: "Dog" }] }
    ]);
    assert.equal(wrong.earnedMarks, 0);
  });

  it("grades ordering questions by submitted order", () => {
    const ok = gradeQuizSubmission([orderingQuestion], [
      { questionId: "qo", selectedOptionIds: ["o1", "o2", "o3"] }
    ]);
    assert.equal(ok.earnedMarks, 3);

    const wrong = gradeQuizSubmission([orderingQuestion], [
      { questionId: "qo", selectedOptionIds: ["o2", "o1", "o3"] }
    ]);
    assert.equal(wrong.earnedMarks, 0);
  });

  it("excludes an inherited OPEN_ENDED question from totalMarks so it cannot block passing", () => {
    const withOpenEnded: GradingQuestion[] = [
      {
        id: "closed",
        type: "TRUE_FALSE",
        points: 1,
        options: [
          { id: "t", label: "Verdadero", value: "Verdadero", gapMatch: null, isCorrect: true, position: 0 },
          { id: "f", label: "Falso", value: "Falso", gapMatch: null, isCorrect: false, position: 1 }
        ]
      },
      // A legacy/imported open-ended question that can't be auto-graded.
      { id: "legacy-open", type: "OPEN_ENDED", points: 3, options: [] }
    ];

    const result = gradeQuizSubmission(withOpenEnded, [{ questionId: "closed", selectedOptionIds: ["t"] }]);

    // The 3-point OPEN_ENDED is out of the denominator, so answering the gradable
    // question correctly is a perfect 100% — the inherited question can't hold a
    // student below the passing threshold.
    assert.equal(result.totalMarks, 1);
    assert.equal(result.earnedMarks, 1);
    assert.equal(result.scorePercent, 100);
  });

  it("no reprueba por acentos, mayusculas, dobles espacios ni el punto final", () => {
    const question: GradingQuestion = {
      id: "t",
      type: "SHORT_TEXT",
      points: 1,
      options: [{ id: "t1", label: "Vía de evacuación", value: "Vía de evacuación", gapMatch: null, isCorrect: true, position: 0 }]
    };
    const correct = (text: string) => gradeQuizSubmission([question], [{ questionId: "t", text }]).results[0]!.isCorrect;
    assert.equal(correct("  via   de EVACUACION. "), true);
    assert.equal(correct("¿Vía de evacuación?"), true);
    assert.equal(correct("vía de escape"), false);
    assert.equal(correct("   "), false);
  });

  it("califica cada hueco en su lugar y acepta sus formas validas", () => {
    const question: GradingQuestion = {
      id: "g",
      type: "FILL_IN_THE_BLANK",
      points: 2,
      gaps: 2,
      options: [
        { id: "g1", label: "bitácora / libro de novedades", value: "", gapMatch: null, isCorrect: true, position: 1 },
        { id: "g2", label: "una hora / 60 minutos", value: "", gapMatch: null, isCorrect: true, position: 2 }
      ]
    };
    const correct = (texts: string[]) => gradeQuizSubmission([question], [{ questionId: "g", texts }]).results[0]!.isCorrect;
    assert.equal(correct(["Bitacora", "60 minutos"]), true);
    assert.equal(correct(["libro de novedades", "Una hora"]), true);
    assert.equal(correct(["una hora", "bitácora"]), false);
    assert.equal(correct(["bitácora"]), false);
    assert.equal(correct(["bitácora", ""]), false);
  });

  it("una pregunta sin respuesta correcta definida no regala puntos", () => {
    const broken: GradingQuestion = {
      id: "b",
      type: "MULTIPLE_CHOICE",
      points: 1,
      options: [{ id: "b1", label: "A", value: "A", gapMatch: null, isCorrect: false, position: 0 }]
    };
    const blank = gradeQuizSubmission([broken], []);
    assert.equal(blank.results[0]!.isCorrect, false);
    assert.equal(blank.totalAnsweredQuestions, 0);
  });
});
