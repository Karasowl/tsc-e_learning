/**
 * Acuerdo entre la web y la API: qué se pide, qué se manda y qué regresa.
 *
 * Este archivo existe dos veces y las dos son idénticas: apps/api/src/contract.ts y
 * apps/web/src/lib/contract.ts. Se cambia el de la API y se copia con `pnpm contract`.
 * Una prueba de la API falla si alguien cambia uno solo.
 *
 * Reglas para todo lo de abajo
 *  - Se manda y se recibe JSON. Las fechas van en texto ISO y los porcentajes de 0 a 100.
 *  - Sin decir "público", toda ruta pide sesión: `Authorization: Bearer <token>`.
 *  - [PERMISO] es lo que hace falta además de la sesión. [personal] es cualquier
 *    instructor o administrador. Lo que cada quien ve se recorta a su alcance: el
 *    instructor, a sus cursos y servicios. [A | B] pide uno de los dos y [A + B], los dos.
 *  - Las listas largas aceptan ?page=1&pageSize=30 y regresan Page<T>.
 *  - Los errores regresan ApiError con un texto en español listo para enseñarse.
 *  - Los campos que terminan en Url y son de fotos, portadas o archivos traen una ruta
 *    relativa a la API ya lista (con su firma si es privada).
 *  - Los textos `...Label`, `message` y `detail` vienen redactados para la persona.
 */

// ===========================================================================
// Comunes
// ===========================================================================

export type IsoDate = string;
export type Ok = { ok: true };
export type Page<T> = { items: T[]; total: number; page: number; pageSize: number };

/** `fields` dice qué corregir en cada campo del formulario ("email", "rows.3.name"). */
export type ApiError = { error: string; code?: string; fields?: Record<string, string> };

export type Role = "SUPERADMIN" | "ADMIN" | "TEACHER" | "STUDENT";
export type UserStatus = "ACTIVE" | "INVITED" | "DISABLED";

export type Permission =
  | "COURSES_CREATE"
  | "COURSES_PUBLISH"
  | "COURSES_ALL"
  | "ASSIGNMENTS_MANAGE"
  | "TRAINING_RELEASE"
  | "PEOPLE_VIEW"
  | "PEOPLE_MANAGE"
  | "INSTRUCTORS_MANAGE"
  | "CERTIFICATES_ISSUE"
  | "CERTIFICATES_DESIGN"
  | "CLIENTS_MANAGE"
  | "CLIENT_REPORTS"
  | "ANNOUNCEMENTS_PUBLISH"
  | "AUDIT_VIEW";

/** En qué va una persona con un curso. Los textos están en lib/training-status.ts. */
export type TrainingStatus =
  | "NOT_STARTED"
  | "IN_PROGRESS"
  | "WAITING_SESSION"
  | "REINFORCEMENT"
  | "OVERDUE"
  | "COMPLETED"
  | "EXPIRED"
  | "SUSPENDED";

/** NONE: todavía no hay a quién medir. */
export type TrafficLight = "GREEN" | "YELLOW" | "RED" | "NONE";

export type CourseKind = "COURSE" | "SITE_ORDERS";
export type CourseStatus = "DRAFT" | "IN_REVIEW" | "PUBLISHED" | "ARCHIVED";

export type PersonRef = { id: string; name: string; jobTitle: string | null; photoUrl: string | null };
export type CourseRef = { id: string; title: string; kind: CourseKind };
export type ServiceRef = { id: string; name: string; clientId: string | null; clientName: string | null };

export type TopicScore = { topic: string; correct: number; total: number; percent: number };
/** assigned no cuenta lo que está en pausa. percent es null si no hay nada asignado. */
export type Compliance = { assigned: number; accredited: number; percent: number | null; light: TrafficLight };

export type FileLink = { id: string; title: string; url: string; mimeType: string | null; sizeBytes: number | null };

// ===========================================================================
// 1. Entrada y cuenta propia
// ===========================================================================
// GET    /public/info                         público            → PublicInfo
// POST   /auth/login                          público LoginInput → Session
//          401 INVALID_CREDENTIALS · 403 DISABLED · 429 TOO_MANY
// POST   /auth/google        {credential, shared?} público       → Session     404 NO_ACCOUNT
// POST   /auth/recover       {identifier}     público            → Ok (siempre igual, exista o no la cuenta)
// GET    /auth/invitation/:token              público            → AccessLinkInfo  404 NOT_FOUND · 410 USED | EXPIRED
// POST   /auth/invitation/:token/activate     público {password, phone?, shared?} → Session
// GET    /me                                                     → Me
// PUT    /me                 MeInput                             → Me
// POST   /me/photo           multipart file                      → Me
// DELETE /me/photo                                               → Me
// POST   /me/signature       multipart file (PNG)  [personal]    → Me
// DELETE /me/signature                                           → Me
// POST   /me/password        {currentPassword?, newPassword}     → {token}
// POST   /me/logout-others                                       → {token}
// Con mustChangePassword, todo lo demás regresa 403 PASSWORD_CHANGE_REQUIRED.
// GET /me trae el encabezado X-Session-Token cuando la sesión lleva más de un día: la web
// guarda esa en lugar de la anterior. En un teléfono compartido no se renueva.

export const PASSWORD_MIN = 8;

export type Support = { name: string; whatsapp: string; email: string };
export type PublicInfo = { googleClientId: string | null; support: Support };

export type LoginInput = {
  /** Correo, número de empleado o celular. */
  identifier: string;
  password: string;
  /** Teléfono compartido en la caseta: la sesión dura un turno y no se guarda. */
  shared?: boolean;
};
export type Session = { token: string; user: Me };

export type AccessLinkInfo = {
  purpose: "ACTIVATION" | "RECOVERY";
  name: string;
  /** Con qué va a entrar: su correo, número de empleado o celular. */
  identifier: string;
  hasPhone: boolean;
};

export type Me = {
  id: string;
  name: string;
  email: string | null;
  phone: string | null;
  employeeCode: string | null;
  jobTitle: string | null;
  bio: string | null;
  photoUrl: string | null;
  signatureUrl: string | null;
  roles: Role[];
  permissions: Permission[];
  /** Pantalla de inicio que le toca: el rol con más alcance. */
  home: Role;
  /** También toma cursos: ve "Mi capacitación" además de su panel. */
  learns: boolean;
  service: (ServiceRef & { position: string | null }) | null;
  mustChangePassword: boolean;
  hasPassword: boolean;
  unreadNotices: number;
};

export type MeInput = {
  /** Cambiar el celular o el correo pide la contraseña actual: con ellos se entra. */
  phone?: string | null;
  email?: string | null;
  currentPassword?: string;
  bio?: string | null;
  /** Solo con PEOPLE_MANAGE: el nombre sale en las constancias. */
  name?: string;
};

// ===========================================================================
// 2. Personas
// ===========================================================================
// GET    /people  ?search&role&status&serviceId&clientId&jobProfileId&training=OVERDUE|REINFORCEMENT|READY|NONE&page
//                                             [PEOPLE_VIEW]      → Page<PersonRow>
// GET    /people/options ?search&serviceId&courseId&exclude=enrolled&role&limit   [personal] → PersonOption[]
//        (role: de costumbre colaboradores. ANY busca entre todas las cuentas)
// POST   /people             PersonInput      [PEOPLE_MANAGE]    → 201 PersonCreated   409 DUPLICATE (fields)
// GET    /people/:id                          [PEOPLE_VIEW]      → PersonFile
// PUT    /people/:id         PersonInput      [PEOPLE_MANAGE + PEOPLE_VIEW] → PersonFile
// GET    /people/:id/move ?serviceId&position&jobProfileId  [PEOPLE_MANAGE] → MovePreview
//          Qué pasaría con sus cursos al cambiarlo de servicio o de puesto, sin cambiar nada. serviceId vacío: sin servicio.
// PUT    /people/:id/status  {status}         [PEOPLE_MANAGE]    → Ok   (ACTIVE | DISABLED)
// PUT    /people/:id/roles   {roles}          [INSTRUCTORS_MANAGE] → Ok & AccessClosed (el rol de administración solo lo da o quita el superadministrador)
// POST   /people/:id/access-link              [PEOPLE_MANAGE]    → AccessLink (activar o recuperar)
// POST   /people/:id/temporary-password       [PEOPLE_MANAGE]    → {password} (la cambia al entrar)
// DELETE /people/:id                          [PEOPLE_MANAGE]    → Ok   solo si nunca entró ni tiene historia (409)
// POST   /people/:id/photo   multipart file   [PEOPLE_MANAGE]    → {photoUrl}
// POST   /people/:id/external-certificates    multipart file? + title, issuer, issuedAt?, validUntil?  [PEOPLE_MANAGE] → ExternalCertificate
// DELETE /external-certificates/:id           [PEOPLE_MANAGE]    → Ok
// POST   /people/import      ImportInput      [PEOPLE_MANAGE]    → ImportResult (con dryRun no guarda nada)

export type PersonRow = PersonRef & {
  email: string | null;
  phone: string | null;
  employeeCode: string | null;
  status: UserStatus;
  roles: Role[];
  service: (ServiceRef & { position: string | null }) | null;
  training: Compliance & { overdue: number; reinforcement: number };
  lastLoginAt: IsoDate | null;
};

export type PersonOption = PersonRef & { employeeCode: string | null; serviceName: string | null };

export type PersonInput = {
  name: string;
  email?: string | null;
  phone?: string | null;
  employeeCode?: string | null;
  jobProfileId?: string | null;
  /** Puesto escrito a mano, para quien no es de operación. */
  jobTitle?: string | null;
  hiredAt?: IsoDate | null;
  /** Servicio donde trabaja y su puesto ahí. Cambiarlo cierra el anterior. */
  serviceId?: string | null;
  position?: string | null;
  /** Solo al crear. De costumbre, STUDENT. */
  roles?: Role[];
};

