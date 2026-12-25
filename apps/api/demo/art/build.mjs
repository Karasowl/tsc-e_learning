/*
 * Arma las imágenes, el video y los formatos de los cursos de ejemplo.
 *
 *   node apps/api/demo/art/build.mjs                       arma todo
 *   node apps/api/demo/art/build.mjs credencial formato    arma solo lo que empiece así
 *
 * Cada .svg de esta carpeta sale en ../files como .webp con el mismo nombre.
 * Los .html son los formatos para imprimir (PDF tamaño carta) y el video (.webm sin sonido).
 * Solo hace falta Playwright con su Chromium. El ffmpeg del video viene con él.
 */
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { createRequire } from 'node:module'
import { mkdir, readFile, readdir, stat, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const { chromium } = createRequire(import.meta.url)('playwright')

const AQUI = path.dirname(fileURLToPath(import.meta.url))
const SALIDA = path.join(AQUI, '..', 'files')
const VIDEO = 'revision-credencial'
const CUADROS_POR_SEGUNDO = 25
const TOPE_IMAGEN = 90_000
const TOPE_VIDEO = 1_500_000

const pedidos = process.argv.slice(2)
const tocaArmar = (nombre) => pedidos.length === 0 || pedidos.some((p) => nombre.startsWith(p))
const direccion = (archivo) => pathToFileURL(path.join(AQUI, archivo)).href

/** Espera la letra y avisa si alguna no cargó, para no guardar una lámina con otra letra. */
async function esperarLetra(pagina, archivo) {
  const fallas = await pagina.evaluate(async () => {
    await document.fonts.ready
    return [...document.fonts].filter((f) => f.status === 'error').map((f) => `${f.family} ${f.weight}`)
  })
  if (fallas.length) throw new Error(`${archivo}: no cargó la letra ${fallas.join(', ')}`)
}

/** Una lámina: se dibuja en su tamaño y se guarda. Si pasa del tope, baja la calidad hasta que quepa. */
async function armarLamina(navegador, archivo) {
  const svg = await readFile(path.join(AQUI, archivo), 'utf8')
  const [, ancho, alto] = svg.match(/viewBox="0 0 (\d+) (\d+)"/).map(Number)
  const pagina = await navegador.newPage({ viewport: { width: ancho, height: alto } })
  await pagina.goto(direccion(archivo))
  await esperarLetra(pagina, archivo)
  const foto = (await pagina.screenshot()).toString('base64')

  await pagina.goto('about:blank')
  const { datos, calidad } = await pagina.evaluate(async ({ foto, tope }) => {
    const imagen = new Image()
    imagen.src = `data:image/png;base64,${foto}`
    await imagen.decode()
    const lienzo = document.createElement('canvas')
    lienzo.width = imagen.width
    lienzo.height = imagen.height
    lienzo.getContext('2d').drawImage(imagen, 0, 0)
    for (const calidad of [0.94, 0.9, 0.85, 0.8, 0.7]) {
      const datos = lienzo.toDataURL('image/webp', calidad).split(',')[1]
      if (datos.length * 0.75 < tope) return { datos, calidad }
    }
    return {}
  }, { foto, tope: TOPE_IMAGEN })
  await pagina.close()

  if (!datos) throw new Error(`${archivo}: no baja de ${TOPE_IMAGEN / 1000} KB`)
  const destino = archivo.replace(/\.svg$/, '.webp')
  await writeFile(path.join(SALIDA, destino), Buffer.from(datos, 'base64'))
  return { destino, detalle: `${ancho}x${alto}, calidad ${calidad}` }
}

/** Un formato para imprimir: hoja tamaño carta con los márgenes que pide su propio CSS. */
async function armarFormato(navegador, archivo) {
  const pagina = await navegador.newPage()
  await pagina.goto(direccion(archivo))
  await esperarLetra(pagina, archivo)
  const sobra = await pagina.evaluate(() => document.body.scrollHeight - document.body.clientHeight)
  if (sobra > 0) throw new Error(`${archivo}: no cabe en una hoja, le sobran ${sobra} px`)
  const destino = archivo.replace(/\.html$/, '.pdf')
  await pagina.pdf({
    path: path.join(SALIDA, destino),
    format: 'Letter',
    printBackground: true,
    preferCSSPageSize: true,
    tagged: true
  })
  await pagina.close()
  return { destino, detalle: 'tamaño carta' }
}

/** Playwright trae su propio ffmpeg junto a los navegadores, el mismo que usa para grabar. */
async function buscarCompresor() {
  const navegadores = chromium.executablePath().split(/[\\/]chromium/)[0]
  const nombre = (await readdir(navegadores)).find((c) => c.startsWith('ffmpeg-'))
  if (!nombre) throw new Error('Falta el ffmpeg de Playwright. Se instala con: npx playwright install ffmpeg')
  const carpeta = path.join(navegadores, nombre)
  return path.join(carpeta, (await readdir(carpeta)).find((a) => a.startsWith('ffmpeg')))
}

/**
 * El video se captura cuadro por cuadro sobre la línea de tiempo de la página. Así sale parejo
 * aunque la máquina vaya lenta. La grabadora de Playwright (recordVideo) comprime a ritmo fijo:
 * este video le quedaba de 2.4 MB y con manchas verdosas en las zonas oscuras.
 */
async function armarVideo(navegador, archivo) {
  const pagina = await navegador.newPage({ viewport: { width: 1280, height: 720 } })
  await pagina.goto(direccion(archivo))
  await esperarLetra(pagina, archivo)
  await pagina.evaluate(() => Promise.all([...document.images].map((imagen) => imagen.decode())))
  const { segundos, cambios } = await pagina.evaluate(() => ({ segundos: TOTAL, cambios: CAMBIOS }))

  const destino = archivo.replace(/\.html$/, '.webm')
  const compresor = spawn(await buscarCompresor(), [
    '-v', 'error', '-y',
    '-f', 'image2pipe', '-framerate', String(CUADROS_POR_SEGUNDO), '-c:v', 'mjpeg', '-i', 'pipe:0',
    '-an', '-c:v', 'libvpx', '-pix_fmt', 'yuv420p',
    // qmin pone un piso: sin él, el peso se va en "pulir" cuadros que ya no cambian
    '-crf', '22', '-b:v', '700k', '-qmin', '16', '-qmax', '48',
    '-deadline', 'good', '-cpu-used', '3', '-auto-alt-ref', '1', '-lag-in-frames', '25',
    // Un cuadro completo en cada cambio de paso: ahí cuesta menos y sirve para adelantar el video
    '-g', '600', '-force_key_frames', cambios.join(','),
    path.join(SALIDA, destino)
  ], { stdio: ['pipe', 'inherit', 'inherit'] })
  const terminado = once(compresor, 'close')
  for (let i = 0; i < segundos * CUADROS_POR_SEGUNDO; i++) {
    await pagina.evaluate((segundo) => irA(segundo), i / CUADROS_POR_SEGUNDO)
    const cuadro = await pagina.screenshot({ type: 'jpeg', quality: 100 })
    if (!compresor.stdin.write(cuadro)) await once(compresor.stdin, 'drain')
  }
  compresor.stdin.end()
  const [codigo] = await terminado
  if (codigo !== 0) throw new Error(`${archivo}: no se pudo comprimir el video (${codigo})`)
  await pagina.close()
  return { destino, detalle: `${segundos} segundos` }
}

const archivos = (await readdir(AQUI)).sort()
const tareas = archivos
  .filter((a) => /\.(svg|html)$/.test(a) && tocaArmar(a))
  .map((archivo) => {
    if (archivo.endsWith('.svg')) return [archivo, armarLamina, TOPE_IMAGEN]
    if (archivo.startsWith(VIDEO)) return [archivo, armarVideo, TOPE_VIDEO]
    return [archivo, armarFormato, Infinity]
  })

await mkdir(SALIDA, { recursive: true })
const navegador = await chromium.launch()
try {
  for (const [archivo, armar, tope] of tareas) {
    const { destino, detalle } = await armar(navegador, archivo)
    const { size } = await stat(path.join(SALIDA, destino))
    if (size >= tope) throw new Error(`${destino} pesa ${size} bytes y el tope es ${tope}`)
    console.log(`${destino.padEnd(30)} ${(size / 1000).toFixed(1).padStart(7)} KB  ${detalle}`)
  }
} finally {
  await navegador.close()
}
