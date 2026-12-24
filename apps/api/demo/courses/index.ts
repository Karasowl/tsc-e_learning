/** Los cursos de ejemplo, en el orden en que conviene verlos. */
import type { DemoCourse } from "../types.js";
import { course as bitacoraYReportes } from "./bitacora-y-reportes.js";
import { course as cadenaDeSuministro } from "./cadena-de-suministro.js";
import { course as conatoDeIncendio } from "./conato-de-incendio.js";
import { course as consignasAlmacen } from "./consignas-almacen.js";
import { course as consignasPlanta } from "./consignas-planta.js";
import { course as consignasResidencial } from "./consignas-residencial.js";
import { course as controlDeAccesos } from "./control-de-accesos.js";
import { course as extorsionYAmenaza } from "./extorsion-y-amenaza.js";
import { course as jefeDeTurno } from "./jefe-de-turno.js";
import { course as primerosAuxilios } from "./primeros-auxilios.js";
import { course as rondines } from "./rondines.js";
import { course as tratoYConflictos } from "./trato-y-conflictos.js";

export const COURSES: DemoCourse[] = [
  controlDeAccesos,
  bitacoraYReportes,
  conatoDeIncendio,
  primerosAuxilios,
  tratoYConflictos,
  rondines,
  extorsionYAmenaza,
  cadenaDeSuministro,
  jefeDeTurno,
  consignasPlanta,
  consignasResidencial,
  consignasAlmacen
];
