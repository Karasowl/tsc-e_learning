/**
 * Quiénes salen en los datos de ejemplo. Todo es inventado: personas, clientes, teléfonos y
 * direcciones. Los días se cuentan hacia atrás desde hoy.
 */
import type { ClientInput, Permission, Role, ServiceInput } from "../src/contract.js";

/** La de todas las cuentas de ejemplo. También está en README.md. */
export const PASSWORD = "Capacita2026!";

export type ServiceKey = "planta" | "oficinas" | "encinos" | "plaza" | "almacen";

export type Staff = {
  key: string;
  name: string;
  email: string;
  jobTitle: string;
  /** Su presentación, como la leen los colaboradores en sus cursos. */
  bio?: string;
  roles: Role[];
  since: number;
  /** Los de costumbre de su rol si no se dice otra cosa. */
  permissions?: Permission[];
  /** Archivo con su firma, en demo/files/ */
  signature?: string;
};

export const SUPERADMIN = { name: "Irene Duarte Solano", email: "super@tsc.local", jobTitle: "Dirección" };

export const STAFF: Staff[] = [
  {
    key: "karla",
    name: "Karla Mora Escalante",
    email: "admin@tsc.local",
    jobTitle: "Coordinación de capacitación",
    roles: ["ADMIN"],
    since: 399
  },
  {
    key: "rosa",
    name: "Rosa Beltrán Quiroz",
    email: "rh@tsc.local",
    jobTitle: "Capital humano",
    roles: ["ADMIN"],
    since: 398,
    permissions: ["ASSIGNMENTS_MANAGE", "PEOPLE_VIEW", "PEOPLE_MANAGE", "CERTIFICATES_ISSUE", "CLIENT_REPORTS", "ANNOUNCEMENTS_PUBLISH"]
  },
  {
    key: "mario",
    name: "Mario Salas Rentería",
    email: "instructor@tsc.local",
    jobTitle: "Instructor de seguridad intramuros",
    bio: "Doce años en plantas y centros de distribución, primero como guardia y luego como jefe de turno.\nSi algo de la clase no se parece a lo que ves en tu servicio, dímelo y lo revisamos juntos.",
    roles: ["TEACHER", "STUDENT"],
    since: 399,
    signature: "firma-instructor.png"
  },
  {
    key: "diana",
    name: "Diana Prado Villaseñor",
    email: "instructor2@tsc.local",
    jobTitle: "Instructora de atención y emergencias",
    bio: "Técnica en urgencias y brigadista. Doy primeros auxilios, fuego y trato con el público.\nEn la práctica todos participan: ven con ropa cómoda.",
    roles: ["TEACHER"],
    since: 390,
    signature: "firma-instructora.png"
  },
  {
    key: "ernesto",
    name: "Ernesto Vidal Soto",
    email: "supervisor@tsc.local",
    jobTitle: "Supervisor de zona",
    roles: ["TEACHER"],
    since: 200,
    permissions: ["ASSIGNMENTS_MANAGE", "TRAINING_RELEASE", "PEOPLE_VIEW", "ANNOUNCEMENTS_PUBLISH"]
  }
];

/** Mario además de capacitar toma los cursos de todos, y los renueva antes de que venzan. */
export const STUDYING_STAFF = [
  { key: "mario", course: "control-de-accesos", days: [394, 40] },
  { key: "mario", course: "bitacora-y-reportes", days: [387, 33] }
];

/** Firman las constancias además de quien capacitó. */
export const SIGNATORIES = [
  { name: "Irene Duarte Solano", jobTitle: "Dirección general", signature: "firma-direccion.png" },
  { name: "Rosa Beltrán Quiroz", jobTitle: "Capital humano", signature: "firma-capital-humano.png" }
];

export type DemoClient = ClientInput & {
  key: string;
  since: number;
  services: Array<ServiceInput & { key: ServiceKey; managers: string[] }>;
};

