"use client";

import { ArrowLeftRight, CircleUserRound, LogOut, Moon, Sun } from "lucide-react";
import type { Me } from "@/lib/contract";
import { heldPhotoCount } from "@/lib/evidence";
import { listText, plural } from "@/lib/format";
import { pendingLessons } from "@/lib/outbox";
import { unsentExams } from "@/lib/pending-exam";
import { disablePush } from "@/lib/push";
import { pendingMarkCount } from "@/lib/roll-call";
import { closeSession, isStaff } from "@/lib/session";
import { setLook, useLook } from "@/lib/theme";
import { confirmAction } from "@/ui/dialog";
import { Menu, type MenuItem } from "@/ui/menu";
import { Avatar, PersonLine } from "@/ui/person";
import { ROLE_LABEL } from "@/ui/pill";
import styles from "./shell.module.css";

/** "2 clases terminadas y 3 asistencias". Vacío si todo llegó. */
export const unsent = (lessons: number, marks: number, photos: number, exams = 0) =>
  listText([
    ...(lessons > 0 ? [plural(lessons, "clase terminada", "clases terminadas")] : []),
    ...(exams > 0 ? [`respuestas de ${plural(exams, "examen", "exámenes")}`] : []),
    ...(marks > 0 ? [plural(marks, "asistencia", "asistencias")] : []),
    ...(photos > 0 ? [plural(photos, "foto", "fotos")] : [])
  ]);

/** Pregunta y sale. La raíz de la app lo lleva a la entrada. */
export async function logOut() {
  const waiting = unsent(pendingLessons().length, pendingMarkCount(), heldPhotoCount(), unsentExams());
  const sure = await confirmAction({
    title: "¿Salir de tu cuenta?",
    body: waiting
      ? `Falta mandar lo que hiciste sin señal: ${waiting}. Se manda cuando vuelvas a entrar en este teléfono.`
      : "Para volver a entrar vas a necesitar tu contraseña.",
    confirm: "Salir"
  });
  if (!sure) {
    return;
  }
  // Que los avisos de esta persona dejen de llegar aquí. Sin señal no se espera.
  await Promise.race([disablePush(), new Promise((resolve) => setTimeout(resolve, 2500))]);
  closeSession();
}

/** Lo que va en el menú de la cuenta y también al final de "Más". */
export function useAccountItems(me: Me, side: "learner" | "staff"): MenuItem[] {
  const look = useLook();
  return [
    { label: "Mi perfil", icon: CircleUserRound, href: "/perfil" },
    side === "staff" && me.learns && { label: "Ir a Mi capacitación", icon: ArrowLeftRight, href: "/inicio" },
    side === "learner" && isStaff(me) && { label: "Ir a Gestión", icon: ArrowLeftRight, href: "/gestion" },
    look.theme === "dark"
      ? { label: "Ver con fondo claro", icon: Sun, onSelect: () => setLook({ theme: "light" }) }
      : { label: "Ver con fondo oscuro", icon: Moon, onSelect: () => setLook({ theme: "dark" }) },
    "line",
    { label: "Salir", icon: LogOut, onSelect: () => void logOut() }
  ];
}

export function AccountMenu({ me, side }: { me: Me; side: "learner" | "staff" }) {
  const items = useAccountItems(me, side);
  return (
    <Menu
      label="Tu cuenta"
      items={items}
      head={<PersonLine person={me} detail={me.jobTitle ?? ROLE_LABEL[me.home]} />}
      trigger={(props) => (
        <button type="button" className={styles.account} aria-label="Tu cuenta" {...props}>
          <Avatar person={me} size={38} />
        </button>
      )}
    />
  );
}

