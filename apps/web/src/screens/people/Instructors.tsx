"use client";

/** Instructores: quiénes son, qué puede hacer cada quien y cómo los evalúan. */
import { GraduationCap, SearchX, UserPlus } from "lucide-react";
import type { PermissionCatalog, StaffRow } from "@/lib/contract";
import { useApi } from "@/lib/data";
import { normalize, plural } from "@/lib/format";
import { useQuery } from "@/lib/router";
import { Button, type Column, DataTable, Empty, Filters, Loaded, Page, PageHeader, Soft, Stack, Tabs } from "@/ui";
import { loginColumn, Pair, personColumn, powersColumn } from "./staff/cells";
import { useNewStaff } from "./staff/NewStaff";
import { StaffDetail } from "./staff/StaffDetail";
import { ratingText } from "./staff/SurveyResults";
import { SurveyQuestions } from "./staff/SurveyQuestions";

const HOME = "/gestion/instructores";
const detail = (id: string) => `${HOME}?ver=${id}`;

export default function Instructors() {
  const [{ ver }, setQuery] = useQuery({ ver: "" });
  // Aquí arriba, para que el enlace de acceso siga a la vista cuando atrás ya se abrió su ficha.
  const create = useNewStaff("TEACHER", (id) => setQuery({ ver: id }, { push: true }));
  return (
    <Page width="wide">
      {ver ? <StaffDetail id={ver} back={{ href: HOME, label: "Instructores" }} /> : <Everyone onCreate={create.open} />}
      {create.dialogs}
    </Page>
  );
}

function Everyone({ onCreate }: { onCreate: () => void }) {
  const [query, setQuery] = useQuery({ vista: "personas", search: "" });
  const staff = useApi<StaffRow[]>("/staff", { role: "TEACHER" });
  const add = (
    <Button variant="primary" icon={UserPlus} onClick={onCreate}>
      Nombrar instructor
    </Button>
  );
  return (
    <>
      <PageHeader title="Instructores" lead="Arman los cursos, capacitan en sitio y refuerzan a quien reprueba. Tú decides qué puede hacer cada quien." actions={add} />
      <Tabs
        label="Apartados"
        value={query.vista}
        onChange={(vista) => setQuery({ vista })}
        items={[
          { key: "personas", label: "Personas", count: staff.data?.length },
          { key: "preguntas", label: "Preguntas de evaluación" }
        ]}
      >
        {query.vista === "preguntas" ? (
          <SurveyQuestions />
        ) : (
          <Loaded
            of={staff}
            empty={(rows) =>
              rows.length === 0 && (
                <Empty icon={GraduationCap} title="Todavía no hay instructores">
                  Nombra al primero. Puede ser alguien que ya tenga cuenta o una persona nueva.
                </Empty>
              )
            }
          >
            {(rows) => <People rows={rows} search={query.search} onSearch={(search) => setQuery({ search })} />}
          </Loaded>
        )}
      </Tabs>
    </>
  );
}

function People({ rows, search, onSearch }: { rows: StaffRow[]; search: string; onSearch: (text: string) => void }) {
  const catalog = useApi<PermissionCatalog>("/permissions");
  const found = rows.filter((row) => normalize([row.name, row.email, row.phone].join(" ")).includes(normalize(search)));
  const columns: Column<StaffRow>[] = [
    personColumn,
    powersColumn(catalog.data),
    {
      key: "work",
      title: "A su cargo",
      cell: (row) => <Pair main={plural(row.courses, "curso", "cursos")} second={plural(row.services, "servicio", "servicios")} />
    },
    {
      key: "survey",
      title: "Evaluación",
      cell: ({ survey }) =>
        survey ? (
          <Pair main={ratingText(survey.average)} second={plural(survey.responses, "respuesta", "respuestas")} />
        ) : (
          <Soft>Faltan respuestas</Soft>
        )
    },
    loginColumn
  ];
  return (
    <Stack gap={4}>
      <Filters search={{ value: search, onChange: onSearch, label: "Buscar instructor", placeholder: "Nombre, celular o correo" }} />
      {found.length > 0 ? (
        <DataTable label="Instructores" rows={found} rowKey={(row) => row.id} href={(row) => detail(row.id)} columns={columns} />
      ) : (
        <Empty icon={SearchX} title={`Nadie coincide con "${search}"`} action={<Button onClick={() => onSearch("")}>Borrar búsqueda</Button>} />
      )}
    </Stack>
  );
}
