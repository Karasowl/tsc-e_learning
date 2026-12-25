# Plataforma de capacitación de TSC

Qué es, quién la usa y qué reglas sigue. Las decisiones de diseño anteriores están en
`REDISENO-FLUJOS.md`. El acuerdo entre la web y la API está en `apps/api/src/contract.ts`.

## Para qué sirve

1. TSC arma cursos cortos: los básicos que todo guardia necesita y las consignas de cada
   servicio.
2. Se asignan a las personas, a un puesto o a un servicio completo, con un plazo.
3. Si el curso lo pide, un supervisor capacita en sitio y desde ese día corre el plazo.
4. El colaborador estudia en su teléfono y presenta un examen con reloj.
5. Si aprueba, recibe en ese momento su constancia firmada, con folio y código QR.
6. Si reprueba, el examen se cierra, a TSC le llega un aviso con los temas que falló, alguien
   lo refuerza y le vuelve a abrir el examen.
7. TSC prepara para cada cliente un reporte con lo que conviene compartir.

## Quién la usa

| Rol | Qué es suyo |
| --- | --- |
| Colaborador | Sus cursos, exámenes, crecimiento, constancias y avisos. |
| Instructor | Sus cursos y la gente que los toma, sus servicios, sesiones y refuerzos. |
| Administración | Toda la operación, según sus permisos. |
| Superadministración | Todo, siempre. Nombra administradores, decide permisos y ajusta reglas. |

Una cuenta puede tener varios roles. Todo el personal puede tomar cursos también, en
"Mi capacitación".

### Permisos

Son 14 y el tope acordado es 15. Cada rol trae los de costumbre y se ajustan persona por
persona. El catálogo está en `apps/api/src/lib/permissions.ts`.

| Permiso | Administración | Instructor |
| --- | --- | --- |
| Crear cursos y exámenes | de costumbre | de costumbre |
| Publicar cursos | de costumbre | de costumbre |
| Editar los cursos de todos | de costumbre | se puede dar |
| Asignar cursos | de costumbre | de costumbre |
| Reforzar y liberar exámenes | de costumbre | de costumbre |
| Ver expedientes | de costumbre | de costumbre |
| Dar de alta y editar colaboradores | de costumbre | se puede dar |
| Administrar instructores | de costumbre | no aplica |
| Emitir y revocar constancias | de costumbre | se puede dar |
| Diseñar constancias | de costumbre | no aplica |
| Administrar clientes y servicios | de costumbre | no aplica |
| Preparar reportes para clientes | de costumbre | se puede dar |
| Publicar avisos | de costumbre | de costumbre |
| Consultar la bitácora | de costumbre | no aplica |

- Un administrador solo reparte a instructores los permisos que él mismo tiene.
- Solo el superadministrador nombra, suspende o cambia a otro administrador, y nunca puede
  quedar la plataforma sin ninguno.
- El permiso dice qué se puede hacer. El alcance dice sobre quién: el instructor ve sus
  cursos y sus servicios, aunque tenga el mismo permiso que un administrador.
- Quien responde por un servicio decide los cursos que pide y puede dar a su gente cualquier
  curso publicado. A los demás, un instructor solo les da los suyos.
- Nadie del personal se abre su propio examen, registra su propia capacitación ni cambia sus
  propias asignaciones, salvo administración.
- Al dar un cargo o más permisos se cierran las sesiones de esa persona. Entra otra vez, ya con
  lo nuevo. Quitar un permiso vale en ese momento y no saca a nadie.

## Reglas del examen

- Antes de empezar se ven el número de preguntas, el tiempo, el mínimo y los intentos. El
  reloj corre al tocar Comenzar.
- Las respuestas se guardan en el teléfono y en el servidor conforme se contestan. Sin señal
  se siguen guardando y se mandan al volver.
- El reloj lo lleva el servidor. Al llegar a cero se entrega solo y se califica lo contestado.
  Si el teléfono se apagó, el servidor cierra y califica por su cuenta.
- El intento se califica con las reglas y las preguntas que tenía al empezar, aunque después
  cambien.
- De costumbre: 20 minutos, 80% para aprobar y cierre al reprobar. Cada examen puede llevar
  sus propias reglas.
- Un examen puede escoger preguntas al azar de un grupo más grande.
- Cada pregunta lleva un tema. El resultado se da por tema, y con eso se sabe qué reforzar.
- Ya aprobado no se vuelve a presentar en esa vuelta. Vale el mejor resultado.
- Al terminar, a veces aparecen unas preguntas para evaluar a quien impartió el curso. Se
  pueden omitir, no cuentan para la calificación y quien imparte solo ve promedios a partir de
  tres respuestas y en grupos completos de tres. Nadie apaga su propia evaluación.

