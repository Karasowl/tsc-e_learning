"use client";

/** Un anuncio completo, con sus saltos de línea. La lista queda guardada para leerlos sin señal. */
import type { AnnouncementItem, Notice } from "@/lib/contract";
import { useApi } from "@/lib/data";
import { dateTime } from "@/lib/format";
import { Link } from "@/lib/router";
import { Bones, Button, Dialog, ErrorState } from "@/ui";
import styles from "./notices.module.css";

/** Direcciones de internet, sin el punto o la coma con que termina la frase. */
const ADDRESS = /(https?:\/\/\S*[^\s.,:!?)\]"'])/;

/** Quien escribe el anuncio pega sus enlaces como texto: así se pueden tocar. */
const withLinks = (text: string) =>
  text.split(ADDRESS).map((piece, index) =>
    index % 2 === 1 ? (
      <Link key={index} href={piece} target="_blank">
        {piece}
      </Link>
    ) : (
      piece
    )
  );

export function Announcement({ id, notice, onClose }: { id: string; notice: Notice | undefined; onClose: () => void }) {
  const announcements = useApi<AnnouncementItem[]>("/me/announcements");
  const item = announcements.data?.find((one) => one.id === id);
  return (
    <Dialog
      open
      onClose={onClose}
      title={item?.title ?? notice?.title ?? "Anuncio"}
      lead={item ? [item.scopeLabel, item.authorName, dateTime(item.date)].filter(Boolean).join(" · ") : null}
      footer={
        <Button wide onClick={onClose}>
          Cerrar
        </Button>
      }
    >
      {item ? (
        <p className={styles.full}>{withLinks(item.body)}</p>
      ) : announcements.refreshing ? (
        <Bones rows={3} height={24} />
      ) : announcements.problem ? (
        <ErrorState problem={announcements.problem} onRetry={() => void announcements.reload()} />
      ) : (
        <>
          {notice?.body ? <p className={styles.full}>{notice.body}</p> : null}
          <p className={styles.gone}>{notice ? "Es de hace tiempo y solo queda este resumen." : "Ese anuncio ya no está. Pudo quitarlo quien lo publicó."}</p>
        </>
      )}
    </Dialog>
  );
}