/** Enlace de un solo uso para activar la cuenta o recuperar el acceso. */
export type AccessLink = {
  url: string;
  expiresAt: IsoDate;
  /** Mensaje listo para copiar, ya con el enlace. */
  message: string;
  /** Abre WhatsApp con el mensaje escrito. Null si no hay celular. */
  whatsappUrl: string | null;
  emailSent: boolean;
};

/**
 * Al darle un cargo o más permisos se cierran sus sesiones, y sus enlaces y su contraseña temporal
 * dejan de servir. needsLink: se quedó sin con qué entrar, y hay que mandarle un enlace nuevo.
 */
export type AccessClosed = { needsLink: boolean };

export type PersonCreated = { person: PersonRow; access: AccessLink; assigned: number };

/** enter: le llegan. pause: quedan en pausa, con su avance guardado. keep: siguen igual. */
export type MovePreview = { enter: CourseRef[]; pause: CourseRef[]; keep: CourseRef[] };

export type ExternalCertificate = {
  id: string;
  title: string;
  issuer: string;
  issuedAt: IsoDate | null;
  validUntil: IsoDate | null;
  file: FileLink | null;
};

export type PersonFile = {
  person: PersonRow & {
    hiredAt: IsoDate | null;
    bio: string | null;
    createdAt: IsoDate;
    jobProfile: { id: string; name: string; level: number } | null;
    mustChangePassword: boolean;
    /** Lo que quien mira puede hacer con esta cuenta. */
    canEdit: boolean;
    grantableRoles: Role[];
  };
  growth: { xp: number; rankName: string; streak: number; averageScore: number | null; hours: number };
  topics: TopicScore[];
  assignments: AssignmentRow[];
  attempts: AttemptRow[];
  reinforcements: ReinforcementRow[];
  certificates: CertificateRow[];
  externalCertificates: ExternalCertificate[];
  services: Array<{ id: string; service: ServiceRef; position: string | null; startedAt: IsoDate; endedAt: IsoDate | null }>;
  sessions: Array<{
    id: string;
    title: string;
    startsAt: IsoDate;
    instructorName: string | null;
    attended: boolean | null;
    practiceOk: boolean | null;
    notes: string | null;
  }>;
  /** Qué le falta para el siguiente puesto. Null si ya está en el último o no hay puestos. */
  nextProfile: { id: string; name: string; done: number; total: number; missing: CourseRef[] } | null;
  /** Solo con AUDIT_VIEW. */
  history: AuditRow[] | null;
};

export type ImportRow = {
  name: string;
  employeeCode?: string;
  phone?: string;
  email?: string;
  service?: string;
  position?: string;
  hiredAt?: string;
};
export type ImportInput = {
  rows: ImportRow[];
  dryRun: boolean;
  /** Dar de alta los servicios que no existan. */
  createServices: boolean;
};
export type ImportResult = {
  created: number;
  updated: number;
  /** Ya estaban igual: no hay nada que cambiarles. */
  same: number;
  failed: number;
  rows: Array<{
    row: number;
    name: string;
    result: "CREATED" | "UPDATED" | "SAME" | "FAILED";
    /** Qué se hizo o qué hay que corregir. */
    message: string;
    /** Qué corregir en cada dato del renglón, si se sabe cuál es. */
    fields: Record<string, string>;
    /** Ese nombre ya tiene cuenta o viene dos veces. No impide guardar, pero hay que verlo antes. */
    warning: string | null;
    personId: string | null;
    access: AccessLink | null;
  }>;
};

// ===========================================================================
// 3. Personal, permisos y ajustes
// ===========================================================================
// GET    /permissions                         [personal]         → PermissionCatalog
// GET    /staff  ?role=ADMIN|TEACHER          [INSTRUCTORS_MANAGE] → StaffRow[] (administradores solo los ve el superadministrador)
// GET    /staff/:id                           [INSTRUCTORS_MANAGE] → StaffRow
// PUT    /staff/:id/permissions {permissions: Permission[] | null}  [INSTRUCTORS_MANAGE] → StaffRow & AccessClosed (null: los de costumbre)
// POST   /staff/:id/close-sessions            superadministrador → Ok
// GET    /settings                            [personal]         → OrgSettings
// PUT    /settings/:section  (la sección completa)  superadministrador → OrgSettings
// GET    /settings/status                     superadministrador → SystemStatus
// GET    /job-profiles                        [personal]         → JobProfile[]
// POST   /job-profiles       JobProfileInput  [CLIENTS_MANAGE]   → 201 JobProfile
// PUT    /job-profiles/:id   JobProfileInput  [CLIENTS_MANAGE]   → JobProfile (reasigna cursos a su gente)
// DELETE /job-profiles/:id                    [CLIENTS_MANAGE]   → Ok   409 si hay gente en ese puesto
// GET    /job-profiles/:id/people             [PEOPLE_VIEW]      → ProfileReadiness[] (quién está listo para ese puesto)
// GET    /job-profiles/:id/reach ?courseIds   [CLIENTS_MANAGE]   → AssignReach (a cuánta de su gente le llegarían esos cursos)

export type PermissionInfo = {
  key: Permission;
  group: string;
  label: string;
  description: string;
  roles: Role[];
  defaults: Role[];
};
export type PermissionPreset = {
  key: string;
  label: string;
  description: string;
  role: "ADMIN" | "TEACHER";
  permissions: Permission[];
};
export type PermissionCatalog = { items: PermissionInfo[]; presets: PermissionPreset[]; max: 15 };

export type StaffRow = PersonRef & {
  email: string | null;
  phone: string | null;
  status: UserStatus;
  roles: Role[];
  permissions: Permission[];
  /** Falso: tiene los permisos de costumbre de su rol. */
  customized: boolean;
  /** Los que quien mira puede encender o apagar. Vacío: no le puede ajustar ninguno. */
  grantable: Permission[];
  /** Puede cambiar su cuenta: datos, enlace de acceso, contraseña temporal y suspenderla. */
  manageable: boolean;
  lastLoginAt: IsoDate | null;
  courses: number;
  services: number;
  /** Cómo la evalúan. Null si faltan respuestas para mostrarlo. */
  survey: { average: number; responses: number } | null;
};

export type OrgSettings = {
  exam: { passingPercent: number; timeLimitMin: number; maxAttempts: number; lockOnFail: boolean };
  light: { green: number; yellow: number };
  deadlines: { defaultDueDays: number; remindDaysBefore: number[] };
  certificates: { expiringDays: number; showScore: boolean };
  surveys: { enabled: boolean; everyDays: number; questionsPerSurvey: number; minResponses: number };
  quietHours: { enabled: boolean; from: number; to: number };
  support: Support;
};

export type SystemStatus = {
  email: { ready: boolean; pending: number; failed: number; lastSentAt: IsoDate | null };
  push: { ready: boolean; devices: number; pending: number };
  files: { count: number; bytes: number };
  people: { active: number; invited: number; disabled: number };
  /** `altered`: las que ya no dicen lo mismo que el día que se emitieron. Lo normal es cero. */
  certificates: { issued: number; altered: number };
};

export type JobProfile = {
  id: string;
  name: string;
  description: string | null;
  level: number;
  active: boolean;
  courses: Array<CourseRef & { status: CourseStatus }>;
  people: number;
};
export type JobProfileInput = {
  name: string;
  description?: string | null;
  level: number;
  active?: boolean;
  courseIds: string[];
};
export type ProfileReadiness = PersonRef & {
  currentProfile: string | null;
  serviceName: string | null;
  done: number;
  total: number;
  /** assigned: ya lo tiene en su lista, aunque todavía no lo acredita. */
  missing: Array<CourseRef & { assigned: boolean }>;
  averageScore: number | null;
};

// ===========================================================================
// 4. Clientes y servicios
// ===========================================================================
// GET    /clients ?search&status              [CLIENTS_MANAGE | CLIENT_REPORTS] → ClientRow[]
// POST   /clients            ClientInput      [CLIENTS_MANAGE]   → 201 ClientDetail
// GET    /clients/:id                         [CLIENTS_MANAGE | CLIENT_REPORTS] → ClientDetail
// PUT    /clients/:id        ClientInput      [CLIENTS_MANAGE]   → ClientDetail
// PUT    /clients/:id/status {status}         [CLIENTS_MANAGE]   → Ok (archivar archiva sus servicios)
// DELETE /clients/:id                         [CLIENTS_MANAGE]   → Ok   409 si tiene servicios o reportes
// GET    /services ?search&clientId&status    [personal]         → ServiceRow[] (el instructor ve los suyos)
// POST   /services           ServiceInput     [CLIENTS_MANAGE]   → 201 ServiceDetail
// GET    /services/:id                        [personal]         → ServiceDetail
// PUT    /services/:id       ServiceInput     [CLIENTS_MANAGE]   → ServiceDetail
// PUT    /services/:id/status {status}        [CLIENTS_MANAGE]   → Ok
// PUT    /services/:id/managers {userIds}     [CLIENTS_MANAGE]   → ServiceDetail
// PUT    /services/:id/courses {courses: ServiceCourseInput[]}   [CLIENTS_MANAGE | ASSIGNMENTS_MANAGE] → {service: ServiceDetail, assigned: number}
// POST   /services/:id/people {userIds, position?, move?}        [CLIENTS_MANAGE | ASSIGNMENTS_MANAGE] → {service, assigned}
//          move: true los saca de su servicio actual. Sin move quedan en los dos (comodines).
// PUT    /services/:id/people/:userId {position}  [CLIENTS_MANAGE | ASSIGNMENTS_MANAGE] → ServiceDetail
// DELETE /services/:id/people/:userId             [CLIENTS_MANAGE | ASSIGNMENTS_MANAGE] → ServiceDetail (queda en su historia)
// GET    /services/:id/coverage ?search       [personal]         → CoveragePerson[] (quién más lo puede cubrir)
// GET    /services/labels                     [CLIENTS_MANAGE]   → ServiceLabel[] (nombres escritos a mano que aún no son servicios)
// POST   /services/from-labels {labels: Array<{label, serviceId?, clientId?}>} [CLIENTS_MANAGE] → {services: number, people: number}

