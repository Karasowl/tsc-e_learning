import assert from "node:assert/strict";
import { test } from "node:test";
import { generateVAPIDKeys } from "web-push";
import { fakePushServices, type FakePhone } from "../test/fake-push.js";
import { startApp, type TestUser } from "../test/harness.js";
import { setConfig } from "./config.js";
import { notify, type NoticeKind } from "./notify.js";
import { deliverPushes, isPushEndpoint, pushMessage } from "./push.js";
import { fromLocal } from "./time.js";

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
/** Mediodía en México: de noche no suena nada. */
const NOON = fromLocal(2026, 12, 23, 12);
const later = (ms: number) => new Date(NOON.getTime() + ms);

test("solo se le habla a los servicios de avisos de los navegadores", () => {
  const good = [
    "https://fcm.googleapis.com/fcm/send/abc:def",
    "https://updates.push.services.mozilla.com/wpush/v2/abc",
    "https://web.push.apple.com/abc",
    "https://wns2-bn1p.notify.windows.com/w/?token=abc"
  ];
  const bad = [
    "http://fcm.googleapis.com/fcm/send/abc",
    "https://localhost/abc",
    "https://127.0.0.1/abc",
    "https://169.254.169.254/latest/meta-data",
    "https://fcm.googleapis.com:8443/abc",
    "https://fcm.googleapis.com@10.0.0.5/abc",
    "https://fcm.googleapis.com.ejemplo.com/abc",
    "https://ejemplo.com/#.push.apple.com",
    "https://ejemplo.com/?x=.notify.windows.com",
    "https://push.apple.com.ejemplo.com/abc",
    "fcm.googleapis.com/abc",
    ""
  ];
  assert.deepEqual(good.filter((value) => !isPushEndpoint(value)), []);
  assert.deepEqual(bad.filter(isPushEndpoint), []);
});

test("varios avisos juntos se leen de un vistazo, con lo urgente primero", () => {
  const notice = (id: string, kind: NoticeKind, title: string, minute: number) => ({
    id,
    kind,
    title,
    body: `Detalle de ${title}`,
    href: `/cursos/${id}`,
    createdAt: later(minute * MINUTE)
  });
  assert.deepEqual(pushMessage([{ ...notice("a", "ENROLLMENT", "Curso nuevo: Turnos < 8 horas & relevos", 0), body: null }]), {
    id: "a",
    title: "Curso nuevo: Turnos < 8 horas & relevos",
    body: "",
    href: "/cursos/a",
    reads: "a"
  });
  const many = pushMessage([
    notice("a", "ENROLLMENT", "Curso nuevo: Bitácora", 1),
    notice("b", "CERTIFICATE", "Acreditaste Rondines", 3),
    notice("c", "SESSION", "Se canceló: Extintores", 0),
    notice("d", "ANNOUNCEMENT", "Cambio de uniforme", 2),
    notice("e", "DEADLINE", "Mañana se vence el plazo de Accesos", 2)
  ]);
  assert.deepEqual(many, {
    id: "e",
    title: "Tienes 5 avisos nuevos",
    body: "Mañana se vence el plazo de Accesos\nSe canceló: Extintores\nAcreditaste Rondines\nY 2 más",
    href: "/avisos",
    reads: null
  });
});

