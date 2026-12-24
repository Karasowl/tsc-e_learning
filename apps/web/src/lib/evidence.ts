"use client";

/**
 * La foto de una capacitación en sitio, mientras llega a TSC. Se guarda primero en el teléfono:
 * si no hay señal se manda sola cuando vuelve, aunque ya se haya cerrado esa pantalla o la app.
 */
import { createStore } from "@/ui/store";
import { toast } from "@/ui/toast";
import { ApiProblem, upload } from "./api";
import { whenBackOnline } from "./connection";
import type { SessionDetail } from "./contract";
import { fill, refresh } from "./data";
import { sessionPath } from "./roll-call";
import { currentUserId } from "./session";

export type HeldPhoto = {
  file: File;
  /** De qué capacitación es, para decirlo desde cualquier pantalla. */
  title: string;
  /** La evidencia que había al tomarla. Si ya es otra, alguien escoge cuál se queda. */
  over: string | null;
  /** Está guardada en el teléfono. Sin espacio, se pierde al cerrar la app. */
  kept: boolean;
  /** Ya se intentó y no hubo señal. */
  waiting?: boolean;
  /** Por qué no se mandó. Esta ya no se manda sola: alguien tiene que verla. */
  problem?: string;
};
type Album = Record<string, HeldPhoto>;

const RETRY_MS = 15_000;

const album = createStore<Album>({});
const going = createStore<{ sessionId: string; percent: number } | null>(null);

export const useHeldPhoto = (sessionId: string): HeldPhoto | null => album.use()[sessionId] ?? null;
/** Cuánto va de la que se está mandando. Null si no se está mandando esa. */
export function usePhotoProgress(sessionId: string): number | null {
  const now = going.use();
  return now?.sessionId === sessionId ? now.percent : null;
}
export const useHeldPhotoCount = () => Object.keys(album.use()).length;
export const heldPhotoCount = () => Object.keys(album.get()).length;
/** Las que no se aceptaron y esperan a que alguien decida. */
export const useRefusedPhotos = () =>
  Object.entries(album.use()).flatMap(([sessionId, { title, problem }]) => (problem === undefined ? [] : [{ sessionId, title, problem }]));

// ---------------------------------------------------------------------------
// Lo guardado en el teléfono
// ---------------------------------------------------------------------------

type Saved = { userId: string; sessionId: string; title: string; file: File; over: string | null };

/** Corre algo en el álbum del teléfono. Falla si el navegador no deja guardar. */
function inPhone<T>(mode: IDBTransactionMode, work: (photos: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    const opening = indexedDB.open("tsc_fotos", 1);
    opening.onupgradeneeded = () => opening.result.createObjectStore("fotos", { keyPath: ["userId", "sessionId"] });
    opening.onerror = () => reject(opening.error);
    opening.onsuccess = () => {
      const db = opening.result;
      const moving = db.transaction("fotos", mode);
      const request = work(moving.objectStore("fotos"));
      moving.oncomplete = () => {
        db.close();
        resolve(request.result);
      };
      moving.onabort = () => {
        db.close();
        reject(moving.error);
      };
    };
  });
}

// ---------------------------------------------------------------------------
// Tomarla, mandarla y soltarla
// ---------------------------------------------------------------------------

const change = (sessionId: string, patch: Partial<HeldPhoto>) =>
  album.set((now) => (now[sessionId] ? { ...now, [sessionId]: { ...now[sessionId], ...patch } } : now));

/** La misma foto, aunque una venga de la memoria y la otra de lo guardado en el teléfono. */
const same = (one: File | undefined, other: File) => one?.size === other.size && one.lastModified === other.lastModified;

/** Quita del teléfono la que ya llegó. Si mientras viajaba tomaron otra, esa se queda. */
async function forget(userId: string, sessionId: string, file: File) {
  const saved = await inPhone<Saved | undefined>("readonly", (photos) => photos.get([userId, sessionId])).catch(() => undefined);
  if (same(saved?.file, file)) {
    await inPhone("readwrite", (photos) => photos.delete([userId, sessionId])).catch(() => {});
  }
}

const remove = (sessionId: string) => album.set(({ [sessionId]: _gone, ...rest }) => rest);