export type ClientRow = {
  id: string;
  name: string;
  contactName: string | null;
  contactEmail: string | null;
  contactPhone: string | null;
  notes: string | null;
  status: "ACTIVE" | "ARCHIVED";
  services: number;
  people: number;
  compliance: Compliance;
  /** Cuándo se le mandó el último reporte. Uno guardado y sin mandar no cuenta. */
  lastReportAt: IsoDate | null;
};
export type ClientDetail = ClientRow & { serviceList: ServiceRow[]; reports: ClientReportRow[] };
export type ClientInput = {
  name: string;
  contactName?: string | null;
  contactEmail?: string | null;
  contactPhone?: string | null;
  notes?: string | null;
};

/** MISSING: nadie ha escrito las consignas de ese servicio. */
export type SiteOrdersState = "MISSING" | "DRAFT" | "PUBLISHED";

export type ServiceRow = {
  id: string;
  name: string;
  client: { id: string; name: string } | null;
  address: string | null;
  city: string | null;
  serviceLine: string | null;
  notes: string | null;
  status: "ACTIVE" | "ARCHIVED";
  managers: PersonRef[];
  people: number;
  /** Personas con todos los cursos que pide el servicio al día. */
  ready: number;
  siteOrders: SiteOrdersState;
  compliance: Compliance;
};
export type ServiceInput = {
  name: string;
  clientId?: string | null;
  address?: string | null;
  city?: string | null;
  serviceLine?: string | null;
  notes?: string | null;
};
export type ServiceCourseInput = { courseId: string; dueDays?: number | null; positions?: string[] };

export type ServiceCourseRow = {
  course: CourseRef & {
    status: CourseStatus;
    version: number;
    approvedByName: string | null;
    approvedAt: IsoDate | null;
  };
  dueDays: number | null;
  positions: string[];
  compliance: Compliance;
};
export type ServicePerson = PersonRef & {
  employeeCode: string | null;
  phone: string | null;
  position: string | null;
  startedAt: IsoDate;
  /** Listo para trabajar ahí: tiene al día todo lo que pide el servicio. */
  ready: boolean;
  accredited: number;
  required: number;
  missing: Array<{ course: CourseRef; status: TrainingStatus | null; dueAt: IsoDate | null }>;
};
export type ServiceDetail = ServiceRow & {
  peopleList: ServicePerson[];
  courses: ServiceCourseRow[];
  sessions: SessionRow[];
  canManage: boolean;
};
export type CoveragePerson = PersonRef & {
  employeeCode: string | null;
  phone: string | null;
  serviceName: string | null;
  accredited: number;
  required: number;
  missing: CourseRef[];
};
export type ServiceLabel = { label: string; people: number; suggestion: ServiceRef | null };

// ===========================================================================
// 5. Asignaciones, refuerzos y capacitación en sitio
// ===========================================================================
// GET    /assignments ?search&courseId&userId&serviceId&clientId&status&due&page   [PEOPLE_VIEW | ASSIGNMENTS_MANAGE | TRAINING_RELEASE] → AssignmentsPage
//          due=WEEK: se les vence el plazo en 7 días. due=EXPIRING: su acreditación está por vencer.
//          Primero quien necesita que se haga algo: fuera de plazo, por reforzar, vencidas y así hasta lo que está en pausa.
// GET    /assignments/reach  ?courseIds&userIds&serviceIds&everyone=1   [ASSIGNMENTS_MANAGE] → AssignReach
//          A cuántas personas les llegaría, sin asignar nada. Cada lista va separada por comas, hasta 200 personas.
// POST   /assignments        AssignInput      [ASSIGNMENTS_MANAGE] → AssignResult
// POST   /assignments/bulk   AssignmentBulkInput  [ASSIGNMENTS_MANAGE; MARK_TRAINED con TRAINING_RELEASE] → BulkResult
//          REMOVE quita lo que nadie ha tocado y pone en pausa lo que ya tiene historia.
// GET    /reinforcements ?status=PENDING&search&courseId&serviceId&mine=1&page  [TRAINING_RELEASE] → Page<ReinforcementRow>
// GET    /reinforcements/:id                  [TRAINING_RELEASE] → ReinforcementDetail
// PUT    /reinforcements/:id {assigneeId?, scheduledFor?}  [TRAINING_RELEASE] → ReinforcementDetail
// POST   /reinforcements/:id/release {method, notes?}      [TRAINING_RELEASE] → ReinforcementDetail  409 ALREADY_RESOLVED
// POST   /quizzes/:quizId/release {userId, notes?}         [TRAINING_RELEASE] → Ok (abre un intento sin caso previo)
// GET    /sessions ?from&to&status&courseId&serviceId&page [personal]         → Page<SessionRow>
// POST   /sessions           SessionInput     [TRAINING_RELEASE] → 201 SessionDetail
// GET    /sessions/:id                        [personal]         → SessionDetail
// PUT    /sessions/:id       SessionInput     [TRAINING_RELEASE] → SessionDetail
// PUT    /sessions/:id/attendance {items: AttendanceInput[]}     [TRAINING_RELEASE] → SessionDetail
// POST   /sessions/:id/close                  [TRAINING_RELEASE] → SessionDetail
//          Registra la capacitación de quienes asistieron y les asigna el curso si no lo tenían.
//          409 OTHER_INSTRUCTOR: con curso, la cierra y la corrige quien la imparte, o administración.
// POST   /sessions/:id/cancel                 [TRAINING_RELEASE] → SessionDetail
// POST   /sessions/:id/evidence multipart over?, file [TRAINING_RELEASE] → SessionDetail
//          over: la evidencia que había al tomar la foto, o vacío si no había. Si ya es otra, 409 EVIDENCE_CHANGED.
// GET    /sessions/:id/sheet.pdf              [personal]         → PDF con la lista de asistencia

export type AssignmentRow = {
  id: string;
  person: PersonRef & { employeeCode: string | null };
  course: CourseRef;
  service: ServiceRef | null;
  status: TrainingStatus;
  /** Se le pasó el plazo, aunque su estado diga otra cosa (por ejemplo, por reforzar). */
  overdue: boolean;
  /** Tiene al día la acreditación, aunque ya esté renovando. */
  accredited: boolean;
  progressPercent: number;
  lastScorePercent: number | null;
  scorePercent: number | null;
  assignedAt: IsoDate;
  dueAt: IsoDate | null;
  dueDays: number | null;
  trainedAt: IsoDate | null;
  completedAt: IsoDate | null;
  accreditedUntil: IsoDate | null;
  /** 1 la primera vez, 2 al renovar... */
  cycle: number;
  lastActivityAt: IsoDate | null;
  /** Por qué está en pausa, en una frase. */
  pauseText: string | null;
  /** Quién lo sigue pidiendo (su servicio, su puesto o toda la empresa), en una frase. Si se lo quitan, le vuelve a salir. */
  requiredText: string | null;
};
export type AssignmentsPage = Page<AssignmentRow> & { counts: Record<TrainingStatus, number> };

export type AssignInput = {
  courseIds: string[];
  /** Personas sueltas, servicios completos o toda la empresa. */
  userIds?: string[];
  serviceIds?: string[];
  everyone?: boolean;
  /** Días de plazo. Sin mandar: los del curso. Null: sin fecha límite. */
  dueDays?: number | null;
  dueAt?: IsoDate;
  /** Ya tomaron la capacitación en sitio ese día. */
  trainedAt?: IsoDate;
};
/** receive: a cuántas les llega algo nuevo. Las demás ya tienen todo lo que se les va a asignar. */
export type AssignReach = { people: number; receive: number };
export type AssignResult = {
  created: number;
  resumed: number;
  renewed: number;
  already: number;
  /** Cursos que no se asignaron porque no están publicados. */
  unpublished: string[];
  message: string;
};
export type AssignmentAction = "EXTEND" | "PAUSE" | "RESUME" | "REMOVE" | "RENEW" | "REMIND" | "MARK_TRAINED";
export type AssignmentBulkInput = {
  ids: string[];
  action: AssignmentAction;
  /** EXTEND: la fecha nueva. RENEW: la fecha límite de la vuelta nueva. */
  dueAt?: IsoDate | null;
  /** MARK_TRAINED: qué día la tomaron. */
  trainedAt?: IsoDate;
  reason?: string;
};
export type BulkResult = { updated: number; skipped: number; message: string };

export type ReinforcementMethod = "EN_SITIO" | "LLAMADA" | "VIDEOLLAMADA" | "PLATAFORMA";

export type AttemptRow = {
  id: string;
  quizId: string;
  quizTitle: string;
  courseId: string;
  courseTitle: string;
  cycle: number;
  status: "IN_PROGRESS" | "PASSED" | "FAILED" | "VOIDED";
  scorePercent: number | null;
  passingPercent: number;
  startedAt: IsoDate;
  submittedAt: IsoDate | null;
  timedOut: boolean;
  leftCount: number;
  topics: TopicScore[];
};

export type ReinforcementRow = {
  id: string;
  status: "PENDING" | "RELEASED" | "CANCELLED";
  person: PersonRef & { employeeCode: string | null; phone: string | null };
  service: ServiceRef | null;
  course: CourseRef;
  quiz: { id: string; title: string };
  attemptId: string | null;
  scorePercent: number | null;
  passingPercent: number;
  /** Lo que hay que repasar, de lo más flojo a lo mejor. */
  topics: TopicScore[];
  assignee: PersonRef | null;
  scheduledFor: IsoDate | null;
  createdAt: IsoDate;
  daysOpen: number;
  attempts: number;
  resolvedAt: IsoDate | null;
  resolvedByName: string | null;
  method: ReinforcementMethod | null;
  notes: string | null;
};
export type ReinforcementDetail = ReinforcementRow & {
  history: AttemptRow[];
  previous: Array<{ id: string; resolvedAt: IsoDate; resolvedByName: string | null; method: ReinforcementMethod | null; notes: string | null }>;
  /** Vacío para quien reprobó un curso de otra persona: todavía va a presentar ese examen. */
  wrongQuestions: Array<{ prompt: string; topic: string | null; given: string; expected: string; explanation: string | null }>;
  lessons: Array<{ id: string; title: string }>;
  assignees: PersonRef[];
  whatsappUrl: string | null;
};

