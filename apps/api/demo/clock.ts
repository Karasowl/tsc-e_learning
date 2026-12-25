/**
 * El paso del tiempo en los datos de ejemplo.
 *
 * La API le pregunta la hora a Date, y aquí Date dice la que toca en la historia. Pero la
 * base fecha por su cuenta algunos renglones (cuándo se creó cada cosa) con la hora de
 * verdad: mientras dura la historia, cada tabla la cambia por la de la historia al guardar.
 */
import { mock } from "node:test";
import type { PrismaClient } from "@prisma/client";

const realNow = Date.now.bind(Date);
const MINUTE_MS = 60_000;
const stamp = (ms: number) => `'${new Date(ms).toISOString().slice(0, 23)}'::timestamp`;

export type Clock = Awaited<ReturnType<typeof startClock>>;

export async function startClock(prisma: PrismaClient, start: Date) {
  const began = realNow();
  const tables = await prisma.$queryRaw<Array<{ name: string; columns: string[] }>>`
    SELECT table_name::text AS name, array_agg(column_name::text) AS columns
    FROM information_schema.columns
    WHERE table_schema = current_schema() AND data_type = 'timestamp without time zone'
    GROUP BY table_name`;

  // Todo vive en un esquema aparte, que se borra al terminar. Si el programa se corta a la
  // mitad, deja de tener efecto un minuto después.
  await prisma.$executeRawUnsafe("DROP SCHEMA IF EXISTS demo CASCADE");
  await prisma.$executeRawUnsafe("CREATE SCHEMA demo");
  await prisma.$executeRawUnsafe("CREATE TABLE demo.clock (began timestamp, shift interval, until timestamp)");
  await prisma.$executeRawUnsafe(`INSERT INTO demo.clock (began) VALUES (${stamp(began)})`);
  await prisma.$executeRawUnsafe(`
    CREATE FUNCTION demo.set_time() RETURNS trigger LANGUAGE plpgsql AS $$
    DECLARE
      clock demo.clock;
      today timestamp := clock_timestamp() AT TIME ZONE 'UTC';
      fields jsonb := to_jsonb(NEW);
      moved jsonb := '{}';
      field text;
      value timestamp;
    BEGIN
      SELECT * INTO clock FROM demo.clock;
      IF today > clock.until THEN
        RETURN NEW;
      END IF;
      FOREACH field IN ARRAY TG_ARGV LOOP
        value := (fields ->> field)::timestamp;
        IF value BETWEEN clock.began AND today + interval '1 second' THEN
          moved := moved || jsonb_build_object(field, value + clock.shift);
        END IF;
      END LOOP;
      RETURN jsonb_populate_record(NEW, moved);
    END $$`);
  for (const { name, columns } of tables) {
    const fields = columns.map((column) => `'${column}'`).join(", ");
    await prisma.$executeRawUnsafe(
      `CREATE TRIGGER demo_time BEFORE INSERT OR UPDATE ON "${name}" FOR EACH ROW EXECUTE FUNCTION demo.set_time(${fields})`
    );
  }

  async function set(when: number) {
    const now = realNow();
    await prisma.$executeRawUnsafe(
      `UPDATE demo.clock SET shift = interval '${when - now} milliseconds', until = ${stamp(now + MINUTE_MS)}`
    );
    mock.timers.setTime(when);
  }

  mock.timers.enable({ apis: ["Date"], now: start });
  await set(start.getTime());

  return {
    now: () => new Date(),
    /** Adelanta el reloj. Nunca regresa: si ya pasó esa hora, se queda donde va. */
    async moveTo(when: Date) {
      if (when.getTime() > Date.now()) {
        await set(when.getTime());
      }
    },
    async forward(minutes: number) {
      await this.moveTo(new Date(Date.now() + minutes * MINUTE_MS));
    },
    /** Termina la historia y devuelve la hora de verdad. */
    async stop() {
      await prisma.$executeRawUnsafe("DROP SCHEMA demo CASCADE");
      mock.timers.reset();
    }
  };
}
