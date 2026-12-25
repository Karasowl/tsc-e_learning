/**
 * La app como queda instalada en un teléfono. Es la única prueba que usa la web ya compilada, porque
 * lo que la abre sin señal solo existe ahí.
 */
import type { Page } from "@playwright/test";
import type { NoticesPage } from "../apps/api/src/contract";
import { expect, keepSession, settled, test } from "./support";

/** Ya puede abrirse sin señal: el teléfono guardó la app. */
async function stored(page: Page) {
  await page.evaluate(async () => {
    await navigator.serviceWorker.ready;
    if (!navigator.serviceWorker.controller) {
      await new Promise((resolve) => navigator.serviceWorker.addEventListener("controllerchange", resolve, { once: true }));
    }
  });
}

/** Como si se acabara de publicar otra versión y la app preguntara si hay algo nuevo. */
async function publish(page: Page, version: string) {
  await page.context().addCookies([{ name: "otra_version", value: version, url: new URL(page.url()).origin }]);
  await page.evaluate(async () => (await navigator.serviceWorker.ready).update());
}

const savedVersions = (page: Page) => page.evaluate(() => caches.keys());

/** Manda un aviso como lo mandaría el servicio del teléfono. */
async function push(page: Page, notice: object) {
  const chrome = await page.context().newCDPSession(page);
  // Hay que esperar a que esté activo: un aviso que llega antes se pierde sin decir nada.
  const found = new Promise<string>((resolve) =>
    chrome.on("ServiceWorker.workerVersionUpdated", ({ versions }) => {
      const ready = versions.find((version) => version.status === "activated");
      if (ready) {
        resolve(ready.registrationId);
      }
    })
  );
  await chrome.send("ServiceWorker.enable");
  await chrome.send("ServiceWorker.deliverPushMessage", { origin: new URL(page.url()).origin, registrationId: await found, data: JSON.stringify(notice) });
}

test("se puede instalar en el teléfono", async ({ page, context }) => {
  await page.goto("/entrar");
  await stored(page);
  const chrome = await context.newCDPSession(page);
  const { installabilityErrors } = await chrome.send("Page.getInstallabilityErrors");
  // Las pruebas corren en una ventana privada, donde nunca se puede instalar.
  expect(installabilityErrors.filter(({ errorId }) => errorId !== "in-incognito")).toEqual([]);
  const { errors, data } = await chrome.send("Page.getAppManifest");
  expect(errors).toEqual([]);
  // Las capturas miden lo que dicen. Con otra medida, el teléfono no las enseña.
  const { screenshots } = JSON.parse(data!) as { screenshots: Array<{ src: string; sizes: string }> };
  const sizes = await page.evaluate(
    (list) =>
      Promise.all(
        list.map(async (src) => {
          const picture = await createImageBitmap(await (await fetch(src)).blob());
          return `${picture.width}x${picture.height}`;
        })
      ),
    screenshots.map(({ src }) => src)
  );
  expect(sizes).toEqual(screenshots.map((item) => item.sizes));
});

test("abre sin señal con lo último que se vio", async ({ page, enter, api }) => {
  const course = await api.newCourse();
  const guard = await api.newPerson({ courseIds: [course.id] });
  await enter(guard, `/cursos/${course.id}`);
  await stored(page);
  // Con calma trae las pantallas que no se han abierto.
  await page.waitForTimeout(6000);
  await page.context().setOffline(true);
  await page.reload();
  await expect(page.getByText("Sin conexión.")).toBeVisible();
  await expect(page.getByRole("heading", { name: course.title })).toBeVisible();
  await page.getByRole("link", { name: "Avance" }).click();
  await expect(page).toHaveTitle(/crecimiento/i);
  await page.context().setOffline(false);
  await expect(page.getByText("Sin conexión.")).toBeHidden({ timeout: 20_000 });
});

