import assert from "node:assert/strict";
import { test } from "node:test";
import { generateVAPIDKeys } from "web-push";
import type { Notice } from "../contract.js";
import { setConfig } from "../lib/config.js";
import { notify } from "../lib/notify.js";
import { deliverPushes } from "../lib/push.js";
import { fromLocal } from "../lib/time.js";
import { fakePushServices } from "../test/fake-push.js";
import { startApp, type TestUser } from "../test/harness.js";

const NIGHT = fromLocal(2026, 12, 23, 23);
const MORNING = fromLocal(2026, 12, 24, 7, 1);

const app = await startApp();
if (app) {
  const { prisma } = app;
  const network = fakePushServices();
  const remove = (user: TestUser, endpoint: string) =>
    app.server.inject({
      method: "DELETE",
      url: "/push/subscriptions",
      headers: { authorization: `Bearer ${user.token}` },
      payload: { endpoint }
    });

  test("la bandeja va de lo nuevo a lo viejo y cada quien marca solo lo suyo", async () => {
    const [ana, beto] = [await app.user({ name: "Ana" }), await app.user({ name: "Beto" })];
    const at = (minute: number) => fromLocal(2026, 12, 23, 9, minute);
    for (const minute of [1, 2, 3]) {
      await notify(prisma, { userIds: [ana.id], kind: "DEADLINE", title: `Aviso ${minute}`, href: "/cursos", now: at(minute) });
    }
    // Cuatro del mismo instante: el orden tiene que ser el mismo en todas las páginas.
    await prisma.notification.createMany({
      data: [1, 2, 3, 4].map((n) => ({ userId: ana.id, kind: "ANNOUNCEMENT", title: `Junto ${n}`, linkType: "announcement", linkId: "viejo", createdAt: at(4) }))
    });
    await prisma.notification.create({ data: { userId: ana.id, kind: "ALGO_VIEJO", title: "Antiguo", createdAt: at(0) } });
    await notify(prisma, { userIds: [beto.id], kind: "SYSTEM", title: "De Beto", now: at(5) });

    const first = await app.as(ana).get("/me/notices?pageSize=3");
    assert.equal(first.status, 200);
    assert.deepEqual([first.body.total, first.body.unread, first.body.page, first.body.pageSize], [8, 8, 1, 3]);
    const pages: Notice[] = first.body.items;
    for (const page of [2, 3, 4]) {
      pages.push(...(await app.as(ana).get(`/me/notices?pageSize=3&page=${page}`)).body.items);
    }
    assert.equal(new Set(pages.map((notice) => notice.id)).size, 8);
    assert.deepEqual(pages.slice(4).map((notice) => notice.title), ["Aviso 3", "Aviso 2", "Aviso 1", "Antiguo"]);
    // Los de antes no guardaban a dónde llevan, y un tipo que ya no existe no rompe la pantalla.
    assert.equal(pages[0]!.href, "/avisos?anuncio=viejo");
    assert.deepEqual([pages[7]!.kind, pages[7]!.href, pages[7]!.read], ["SYSTEM", null, false]);

    const others = (await app.as(beto).get("/me/notices")).body.items[0].id;
    const mark = () => app.as(ana).post("/me/notices/read", { ids: [pages[0]!.id, others, "no-existe"] });
    assert.deepEqual((await mark()).body, { unread: 7 });
    assert.deepEqual((await mark()).body, { unread: 7 });
    assert.equal((await app.as(beto).get("/me/notices")).body.unread, 1);
    assert.deepEqual((await app.as(ana).post("/me/notices/read", { ids: [] })).body, { unread: 7 });
    assert.deepEqual((await app.as(ana).post("/me/notices/read")).body, { unread: 0 });
    assert.equal((await app.as(ana).get("/me/notices")).body.items.every((notice: Notice) => notice.read), true);
  });

  test("lo silenciado ya no suena, pero se sigue viendo en la app", async () => {
    setConfig({ ...app.config, push: { ...generateVAPIDKeys(), subject: "https://capacitacion.prueba" } });
    const ana = await app.user();
    const phone = network.phone();
    await app.as(ana).post("/push/subscriptions", phone.subscription);
    assert.deepEqual((await app.as(ana).get("/me/notice-prefs")).body, { mutedKinds: [], email: true });
    assert.equal((await app.as(ana).put("/me/notice-prefs", { mutedKinds: ["TODO"], email: true })).status, 400);

    const tell = (kind: "ENROLLMENT" | "EXAM") =>
      notify(prisma, { userIds: [ana.id], kind, title: `De ${kind}`, push: true, now: NIGHT });
    await tell("ENROLLMENT");
    const saved = await app.as(ana).put("/me/notice-prefs", { mutedKinds: ["ENROLLMENT", "ENROLLMENT"], email: false });
    assert.deepEqual(saved.body, { mutedKinds: ["ENROLLMENT"], email: false });
    assert.deepEqual((await app.as(ana).get("/me/notice-prefs")).body, saved.body);
    await tell("ENROLLMENT");
    await tell("EXAM");

    await deliverPushes(MORNING);
    assert.deepEqual(phone.rang.map((message) => message.title), ["De EXAM"]);
    assert.equal((await app.as(ana).get("/me/notices")).body.total, 3);
  });

  test("los avisos de un teléfono son de quien tiene ahí la sesión abierta", async () => {
    const [ana, beto] = [await app.user(), await app.user()];
    const { subscription } = network.phone();
    const owner = async () =>
      (await prisma.pushSubscription.findUnique({ where: { endpoint: subscription.endpoint } }))?.userId ?? null;

    for (const endpoint of ["http://fcm.googleapis.com/x", "https://10.0.0.8/x", "https://api:4000/x", "https://ejemplo.com/x"]) {
      const response = await app.as(ana).post("/push/subscriptions", { ...subscription, endpoint });
      assert.equal(response.status, 400);
      assert.match(response.body.fields.endpoint, /Este navegador no puede recibir avisos/);
    }
    assert.equal((await app.as(ana).post("/push/subscriptions", { ...subscription, keys: { p256dh: "abc", auth: "abc" } })).status, 400);
    assert.equal((await remove(ana, "")).statusCode, 200);

    const twice = await Promise.all([1, 2].map(() => app.as(ana).post("/push/subscriptions", subscription)));
    assert.deepEqual(twice.map((response) => response.body), [{ ok: true }, { ok: true }]);
    assert.equal(await owner(), ana.id);
    // En la caseta entra otra persona con el mismo teléfono.
    await app.as(beto).post("/push/subscriptions", subscription);
    assert.equal(await owner(), beto.id);
    assert.equal(await prisma.pushSubscription.count({ where: { userId: ana.id } }), 0);
    assert.deepEqual((await remove(ana, subscription.endpoint)).json(), { ok: true });
    assert.equal(await owner(), beto.id);
    assert.deepEqual((await remove(beto, subscription.endpoint)).json(), { ok: true });
    assert.equal(await owner(), null);

    const phones = Array.from({ length: 12 }, () => network.phone());
    for (const phone of phones) {
      assert.equal((await app.as(ana).post("/push/subscriptions", phone.subscription)).status, 200);
    }
    const kept = await prisma.pushSubscription.findMany({ where: { userId: ana.id }, select: { endpoint: true } });
    assert.deepEqual(
      new Set(kept.map((row) => row.endpoint)),
      new Set(phones.slice(2).map((phone) => phone.subscription.endpoint))
    );
  });

  test("el aviso de prueba suena solo en los teléfonos de quien lo pide, y sin abusar", async () => {
    setConfig(app.config);
    const [ana, beto] = [await app.user(), await app.user()];
    const [mine, old, other] = [network.phone(), network.phone(), network.phone()];
    await app.as(ana).post("/push/subscriptions", mine.subscription);
    await app.as(ana).post("/push/subscriptions", old.subscription);
    await app.as(beto).post("/push/subscriptions", other.subscription);
    old.answer = 410;
    assert.deepEqual((await app.as(ana).get("/push/key")).body, { key: null });
    assert.deepEqual((await app.as(ana).post("/push/test")).body, { sent: 0 });

    const push = { ...generateVAPIDKeys(), subject: "https://capacitacion.prueba" };
    setConfig({ ...app.config, push });
    assert.deepEqual((await app.as(ana).get("/push/key")).body, { key: push.publicKey });
    assert.deepEqual((await app.as(ana).post("/push/test")).body, { sent: 1 });
    assert.equal(mine.rang[0]!.title, "Los avisos ya funcionan");
    assert.equal(other.calls, 0);
    assert.equal(await prisma.pushSubscription.count({ where: { userId: ana.id } }), 1);
    await app.as(ana).post("/push/test");
    const tooMany = await app.as(ana).post("/push/test");
    assert.equal(tooMany.status, 429);
    assert.match(tooMany.body.error, /Espera un minuto/);
    assert.equal(mine.rang.length, 2);
    assert.equal((await app.as(beto).post("/push/test")).status, 200);
  });
}
