"use client";

import { useState } from "react";
import { Archive, Award, BookOpen, Copy, Flame, Pencil, Plus, Send, Trash2 } from "lucide-react";
import type { MonthPoint, PersonRow } from "@/lib/contract";
import {
  Avatars,
  Button,
  Buttons,
  BulkBar,
  Callout,
  Card,
  CertificatePill,
  Check,
  Chips,
  Choice,
  ComplianceMeter,
  confirmAction,
  CoursePill,
  DataTable,
  DateField,
  DateTimeField,
  Dialog,
  Empty,
  ExamPill,
  Facts,
  Filters,
  Grid,
  IconButton,
  IconTile,
  ImageField,
  LightPill,
  List,
  ListItem,
  Listen,
  Menu,
  Meter,
  MonthsChart,
  NumberField,
  Page,
  PageHeader,
  Pager,
  PasswordField,
  PeoplePicker,
  PersonLine,
  Qr,
  ReinforcementPill,
  RichEditor,
  RichText,
  Row,
  SaveBar,
  ScoresChart,
  Section,
  Segments,
  SelectField,
  SignaturePad,
  Split,
  Stack,
  StagePill,
  Stat,
  Stats,
  StepsMeter,
  Switch,
  Tabs,
  TagsField,
  TextArea,
  TextField,
  toast,
  TopicBars,
  TrainingPill
} from "@/ui";

const person = (id: number, name: string, job: string, percent: number | null, light: "GREEN" | "YELLOW" | "RED" | "NONE") =>
  ({
    id: String(id),
    name,
    jobTitle: job,
    photoUrl: null,
    email: null,
    phone: null,
    employeeCode: `TSC-0${id}42`,
    status: "ACTIVE",
    roles: ["STUDENT"],
    service: { id: "s", name: "Parque Industrial Norte", clientId: "c", clientName: "Grupo Ejemplo", position: "Guardia" },
    training: { assigned: 8, accredited: 6, percent, light, overdue: 1, reinforcement: 0 },
    lastLoginAt: null
  }) satisfies PersonRow;
const PEOPLE = [
  person(1, "María Fernanda Hernández de la Cruz Villavicencio", "Jefa de turno", 100, "GREEN"),
  person(2, "Luis Pérez", "Guardia", 87.5, "YELLOW"),
  person(3, "José Ángel Ramírez Montes de Oca", "Guardia", 62.5, "RED"),
  person(4, "Ana Sol", "Cubre descansos", null, "NONE")
];
const MONTHS: MonthPoint[] = [
  { month: "2026-07", accredited: 12, failed: 4, people: 14 },
  { month: "2026-08", accredited: 18, failed: 6, people: 20 },
  { month: "2026-09", accredited: 9, failed: 1, people: 9 },
  { month: "2026-10", accredited: 24, failed: 5, people: 25 },
  { month: "2026-11", accredited: 31, failed: 8, people: 33 },
  { month: "2026-12", accredited: 22, failed: 3, people: 24 }
];
const TOPICS = [
  { topic: "Control de accesos", correct: 18, total: 20, percent: 90 },
  { topic: "Bitácora y reportes", correct: 12, total: 15, percent: 80 },
  { topic: "Conato de incendio", correct: 6, total: 11, percent: 54.5 }
];

