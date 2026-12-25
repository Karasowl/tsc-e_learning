/** Mover secciones y clases. Todo regresa el orden completo, que es como lo recibe la API. */

export type ModuleOrder = { id: string; lessonIds: string[] };
export type Step = 1 | -1;

/** Un lugar arriba o abajo. En la orilla pasa a la sección de al lado. */
export function moveLesson(order: ModuleOrder[], lessonId: string, step: Step): ModuleOrder[] {
  const at = order.findIndex((module) => module.lessonIds.includes(lessonId));
  const from = order[at];
  if (!from) {
    return order;
  }
  const place = from.lessonIds.indexOf(lessonId) + step;
  const rest = from.lessonIds.filter((id) => id !== lessonId);
  if (place >= 0 && place < from.lessonIds.length) {
    rest.splice(place, 0, lessonId);
    return order.map((module) => (module === from ? { ...module, lessonIds: rest } : module));
  }
  const to = order[at + step];
  return to
    ? order.map((module) =>
        module === from
          ? { ...module, lessonIds: rest }
          : module === to
            ? { ...module, lessonIds: step === 1 ? [lessonId, ...module.lessonIds] : [...module.lessonIds, lessonId] }
            : module
      )
    : order;
}

/** Al final de otra sección. */
export const sendLesson = (order: ModuleOrder[], lessonId: string, moduleId: string): ModuleOrder[] =>
  order.map((module) => {
    const rest = module.lessonIds.filter((id) => id !== lessonId);
    return { ...module, lessonIds: module.id === moduleId ? [...rest, lessonId] : rest };
  });

export function moveModule(order: ModuleOrder[], moduleId: string, step: Step): ModuleOrder[] {
  const at = order.findIndex((module) => module.id === moduleId);
  const moved = order[at];
  if (!moved || !order[at + step]) {
    return order;
  }
  const rest = order.filter((module) => module !== moved);
  rest.splice(at + step, 0, moved);
  return rest;
}
