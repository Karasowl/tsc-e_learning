# Publicar una versión

> Para tener todo en una computadora de la oficina se sigue [OFICINA.md](./OFICINA.md). Esto es para la web en
> Vercel y la API en un servidor propio.

La web vive en Vercel y la API, la base y los archivos en el servidor propio. Las dos partes se
publican el mismo día: la web de una versión no entiende a la API de otra.

Los comandos se corren en el servidor, dentro de la carpeta del proyecto. Para no repetirlo:

```bash
alias tsc='docker compose -f docker-compose.prod.yml'
```

## 1. Antes

**Respaldo de la base y de los archivos.** Sin los dos no se sigue. Es la única forma de regresar a
la versión anterior.

```bash
tsc exec -T db sh -lc 'pg_dump -U $POSTGRES_USER $POSTGRES_DB' | gzip > respaldo-base-$(date +%F).sql.gz
```

```bash
tsc run --rm -T api tar czf - -C /app/storage . > respaldo-archivos-$(date +%F).tgz
```

**Variables del servidor.** Van en su `.env`. La explicación de cada una está en
`.env.production.example`.

| Variable | Qué pasa si falta o está mal |
| --- | --- |
| `JWT_SECRET` | Con el valor de ejemplo, la API no enciende. |
| `WEB_PUBLIC_URL` y `API_PUBLIC_URL` | La API no enciende si apuntan a la propia máquina. La primera sale en el código QR de cada constancia: tiene que ser la dirección definitiva. |
| `SEAL_SECRET` | Las constancias se sellan con la llave de las sesiones, y cambiar aquella dejaría sin sello válido a las ya emitidas. Se pone una vez y no se cambia nunca. |
| `SUPERADMIN_EMAIL` | Nadie puede nombrar administradores. Es el correo de una cuenta que ya existe. |
| `TRUST_PROXY` | Se deja vacía: la API ya confía en el servidor intermedio que está en su red privada. Solo se llena si delante se pone otro servicio de internet. Con un valor equivocado, toda la empresa comparte el mismo límite de intentos para entrar. |
| `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY` y `VAPID_SUBJECT` | Los avisos solo se ven dentro de la app y no suenan en el teléfono. |
| `LOCAL_STORAGE_ROOT` | Tiene que ser `/app/storage`. Con una ruta relativa, las fotos y los videos se pierden al publicar. |

Ya no se usan `CERTIFICATE_BACKGROUND_URL`, `CERTIFICATE_BACKGROUND_PATH` ni, en Vercel,
`NEXT_PUBLIC_GOOGLE_CLIENT_ID`.

## 2. La API

Mejor a una hora en que nadie esté presentando un examen. Primero se arma la versión nueva, después
se pone al día la base y al final se enciende.

```bash
tsc build api
```

```bash
tsc run --rm api npm run --prefix /app/packages/db prisma:push
```

Ese segundo paso agrega lo que falta y no borra nada. Si pide confirmar una pérdida de datos, hay que
detenerse ahí y revisar por qué.

```bash
tsc up -d api
```

```bash
tsc logs api --since 2m
```

La primera vez que enciende acomoda los datos de la versión anterior y lo anota, así que no se repite.
Si la base no está al día, la API no enciende y el registro dice qué falta.

## 3. La web

Se publica en Vercel con `NEXT_PUBLIC_API_URL` apuntando a la API. Esa dirección queda escrita al
compilar: cambiarla después pide volver a publicar.

Quien tenga la app abierta ve un aviso de versión nueva. Nunca sale a la mitad de un examen.

## 4. La primera vez con esta versión

1. Entrar con la cuenta de `SUPERADMIN_EMAIL` y revisar Administradores: quién sigue y con qué
   permisos.
2. Revisar a quiénes dejó la importación como acreditados sin constancia, examen aprobado ni clases
   vistas. El primer comando solo enseña la lista. El segundo los regresa a "en curso", sin fecha
   límite y sin avisarles. Mientras no se haga, cuentan a favor en el cumplimiento y en los reportes a
   clientes.

   ```bash
   tsc exec api node dist/scripts/review-imported.js
   ```

   ```bash
   tsc exec api node dist/scripts/review-imported.js --corregir
   ```

3. En Constancias, dar de alta a las personas que firman, con su firma.
4. En Servicios, convertir en servicios los que estaban escritos a mano en cada persona.
5. En Ajustes, revisar las reglas del examen, los plazos, el semáforo y los datos de apoyo.
6. Dar de baja las cuentas de prueba que hayan quedado.
7. Mandarse un aviso de prueba desde Perfil y revisar en Anuncios y correos que no haya correos
   detenidos.

El importador de la plataforma anterior ya cumplió. Sobre una base en uso se niega a escribir, porque
pisaría lo que se ha cambiado desde entonces.

## 5. Si algo sale mal

Se regresa a la versión anterior de las dos partes y se restaura el respaldo. Encender la API
anterior sobre la base nueva no funciona.

```bash
tsc stop api
```

```bash
tsc exec -T db sh -lc 'dropdb -U $POSTGRES_USER $POSTGRES_DB && createdb -U $POSTGRES_USER $POSTGRES_DB'
```

```bash
gunzip -c respaldo-base-AAAA-MM-DD.sql.gz | tsc exec -T db sh -lc 'psql -q -U $POSTGRES_USER $POSTGRES_DB'
```