export const CLIENTS: DemoClient[] = [
  {
    key: "encinos",
    name: "Residencial Los Encinos",
    contactName: "Administración del fraccionamiento",
    contactEmail: "administracion@encinos.local",
    contactPhone: "7220000901",
    since: 396,
    services: [
      {
        key: "encinos",
        name: "Los Encinos, caseta principal",
        address: "Paseo de los Encinos 100",
        city: "Metepec",
        serviceLine: "Seguridad residencial",
        managers: ["diana"]
      }
    ]
  },
  {
    key: "nevado",
    name: "Industrias del Nevado",
    contactName: "Coordinación de seguridad patrimonial",
    contactEmail: "seguridad@nevado.local",
    contactPhone: "7220000902",
    notes: "Piden el reporte los primeros días de cada mes.",
    since: 396,
    services: [
      {
        key: "planta",
        name: "Planta Nevado",
        address: "Parque Industrial Las Lomas, nave 12",
        city: "Toluca",
        serviceLine: "Seguridad intramuros",
        managers: ["mario"]
      },
      {
        key: "oficinas",
        name: "Oficinas Nevado",
        address: "Avenida Central 45, piso 3",
        city: "Toluca",
        serviceLine: "Seguridad intramuros",
        managers: ["mario"]
      }
    ]
  },
  {
    key: "cerro",
    name: "Logística Cerro Alto",
    contactName: "Jefatura de almacén",
    contactPhone: "7220000903",
    since: 390,
    services: [
      {
        key: "almacen",
        name: "Almacén Cerro Alto",
        address: "Carretera al Cerro, kilómetro 8",
        city: "Lerma",
        serviceLine: "Cadena de suministro",
        managers: ["mario"]
      }
    ]
  },
  {
    key: "mirador",
    name: "Plaza Mirador",
    contactName: "Gerencia de la plaza",
    contactEmail: "gerencia@mirador.local",
    contactPhone: "7220000904",
    since: 296,
    services: [
      {
        key: "plaza",
        name: "Plaza Mirador",
        address: "Boulevard Mirador 2200",
        city: "Metepec",
        serviceLine: "Centros comerciales",
        managers: ["ernesto", "diana"]
      }
    ]
  }
];

export type ProfileName = "Guardia" | "Jefe de turno" | "Jefe de servicio";

/**
 * Hasta dónde llega con un curso y ahí se queda: tantas clases, con el examen listo para
 * presentar, reprobado, faltando a la capacitación en sitio o sin renovar.
 */
export type Stop = number | "exam" | "failed" | "session" | "no-renew";

export type Guard = {
  key: string;
  name: string;
  code: string;
  hired: number;
  service: ServiceKey | null;
  position?: string;
  /** Cubre también otro servicio. */
  covers?: ServiceKey;
  email?: string;
  phone?: string;
  profile: ProfileName;
  /** Qué tan seguido estudia: la probabilidad de que lo haga un día cualquiera. */
  pace: number;
  /** Qué tan bien contesta: la probabilidad de acertar una pregunta. */
  skill: number;
  stops?: Record<string, Stop>;
  /** Lo que hizo en días precisos, y cómo le fue. Esos cursos ya no los toca al azar. */
  diary?: Array<{ ago: number; time: string; course: string; lessons?: number; exam: "pass" | "no" | "fail" }>;
  /** Días que tarda en activar su cuenta. Sin decir, la activa en el momento. Null: nunca la activó. */
  activates?: number | null;
  /** Cuándo se dio de baja. */
  leaves?: number;
};

