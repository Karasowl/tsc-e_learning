/** Cómo queda la constancia en papel. Lo que se ve bien o mal se revisó en imagen, y aquí se cuida que no cambie. */
import assert from "node:assert/strict";
import { test } from "node:test";
import QRCode from "qrcode";
import { startApp } from "../test/harness.js";
import { pdfPages } from "../test/pdf-pages.js";
import type { CertificateVariant } from "./certificate-pdf.js";
import type { PrintableCertificate } from "./certificate-sheet.js";
import type { CertificateSnapshot } from "./issue-certificate.js";

const app = await startApp();

if (app) {
  const { renderCertificates } = await import("./certificate-pdf.js");
  const { DEFAULT_TEMPLATE } = await import("./certificate-template.js");
  const { verifyUrl } = await import("./views.js");

  const certificate = (snapshot: Partial<CertificateSnapshot> = {}, rest: Partial<PrintableCertificate> = {}): PrintableCertificate => ({
    snapshot: {
      format: 1,
      personName: "Ana Peña Robles",
      employeeCode: null,
      courseTitle: "Control de accesos",
      courseVersion: 1,
      hours: 8,
      topics: ["Registro de visitantes", "Revisión de vehículos"],
      scorePercent: 92.5,
      instructorName: null,
      signatories: [{ name: "Luz Mora", jobTitle: "Instructora", signatureAssetId: null }],
      template: DEFAULT_TEMPLATE,
      ...snapshot
    },
    folio: "TSC-20261223-7KQ4MX",
    verificationCode: "7KQ4-MX2P-9RTW",
    issuedAt: new Date("2026-12-23T18:00:00Z"),
    validUntil: new Date("2027-12-24T05:59:59.999Z"),
    ...rest
  });
  const draw = async (item: PrintableCertificate, variant: CertificateVariant = "digital"): Promise<string> =>
    (await pdfPages(await renderCertificates([item], variant)))[0]!;

  /** Los renglones escritos en la hoja. Las medidas se cuentan desde abajo, en puntos. */
  const linesOf = (page: string) =>
    [...page.matchAll(/\/[\w-]+ ([\d.]+) Tf\n[\d.]+ TL\n1 0 0 1 ([\d.-]+) ([\d.-]+) Tm/g)].map(([, size, x, y]) => ({
      size: Number(size),
      x: Number(x),
      y: Number(y)
    }));

  /** Los recuadros blancos, en el orden en que se dibujaron. El último es el del código QR. */
  const whiteBoxes = (page: string) =>
    [...page.matchAll(/1 1 1 rg\n0 w\n\[\] 0 d\n1 0 0 1 ([\d.]+) ([\d.]+) cm\n(?:[^\n]+ cm\n)*0 0 m\n0 ([\d.]+) l\n([\d.]+) /g)].map(
      ([, x, y, height, width]) => ({ x: Number(x), y: Number(y), height: Number(height), width: Number(width) })
    );

  test("el código QR es el de su dirección, cuadro por cuadro, oscuro sobre blanco y con su margen", async () => {
    // Uno corto y el más largo, que es el de las importadas.
    for (const verificationCode of ["7KQ4-MX2P-9RTW", "wp-14821-0f3a9c1d2e4b5a6978c0d1e2"]) {
      const page = await draw(certificate({}, { verificationCode }));
      const [, color, squares] = /([\d.]+ [\d.]+ [\d.]+) rg\n((?:[\d.]+ [\d.]+ [\d.]+ [\d.]+ re\n)+)f\n/.exec(page)!;
      assert.ok(color!.split(" ").every((part) => Number(part) < 0.15), "es casi negro");
      const drawn = squares!.trim().split("\n").map((line) => line.split(" ").map(Number) as [number, number, number, number]);
      const unit = drawn[0]![3];
      const left = Math.min(...drawn.map(([x]) => x));
      const top = Math.max(...drawn.map(([, y]) => y));

      const { modules } = QRCode.create(verifyUrl(verificationCode), { errorCorrectionLevel: "M" });
      const expected = Array.from({ length: modules.size }, (_, row) =>
        Array.from({ length: modules.size }, (_, column) => (modules.get(row, column) ? "#" : ".")).join("")
      );
      const actual = expected.map((row) => [...".".repeat(row.length)]);
      for (const [x, y, width] of drawn) {
        for (let step = 0; step < Math.round(width / unit); step += 1) {
          actual[Math.round((top - y) / unit)]![Math.round((x - left) / unit) + step] = "#";
        }
      }
      assert.deepEqual(actual.map((row) => row.join("")), expected);
      // En papel cada cuadro mide más de 0.7 mm, que cualquier teléfono distingue.
      assert.ok(unit * 0.3528 > 0.7, `cada cuadro mide ${unit} puntos`);

      // Alrededor hay blanco hasta la orilla del recuadro y hasta el folio, que va escrito debajo.
      const box = whiteBoxes(page).at(-1)!;
      const size = modules.size * unit;
      const bottom = top + unit - size;
      const folio = Math.max(...linesOf(page).filter((line) => line.x > box.x && line.y < bottom).map((line) => line.y + line.size * 0.72));
      const margins = [left - box.x, box.x + box.width - left - size, box.y + box.height - top - unit, bottom - folio];
      assert.ok(margins.every((margin) => margin >= 4 * unit - 0.01), `cuadros de ${unit} y margen de ${margins.join(", ")}`);
    }
  });

  test("nada se encima aunque todo sea larguísimo", async () => {
    const long = certificate({
      personName: "María Guadalupe de los Ángeles Hernández-Villaseñor y Montoya",
      courseTitle: "Procedimientos de control de accesos, rondines y atención a emergencias para corporativos y parques industriales",
      hours: 12.5,
      topics: Array.from({ length: 12 }, (_, index) => `Manejo de personas conflictivas, parte ${index + 1}`),
      signatories: ["Luz María Mora Castañeda", "Raúl Alejandro Vega Ordaz", "Fernanda Quintanilla Solórzano", "Óscar Iván Ramírez Peñaloza"].map((name) => ({
        name,
        jobTitle: "Director nacional de Capital Humano y Desarrollo Organizacional, Región Centro",
        signatureAssetId: null
      })),
      template: { title: "Diploma de capacitación especializada para {{curso}}", legend: "Por haber concluido el programa interno. ".repeat(12), backgroundAssetId: null }
    });
    const many = certificate({ ...long.snapshot, topics: Array.from({ length: 40 }, (_, index) => `Tema larguísimo de la capacitación número ${index + 1}`) });
    for (const item of [certificate(), long, many]) {
      const lines = linesOf(await draw(item));
      // El cuerpo va entre el listón y las firmas. Lo demás queda abajo.
      const body = lines.filter((line) => line.y >= 206).sort((a, b) => b.y - a.y);
      assert.ok(body[0]!.y + body[0]!.size * 0.72 <= 612 - 113, "no toca el listón");
      for (const [index, line] of body.entries()) {
        const above = body[index - 1];
        // Los datos en columnas comparten altura.
        if (above && above.y - line.y > 0.5) {
          assert.ok(above.y - line.y >= line.size * 0.8, `${line.size} puntos a ${above.y - line.y} del de arriba`);
        }
        assert.ok(line.size >= 5, "se puede leer");
        // Junto al código QR los renglones son más angostos.
        assert.ok(line.x >= (line.y < 312 ? 160 : 90), "no se sale de su ancho");
      }
      const signatures = lines.filter((line) => line.y < 150 && line.x > 170 && line.x < 640);
      assert.ok(signatures.every((line) => line.y >= 612 - 517), "las firmas no tocan el listón de abajo");
    }
  });

  test("las de la plataforma anterior conservan las firmas de su fondo, y en papel siempre hay dónde firmar", async () => {
    const legacy = certificate({ legacy: true, signatories: [] }, { folio: "WP-1507", verificationCode: "wp-1507-0123456789abcdef01234567" });
    // Nada las tapa: solo queda el recuadro del código QR.
    assert.equal(whiteBoxes(await draw(legacy)).length, 1);
    // Para firmar a mano se quitan los trazos y se quedan los nombres. En las nuevas se tapa todo.
    const [strokes, all] = [whiteBoxes(await draw(legacy, "print")), whiteBoxes(await draw(certificate()))].map((boxes) => boxes[0]!);
    assert.ok(strokes!.y > all!.y + 30 && strokes!.y + strokes!.height < all!.y + all!.height - 15);

    // Sin nadie que firme sale un renglón con "Nombre y firma" y la empresa. En la digital, nada.
    const nobody = certificate({ signatories: [] });
    assert.equal(linesOf(await draw(nobody, "print")).length, linesOf(await draw(nobody)).length + 2);
  });

  test("cualquier letra sale, y un fondo que ya no sirve se cambia por el de siempre", async () => {
    const odd = certificate({
      personName: "Łukasz Żółć → Nguyễn \u{1F393} e\u0301",
      courseTitle: "Línea uno\nlínea dos \u200d \uD800",
      topics: ["Salida ➜ norte", "", "العربية"],
      template: { title: "\u{1F600}", legend: "{{persona}}\n\n→ {{horas}}", backgroundAssetId: null }
    });
    assert.ok((await draw(odd)).length > 1000);

    const usual = await draw(certificate());
    const { prisma } = app;
    const damaged = await prisma.asset.create({ data: { title: "Fondo", mimeType: "image/png", storageKey: "archivos/no-esta.png", private: true } });
    for (const backgroundAssetId of [damaged.id, "borrado"]) {
      assert.equal(await draw(certificate({ template: { ...DEFAULT_TEMPLATE, backgroundAssetId } })), usual);
    }
  });

  test("cien juntas caben en un archivo que se puede mandar, y la calificación se apaga en los ajustes", async () => {
    const items = Array.from({ length: 100 }, (_, index) => certificate({ personName: `Persona Número ${index + 1}` }, { verificationCode: `7KQ4-MX2P-${2000 + index}` }));
    const file = await renderCertificates(items, "print");
    assert.equal((await pdfPages(file)).length, 100);
    assert.ok(file.length < 1.5 * 1024 * 1024, `pesa ${file.length}`);

    const shown = linesOf(await draw(certificate())).length;
    const { getSettings, saveSettings } = await import("./settings.js");
    const admin = await app.user({ roles: ["ADMIN"] });
    await saveSettings("certificates", { ...(await getSettings()).certificates, showScore: false }, admin.id);
    assert.equal(linesOf(await draw(certificate())).length, shown - 2);
  });
}