const app = await startApp();
if (app) {
  const { prisma } = app;
  const network = fakePushServices();
  const withKeys = () => setConfig({ ...app.config, push: { ...generateVAPIDKeys(), subject: "https://capacitacion.prueba" } });

  const phoneFor = async (user: TestUser, answer: FakePhone["answer"] = 201) => {
    const phone = network.phone();
    phone.answer = answer;
    await prisma.pushSubscription.create({
      data: { userId: user.id, endpoint: phone.subscription.endpoint, ...phone.subscription.keys }
    });
    return phone;
  };
  const tell = (user: TestUser, title: string, now = NOON, kind: NoticeKind = "ENROLLMENT") =>
    notify(prisma, { userIds: [user.id], kind, title, body: "Ya puedes empezarlo.", href: "/cursos/abc", push: true, now });
  const waiting = (user: TestUser) => prisma.notification.count({ where: { userId: user.id, pushedAt: null, pushAt: { not: null } } });

  test("cada teléfono suena una vez, aunque haya dos servidores y varios avisos", async () => {
    withKeys();
    const people = await Promise.all(Array.from({ length: 45 }, () => app.user()));
    const phones = await Promise.all(people.map((person) => phoneFor(person)));
    const second = await phoneFor(people[0]!);
    for (const person of people) {
      await tell(person, "Curso nuevo: Bitácora");
    }
    for (let index = 0; index < 4; index += 1) {
      await tell(people[0]!, `Mañana se vence el plazo ${index}`, NOON, "DEADLINE");
    }

    const [first, other] = await Promise.all([deliverPushes(later(5000)), deliverPushes(later(5000))]);
    assert.equal(first + other, 49);
    assert.deepEqual(phones.map((phone) => phone.rang.length), phones.map(() => 1));
    const { id, reads, ttl, ...single } = phones[1]!.rang[0]!;
    assert.deepEqual(single, { title: "Curso nuevo: Bitácora", body: "Ya puedes empezarlo.", href: "/cursos/abc", urgency: "normal" });
    assert.equal(reads, id);
    assert.equal(id, (await prisma.notification.findFirstOrThrow({ where: { userId: people[1]!.id } })).id);
    assert.equal(ttl, 12 * 3600 - 5);
    // A quien se le juntaron cinco le suena uno solo, en sus dos teléfonos.
    assert.equal(phones[0]!.rang[0]!.title, "Tienes 5 avisos nuevos");
    assert.equal(phones[0]!.rang[0]!.urgency, "high");
    assert.deepEqual(second.rang, phones[0]!.rang);
    assert.equal(await deliverPushes(later(MINUTE)), 0);
    assert.equal(phones[1]!.calls, 1);
  });

  test("no suena lo viejo, lo leído, de noche ni a quien ya no está", async () => {
    withKeys();
    const person = await app.user();
    const phone = await phoneFor(person);
    const gone = await app.user({ status: "DISABLED" });
    const goneNoisy = await phoneFor(gone);
    const without = await app.user();
    const nine = later(9 * HOUR);

    await tell(person, "De la mañana", later(-3 * HOUR - MINUTE));
    await tell(person, "Ya lo leyó", nine);
    await prisma.notification.updateMany({ where: { title: "Ya lo leyó" }, data: { readAt: nine } });
    await tell(gone, "Para una cuenta de baja", nine);
    await tell(without, "Para quien no los encendió", nine);
    assert.equal(await deliverPushes(nine), 0);
    assert.equal(phone.calls + goneNoisy.calls, 0);
    // Tampoco se quedan guardados para sonar otro día.
    assert.deepEqual(await Promise.all([person, gone, without].map(waiting)), [0, 0, 0]);
    assert.equal(await prisma.notification.count({ where: { userId: person.id } }), 2);

    // Uno de las 21:59 que se atrasó no despierta a nadie, y el de las 23:00 espera a las 7.
    await tell(person, "De la noche", later(10 * HOUR - MINUTE));
    await tell(person, "De más noche", later(11 * HOUR));
    assert.equal(await deliverPushes(later(11 * HOUR)), 0);
    assert.equal(await deliverPushes(later(19 * HOUR - MINUTE)), 0);
    assert.equal(await deliverPushes(later(19 * HOUR)), 2);
    assert.equal(phone.rang.length, 1);
  });

  test("un teléfono que ya no existe se olvida y una falla pasajera se vuelve a intentar", async () => {
    withKeys();
    const people = await Promise.all(["Uno", "Dos", "Tres", "Cuatro", "Cinco"].map((name) => app.user({ name })));
    const [uninstalled, unknown, saturated, offline, refused] = [
      await phoneFor(people[0]!, 410),
      await phoneFor(people[1]!, 404),
      await phoneFor(people[2]!, 503),
      await phoneFor(people[3]!, "SIN_RED"),
      await phoneFor(people[4]!, 403)
    ];
    const alive = await phoneFor(people[0]!);
    for (const person of people) {
      await tell(person, "Curso nuevo: Accesos");
    }
    assert.equal(await deliverPushes(NOON), 1);
    assert.equal(alive.rang.length, 1);
    const left = await prisma.pushSubscription.findMany({
      where: { userId: { in: people.map((person) => person.id) } },
      select: { endpoint: true, failedCount: true, lastUsedAt: true }
    });
    const state = (phone: FakePhone) => left.find((row) => row.endpoint === phone.subscription.endpoint);
    assert.equal(state(uninstalled), undefined);
    assert.equal(state(unknown), undefined);
    assert.deepEqual([saturated, offline, refused, alive].map((phone) => state(phone)?.failedCount), [1, 1, 1, 0]);
    assert.deepEqual(state(alive)?.lastUsedAt, NOON);

    // Antes de cinco minutos no insiste. Después sí, y al que lo rechazó ya no lo molesta.
    assert.equal(await deliverPushes(later(MINUTE)), 0);
    saturated.answer = 201;
    assert.equal(await deliverPushes(later(6 * MINUTE)), 1);
    assert.deepEqual([saturated, offline, refused].map((phone) => phone.calls), [2, 2, 1]);
    assert.equal(saturated.rang[0]!.ttl, 12 * 3600 - 360);

    // Si a nadie le llegó, el servidor anota por qué. Y no insiste cuando ya sería de noche y con más de doce horas.
    await assert.rejects(deliverPushes(later(12 * MINUTE)), /ETIMEDOUT/);
    assert.equal(await waiting(people[3]!), 1);
    await assert.rejects(deliverPushes(later(10 * HOUR - MINUTE)), /ETIMEDOUT/);
    assert.equal(await waiting(people[3]!), 0);
  });

  test("sin llaves no se manda nada y lo de hace más de un día se da por pasado", async () => {
    setConfig(app.config);
    const person = await app.user();
    const phone = await phoneFor(person);
    await tell(person, "De anteayer", later(-48 * HOUR));
    await tell(person, "De hoy");
    assert.equal(await deliverPushes(later(MINUTE)), 0);
    assert.equal(phone.calls, 0);
    const pending = await prisma.notification.findMany({ where: { userId: person.id, pushAt: { not: null }, pushedAt: null } });
    assert.deepEqual(pending.map((notice) => notice.title), ["De hoy"]);
  });
}
