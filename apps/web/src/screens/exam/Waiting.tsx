"use client";

/** Una pantalla del examen mientras carga, o si no se pudo: siempre con su título y por dónde regresar. */
import type { ApiProblem } from "@/lib/api";
import { useMe } from "@/lib/session";
import { homeOf } from "@/routes";
import { Bones, ErrorState, Page, PageHeader } from "@/ui";

export function Waiting({ title, problem, onRetry, busy }: { title: string; problem: ApiProblem | undefined; onRetry: () => void; busy: boolean }) {
  const me = useMe();
  return (
    <Page>
      <PageHeader title={title} back={{ href: homeOf(me), label: "Inicio" }} />
      {problem ? <ErrorState problem={problem} onRetry={onRetry} busy={busy} /> : <Bones />}
    </Page>
  );
}
