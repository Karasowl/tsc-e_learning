"use client";

/**
 * La hoja del examen que la persona tiene abierto. La que trae este teléfono se usa al momento,
 * aunque no haya señal, y si TSC dice que el intento abierto es otro se cambia a ese.
 */
import { useEffect, useState } from "react";
import type { ExamAttempt, ExamIntro } from "@/lib/contract";
import { useApi, type Loadable } from "@/lib/data";
import { useMe } from "@/lib/session";
import { findSheet, startSheet } from "./sheet";

export function useOpenSheet(quizId: string, intro: Loadable<ExamIntro>) {
  const me = useMe();
  const [sheet, setSheet] = useState(() => findSheet(me.id, quizId));
  // Solo cuenta lo que TSC acaba de decir. Lo de hace rato puede ser de otro intento.
  const fresh = intro.refreshing || intro.problem ? undefined : intro.data;
  const openId = fresh?.openAttemptId;
  const attempt = useApi<ExamAttempt>(openId && openId !== sheet?.id ? `/quizzes/attempts/${openId}` : null);
  const paper = attempt.refreshing || attempt.problem ? undefined : attempt.data;
  useEffect(() => {
    if (paper) {
      setSheet(startSheet(me.id, paper));
    }
  }, [paper, me.id]);
  return { sheet, attempt, fresh };
}
