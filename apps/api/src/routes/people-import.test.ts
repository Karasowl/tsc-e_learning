import assert from "node:assert/strict";
import { test } from "node:test";
import type { ImportResult, ImportRow } from "../contract.js";
import { startApp, type TestUser } from "../test/harness.js";

const app = await startApp();
if (app) {
  const { prisma } = app;
  const admin = await app.user({ name: "Ada Administra", roles: ["ADMIN"] });

  const send = async (who: TestUser, rows: ImportRow[], options: { dryRun?: boolean; createServices?: boolean } = {}) => {
    const { status, body } = await app.as(who).post("/people/import", { rows, dryRun: false, createServices: false, ...options });
    assert.equal(status, 200, JSON.stringify(body));
    return body as ImportResult;
  };
  /** Todo lo que un archivo podría tocar. */
  const everything = async () =>
    JSON.stringify(
      await Promise.all([
        prisma.user.findMany({ orderBy: { id: "asc" } }),
        prisma.serviceAssignment.findMany({ orderBy: { id: "asc" } }),
        prisma.enrollment.findMany({ orderBy: { id: "asc" } }),
        prisma.service.count(),
        prisma.invitationToken.count(),
        prisma.auditEvent.count()
      ])
    );
  const said = (result: ImportResult) => result.rows.map(({ row, name, result: outcome, message }) => ({ row, name, outcome, message }));

  test("la revisión dice lo mismo que el guardado, y un renglón malo no detiene a los demás", async () => {
    const course = await app.course({ title: "Consignas" });
    const tower = await app.service({ name: "Torre Niño", clientName: "Banco Ficticio", courseIds: [course.id] });
    const before = await app.service({ name: "Bodega Vieja", clientName: "Banco Ficticio" });
    await prisma.jobProfile.create({ data: { name: "Jefe de turno", level: 3 } });
    const known = await app.user({ name: "Néstor Conocido Ruiz", employeeCode: "N-1", phone: "5520000001", email: "nestor@pruebas.local" });
    await prisma.serviceAssignment.create({ data: { userId: known.id, serviceId: before.id, position: "Guardia" } });
    const same = await app.user({ name: "Sofía Igual Mora", employeeCode: "N-2" });
    await app.user({ name: "Dueño Del Celular", phone: "5520000003" });
    await app.user({ name: "Baja Suspendida", employeeCode: "N-4", status: "DISABLED" });

    const rows: ImportRow[] = [
      { name: "Alta Nueva Uno", phone: "(55) 2000-0010", service: " TORRE  NINO ", position: "jefe de turno", hiredAt: "31/01/2026" },
      { name: "NESTOR CONOCIDO RUIZ", employeeCode: "n-1", phone: "5520000099", service: "Torre Niño" },
      { name: "sofia igual mora", employeeCode: "N-2" },
      { name: "Fecha Mala", phone: "5520000011", hiredAt: "31/02/2026" },
      { name: "Repite Celular", phone: "55 2000 0010" },
      { name: "Otra Persona", phone: "5520000003" },
      { name: "Baja Suspendida", employeeCode: "N-4" },
      { name: "Sin Servicio", phone: "5520000012", service: "Planta Nueva" },
      { name: "Nadie Sabe" },
      { name: "", phone: "5520000013" },
      { name: "Néstor Conocido Ruiz", email: "nestor@pruebas.local" },
      { name: "Alta Nueva Dos", employeeCode: "N-20", email: "Dos@Pruebas.local", position: "Monitorista" },
      { name: "Sofia Igual Mora", phone: "5520000014" }
    ];
    const untouched = await everything();
    const review = await send(admin, rows, { dryRun: true });
    assert.equal(await everything(), untouched, "revisar no guarda nada");
    const saved = await send(admin, rows);
    assert.deepEqual(said(review), said(saved));
    assert.deepEqual([saved.created, saved.updated, saved.same, saved.failed], [3, 1, 1, 8]);
    assert.deepEqual(
      saved.rows.map((row) => row.message),
      [
        "Alta nueva en Torre Niño (Banco Ficticio) como Jefe de turno.",
        "Celular: antes 5520000001, ahora 5520000099. Servicio: antes Bodega Vieja (Banco Ficticio), ahora Torre Niño (Banco Ficticio). " +
          "Puesto en el servicio: antes Guardia, ahora vacío.",
        "Ya estaba así. No cambia nada.",
        "Ingreso: Escribe la fecha como 31/01/2026.",
        "Ese celular ya viene en el renglón 1.",
        "Ese celular ya es de Dueño Del Celular. Si es la misma persona, corrige el nombre en su expediente.",
        "La cuenta de Baja Suspendida está suspendida. Reactívala antes de cambiar sus datos.",
        "No hay un servicio que se llame Planta Nueva. Revisa el nombre o escoge dar de alta los que falten.",
        "Falta con qué entrar. Escribe el número de empleado, el celular o el correo.",
        "Nombre: Escribe el nombre completo.",
        "Esa persona ya viene en el renglón 2.",
        "Alta nueva como Monitorista.",
        "Alta nueva."
      ]
    );
    // Cada falla dice también en qué dato está, para corregirla ahí. Las de la cuenta completa no.
    assert.deepEqual(
      review.rows.flatMap((row) => (row.result === "FAILED" ? [Object.keys(row.fields).join()] : [])),
      ["hiredAt", "phone", "phone", "", "service", "employeeCode", "name", ""]
    );
    assert.equal(review.rows[3]!.fields.hiredAt, "Escribe la fecha como 31/01/2026.");
    // El nombre repetido va aparte: no impide guardar, pero se tiene que ver.
    assert.deepEqual(
      review.rows.flatMap((row) => (row.warning ? [[row.row, row.warning]] : [])),
      [
        [
          13,
          "Ya hay una cuenta a nombre de Sofía Igual Mora. Si es la misma persona, agrega al renglón el correo, celular o número con el que está registrada."
        ]
      ]
    );

    // Solo las personas nuevas traen enlace, y a nadie se le manda nada.
    assert.deepEqual(saved.rows.map((row) => row.access !== null), rows.map((_, index) => [0, 11, 12].includes(index)));
    assert.ok(review.rows.every((row) => row.access === null));
    const people = await prisma.user.findMany({
      where: { id: { in: saved.rows.flatMap((row) => row.personId ?? []) } },
      select: {
        displayName: true,
        phone: true,
        email: true,
        jobTitle: true,
        status: true,
        jobProfile: { select: { name: true } },
        _count: { select: { notifications: true } }
      }
    });
    const person = (name: string) => people.find((item) => item.displayName === name)!;
    const first = person("Alta Nueva Uno");
    assert.deepEqual([first.status, first.phone, first.jobProfile!.name], ["INVITED", "5520000010", "Jefe de turno"]);
    assert.deepEqual([person("Alta Nueva Dos").email, person("Alta Nueva Dos").jobTitle], ["dos@pruebas.local", "Monitorista"]);
    assert.equal(person("Néstor Conocido Ruiz").phone, "5520000099", "conserva los acentos de su nombre");
    assert.ok(people.every((item) => item._count.notifications === 0));
    assert.equal(await prisma.notificationLog.count(), 0);
    assert.equal(await prisma.enrollment.count({ where: { courseId: course.id, status: "ACTIVE", serviceId: tower.id } }), 2);
    assert.equal(await prisma.serviceAssignment.count({ where: { serviceId: tower.id, endedAt: null } }), 2);
    assert.equal(await prisma.serviceAssignment.count({ where: { userId: known.id, endedAt: { not: null } } }), 1);
    const link = saved.rows[0]!.access!.url.split("/activar/")[1];
    assert.equal((await app.as(null).get(`/auth/invitation/${link}`)).body.name, "Alta Nueva Uno");

    const file = (await app.as(admin).get(`/people/${known.id}`)).body;
    assert.equal(file.history[0].summary, "Subió un archivo de colaboradores: 3 personas nuevas, 1 persona con cambios y 8 renglones sin guardar.");
    assert.deepEqual((await app.as(admin).get(`/people/${same.id}`)).body.history, []);

    // Subir otra vez el mismo archivo no repite nada ni lo anota.
    const events = await prisma.auditEvent.count();
    const again = await send(admin, rows);
    assert.deepEqual([again.created, again.updated, again.same, again.failed], [0, 0, 5, 8]);
    assert.ok(again.rows.filter((row) => row.result === "SAME").every((row) => row.message === "Ya estaba así. No cambia nada."));
    assert.equal(await prisma.auditEvent.count(), events);
  });

  test("avisa si el mismo nombre viene dos veces en el archivo, sin impedir que se guarde", async () => {
    const rows = [
      { name: "Gemela Del Archivo", phone: "5560000001" },
      { name: "GEMELA DEL ARCHIVO", phone: "5560000002" }
    ];
    const { rows: found } = await send(admin, rows, { dryRun: true });
    assert.deepEqual(
      found.map((row) => [row.result, row.warning]),
      [
        ["CREATED", null],
        ["CREATED", "Ese nombre ya viene en el renglón 1. Si es la misma persona, quita uno de los dos."]
      ]
    );
  });

  test("dos hermanos con el mismo celular no se confunden, y a quien corrige su apellido sí se le reconoce", async () => {
    await app.user({ name: "Luis Hermano Duarte", phone: "5570000001" });
    await app.user({ name: "Rosa Apellido Malescrito", phone: "5570000002" });
    const { rows } = await send(
      admin,
      [
        { name: "Ana Hermano Duarte", phone: "5570000001" },
        { name: "Rosa Apellido Bienescrito", phone: "5570000002" }
      ],
      { dryRun: true }
    );
    assert.deepEqual(rows.map((row) => row.result), ["FAILED", "UPDATED"]);
    assert.match(rows[0]!.fields.phone!, /ya es de Luis Hermano Duarte/);
  });

  test("el número de empleado de una persona no puede ser el celular de otra, tampoco en el mismo archivo", async () => {
    await app.user({ name: "Celia Dueña", phone: "5540000021" });
    const saved = await send(admin, [
      { name: "Uno Archivo", employeeCode: "5540000022" },
      { name: "Dos Archivo", phone: "55 4000 0022" },
      { name: "Tres Archivo", employeeCode: "5540000021" },
      { name: "Cuatro Archivo", employeeCode: "5540000023", phone: "5540000023" }
    ]);
    assert.deepEqual(saved.rows.map((row) => row.message), [
      "Alta nueva.",
      "Ese celular ya viene en el renglón 1 con otro dato.",
      "Ese número de empleado es el celular de Celia Dueña. Escribe otro.",
      "Alta nueva."
    ]);
  });

  test("los servicios que faltan se dan de alta una vez, y solo si se pide y se puede", async () => {
    const rows: ImportRow[] = [
      { name: "Primera De Planta", phone: "5530000001", service: "Planta Ámbar" },
      { name: "Segunda De Planta", phone: "5530000002", service: "PLANTA AMBAR" },
      { name: "Con Fecha Mala", phone: "5530000003", service: "Planta Fantasma", hiredAt: "ayer" },
      { name: "Sin Con Qué Entrar", service: "Planta Fantasma" }
    ];
    const noClients = await app.user({ roles: ["ADMIN"], permissions: ["PEOPLE_VIEW", "PEOPLE_MANAGE"] });
    const denied = await send(noClients, rows, { createServices: true });
    assert.match(denied.rows[0]!.message, /pide que lo den de alta/);

    const saved = await send(admin, rows, { createServices: true });
    assert.deepEqual([saved.created, saved.failed], [2, 2]);
    assert.equal(saved.rows[0]!.message, "Alta nueva en Planta Ámbar. El servicio también se da de alta.");
    const services = await prisma.service.findMany({ where: { name: { startsWith: "Planta" } }, select: { name: true, _count: { select: { assignments: true } } } });
    assert.deepEqual(services, [{ name: "Planta Ámbar", _count: { assignments: 2 } }]);
    const event = await prisma.auditEvent.findFirstOrThrow({ where: { action: "USERS_IMPORTED" }, orderBy: { createdAt: "desc" } });
    assert.match(event.summary, /Servicios que se dieron de alta: Planta Ámbar\.$/);

    // Dos personas suben el mismo archivo a la vez: nadie queda doble, ni el servicio.
    const twice = () => send(admin, [{ name: "Subida Doble", phone: "5530000009", service: "Bodega Gemela" }], { createServices: true });
    const both = await Promise.all([twice(), twice()]);
    assert.deepEqual(both.map((result) => result.created).sort(), [0, 1]);
    assert.equal(await prisma.service.count({ where: { name: "Bodega Gemela" } }), 1);
  });

  test("un instructor solo sube gente a sus servicios y no se entera de cuentas ajenas", async () => {
    const teacher = await app.user({ name: "Inés Instruye", roles: ["TEACHER"], permissions: ["PEOPLE_VIEW", "PEOPLE_MANAGE"] });
    await app.service({ name: "Caseta Propia", clientName: "Uno", managerIds: [teacher.id] });
    await app.service({ name: "Caseta Ajena", clientName: "Dos" });
    await app.user({ name: "Persona Reservada", phone: "5540000001" });
    const boss = await app.user({ name: "Beto Administra", roles: ["ADMIN"], phone: "5540000002" });
    const rows: ImportRow[] = [
      { name: "Persona Reservada", phone: "5540000001" },
      { name: "Guardia Propio", phone: "5540000003", service: "caseta propia" },
      { name: "Guardia Ajeno", phone: "5540000004", service: "Caseta Ajena" }
    ];
    const saved = await send(teacher, rows, { createServices: true });
    assert.deepEqual(saved.rows.map((row) => row.message), [
      "Ese celular ya está registrado en otra cuenta.",
      "Alta nueva en Caseta Propia (Uno).",
      "No eres responsable de un servicio que se llame Caseta Ajena."
    ]);
    // Ni siquiera un administrador le cambia los datos a otro por archivo.
    const staff = await send(admin, [{ name: "Beto Administra", phone: "5540000002", email: "robo@pruebas.local" }]);
    assert.equal(staff.rows[0]!.message, "Solo el superadministrador puede cambiar la cuenta de un administrador.");
    assert.equal((await prisma.user.findUniqueOrThrow({ where: { id: boss.id } })).email?.startsWith("persona"), true);

    const guard = await app.user();
    assert.equal((await app.as(guard).post("/people/import", {})).status, 403);
    const empty = await app.as(admin).post("/people/import", { rows: [], dryRun: true, createServices: false });
    assert.deepEqual([empty.status, empty.body.error], [400, "El archivo no trae a nadie."]);
    const tooMany = Array.from({ length: 501 }, (_, index) => ({ name: "Persona De Más", employeeCode: `M-${index}` }));
    assert.match((await app.as(admin).post("/people/import", { rows: tooMany, dryRun: true, createServices: false })).body.error, /500 renglones/);
  });

  test("500 personas nuevas con sus cursos caben en una sola subida", async (context) => {
    const courses = await Promise.all(Array.from({ length: 8 }, () => app.course()));
    await app.service({ name: "Corporativo Grande", clientName: "Mayor", courseIds: courses.map((course) => course.id) });
    const rows = Array.from({ length: 500 }, (_, index) => ({ name: `Persona Masiva ${index}`, employeeCode: `G-${index}`, service: "Corporativo Grande" }));
    const started = performance.now();
    const saved = await send(admin, rows);
    context.diagnostic(`500 personas con 8 cursos: ${Math.round(performance.now() - started)} ms`);
    assert.equal(saved.created, 500);
    assert.equal(await prisma.enrollment.count({ where: { user: { employeeCode: { startsWith: "G-" } }, status: "ACTIVE" } }), 4000);

    // Y moverlas a todas también.
    await app.service({ name: "Corporativo Chico", clientName: "Mayor", courseIds: courses.slice(0, 1).map((course) => course.id) });
    const moving = performance.now();
    const moved = await send(admin, rows.map((row) => ({ ...row, phone: `55500${row.employeeCode.slice(2).padStart(5, "0")}`, service: "Corporativo Chico" })));
    context.diagnostic(`500 personas que cambian de servicio: ${Math.round(performance.now() - moving)} ms`);
    assert.equal(moved.updated, 500);
    assert.equal(await prisma.enrollment.count({ where: { user: { employeeCode: { startsWith: "G-" } }, status: "ACTIVE" } }), 500);
  });
}