export type SessionStatus = "SCHEDULED" | "DONE" | "CANCELLED";
export type SessionRow = {
  id: string;
  title: string;
  course: CourseRef | null;
  service: ServiceRef | null;
  instructor: PersonRef | null;
  place: string | null;
  meetingUrl: string | null;
  startsAt: IsoDate;
  durationMin: number | null;
  capacity: number | null;
  topics: string[];
  status: SessionStatus;
  people: number;
  attended: number;
};
export type SessionInput = {
  title: string;
  courseId?: string | null;
  serviceId?: string | null;
  instructorId?: string | null;
  place?: string | null;
  meetingUrl?: string | null;
  startsAt: IsoDate;
  durationMin?: number | null;
  capacity?: number | null;
  topics?: string[];
  notes?: string | null;
  userIds: string[];
};
export type AttendanceInput = { userId: string; attended: boolean | null; practiceOk: boolean | null; notes?: string | null };
export type SessionDetail = SessionRow & {
  notes: string | null;
  evidence: FileLink | null;
  attendances: Array<{
    person: PersonRef & { employeeCode: string | null };
    attended: boolean | null;
    practiceOk: boolean | null;
    notes: string | null;
    /** Cómo va con el curso de la sesión. Null: no lo tiene, o la sesión no es de un curso. */
    training: { status: TrainingStatus; dueAt: IsoDate | null } | null;
    /** Fecha límite con la que queda si asiste. Null: no se le mueve la que tiene, o el curso no lleva plazo. */
    dueIfAttends: IsoDate | null;
  }>;
  canManage: boolean;
};

// ===========================================================================
// 6. Colaborador: inicio, cursos, clases y crecimiento
// ===========================================================================
// GET    /me/home                                                → LearnerHome
// GET    /me/courses                                             → CourseCard[]
// GET    /courses/:id                                            → CourseDetail (el personal con acceso lo ve como vista previa)
//          ?preview=1 en vista previa aunque quien lo pide también lo lleve
// GET    /lessons/:id                                            → LessonDetail   409 LOCKED
//          ?preview=1 igual que el curso
//          ?ahead=1 también trae la que se abre al terminar las anteriores, para guardarla en el teléfono
// POST   /lessons/:id/complete                                   → LessonCompleted  409 LOCKED
// POST   /courses/:id/renew                                      → CourseDetail (cuando está por vencer o ya venció)
// POST   /courses/:id/review {rating, body?}                     → CourseDetail
// GET    /me/growth                                              → Growth
// GET    /me/certificates                                        → MyCertificates
// GET    /me/sessions                                            → SessionRow[] (las que vienen)

export type RankInfo = {
  level: number;
  name: string;
  xp: number;
  /** Puntos donde empieza el siguiente rango. Null en el último. */
  next: number | null;
  toNext: number | null;
  /** Avance dentro del rango, 0 a 100. */
  percent: number;
  nextName: string | null;
};

/**
 * Qué clase de paso sigue en un curso.
 * EXAM_OPEN   tiene un examen empezado
 * EXAM_READY  puede presentar el examen
 * LESSON      le toca una clase
 * RENEW       puede renovar, con POST /courses/:id/renew
 * WAIT        depende de alguien más: refuerzo, capacitación en sitio, otro intento
 * CLOSED      pide terminar otro curso antes, o no está disponible por ahora
 * PAUSED      en pausa
 * DONE        acreditado
 */
export type StepKind = "EXAM_OPEN" | "EXAM_READY" | "LESSON" | "RENEW" | "WAIT" | "CLOSED" | "PAUSED" | "DONE";

export type CourseCard = {
  id: string;
  title: string;
  excerpt: string | null;
  kind: CourseKind;
  coverUrl: string | null;
  status: TrainingStatus;
  /** Le falta terminar otro curso antes. */
  locked: boolean;
  lockReason: string | null;
  overdue: boolean;
  progressPercent: number;
  lessonsDone: number;
  lessonsTotal: number;
  exams: number;
  minutes: number | null;
  dueAt: IsoDate | null;
  /** Días de calendario que faltan. Negativo si ya pasó. */
  daysLeft: number | null;
  accreditedUntil: IsoDate | null;
  scorePercent: number | null;
  serviceName: string | null;
  certificateId: string | null;
  /** Qué sigue, en una frase, y a dónde lleva el botón. */
  next: { kind: StepKind; label: string; href: string };
};

export type LearnerHome = {
  name: string;
  jobTitle: string | null;
  photoUrl: string | null;
  service: ServiceRef | null;
  /** Lo más urgente que puede hacer ahora mismo. */
  next: (CourseCard["next"] & { title: string; detail: string; tone: "NORMAL" | "WARN" | "DONE"; coverUrl: string | null }) | null;
  summary: Compliance & { overdue: number };
  courses: CourseCard[];
  rank: RankInfo;
  streak: { days: number; activeToday: boolean };
  sessions: SessionRow[];
  announcements: AnnouncementItem[];
  expiring: Array<{ courseId: string; title: string; validUntil: IsoDate; daysLeft: number }>;
};

export type LessonItem = {
  id: string;
  title: string;
  kind: "TEXT" | "VIDEO" | "RESOURCE" | "MIXED";
  minutes: number | null;
  done: boolean;
  locked: boolean;
};
export type CourseDetail = CourseCard & {
  /** Texto con formato ya revisado. */
  description: string | null;
  objectives: string[];
  version: number;
  /** Quien lo da, con la presentación que escribió en su perfil. */
  instructor: (PersonRef & { bio: string | null }) | null;
  approvedByName: string | null;
  approvedAt: IsoDate | null;
  certificateEnabled: boolean;
  validityMonths: number | null;
  modules: Array<{ id: string; title: string; lessons: LessonItem[] }>;
  examList: ExamCard[];
  documents: FileLink[];
  prerequisites: Array<CourseRef & { done: boolean }>;
  /** Por qué está cerrado su examen y quién lo va a reforzar. */
  reinforcement: { topics: TopicScore[]; assigneeName: string | null; scheduledFor: IsoDate | null; createdAt: IsoDate } | null;
  trainedAt: IsoDate | null;
  requiresSession: boolean;
  canRenew: boolean;
  review: { average: number | null; count: number; mine: { rating: number; body: string | null } | null };
  /** Quien mira no está inscrito: es del personal y nada de lo que haga cuenta. */
  preview: boolean;
};

export type VideoSource =
  | { provider: "YOUTUBE" | "VIMEO" | "EMBED"; embedUrl: string }
  /** Archivo propio: la dirección ya trae su firma y acepta adelantar y regresar. */
  | { provider: "FILE"; url: string; mimeType: string | null };

export type LessonDetail = {
  id: string;
  title: string;
  kind: LessonItem["kind"];
  /** Texto con formato ya revisado. */
  body: string | null;
  video: VideoSource | null;
  documents: FileLink[];
  minutes: number | null;
  done: boolean;
  course: CourseRef;
  moduleTitle: string | null;
  position: number;
  total: number;
  previous: { id: string; title: string } | null;
  next: { id: string; title: string } | null;
  /** El examen que sigue al terminar todas las clases. */
  exam: { id: string; title: string } | null;
  preview: boolean;
};

export type LessonCompleted = {
  progressPercent: number;
  xpDelta: number;
  xpTotal: number;
  /** Nombre del rango nuevo si acaba de subir. */
  ascendedTo: string | null;
  streak: number;
  nextLessonId: string | null;
  /** Ya puede presentar este examen. */
  examId: string | null;
  courseCompleted: boolean;
  certificateId: string | null;
};

export type Growth = {
  rank: RankInfo;
  ranks: Array<{ level: number; name: string; floor: number; reached: boolean }>;
  streak: { days: number; activeToday: boolean };
  stats: { accredited: number; hours: number; averageScore: number | null; examsPassed: number };
  /** Calificaciones en orden de fecha. */
  scores: Array<{ date: IsoDate; courseTitle: string; scorePercent: number; passed: boolean }>;
  /** El mínimo para aprobar que más se repite en sus exámenes: contra él se comparan sus calificaciones y sus temas. */
  passingPercent: number;
  topics: TopicScore[];
  badges: Array<{ slug: string; title: string; description: string | null; earnedAt: IsoDate | null }>;
  /** Ruta de puestos, del primero al último. Vacía si TSC no la ha definido. */
  path: Array<{
    id: string;
    name: string;
    description: string | null;
    state: "DONE" | "CURRENT" | "NEXT" | "LATER";
    done: number;
    total: number;
    courses: Array<CourseRef & { accredited: boolean; assigned: boolean }>;
  }>;
  timeline: Array<{
    date: IsoDate;
    kind: "LESSON" | "EXAM_PASSED" | "EXAM_FAILED" | "CERTIFICATE" | "SESSION" | "BADGE" | "SERVICE";
    title: string;
    detail: string | null;
    href: string | null;
  }>;
};
// POST   /me/growth/start {courseId}                             → CourseCard (empezar por su cuenta un curso del siguiente puesto)

export type MyCertificates = { items: CertificateCard[]; external: ExternalCertificate[] };

