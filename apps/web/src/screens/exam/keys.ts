"use client";

/**
 * El examen con teclado: las flechas cambian de pregunta, y la letra o el número de una opción
 * la escogen. Dentro de un campo las teclas son para escribir, y Enter lo suelta.
 */
import { useEffect, useRef } from "react";
import type { ExamAnswer, ExamQuestion } from "@/lib/contract";

const isWriting = (target: EventTarget | null) =>
  target instanceof HTMLSelectElement || (target instanceof HTMLInputElement && target.type !== "radio" && target.type !== "checkbox");

export function useExamKeys(active: boolean, onStep: (by: 1 | -1) => void, onOption: (index: number) => void) {
  const latest = useRef({ onStep, onOption });
  latest.current = { onStep, onOption };
  useEffect(() => {
    if (!active) {
      return;
    }
    const onKey = (event: KeyboardEvent) => {
      const { key, target } = event;
      if (event.ctrlKey || event.metaKey || event.altKey || document.querySelector("dialog[open]")) {
        return;
      }
      if (isWriting(target)) {
        if (key === "Enter" && target instanceof HTMLInputElement) {
          target.blur();
        }
        return;
      }
      const option = /^[1-9]$/.test(key) ? Number(key) - 1 : key.length === 1 ? "abcdefghi".indexOf(key.toLowerCase()) : -1;
      if (key === "ArrowRight" || key === "ArrowLeft") {
        // Sobre una opción, el navegador usaría la flecha para cambiar la respuesta.
        event.preventDefault();
        latest.current.onStep(key === "ArrowRight" ? 1 : -1);
      } else if (option >= 0) {
        latest.current.onOption(option);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [active]);
}

/** La respuesta al escoger esa opción con el teclado. Null: esta pregunta no se contesta así. */
export function pickOption(question: ExamQuestion, answer: ExamAnswer | undefined, index: number): ExamAnswer | null {
  const option = question.options[index]?.id;
  if (!option) {
    return null;
  }
  switch (question.type) {
    case "SINGLE_CHOICE":
    case "TRUE_FALSE":
      return { questionId: question.id, selectedOptionIds: [option] };
    case "MULTIPLE_CHOICE": {
      const chosen = answer?.selectedOptionIds ?? [];
      return { questionId: question.id, selectedOptionIds: chosen.includes(option) ? chosen.filter((id) => id !== option) : [...chosen, option] };
    }
    default:
      return null;
  }
}