export default function Muestra() {
  const [text, setText] = useState("Planta Norte");
  const [minutes, setMinutes] = useState<number | null>(30);
  const [choice, setChoice] = useState<"a" | "b" | "c">("a");
  const [chips, setChips] = useState<string[]>(["seg"]);
  const [on, setOn] = useState(true);
  const [tab, setTab] = useState("piezas");
  const [seg, setSeg] = useState<"mes" | "año">("mes");
  const [open, setOpen] = useState(false);
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [date, setDate] = useState<string | null>("2026-12-28T06:00:00.000Z");
  const [html, setHtml] = useState(
    "<h2>Antes de abrir la pluma</h2><p>Pide <strong>identificación oficial</strong> y anota la hora en la <a href=\"https://example.com\">bitácora</a>.</p><ul><li>Placas</li><li>Nombre y empresa</li></ul><table><tbody><tr><th>Turno</th><th>Hora</th></tr><tr><td>Día</td><td>7:00</td></tr></tbody></table><blockquote><p>Nunca dejes pasar a nadie sin registro.</p></blockquote>"
  );
  const [tags, setTags] = useState<string[]>(["Control de accesos", "Bitácora"]);
  const [people, setPeople] = useState<never[]>([]);
  return (
    <Page width="wide">
      <PageHeader
        title="Parque Industrial Norte"
        back={{ href: "/gestion/servicios", label: "Servicios" }}
        badge={<LightPill of="YELLOW" />}
        lead="Grupo Ejemplo · Toluca. 12 personas, 3 cursos."
        actions={
          <>
            <Button icon={Send}>Mandar recordatorio</Button>
            <Button icon={Plus} variant="primary" onClick={() => setOpen(true)}>
              Asignar curso
            </Button>
            <Menu
              label="Más acciones"
              boxed
              items={[
                { label: "Duplicar", icon: Copy, onSelect: () => toast.ok("Se duplicó el curso") },
                { label: "Editar", hint: "Nombre, cliente y consignas", icon: Pencil, onSelect: () => toast.error("No se pudo guardar. Revisa tu señal.") },
                "line",
                {
                  label: "Archivar",
                  icon: Archive,
                  danger: true,
                  onSelect: () => void confirmAction({ title: "¿Archivar Parque Industrial Norte?", body: "Su gente deja de verlo. Se puede recuperar.", confirm: "Archivar", danger: true })
                }
              ]}
            />
          </>
        }
      />
      <Tabs
        label="Apartados"
        value={tab}
        onChange={setTab}
        items={[
          { key: "piezas", label: "Piezas" },
          { key: "gente", label: "Personas", count: 12 },
          { key: "refuerzos", label: "Refuerzos", pending: 3 },
          { key: "cursos", label: "Cursos y consignas" },
          { key: "historia", label: "Historia" }
        ]}
      />
      <Stats>
        <Stat label="Cumplimiento" value="87%" hint="Se corrige y se avisa" icon={Award} />
        <Stat label="Por reforzar" value="3" hint="1 lleva más de 3 días" href="/gestion/refuerzos" />
        <Stat label="Vencen esta semana" value="1,204" />
        <Stat label="Racha" value="12 días" icon={Flame} />
      </Stats>
      <Row>
        <TrainingPill of="NOT_STARTED" />
        <TrainingPill of="IN_PROGRESS" />
        <TrainingPill of="WAITING_SESSION" />
        <TrainingPill of="REINFORCEMENT" />
        <TrainingPill of="OVERDUE" />
        <TrainingPill of="COMPLETED" />
        <TrainingPill of="EXPIRED" />
        <TrainingPill of="SUSPENDED" />
        <CoursePill of="DRAFT" />
        <CoursePill of="IN_REVIEW" />
        <CoursePill of="PUBLISHED" />
        <ExamPill of="READY" />
        <ReinforcementPill of="PENDING" />
        <StagePill of="PRINTED" />
        <CertificatePill of={{ status: "VALID", daysLeft: 12, current: true } as never} />
      </Row>
      <Split
        side={
          <Stack>
            <Card tone="featured">
              <Stack gap={3}>
                <h3>Guardia de primera</h3>
                <Meter value={64} label="Siguiente rango" text="1,240 de 1,500" detail="Te faltan 260 puntos para Supervisor" thick />
                <Button variant="primary" wide size="lg">
                  Continuar curso
                </Button>
              </Stack>
            </Card>
            <Card>
              <Facts items={[["Horas", "4"], ["Vence", "3 de marzo de 2027"], ["Instructor", "Mario Salas"]]} />
            </Card>
            <Card flush>
              <List>
                <ListItem title="Control de accesos" detail="5 de 8 clases" start={<IconTile icon={BookOpen} tone="red" />} href="/cursos/1" />
                <ListItem title="Conato de incendio y uso del extintor" detail="Falta el examen" start={<IconTile icon={Flame} tone="warn" />} end={<ExamPill of="READY" />} />
              </List>
            </Card>
            <Qr value="https://ejemplo.com/verificar/ABC123" label="Código para comprobar" />
          </Stack>
        }
      >
        <Stack gap={6}>
          <Section title="Avance por clase">
            <Card>
              <Stack>
                <StepsMeter done={5} total={8} />
                <ComplianceMeter of={{ assigned: 40, accredited: 35, percent: 87.5, light: "YELLOW" }} label="Cumplimiento del servicio" />
                <TopicBars topics={TOPICS} />
              </Stack>
            </Card>
          </Section>
          <Grid min={320}>
            <MonthsChart months={MONTHS} />
            <ScoresChart
              scores={[
                { courseTitle: "Bitácora", scorePercent: 60, date: "2026-10-03T18:00:00Z", passed: false },
                { courseTitle: "Bitácora", scorePercent: 85, date: "2026-10-09T18:00:00Z", passed: true },
                { courseTitle: "Accesos", scorePercent: 92, date: "2026-11-09T18:00:00Z", passed: true }
              ] as never}
            />
          </Grid>
          <Section title="Personas" count={12} action={<Avatars people={PEOPLE} max={3} />}>
            <Filters search={{ value: "", onChange: () => {}, label: "Buscar persona", placeholder: "Nombre o número" }} active={1} onClear={() => {}}>
              <SelectField hideLabel label="Estado" value="" empty="Todos los estados" onChange={() => {}} options={[{ value: "a", label: "Activos" }]} />
              <SelectField hideLabel label="Servicio" value="" empty="Todos los servicios" onChange={() => {}} options={[{ value: "a", label: "Norte" }]} />
            </Filters>
            <BulkBar count={picked.size} onClear={() => setPicked(new Set())}>
              <Button size="sm" variant="primary">
                Asignar
              </Button>
            </BulkBar>
            <DataTable
              label="Personas"
              rows={PEOPLE}
              rowKey={(row) => row.id}
              href={(row) => `/gestion/personas/${row.id}`}
              selected={picked}
              onSelect={setPicked}
              menu={() => <Menu label="Más" items={[{ label: "Quitar", icon: Trash2, danger: true, onSelect: () => {} }]} />}
              columns={[
                { key: "name", title: "Persona", main: true, cell: (row) => <PersonLine person={row} detail={row.employeeCode} /> },
                { key: "job", title: "Puesto", cell: (row) => row.jobTitle },
                { key: "service", title: "Servicio", cell: (row) => row.service?.name },
                { key: "light", title: "Cumplimiento", cell: (row) => <ComplianceMeter of={row.training} /> }
              ]}
            />
            <Pager of={{ items: [], total: 92, page: 2, pageSize: 30 }} onPage={() => {}} noun={["persona", "personas"]} />
          </Section>
          <Section title="Campos">
            <Card>
              <Stack gap={5}>
                <Grid min={260}>
                  <TextField label="Nombre del servicio" value={text} onChange={setText} />
                  <TextField label="Correo" type="email" value="" onChange={() => {}} optional placeholder="nombre@empresa.com" error="Falta la arroba." />
                  <NumberField label="Tiempo del examen" value={minutes} onChange={setMinutes} min={1} max={240} suffix="min" optional />
                  <PasswordField label="Contraseña" value="secreta" onChange={() => {}} />
                  <DateField label="Vence" value={date} onChange={setDate} />
                  <DateTimeField label="Empieza" value={date} onChange={setDate} />
                </Grid>
                <Choice
                  label="¿Quién lo toma?"
                  value={choice}
                  onChange={setChoice}
                  columns={3}
                  options={[
                    { value: "a", label: "Un servicio completo", hint: "Y quien llegue después" },
                    { value: "b", label: "Personas", hint: "Una por una" },
                    { value: "c", label: "Un puesto" }
                  ]}
                />
                <Chips
                  label="Días"
                  value={chips}
                  onChange={setChips}
                  options={[
                    { value: "seg", label: "Lunes" },
                    { value: "mar", label: "Martes" },
                    { value: "mie", label: "Miércoles" }
                  ]}
                />
                <Switch label="Cerrar el examen al reprobar" hint="Se abre otra vez cuando alguien de TSC lo refuerza." checked={on} onChange={setOn} />
                <Check label="Mostrar el tiempo a quien contesta" checked={on} onChange={setOn} />
                <TagsField label="Temas" value={tags} onChange={setTags} placeholder="Escribe un tema" />
                <TextArea label="Notas" value="" onChange={() => {}} optional rows={3} />
                <Segments label="Periodo" value={seg} onChange={setSeg} items={[{ key: "mes", label: "Mes" }, { key: "año", label: "Año" }]} />
                <PeoplePicker label="¿A quién?" value={people} onChange={setPeople as never} />
              </Stack>
            </Card>
          </Section>
          <Section title="Texto y firma">
            <Grid min={340}>
              <Card>
                <Stack>
                  <Listen text="Antes de abrir la pluma pide identificación oficial." />
                  <RichText html={html} />
                </Stack>
              </Card>
              <RichEditor label="Contenido de la clase" value={html} onChange={setHtml} onImage={async () => "/icons/icon-192.png"} />
              <SignaturePad onSave={() => toast.ok("Firma guardada")} />
              <ImageField url={null} onPick={() => {}} />
            </Grid>
          </Section>
          <Callout tone="warn" title="Faltan las consignas" action={<Button size="sm">Subirlas</Button>}>
            Quien llegue a este servicio no va a tener qué estudiar.
          </Callout>
          <Callout tone="bad">No se pudo guardar.</Callout>
          <Callout tone="ok">Todos están al día.</Callout>
          <Empty icon={BookOpen} title="Todavía no hay cursos" action={<Button variant="primary">Crear el primero</Button>}>
            Aquí van a salir los que asignes a este servicio.
          </Empty>
          <Buttons>
            <Button variant="danger" icon={Trash2}>
              Quitar
            </Button>
            <Button variant="whatsapp" icon={Send}>
              Mandar por WhatsApp
            </Button>
            <Button busy variant="primary">
              Guardando
            </Button>
            <Button disabled>Apagado</Button>
            <IconButton icon={Pencil} label="Editar" boxed />
            <IconButton icon={Pencil} label="Editar" on />
          </Buttons>
        </Stack>
      </Split>
      <SaveBar dirty={text !== "Planta Norte"} busy={false} onSave={() => {}} onDiscard={() => setText("Planta Norte")} />
      <Dialog
        open={open}
        onClose={() => setOpen(false)}
        title="Asignar curso"
        lead="Lo van a ver en su teléfono al momento."
        dirty={text !== "Planta Norte"}
        onSubmit={() => setOpen(false)}
        footer={
          <>
            <Button onClick={() => setOpen(false)}>Cancelar</Button>
            <Button variant="primary" type="submit">
              Asignar
            </Button>
          </>
        }
      >
        <Stack>
          <TextField label="Nombre" value={text} onChange={setText} autoFocus />
          <DateField label="Plazo" value={date} onChange={setDate} />
        </Stack>
      </Dialog>
    </Page>
  );
}