/** Guarda la foto recién tomada y la manda. `over` es la evidencia que ya había. */
export async function sendPhoto({ id: sessionId, title }: { id: string; title: string }, file: File, over: string | null) {
  const userId = currentUserId();
  const kept = userId
    ? await inPhone("readwrite", (photos) => photos.put({ userId, sessionId, title, file, over } satisfies Saved)).then(
        () => true,
        () => false
      )
    : false;
  album.set((now) => ({ ...now, [sessionId]: { file, title, over, kept } }));
  await sendPhotos();
}

export async function dropPhoto(sessionId: string) {
  const userId = currentUserId();
  remove(sessionId);
  if (userId) {
    await inPhone("readwrite", (photos) => photos.delete([userId, sessionId])).catch(() => {});
  }
}

/** Otra vez la que no se aceptó, aunque quite la que ya está. */
export function retryPhoto(sessionId: string, over: string | null) {
  const photo = album.get()[sessionId];
  if (photo) {
    album.set({ ...album.get(), [sessionId]: { file: photo.file, title: photo.title, kept: photo.kept, over } });
    void sendPhotos();
  }
}

let retry: ReturnType<typeof setTimeout> | undefined;
let sending: Promise<void> | null = null;
/** Manda las que faltan. Si ya se están mandando, espera a que acabe. */
export const sendPhotos = () =>
  (sending ??= sendAll().finally(() => {
    sending = null;
  }));

const passing = (error: unknown) =>
  !(error instanceof ApiProblem) || error.offline || error.status >= 500 || error.status === 401 || error.status === 429;

async function sendAll() {
  clearTimeout(retry);
  const userId = currentUserId();
  // En un teléfono compartido puede entrar otra persona mientras una foto viaja: lo que siga ya no es suyo.
  const here = () => currentUserId() === userId;
  const next = () => Object.entries(album.get()).find(([, photo]) => photo.problem === undefined);
  for (let item = next(); userId && item && here(); item = next()) {
    const [sessionId, { file, over, waiting }] = item;
    const path = sessionPath(sessionId);
    try {
      going.set({ sessionId, percent: 0 });
      const saved = await upload<SessionDetail>(`${path}/evidence`, file, {
        fields: { over: over ?? "" },
        onProgress: (percent) => {
          if (here()) {
            going.set({ sessionId, percent });
          }
        }
      });
      await forget(userId, sessionId, file);
      if (!here()) {
        return;
      }
      fill(path, saved);
      refresh("/sessions?");
      toast.ok(waiting ? `Ya llegó la foto de ${saved.title}.` : "Evidencia guardada");
      if (same(album.get()[sessionId]?.file, file)) {
        remove(sessionId);
      } else {
        // Tomó otra mientras esta viajaba. La que reemplaza ya es esta.
        change(sessionId, { over: saved.evidence?.id ?? null });
      }
    } catch (error) {
      if (!here()) {
        return;
      }
      if (passing(error)) {
        change(sessionId, { waiting: true });
        retry = setTimeout(() => void sendPhotos(), RETRY_MS);
        return;
      }
      const { message, code } = error as ApiProblem;
      if (code === "EVIDENCE_CHANGED") {
        // Para escoger hay que ver la que ya está.
        refresh(path);
      }
      if (same(album.get()[sessionId]?.file, file)) {
        change(sessionId, { problem: message });
      }
    } finally {
      going.set(null);
    }
  }
}

/** Al entrar: retoma las que hayan quedado de esta persona. */
export function startPhotos(userId: string) {
  album.set({});
  going.set(null);
  void inPhone<Saved[]>("readonly", (photos) => photos.getAll())
    .then(
      (all) => {
        // En un teléfono compartido, cada quien manda solo las suyas.
        const mine = all.filter((saved) => saved.userId === userId);
        if (currentUserId() === userId) {
          album.set((now) => ({
            ...Object.fromEntries(mine.map(({ sessionId, file, title, over }) => [sessionId, { file, title, over, kept: true, waiting: true }])),
            ...now
          }));
        }
      },
      () => {}
    )
    // Si la cuenta anterior dejó algo a medio mandar, primero termina eso.
    .then(() => sending)
    .then(sendPhotos);
  const stop = whenBackOnline(() => void sendPhotos());
  return () => {
    clearTimeout(retry);
    stop();
  };
}