## Reglas de la capacitación

- Estados de una asignación: sin empezar, en curso, espera capacitación en sitio, por
  reforzar, fuera de plazo, acreditado, vencida y en pausa.
- Fuera de plazo no cierra el curso: la persona puede terminarlo y queda marcada.
- En pausa cierra el curso, sin borrar nada y sin contar en el cumplimiento.
- Entrar a un servicio asigna los cursos que ese servicio pide para su puesto. Salir pone en
  pausa lo que no se ha acreditado, y volver lo retoma con los días que le quedaban.
- Archivar un curso pone en pausa a quien no lo ha terminado y lo quita de su lista. Quien ya
  acreditó conserva su constancia. Al volver a publicarlo cada quien retoma donde iba.
- Lo que una persona pone en pausa solo lo retoma otra persona.
- Una persona puede trabajar en varios servicios. Está lista para uno cuando tiene al día todo
  lo que ese servicio le pide.
- Si la constancia de un curso caduca, se puede renovar desde antes. La acreditación anterior
  sigue valiendo hasta su fecha.
- Lo que alguien adelanta por gusto entra a su cumplimiento cuando lo acredita, no antes. Si
  después se lo pide TSC, su servicio o su puesto, cuenta desde ese día. Asistir a una
  capacitación en sitio no lo vuelve obligatorio. Quien se asigna un curso junto con los demás
  sí lo debe.
- La asistencia y la foto de una capacitación en sitio se guardan primero en el teléfono y se
  mandan solas al volver la señal. Si mientras tanto alguien subió otra evidencia, se pregunta
  cuál se queda. Si una foto no se acepta, se dice en todas las pantallas hasta que la persona
  la mande o la descarte. En un teléfono compartido cada quien ve solo las suyas.
- Cumplimiento es acreditados entre asignados, sin contar pausas ni bajas, y se redondea hacia
  abajo. Verde desde 90%, amarillo desde 86% y rojo por debajo. Se ajusta en Ajustes.

## Reglas de la constancia

- Dice nombre completo, curso, temas, horas, fecha, folio, vigencia y calificación, con la
  firma de quien capacitó y la de las personas que TSC decida: tres cuando mucho, las mismas para
  todos los cursos.
- Un curso puede tener firmantes propios, que salen en lugar de los de siempre. Los escoge quien puede
  diseñar constancias, en los ajustes del curso. Una copia del curso empieza con los de siempre.
- Todo queda congelado el día que se emite. Corregir después un nombre o un curso no cambia
  constancias anteriores.
- La constancia de quien imparte el curso la emite otra persona, y no la firma quien la recibe.
- Cualquiera puede comprobarla con el código QR, el código o el folio.
- Revocar pide un motivo y se le avisa a la persona. Si se vuelve a emitir sale otra con folio
  nuevo, y la anterior sigue diciendo que ya no vale.
- Se registra cuándo se imprimió, se firmó, se entregó y se compartió con el cliente.

## Reporte para clientes

- Se elige cliente, servicios, periodo y qué bloques se incluyen. De costumbre lleva nombre,
  puesto, curso, fecha, folio y vigencia.
- Calificaciones, pendientes y personas en refuerzo solo aparecen si alguien los enciende.
- Puede llevar un plan de trabajo escrito por TSC, para presentar lo pendiente con lo que se
  va a hacer y cuándo.
- Los apartados sin movimiento no salen, y de lo pendiente se dice cuántos siguen dentro de su
  plazo.
- Se revisa antes de guardarlo. Al guardarse, los números quedan fijos y se registra quién lo
  preparó y cuándo se mandó.

## Avisos

- Dentro de la app, al teléfono si la persona los encendió, y por correo si tiene y no los
  apagó.
- De noche no suenan: se guardan para la mañana. El horario se ajusta.
- El personal recibe reprobados, plazos vencidos y constancias por vencer de la gente que le
  toca. Las copias por correo se configuran aparte.

## Entrar sin correo

- Se entra con correo, número de empleado o celular.
- Al dar de alta se obtiene un enlace de un solo uso para mandarlo por WhatsApp.
- En el teléfono de una caseta se marca "Este teléfono lo usan varias personas". La sesión se
  cierra sola a los 20 minutos sin uso, o a los 60 con una clase o un examen abierto, y dura a
  lo más un turno.
- Cambiar el celular o el correo propio pide la contraseña, porque con ellos se entra.