// ===========================================================================
// 7. Examen
// ===========================================================================
// GET    /quizzes/:id/intro                                      → ExamIntro
//          ?preview=1 para probarlo aunque también le toque. Si ya lo tiene empezado, sale el de verdad
// POST   /quizzes/attempts   {quizId, preview?}                  → 201 ExamAttempt (si hay uno abierto regresa ese)
//          409 con el estado como código: LOCKED_LESSONS, REINFORCEMENT...
// GET    /quizzes/attempts/:id                                   → ExamAttempt   409 FINISHED
// PUT    /quizzes/attempts/:id/answers  SaveAnswersInput         → SavedAnswers  409 FINISHED
// POST   /quizzes/attempts/:id/submit   {answers?, leftCount?}   → ExamResult (repetirlo regresa el mismo resultado)
// GET    /quizzes/attempts/:id/result                            → ExamResult    409 IN_PROGRESS
// Si se acaba el tiempo se califica lo que se haya guardado, con el teléfono apagado también.

export type ExamState =
  | "READY"
  | "IN_PROGRESS"
  | "PASSED"
  | "LOCKED_COURSE"
  | "LOCKED_LESSONS"
  | "LOCKED_SESSION"
  | "REINFORCEMENT"
  | "NO_ATTEMPTS"
  | "PAUSED"
  | "UNAVAILABLE";

export type ExamCard = {
  id: string;
  title: string;
  state: ExamState;
  /** Qué pasa y qué puede hacer, en una frase. */
  stateText: string;
  questions: number;
  minutes: number | null;
  passingPercent: number;
  attemptsUsed: number;
  /** Null: no hay límite. */
  attemptsLeft: number | null;
  bestScore: number | null;
  lastAttemptId: string | null;
  openAttemptId: string | null;
};

export type ExamIntro = ExamCard & {
  course: CourseRef;
  instructions: string | null;
  topics: string[];
  /** Al reprobar se cierra hasta que lo refuercen. */
  lockOnFail: boolean;
  person: PersonRef & { employeeCode: string | null };
  preview: boolean;
};

export type QuestionType =
  | "SINGLE_CHOICE"
  | "MULTIPLE_CHOICE"
  | "TRUE_FALSE"
  | "FILL_IN_THE_BLANK"
  | "SHORT_TEXT"
  | "MATCHING"
  | "ORDERING";

export type ExamQuestion = {
  id: string;
  type: QuestionType;
  prompt: string;
  description: string | null;
  imageUrl: string | null;
  points: number;
  options: Array<{ id: string; label: string }>;
  /** Solo MATCHING: lo que se puede poner a la derecha. */
  matchPool: string[];
  /** Solo FILL_IN_THE_BLANK: cuántos huecos (___) trae el enunciado. Cero: una sola respuesta. */
  gaps: number;
};
export type ExamAnswer = {
  questionId: string;
  /** Opciones elegidas. En ORDERING, en el orden que puso la persona. */
  selectedOptionIds?: string[];
  /** SHORT_TEXT, y FILL_IN_THE_BLANK con un hueco o ninguno. */
  text?: string;
  /** FILL_IN_THE_BLANK con varios huecos: una respuesta por hueco, en orden. */
  texts?: string[];
  matches?: Array<{ optionId: string; value: string }>;
};
export type ExamAttempt = {
  id: string;
  quizId: string;
  quizTitle: string;
  course: CourseRef;
  startedAt: IsoDate;
  dueAt: IsoDate | null;
  /** Hora del servidor al responder: el reloj se calcula con ella, no con la del teléfono. */
  serverNow: IsoDate;
  passingPercent: number;
  hideTimer: boolean;
  questions: ExamQuestion[];
  answers: ExamAnswer[];
  preview: boolean;
};
export type SaveAnswersInput = { answers: ExamAnswer[]; leftCount?: number };
export type SavedAnswers = { savedAt: IsoDate; serverNow: IsoDate; dueAt: IsoDate | null };

/** TOPICS: solo temas. ERRORS: además, en qué preguntas falló. FULL: además, la respuesta correcta. */
export type FeedbackMode = "TOPICS" | "ERRORS" | "FULL";

export type ResultQuestion = {
  id: string;
  prompt: string;
  topic: string | null;
  correct: boolean;
  /** Si son varias respuestas, una por renglón. Igual en `expected`. */
  given: string;
  /** Solo con FULL. */
  expected: string | null;
  explanation: string | null;
};
export type ExamResult = {
  attemptId: string;
  quizId: string;
  quizTitle: string;
  course: CourseRef;
  passed: boolean;
  scorePercent: number;
  passingPercent: number;
  correct: number;
  total: number;
  answered: number;
  timedOut: boolean;
  submittedAt: IsoDate;
  durationSec: number;
  topics: TopicScore[];
  questions: ResultQuestion[] | null;
  /** En qué quedó el examen y qué sigue. */
  state: ExamState;
  stateText: string;
  attemptsLeft: number | null;
  courseCompleted: boolean;
  certificate: { id: string; folio: string } | null;
  xpDelta: number;
  ascendedTo: string | null;
  /** Preguntas para evaluar a quien lo capacitó. Null si esta vez no toca. */
  survey: SurveyForm | null;
  person: PersonRef;
  preview: boolean;
};

// ===========================================================================
// 8. Evaluación de instructores
// ===========================================================================
// POST   /surveys/responses  SurveyInput                         → Ok
// GET    /surveys/questions                   [INSTRUCTORS_MANAGE] → SurveyQuestion[]
// PUT    /surveys/questions  {items: SurveyQuestionInput[]}  [INSTRUCTORS_MANAGE] → SurveyQuestion[]
// GET    /surveys/summary ?instructorId&courseId&from&to  [personal] → SurveySummary[]
//          Con INSTRUCTORS_MANAGE ve a todos. Un instructor ve solo lo suyo. Nunca dice quién contestó.

export type SurveyQuestionKind = "RATING" | "YES_NO" | "TEXT";
export type SurveyQuestion = { id: string; prompt: string; kind: SurveyQuestionKind; active: boolean };
export type SurveyQuestionInput = { id?: string; prompt: string; kind: SurveyQuestionKind; active: boolean };
export type SurveyForm = { attemptId: string; instructorName: string; questions: SurveyQuestion[] };
export type SurveyInput = {
  attemptId: string;
  /** Vacío: decidió no contestar. RATING de 1 a 5, YES_NO 0 o 1. */
  answers: Array<{ questionId: string; value?: number; text?: string }>;
};
export type SurveySummary = {
  instructor: PersonRef;
  responses: number;
  /** Faltan respuestas para enseñar resultados sin delatar a nadie. */
  hidden: boolean;
  average: number | null;
  questions: Array<{ id: string; prompt: string; kind: SurveyQuestionKind; average: number | null; yesPercent: number | null; comments: string[] }>;
  byMonth: Array<{ month: string; average: number; responses: number }>;
};

// ===========================================================================
// 9. Armar cursos
// ===========================================================================
// GET    /admin/courses ?search&status&kind&teacherId&page   [personal] → Page<CourseAdminRow>
//          status=RETURNED: los borradores que regresaron de revisión con comentarios
// GET    /admin/courses/options ?search&published=1&give=1   [personal] → CourseOption[]
//          give=1: los que le puede asignar a alguien. A los suyos les suma todo lo publicado si tiene servicios a su cargo.
// POST   /admin/courses      CourseCreateInput  [COURSES_CREATE]   → 201 CourseEditor
// GET    /admin/courses/:id                     [personal]         → CourseEditor
// PUT    /admin/courses/:id  CourseInput        [personal]         → CourseEditor
// POST   /admin/courses/:id/cover multipart file  [personal] → CourseEditor
// DELETE /admin/courses/:id/cover  [personal] → CourseEditor
// POST   /admin/courses/:id/publish {seenAt?}   [COURSES_PUBLISH]  → CourseEditor (con sus exámenes)   409 INCOMPLETE (fields: lo que falta), CHANGED (lo cambiaron después de `seenAt`, el updatedAt que se leyó)
// POST   /admin/courses/:id/request-review {note?}  [personal] → CourseEditor
// POST   /admin/courses/:id/return {note}       [COURSES_PUBLISH]  → CourseEditor (regresa a borrador con comentario)
// POST   /admin/courses/:id/unpublish           [COURSES_PUBLISH]  → CourseEditor
// POST   /admin/courses/:id/archive  [personal] → CourseEditor (quien no lo ha terminado queda en pausa)
// POST   /admin/courses/:id/restore  [personal] → CourseEditor (de archivado a borrador; al publicarlo cada quien retoma)
// POST   /admin/courses/:id/duplicate {title?}  [COURSES_CREATE]   → 201 CourseEditor
// DELETE /admin/courses/:id  [personal] → Ok   409 si alguien lo tiene asignado
// PUT    /admin/courses/:id/order {modules: Array<{id, lessonIds}>}  [personal] → CourseEditor   409 OUTDATED (cambió mientras se ordenaba)
// PUT    /admin/courses/:id/prerequisites {courseIds}  [personal] → CourseEditor   409 CYCLE
// POST   /admin/courses/:id/modules {title}  [personal] → 201 CourseEditor
// PUT    /admin/modules/:id  {title}  [personal] → CourseEditor
// DELETE /admin/modules/:id  [personal] → CourseEditor (sus clases pasan a la sección anterior; sin otra, 409)
// POST   /admin/courses/:id/lessons LessonInput  [personal] → 201 LessonEditor
// GET    /admin/lessons/:id  [personal] → LessonEditor
// PUT    /admin/lessons/:id  LessonInput  [personal] → LessonEditor   409 OUTDATED (su texto cambió en otra ventana)
// DELETE /admin/lessons/:id  [personal] → CourseEditor
// POST   /admin/lessons/:id/duplicate  [personal] → 201 CourseEditor
// POST   /admin/courses/:id/quizzes QuizInput  [personal] → 201 QuizEditor
// GET    /admin/quizzes/:id  [personal] → QuizEditor
// PUT    /admin/quizzes/:id  QuizInput  [personal] → QuizEditor   409 INCOMPLETE al publicar (fields: id de la pregunta y qué le falta)
// DELETE /admin/quizzes/:id  [personal] → CourseEditor (si ya lo presentaron no se borra: queda archivado)
// POST   /admin/quizzes/:id/questions QuestionInput  [personal] → 201 QuizEditor   409 INCOMPLETE si el examen está publicado
// PUT    /admin/questions/:id QuestionInput  [personal] → QuizEditor   409 INCOMPLETE si el examen está publicado
// DELETE /admin/questions/:id  [personal] → QuizEditor
// POST   /admin/questions/:id/duplicate  [personal] → 201 QuizEditor
// PUT    /admin/quizzes/:id/order {questionIds}  [personal] → QuizEditor   409 OUTDATED (cambió mientras se ordenaba)
// POST   /admin/quizzes/:id/bulk {text, dryRun, unfinished?}  [personal] → BulkQuestions (pegar preguntas desde un documento)
//          Entran las completas. Con unfinished, en un borrador entran también las que falta corregir.
// GET    /admin/quizzes/:id/stats  [personal] → QuizStats
// GET    /admin/attempts/:id                    [PEOPLE_VIEW | TRAINING_RELEASE] → AttemptReview   409 IN_PROGRESS (no lo ha entregado)
// POST   /assets  multipart purpose, courseId?, file               [COURSES_CREATE] → 201 UploadedFile   413 · 415
//          purpose=cover|inline|question (imagen, queda abierta) | document (de una clase, con enlace firmado).
//          Hasta 25 MB. Con lessonId queda de una vez como documento de esa clase.
// Los videos y archivos pesados suben por tramos, y si se corta la señal siguen donde iban:
// POST   /assets/uploads            UploadStart      [COURSES_CREATE] → 201 UploadSession   409 NO_SPACE · 413 · 415
// GET    /assets/uploads/:id  [COURSES_CREATE] → {received}
// PUT    /assets/uploads/:id?offset=N  application/octet-stream  [COURSES_CREATE] → {received}   409 OFFSET (pedir received y seguir)
// POST   /assets/uploads/:id/finish {courseId?, lessonId?}  [COURSES_CREATE] → 201 UploadedFile
// DELETE /assets/uploads/:id  [COURSES_CREATE] → Ok
// PUT    /assets/:id {title}  [COURSES_CREATE] → UploadedFile
// DELETE /assets/:id  [COURSES_CREATE] → Ok   409 IN_USE
// GET    /assets/:id/file ?e&s&d=1  público si es imagen de curso, con firma lo demás. Acepta Range.