test("una versión nueva espera a que la persona la ponga y no interrumpe un examen", async ({ page, enter, api }) => {
  const course = await api.newCourse();
  const guard = await api.newPerson({ courseIds: [course.id] });
  await api.finishLessons(guard, course);
  await enter(guard, `/cursos/${course.id}`);
  await stored(page);
  expect(await savedVersions(page)).toEqual(["tsc-app-primera"]);

  await publish(page, "siguiente");
  const strip = page.getByText("Hay una versión nueva de la app.");
  await expect(strip).toBeVisible();

  await page.getByRole("link", { name: "Presentar el examen" }).click();
  await page.getByRole("button", { name: "Comenzar" }).click();
  await expect(page.getByRole("timer")).toBeVisible();
  await expect(strip).toBeHidden();
  await page.goBack();
  await page.getByRole("dialog").getByRole("button", { name: "Salir del examen" }).click();
  await expect(strip).toBeVisible();

  await Promise.all([page.waitForEvent("load"), page.getByRole("button", { name: "Actualizar" }).click()]);
  await settled(page);
  await expect(strip).toBeHidden();
  expect(await savedVersions(page)).toEqual(["tsc-app-siguiente"]);
});

test("un aviso en el teléfono abre lo que dice", async ({ page, context, enter, api, baseURL }) => {
  await context.grantPermissions(["notifications"], { origin: baseURL! });
  const course = await api.newCourse();
  const guard = await api.newPerson({ courseIds: [course.id] });
  const notices = async () => (await api.as(guard).get<NoticesPage>("/me/notices")).items;
  const isRead = async (wanted: string) => (await notices()).find((notice) => notice.id === wanted)?.read;
  const [{ id } = { id: "" }] = await notices();
  await enter(guard, "/inicio");
  await stored(page);
  await push(page, { id, reads: id, title: "Tienes un curso nuevo", body: "Vence en 15 días.", href: "/constancias" });
  const shown = () =>
    page.evaluate(async () => {
      const [notice] = await (await navigator.serviceWorker.ready).getNotifications();
      return notice ? { title: notice.title, body: notice.body, tag: notice.tag } : null;
    });
  await expect.poll(shown).toEqual({ title: "Tienes un curso nuevo", body: "Vence en 15 días.", tag: id });
  // El navegador de las pruebas no enseña avisos que se puedan tocar: el toque se simula adentro.
  await context.serviceWorkers()[0]!.evaluate(async () => {
    type Scope = { registration: ServiceWorkerRegistration; NotificationEvent: new (type: string, init: object) => Event; dispatchEvent(event: Event): void };
    const worker = self as unknown as Scope;
    const [notification] = await worker.registration.getNotifications();
    const click = new worker.NotificationEvent("notificationclick", { notification });
    worker.dispatchEvent(Object.assign(click, { waitUntil: () => {} }));
  });
  await expect(page).toHaveURL(/\/constancias$/);
  // Tocarlo ya es haberlo leído, también cuando la app estaba cerrada y se abre desde el aviso.
  await expect.poll(() => isRead(id)).toBe(true);
  const other = await api.newCourse();
  await api.as("admin").post("/assignments", { courseIds: [other.id], userIds: [guard.id] });
  const [last = { id: "" }] = await notices();
  await page.goto(`/cursos#aviso=${last.id}`);
  await expect(page).toHaveURL(/\/cursos$/);
  expect(last.id).not.toBe(id);
  await expect.poll(() => isRead(last.id)).toBe(true);
});

test("en un teléfono compartido no queda nada de quien salió", async ({ page, context, api }) => {
  const course = await api.newCourse();
  const guard = await api.newPerson({ courseIds: [course.id] });
  await keepSession(context, guard.session);
  await page.goto(`/cursos/${course.id}`);
  await settled(page);
  await stored(page);
  await page.evaluate(() => document.dispatchEvent(new Event("visibilitychange")));
  await page.getByRole("button", { name: /cuenta/i }).click();
  await page.getByRole("menuitem", { name: "Salir" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Salir" }).click();
  await expect(page).toHaveURL(/\/entrar/);
  const left = await page.evaluate(async (title) => {
    const saved = JSON.stringify(Object.entries(localStorage)) + JSON.stringify(Object.entries(sessionStorage));
    const files: string[] = [];
    for (const name of await caches.keys()) {
      for (const request of await (await caches.open(name)).keys()) {
        files.push(request.url);
      }
    }
    return { saved: saved.includes(title), files: files.filter((url) => !url.startsWith(location.origin)) };
  }, course.title);
  expect(left).toEqual({ saved: false, files: [] });
});
