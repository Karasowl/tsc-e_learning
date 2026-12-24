/**
 * Trabajo pesado de uno en uno dentro de esta API. Cada llamada espera a que termine la
 * anterior, también si falló, y así veinte a la vez tardan más pero no acaban con la memoria.
 */
export function oneByOne(): <T>(work: () => Promise<T>) => Promise<T> {
  let last: Promise<unknown> = Promise.resolve();
  return (work) => {
    const mine = last.then(work);
    last = mine.catch(() => undefined);
    return mine;
  };
}