export type CourseAdminRow = CourseRef & {
  status: CourseStatus;
  coverUrl: string | null;
  teacher: PersonRef | null;
  version: number;
  updatedAt: IsoDate;
  lessons: number;
  questions: number;
  people: number;
  compliance: Compliance;
  serviceNames: string[];
  /** Cosas que faltan para poder publicarlo. */
  pending: number;
  reviewRequestedAt: IsoDate | null;
  canEdit: boolean;
};
export type CourseOption = CourseRef & { status: CourseStatus; dueDays: number | null; requiresSession: boolean };

export type CourseCreateInput = {
  title: string;
  kind: CourseKind;
  /** Para SITE_ORDERS: el servicio al que pertenecen. Nace con la plantilla de consignas. */
  serviceId?: string;
  serviceLine?: string | null;
  excerpt?: string | null;
  /** Para quién es. Unas consignas siempre son para la gente de su servicio. */
  audience?: "SELECTED" | "EVERYONE" | "SERVICE";
};
export type CourseInput = Partial<{
  title: string;
  excerpt: string | null;
  description: string | null;
  objectives: string[];
  serviceLine: string | null;
  level: string | null;
  minutes: number | null;
  audience: "SELECTED" | "EVERYONE" | "SERVICE";
  defaultDueDays: number | null;
  certificateEnabled: boolean;
  certificateValidityMonths: number | null;
  certificateHours: number | null;
  certificateTemplateId: string | null;
  /** Firmantes propios del curso, en su orden: tres cuando mucho. Vacía, firman los de siempre. Cambiarla pide CERTIFICATES_DESIGN. */
  signatoryIds: string[];
  requiresSession: boolean;
  surveyMode: "NEVER" | "SOMETIMES" | "ALWAYS";
  approvedByName: string | null;
  approvedAt: IsoDate | null;
  /** Solo con COURSES_ALL. */
  teacherId: string | null;
}>;

/** Un pendiente para publicar. `required: false` es una recomendación. */
export type ChecklistItem = {
  key: string;
  label: string;
  done: boolean;
  required: boolean;
  /** A dónde ir a resolverlo: cover, structure, lesson:<id>, quiz:<id>, settings. */
  target: string;
};

export type CourseEditor = CourseRef & {
  status: CourseStatus;
  excerpt: string | null;
  description: string | null;
  objectives: string[];
  serviceLine: string | null;
  level: string | null;
  minutes: number | null;
  version: number;
  coverUrl: string | null;
  audience: "SELECTED" | "EVERYONE" | "SERVICE";
  defaultDueDays: number | null;
  certificateEnabled: boolean;
  certificateValidityMonths: number | null;
  certificateHours: number | null;
  certificateTemplateId: string | null;
  /** Sus firmantes propios, en su orden. Vacía: firman los de siempre. */
  signatories: Array<{ id: string; name: string; jobTitle: string }>;
  requiresSession: boolean;
  surveyMode: "NEVER" | "SOMETIMES" | "ALWAYS";
  approvedByName: string | null;
  approvedAt: IsoDate | null;
  teacher: PersonRef | null;
  reviewRequestedAt: IsoDate | null;
  reviewNote: string | null;
  updatedAt: IsoDate;
  modules: Array<{
    id: string;
    title: string;
    lessons: Array<{ id: string; title: string; kind: LessonItem["kind"]; minutes: number | null; documents: number; empty: boolean }>;
  }>;
  quizzes: Array<{ id: string; title: string; status: "DRAFT" | "PUBLISHED" | "ARCHIVED"; questions: number; minutes: number | null; passingPercent: number; attempts: number }>;
  prerequisites: CourseRef[];
  services: ServiceRef[];
  people: number;
  checklist: ChecklistItem[];
  canEdit: boolean;
  canPublish: boolean;
};

export type LessonInput = {
  title: string;
  moduleId?: string;
  body?: string | null;
  /** Enlace de YouTube o Vimeo. */
  videoUrl?: string | null;
  /** Video subido, ya cargado con POST /assets. Manda sobre videoUrl. */
  videoAssetId?: string | null;
  minutes?: number | null;
  /** El que tenía el texto al empezar a escribir. Sin mandarlo, lo nuevo se encima sin preguntar. */
  textMark?: string;
};
export type LessonEditor = {
  id: string;
  courseId: string;
  moduleId: string | null;
  title: string;
  body: string | null;
  /** Cambia cada vez que cambia el texto. */
  textMark: string;
  videoUrl: string | null;
  videoFile: FileLink | null;
  video: VideoSource | null;
  minutes: number | null;
  documents: FileLink[];
  position: number;
  total: number;
  previousId: string | null;
  nextId: string | null;
};

export type QuizInput = {
  title: string;
  instructions?: string | null;
  status?: "DRAFT" | "PUBLISHED";
  timeLimitMin: number | null;
  passingPercent: number;
  /** Null: sin límite. No aplica con lockOnFail. */
  maxAttempts: number | null;
  lockOnFail: boolean;
  shuffle: boolean;
  /** Cuántas preguntas salen por intento, al azar. Null: todas. */
  questionsPerAttempt: number | null;
  feedback: FeedbackMode;
  hideTimer?: boolean;
};
/** Al editar, mandar el `id` de las opciones que ya existían conserva sus estadísticas. */
export type QuestionOptionInput = { id?: string; label: string; correct?: boolean; match?: string };
export type QuestionInput = {
  type: QuestionType;
  prompt: string;
  description?: string | null;
  explanation?: string | null;
  topic?: string | null;
  points?: number;
  imageAssetId?: string | null;
  /**
   * SINGLE_CHOICE y MULTIPLE_CHOICE: opciones con `correct`.
   * TRUE_FALSE: dos opciones, "Verdadero" y "Falso", una con `correct`.
   * SHORT_TEXT: las respuestas que se aceptan.
   * FILL_IN_THE_BLANK: en `prompt` se escribe ___ donde va cada respuesta. Con un
   *   hueco, cada opción es una respuesta aceptada. Con varios, una opción por hueco y
   *   en orden (varias formas válidas se separan con " / ").
   * MATCHING: `label` a la izquierda y `match` a la derecha.
   * ORDERING: en el orden correcto.
   */
  options: QuestionOptionInput[];
};
export type QuestionEditor = {
  id: string;
  type: QuestionType;
  prompt: string;
  description: string | null;
  explanation: string | null;
  topic: string | null;
  points: number;
  imageAssetId: string | null;
  imageUrl: string | null;
  options: Array<{ id: string; label: string; correct: boolean; match: string | null }>;
  /** Por qué no se puede contestar bien tal como está. Null si está completa. */
  problem: string | null;
};
export type QuizEditor = {
  id: string;
  courseId: string;
  courseTitle: string;
  title: string;
  instructions: string | null;
  status: "DRAFT" | "PUBLISHED" | "ARCHIVED";
  timeLimitMin: number | null;
  passingPercent: number;
  maxAttempts: number | null;
  lockOnFail: boolean;
  shuffle: boolean;
  questionsPerAttempt: number | null;
  feedback: FeedbackMode;
  hideTimer: boolean;
  questions: QuestionEditor[];
  /** Los que ya se usan en los exámenes del curso, para escribirlos igual. */
  topics: string[];
  attempts: number;
  canEdit: boolean;
};
export type BulkQuestions = {
  /** Lo que se entendió del texto pegado. */
  questions: Array<QuestionInput & { problem: string | null }>;
  added: number;
  quiz: QuizEditor | null;
};
export type QuizStats = {
  attempts: number;
  passed: number;
  averageScore: number | null;
  averageMinutes: number | null;
  /** De la que más fallan a la que menos. */
  questions: Array<{
    id: string;
    prompt: string;
    topic: string | null;
    answered: number;
    correctPercent: number;
    options: Array<{ label: string; correct: boolean; percent: number }>;
  }>;
  topics: TopicScore[];
};
export type AttemptReview = AttemptRow & {
  person: PersonRef & { employeeCode: string | null };
  questions: Array<ResultQuestion & { expected: string }>;
};
export type UploadedFile = FileLink;
export type UploadStart = { name: string; sizeBytes: number };
export type UploadSession = { id: string; partBytes: number };

