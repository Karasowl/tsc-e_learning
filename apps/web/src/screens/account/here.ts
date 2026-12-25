"use client";

import { useMedia } from "@/lib/hooks";

/** Cómo se le dice al aparato donde se está leyendo. */
export const useHere = () => (useMedia("(pointer: fine)") ? "esta computadora" : "este teléfono");
