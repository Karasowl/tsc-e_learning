# Cómo trabaja la API

Las rutas, lo que reciben y lo que regresan están en `apps/api/src/contract.ts`, con el permiso que
pide cada una. Aquí está lo que ese archivo no cuenta. Las reglas del negocio están en
[PRODUCTO.md](./PRODUCTO.md) y la publicación en [PUBLICAR.md](./PUBLICAR.md).

## Carpetas

- `src/routes`: una ruta revisa quién pide, valida lo que llega y arma la respuesta.
- `src/lib`: las reglas. Lo que calcula una cifra o un estado vive en un solo lugar: el estado de una
  capacitación en `training-status.ts`, el cumplimiento en `compliance.ts`, a quién alcanza cada
  persona en `scope.ts`.
- `src/test`: enciende la API con una base desechable por archivo de pruebas.
- `demo`: los datos de ejemplo, hechos con las propias rutas.

## Sesión y permisos

- La sesión es un token que dura lo que diga `JWT_EXPIRES_IN` y se renueva sola con el uso. En un
  teléfono compartido dura un turno.
- En cada petición se vuelve a leer de la base el estado de la cuenta, sus roles y sus permisos.
  Suspender a alguien o quitarle un permiso surte efecto al momento.
- Cambiar la contraseña cierra las demás sesiones.
- Las contraseñas de la plataforma anterior siguen sirviendo y se guardan con el formato nuevo la
  primera vez que la persona entra.
- El permiso dice qué se puede hacer y `scope.ts` dice sobre quién.
- Los intentos de entrar se cuentan por cuenta y por dirección de internet. Por eso importa
  `TRUST_PROXY_HOPS`.

## Escribir en la base

- `transaction()` de `lib/notify.ts` junta el cambio, los avisos y los correos en un solo paso, y se
  repite sola si choca con otra petición. Lo de adentro usa el `tx` que recibe y no toca nada que
  esté fuera de la base.
- Para no estorbarse, las filas se apartan siempre en el mismo orden: primero la clase o el examen,
  después la asignación y al final el intento.
- Los avisos y los correos se guardan en la base y salen después. Si el correo falla, lo que hizo la
  persona ya quedó.

## Lo que hace sola

`lib/jobs.ts` cierra y califica los exámenes que se quedaron sin tiempo, manda los avisos al teléfono
y los correos, recuerda los plazos y borra subidas a medias. Todo corre dentro del mismo proceso, sin
otro contenedor.

Al encender, `lib/startup.ts` revisa que la base tenga las tablas de esta versión, acomoda una sola vez
lo que dejaron las versiones anteriores y nombra a la primera persona superadministradora.

Fuera de producción nunca sale un correo, aunque esté configurado.

## Archivos

- Se guardan en `LOCAL_STORAGE_ROOT`. Los nuevos van en `archivos/` y los de antes conservan su ruta.
- Las imágenes se ven sin sesión. Los documentos y los videos se piden con una dirección firmada que
  caduca.
- Los archivos grandes suben por tramos: si se corta la señal, siguen donde iban.

## Constancias

Todo lo que dice una constancia queda congelado al emitirla y se sella con `SEAL_SECRET`. El PDF, la
pantalla y la comprobación pública leen esa copia, nunca los datos actuales de la persona o del curso.

## Errores

Todas las respuestas de error traen un texto en español listo para enseñarse, un código para que la
web decida qué hacer y, si es de un formulario, qué campo corregir. Lo inesperado queda en el registro
del servidor y a la persona se le dice que algo falló, sin detalles.

## Pruebas

```bash
pnpm --filter @tsc-capacita/api test
```

Un archivo solo, desde `apps/api`:

```bash
npx tsx --test src/routes/exams.test.ts
```

Cada archivo copia su propia base de una plantilla en el PostgreSQL de `DATABASE_URL`, y solo si está
en esta máquina. Una prueba comprueba que todas las rutas del contrato existan y que las dos copias
del contrato sean iguales.