// ===========================================================================
// 10. Constancias
// ===========================================================================
// GET    /certificates/verify/:code           público            → CertificateCheck (acepta el código o el folio)
// GET    /certificates/:id                                       → CertificateCard (la propia, o con PEOPLE_VIEW)
// GET    /certificates/:id/pdf ?variant=digital|print&download=1 → PDF
// GET    /certificates/:id/image                                 → WebP, la misma hoja del PDF digital
// GET    /certificates ?search&courseId&serviceId&clientId&stage&status&from&to&page   [PEOPLE_VIEW] → CertificatesPage
// GET    /certificates/services               [PEOPLE_VIEW]      → CertificateService[] (donde trabaja la gente de las que alcanza a ver)
// GET    /certificates/pending                [CERTIFICATES_ISSUE] → PendingCertificate[] (acreditados sin constancia)
// POST   /certificates       {userId, courseId}  [CERTIFICATES_ISSUE] → 201 CertificateRow   409 NOT_ACCREDITED | ALREADY_ISSUED
//          Si la anterior se revocó, sale otra con folio nuevo y la revocada se queda revocada.
// POST   /certificates/:id/revoke {reason}    [CERTIFICATES_ISSUE] → CertificateRow
// POST   /certificates/track {ids, step, note?, undo?}  [CERTIFICATES_ISSUE] → {updated}
// POST   /certificates/print {ids}            [CERTIFICATES_ISSUE] → PDF con todas, una por hoja
// GET    /signatories                         [CERTIFICATES_DESIGN] → Signatory[]
// POST   /signatories        SignatoryInput   [CERTIFICATES_DESIGN] → 201 Signatory
// PUT    /signatories/:id    SignatoryInput   [CERTIFICATES_DESIGN] → Signatory
// DELETE /signatories/:id                     [CERTIFICATES_DESIGN] → Ok (las constancias ya emitidas conservan su firma)   409 IN_USE (es firmante propio de un curso)
// POST   /signatories/:id/signature multipart file (PNG)  [CERTIFICATES_DESIGN] → Signatory
// GET    /certificate-templates               [personal]           → CertificateTemplate[]
// POST   /certificate-templates TemplateInput [CERTIFICATES_DESIGN] → 201 CertificateTemplate
// PUT    /certificate-templates/:id           [CERTIFICATES_DESIGN] → CertificateTemplate
// DELETE /certificate-templates/:id           [CERTIFICATES_DESIGN] → Ok   409 si está en uso
// POST   /certificate-templates/preview TemplateInput  [CERTIFICATES_DESIGN] → PDF de muestra
// POST   /certificate-templates/background multipart file  [CERTIFICATES_DESIGN] → {backgroundAssetId, url}

/** Camino del papel. ISSUED es recién emitida. */
export type CertificateStage = "ISSUED" | "PRINTED" | "SIGNED" | "DELIVERED";
export type CertificateStep = "PRINTED" | "SIGNED" | "DELIVERED" | "CLIENT_SHARED";

export type CertificateCard = {
  id: string;
  status: "ISSUED" | "REVOKED";
  /** Por qué se revocó. Solo la ven su dueño y TSC. */
  revokeReason: string | null;
  folio: string;
  verificationCode: string;
  /** Dirección pública para comprobarla, la misma del código QR. */
  verifyUrl: string;
  personName: string;
  course: CourseRef;
  issuedAt: IsoDate;
  validUntil: IsoDate | null;
  /** Días que faltan para que venza. Null si no caduca. */
  daysLeft: number | null;
  hours: number | null;
  topics: string[];
  scorePercent: number | null;
  signatories: Array<{ name: string; jobTitle: string }>;
  /** La que vale hoy de ese curso. Las de vueltas anteriores y las sustituidas quedan como historia. */
  current: boolean;
};
export type CertificateRow = CertificateCard & {
  person: PersonRef & { employeeCode: string | null };
  service: ServiceRef | null;
  stage: CertificateStage;
  printedAt: IsoDate | null;
  signedAt: IsoDate | null;
  deliveredAt: IsoDate | null;
  deliveryNote: string | null;
  clientSharedAt: IsoDate | null;
  revokedAt: IsoDate | null;
  issuedByName: string | null;
};
/** counts: cuántas hay en cada paso con los demás filtros. Las revocadas van aparte, porque su papel ya no avanza. */
export type CertificatesPage = Page<CertificateRow> & { counts: Record<CertificateStage | "REVOKED", number> };
export type CertificateService = { id: string; name: string; client: { id: string; name: string } | null };
export type PendingCertificate = {
  person: PersonRef;
  course: CourseRef;
  completedAt: IsoDate;
  scorePercent: number | null;
  /** Tuvo una de esta misma acreditación y se le revocó. Conviene revisar el motivo antes de emitir otra. */
  revoked: { folio: string; reason: string | null; date: IsoDate | null } | null;
};

export type CertificateCheck = {
  result: "VALID" | "EXPIRED" | "REVOKED" | "NOT_FOUND";
  /** Null si se revocó o no existe. */
  certificate: Pick<
    CertificateCard,
    "folio" | "personName" | "issuedAt" | "validUntil" | "hours" | "topics" | "signatories"
  > & { courseTitle: string } | null;
};

export type Signatory = {
  id: string;
  name: string;
  jobTitle: string;
  signatureUrl: string | null;
  /** Es de los de siempre: firma en todos los cursos que no tienen firmantes propios. */
  active: boolean;
  position: number;
  /** Los cursos que lo escogieron como firmante propio. */
  courses: CourseRef[];
};
export type SignatoryInput = { name: string; jobTitle: string; active?: boolean; position?: number };

export type TemplateBody = {
  title: string;
  legend: string;
  backgroundAssetId: string | null;
};
export type CertificateTemplate = TemplateBody & {
  id: string;
  name: string;
  backgroundUrl: string | null;
  courses: CourseRef[];
  updatedAt: IsoDate;
};
/** title y legend aceptan {{persona}}, {{curso}}, {{horas}}, {{fecha}}, {{folio}} y {{calificacion}}. */
export type TemplateInput = TemplateBody & { name: string };

// ===========================================================================
// 11. Reportes y tableros
// ===========================================================================
// GET    /reports/training ?search&courseId&serviceId&clientId&teacherId&status&from&to&page  [PEOPLE_VIEW] → TrainingReport
// GET    /reports/training/export.xlsx (mismos filtros)  [PEOPLE_VIEW] → Excel
// POST   /client-reports/preview ClientReportInput  [CLIENT_REPORTS] → ClientReportData
// POST   /client-reports     ClientReportInput      [CLIENT_REPORTS] → 201 ClientReportDetail (congela los números)
// GET    /client-reports ?clientId&serviceId&page   [CLIENT_REPORTS] → Page<ClientReportRow>
// GET    /client-reports/:id                        [CLIENT_REPORTS] → ClientReportDetail
// PUT    /client-reports/:id/sent {via, on?}        [CLIENT_REPORTS] → ClientReportDetail (on: qué día, de costumbre hoy)
// DELETE /client-reports/:id                        [CLIENT_REPORTS] → Ok
// GET    /client-reports/:id/file.pdf               [CLIENT_REPORTS] → PDF
// GET    /client-reports/:id/file.xlsx              [CLIENT_REPORTS] → Excel
// GET    /dashboard/instructor                      [personal]       → InstructorDashboard
// GET    /dashboard/admin                           administración   → AdminDashboard
// GET    /dashboard/superadmin                      superadministrador → SuperadminDashboard
// GET    /audit ?search&actorId&action&targetId&from&to&page  [AUDIT_VIEW] → Page<AuditRow>
// GET    /audit/options                             [AUDIT_VIEW]     → AuditOptions

export type TrainingReport = Page<AssignmentRow> & {
  /** `ahead`: cursos que alguien adelanta por su cuenta. Entran en el cumplimiento cuando los acredite. */
  summary: Compliance & { people: number; ahead: number; overdue: number; reinforcement: number; averageScore: number | null };
  counts: Record<TrainingStatus, number>;
};