export const GUARDS: Guard[] = [
  {
    key: "luis",
    name: "Luis Pérez Aguilar",
    code: "TSC-001",
    hired: 358,
    service: "encinos",
    position: "Caseta",
    email: "guardia@tsc.local",
    phone: "7220000001",
    profile: "Guardia",
    pace: 0.75,
    skill: 0.95,
    stops: { "control-de-accesos": "no-renew" },
    // Hace 12 días cambió de servicio y ahí tiene de todo: algo a medias, algo listo y algo reprobado.
    diary: [
      { ago: 356, time: "19:10", course: "control-de-accesos", lessons: 3, exam: "no" },
      { ago: 354, time: "20:05", course: "control-de-accesos", lessons: 9, exam: "no" },
      { ago: 353, time: "19:30", course: "control-de-accesos", exam: "pass" },
      { ago: 10, time: "19:40", course: "consignas-planta", lessons: 1, exam: "no" },
      { ago: 8, time: "20:15", course: "cadena-de-suministro", lessons: 2, exam: "no" },
      { ago: 6, time: "13:20", course: "conato-de-incendio", lessons: 2, exam: "no" },
      { ago: 4, time: "20:30", course: "conato-de-incendio", lessons: 9, exam: "no" },
      { ago: 3, time: "19:55", course: "consignas-planta", lessons: 9, exam: "no" },
      { ago: 2, time: "18:45", course: "consignas-planta", exam: "fail" },
      { ago: 1, time: "20:10", course: "cadena-de-suministro", lessons: 1, exam: "no" }
    ]
  },
  {
    key: "guadalupe",
    name: "Guadalupe Torres Nava",
    code: "TSC-002",
    hired: 392,
    service: "encinos",
    position: "Jefe de turno",
    phone: "7220000002",
    profile: "Jefe de turno",
    pace: 0.7,
    skill: 0.96
  },
  {
    key: "jose",
    name: "José Ramírez Luna",
    code: "TSC-003",
    hired: 392,
    service: "planta",
    position: "Rondín",
    phone: "7220000003",
    profile: "Guardia",
    pace: 0.5,
    skill: 0.88,
    stops: { "control-de-accesos": "no-renew" }
  },
  {
    key: "carmen",
    name: "Carmen Ortiz Vega",
    code: "TSC-004",
    hired: 392,
    service: "planta",
    position: "Jefe de turno",
    email: "carmen.ortiz@correo.local",
    phone: "7220000004",
    profile: "Jefe de turno",
    pace: 0.8,
    skill: 0.97
  },
  {
    key: "miguel",
    name: "Miguel Ángel Sánchez Rojas",
    code: "TSC-005",
    hired: 386,
    service: "almacen",
    position: "Andén",
    phone: "7220000005",
    profile: "Guardia",
    pace: 0.5,
    skill: 0.91
  },
  {
    key: "raul",
    name: "Raúl Domínguez Peña",
    code: "TSC-006",
    hired: 386,
    service: "almacen",
    position: "Jefe de turno",
    phone: "7220000006",
    profile: "Jefe de turno",
    pace: 0.65,
    skill: 0.94
  },
  {
    key: "gerardo",
    name: "Gerardo Núñez Cabrera",
    code: "TSC-007",
    hired: 386,
    service: "planta",
    position: "Acceso peatonal",
    phone: "7220000007",
    profile: "Guardia",
    pace: 0.3,
    skill: 0.8,
    leaves: 40
  },
  {
    key: "fernanda",
    name: "María Fernanda Hernández de la Cruz",
    code: "TSC-008",
    hired: 298,
    service: "planta",
    position: "Acceso peatonal",
    email: "fernanda.hernandez@correo.local",
    phone: "7220000008",
    profile: "Guardia",
    pace: 0.75,
    skill: 0.96
  },
  {
    key: "roberto",
    name: "Roberto Cruz Medina",
    code: "TSC-009",
    hired: 284,
    service: "planta",
    position: "Acceso vehicular",
    phone: "7220000009",
    profile: "Guardia",
    pace: 0.4,
    skill: 0.84
  },
  {
    key: "veronica",
    name: "Verónica Martínez Solís",
    code: "TSC-010",
    hired: 270,
    service: "encinos",
    position: "Caseta",
    phone: "7220000010",
    profile: "Guardia",
    pace: 0.7,
    skill: 0.94
  },
  {
    key: "juan",
    name: "Juan Carlos Flores Díaz",
    code: "TSC-011",
    hired: 255,
    service: "encinos",
    position: "Rondín",
    phone: "7220000011",
    profile: "Guardia",
    pace: 0.45,
    skill: 0.87
  },
  {
    key: "patricia",
    name: "Patricia Jiménez Lara",
    code: "TSC-012",
    hired: 240,
    service: "plaza",
    position: "Pasillos",
    phone: "7220000012",
    profile: "Guardia",
    pace: 0.35,
    skill: 0.85
  },
  {
    key: "oscar",
    name: "Óscar Delgado Ríos",
    code: "TSC-013",
    hired: 238,
    service: "plaza",
    position: "Estacionamiento",
    phone: "7220000013",
    profile: "Guardia",
    pace: 0.12,
    skill: 0.8
  },
  {
    key: "teresa",
    name: "Teresa Morales Fuentes",
    code: "TSC-014",
    hired: 221,
    service: "almacen",
    position: "Monitoreo",
    phone: "7220000014",
    profile: "Guardia",
    pace: 0.7,
    skill: 0.96
  },
  {
    key: "arturo",
    name: "Arturo Vargas Mejía",
    code: "TSC-015",
    hired: 176,
    service: "planta",
    position: "Rondín",
    phone: "7220000015",
    profile: "Guardia",
    pace: 0.55,
    skill: 0.9
  },
  {
    key: "silvia",
    name: "Silvia Castillo Romero",
    code: "TSC-016",
    hired: 168,
    service: "encinos",
    position: "Caseta",
    phone: "7220000016",
    profile: "Guardia",
    pace: 0.6,
    skill: 0.92
  },
  {
    key: "hector",
    name: "Héctor Navarro Ibarra",
    code: "TSC-017",
    hired: 150,
    service: "plaza",
    position: "Pasillos",
    phone: "7220000017",
    profile: "Guardia",
    pace: 0.1,
    skill: 0.82
  },
  {
    key: "adriana",
    name: "Adriana Guzmán Ponce",
    code: "TSC-018",
    hired: 139,
    service: "oficinas",
    position: "Recepción",
    email: "adriana.guzman@correo.local",
    phone: "7220000018",
    profile: "Guardia",
    pace: 0.6,
    skill: 0.94
  },
  {
    key: "fernando",
    name: "Fernando Reyes Acosta",
    code: "TSC-019",
    hired: 118,
    service: "almacen",
    position: "Andén",
    phone: "7220000019",
    profile: "Guardia",
    pace: 0.6,
    skill: 0.91
  },
  {
    key: "leticia",
    name: "Leticia Mendoza Cortés",
    code: "TSC-020",
    hired: 101,
    service: "encinos",
    position: "Rondín",
    phone: "7220000020",
    profile: "Guardia",
    pace: 0.65,
    skill: 0.93
  },
  {
    key: "sergio",
    name: "Sergio Aguirre Valdez",
    code: "TSC-021",
    hired: 26,
    service: "planta",
    position: "Acceso vehicular",
    phone: "7220000021",
    profile: "Guardia",
    pace: 0.6,
    skill: 0.89,
    diary: [
      { ago: 9, time: "14:10", course: "conato-de-incendio", lessons: 3, exam: "no" },
      { ago: 5, time: "15:25", course: "conato-de-incendio", lessons: 9, exam: "fail" }
    ]
  },
  {
    key: "norma",
    name: "Norma Campos Olvera",
    code: "TSC-022",
    hired: 31,
    service: "plaza",
    position: "Estacionamiento",
    phone: "7220000022",
    profile: "Guardia",
    pace: 0.3,
    skill: 0.87,
    diary: [
      { ago: 12, time: "11:05", course: "extorsion-y-amenaza", lessons: 4, exam: "no" },
      { ago: 9, time: "11:40", course: "extorsion-y-amenaza", lessons: 9, exam: "fail" }
    ]
  },
  {
    key: "eduardo",
    name: "Eduardo Salinas Bravo",
    code: "TSC-023",
    hired: 41,
    service: "almacen",
    position: "Andén",
    phone: "7220000023",
    profile: "Guardia",
    pace: 0.5,
    skill: 0.9,
    // Con dos cursos a medias, su servicio queda en amarillo.
    stops: { "conato-de-incendio": 1, "cadena-de-suministro": 4 }
  },
  {
    key: "claudia",
    name: "Claudia Espinosa Trejo",
    code: "TSC-024",
    hired: 33,
    service: "oficinas",
    position: "Recepción",
    profile: "Guardia",
    pace: 0.4,
    skill: 0.92,
    stops: { "bitacora-y-reportes": 2 }
  },
  {
    key: "martha",
    name: "Martha Elena Contreras Zúñiga",
    code: "TSC-025",
    hired: 88,
    service: "encinos",
    position: "Comodín",
    covers: "almacen",
    phone: "7220000025",
    profile: "Guardia",
    pace: 0.6,
    skill: 0.93
  },
  {
    key: "pedro",
    name: "Pedro Luna Escobar",
    code: "TSC-026",
    hired: 5,
    service: "encinos",
    position: "Rondín",
    phone: "7220000026",
    profile: "Guardia",
    pace: 0,
    skill: 0.9,
    activates: null
  },
  {
    key: "yolanda",
    name: "Yolanda Rosales Tapia",
    code: "TSC-027",
    hired: 2,
    service: "plaza",
    position: "Pasillos",
    profile: "Guardia",
    pace: 0,
    skill: 0.9,
    activates: null
  },
  {
    key: "ana",
    name: "Ana Sofía Rivera Campos",
    code: "TSC-028",
    hired: 2,
    service: "planta",
    position: "Acceso peatonal",
    phone: "7220000028",
    profile: "Guardia",
    pace: 0,
    skill: 0.9,
    activates: 1
  }
];
