/** El horario en que no suena el teléfono, en la hora del centro de México. */
import type { OrgSettings } from "@/lib/contract";
import { fromMinuteField, timeText, toMinuteField } from "@/lib/format";

/** 7 se lee "7:00 a.m." */
export const hourText = (hour: number) => timeText(fromMinuteField(`2026-01-01T${String(hour).padStart(2, "0")}:00`) ?? "");

/** Si a esta hora se guardan los avisos. Con la misma hora de principio y de fin no hay silencio. */
export function isQuiet({ enabled, from, to }: OrgSettings["quietHours"], now = new Date()): boolean {
  const hour = Number(toMinuteField(now.toISOString()).slice(11, 13));
  return enabled && (from < to ? hour >= from && hour < to : from > to && (hour >= from || hour < to));
}