/** Qué se le cuenta al cliente. Lo apagado no aparece en ningún lado del reporte. */
export type ClientReportOptions = {
  /** Porcentaje general y semáforo. */
  summary: boolean;
  /** Avance por curso o consigna. */
  courses: boolean;
  /** Lista de personas con su nombre. Apagado: solo cuántas. */
  people: boolean;
  /** Calificación de cada persona. */
  scores: boolean;
  /** Folio de cada constancia, para que el cliente la compruebe. */
  certificates: boolean;
  /** Temas que se dominan y temas por reforzar, sin nombres. */
  topics: boolean;
  /** Capacitación en sitio: fechas, temas y asistentes. */
  sessions: boolean;
  /** Personas por reforzar o fuera de plazo, siempre con su plan y fecha. */
  pending: boolean;
  /** Mostrar ese apartado con nombres (true) o solo con números (false). */
  pendingNames: boolean;
  /** Solo quienes trabajan hoy en el servicio, sin quienes ya salieron. */
  activeOnly: boolean;
};
export type ClientReportInput = {
  clientId?: string | null;
  serviceId?: string | null;
  /** Cursos a incluir. Vacío: todos los de ese servicio. */
  courseIds?: string[];
  title: string;
  from: IsoDate;
  to: IsoDate;
  /** Mensaje de TSC al inicio del reporte. */
  intro?: string | null;
  /** Plan de trabajo: qué va a hacer TSC y para cuándo. Sale en su propio apartado. */
  plan?: string | null;
  options: ClientReportOptions;
};
/** Un apartado vacío (null) no sale: alguien lo apagó o en esas fechas no hubo nada que contar. */
export type ClientReportData = {
  title: string;
  clientName: string | null;
  serviceNames: string[];
  from: IsoDate;
  to: IsoDate;
  generatedAt: IsoDate;
  intro: string | null;
  plan: string | null;
  summary: { people: number; compliance: Compliance; certificates: number; hours: number; verdict: string } | null;
  courses: Array<{ title: string; kind: CourseKind; compliance: Compliance; averageScore: number | null }> | null;
  people: Array<{
    name: string;
    jobTitle: string | null;
    serviceName: string | null;
    /** Null si los nombres del seguimiento están apagados: dirían a quién le falta. */
    accredited: number | null;
    required: number | null;
    ready: boolean | null;
    averageScore: number | null;
    certificates: Array<{ courseTitle: string; folio: string; issuedAt: IsoDate; validUntil: IsoDate | null; scorePercent: number | null }>;
  }> | null;
  topics: TopicScore[] | null;
  sessions: Array<{ title: string; startsAt: IsoDate; place: string | null; instructorName: string | null; topics: string[]; attended: number }> | null;
  pending: {
    count: number;
    items: Array<{ name: string | null; courseTitle: string; situation: string; plan: string; date: IsoDate | null }>;
    /** Quienes todavía llevan cursos y van a tiempo. Falta si no hay nadie. */
    onTime?: { people: number; courses: number };
  } | null;
  /** Qué abarca el reporte y qué se dejó fuera, para no prometer de más. */
  scopeNote: string;
  /** Avisos para quien lo prepara. No salen en el reporte. */
  warnings: string[];
};
export type ClientReportRow = {
  id: string;
  title: string;
  clientName: string | null;
  serviceName: string | null;
  from: IsoDate;
  to: IsoDate;
  createdAt: IsoDate;
  createdByName: string | null;
  sentAt: IsoDate | null;
  sentVia: string | null;
  percent: number | null;
  light: TrafficLight;
};
export type ClientReportDetail = ClientReportRow & {
  input: ClientReportInput;
  data: ClientReportData;
  /** Versión corta para mandar por mensaje. */
  message: string;
  whatsappUrl: string | null;
};

/** Algo que espera a que alguien haga algo. */
export type TaskItem = {
  key: string;
  label: string;
  detail: string;
  count: number;
  tone: "RED" | "YELLOW" | "INFO";
  href: string;
};
export type MonthPoint = { month: string; accredited: number; failed: number; people: number };

export type InstructorDashboard = {
  tasks: TaskItem[];
  compliance: Compliance & { people: number; overdue: number; reinforcement: number };
  courses: CourseAdminRow[];
  services: ServiceRow[];
  reinforcements: ReinforcementRow[];
  sessions: SessionRow[];
  topics: TopicScore[];
  recent: ActivityItem[];
  survey: { average: number; responses: number } | null;
};
export type ActivityItem = { id: string; date: IsoDate; title: string; detail: string | null; href: string | null; tone: "GREEN" | "RED" | "INFO" };

export type AdminDashboard = {
  tasks: TaskItem[];
  compliance: Compliance & { people: number; overdue: number; reinforcement: number };
  months: MonthPoint[];
  /** Del que está peor al que está mejor. */
  services: ServiceRow[];
  /** Primero los que juntan más reprobados en los últimos seis meses. */
  courses: Array<{ course: CourseRef; compliance: Compliance; averageScore: number | null; failed: number }>;
  topics: TopicScore[];
  sessions: SessionRow[];
  recent: ActivityItem[];
};
export type SuperadminDashboard = AdminDashboard & {
  people: { active: number; invited: number; disabled: number; admins: number; instructors: number };
  clients: ClientRow[];
  instructors: Array<{ instructor: PersonRef; courses: number; people: number; passRate: number | null; survey: number | null; openReinforcements: number }>;
  usage: { activeWeek: number; activeMonth: number; attemptsWeek: number; certificatesMonth: number };
  status: SystemStatus;
};

/** De qué habla un renglón de la bitácora, para poder abrirlo. */
export type AuditTarget =
  | "USER"
  | "COURSE"
  | "ENROLLMENT"
  | "SESSION"
  | "CLIENT"
  | "SERVICE"
  | "JOB_PROFILE"
  | "CLIENT_REPORT"
  | "SIGNATORY"
  | "CERTIFICATE_TEMPLATE"
  | "ANNOUNCEMENT"
  | "EMAIL_RULE"
  | "SETTINGS";

export type AuditRow = {
  id: string;
  date: IsoDate;
  actorName: string | null;
  action: string;
  actionLabel: string;
  summary: string;
  targetType: AuditTarget | null;
  targetId: string | null;
};
/** Lo que sí hay en la bitácora, para escoger en sus filtros. */
export type AuditOptions = {
  actions: Array<{ action: string; label: string }>;
  /** Quienes han cambiado algo, también si ya no trabajan aquí. Quien solo ha movido su propia cuenta no sale. */
  actors: PersonRef[];
};

// ===========================================================================
// 12. Avisos
// ===========================================================================
// GET    /me/notices ?page                                       → NoticesPage
// POST   /me/notices/read {ids?: string[]}  (sin ids: todos)     → {unread}
// GET    /me/notice-prefs                                        → NoticePrefs
// PUT    /me/notice-prefs    NoticePrefs                         → NoticePrefs
// GET    /push/key                                               → {key: string | null} (null: no están configurados)
// POST   /push/subscriptions {endpoint, keys: {p256dh, auth}}    → Ok
// DELETE /push/subscriptions {endpoint}                          → Ok
// POST   /push/test                                              → {sent}
// GET    /announcements ?courseId&page        [ANNOUNCEMENTS_PUBLISH] → Page<AnnouncementRow>
// GET    /announcements/reach ?scope&courseId&serviceId  [ANNOUNCEMENTS_PUBLISH] → AnnouncementReach (a cuántas personas les llegaría hoy)
// POST   /announcements      AnnouncementInput [ANNOUNCEMENTS_PUBLISH] → 201 AnnouncementRow
// PUT    /announcements/:id  AnnouncementInput [ANNOUNCEMENTS_PUBLISH] → AnnouncementRow
// DELETE /announcements/:id                   [ANNOUNCEMENTS_PUBLISH] → Ok (se borra de las bandejas)
// GET    /me/announcements                                       → AnnouncementItem[]
// GET    /email-rules                         administración [ANNOUNCEMENTS_PUBLISH + PEOPLE_VIEW] → EmailRule[]
// POST   /email-rules        EmailRuleInput  administración [ANNOUNCEMENTS_PUBLISH + PEOPLE_VIEW] → 201 EmailRule
// PUT    /email-rules/:id    EmailRuleInput  administración [ANNOUNCEMENTS_PUBLISH + PEOPLE_VIEW] → EmailRule
// DELETE /email-rules/:id                    administración [ANNOUNCEMENTS_PUBLISH + PEOPLE_VIEW] → Ok
// GET    /email-log ?status&page              administración [ANNOUNCEMENTS_PUBLISH + PEOPLE_VIEW] → EmailLogPage
// POST   /email-log/:id/retry                administración [ANNOUNCEMENTS_PUBLISH + PEOPLE_VIEW] → EmailLogRow

export type NoticeKind =
  | "ENROLLMENT"
  | "DEADLINE"
  | "EXAM"
  | "REINFORCEMENT"
  | "CERTIFICATE"
  | "SESSION"
  | "ANNOUNCEMENT"
  | "SYSTEM";
export type Notice = {
  id: string;
  kind: NoticeKind;
  title: string;
  body: string | null;
  href: string | null;
  read: boolean;
  date: IsoDate;
};
export type NoticesPage = Page<Notice> & { unread: number };
/** mutedKinds: los que no quiere en el teléfono. En la app los sigue viendo. */
export type NoticePrefs = { mutedKinds: NoticeKind[]; email: boolean };

export type AnnouncementScope = "GLOBAL" | "COURSE" | "SERVICE";
export type AnnouncementItem = { id: string; title: string; body: string; date: IsoDate; authorName: string | null; scopeLabel: string };
export type AnnouncementRow = AnnouncementItem & {
  scope: AnnouncementScope;
  courseId: string | null;
  serviceId: string | null;
  published: boolean;
  reached: number;
  read: number;
  canEdit: boolean;
};
export type AnnouncementInput = {
  title: string;
  body: string;
  scope: AnnouncementScope;
  courseId?: string | null;
  serviceId?: string | null;
  /** Falso: se guarda como borrador. */
  publish: boolean;
};
export type AnnouncementReach = { people: number };

export type EmailEvent =
  | "COURSE_ASSIGNED"
  | "DEADLINE_SOON"
  | "DEADLINE_MISSED"
  | "QUIZ_PASSED"
  | "QUIZ_FAILED"
  | "EXAM_RELEASED"
  | "COURSE_COMPLETED"
  | "CERTIFICATE_ISSUED"
  | "CERTIFICATE_EXPIRING"
  | "ANNOUNCEMENT_PUBLISHED";
export type EmailRule = { id: string; event: EmailEvent; eventLabel: string; recipients: string[]; enabled: boolean };
export type EmailRuleInput = { event: EmailEvent; recipients: string[]; enabled: boolean };
export type EmailLogRow = {
  id: string;
  event: EmailEvent;
  eventLabel: string;
  subject: string;
  to: string[];
  /** SKIPPED: no se mandó porque no tiene correo, lo apagó o su cuenta está de baja. `problem` dice cuál. */
  status: "PENDING" | "SENT" | "FAILED" | "SKIPPED";
  date: IsoDate;
  attempts: number;
  problem: string | null;
  /** Para ir a corregir su correo. Null si es la copia para TSC. */
  personId: string | null;
};
/** counts: cuántos hay en cada estado, sin importar cuál se pidió. */
export type EmailLogPage = Page<EmailLogRow> & { counts: Record<EmailLogRow["status"], number> };
