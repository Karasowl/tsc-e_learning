"use client";

/**
 * La raíz de la app: arranca lo que corre siempre (sesión, direcciones, señal, app instalada)
 * y decide qué pantalla toca según la dirección y quién entró.
 */
import { Component, Suspense, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { CloudOff, Home, RotateCw, SearchX, TriangleAlert } from "lucide-react";
import { API_URL, api, refreshMe } from "./lib/api";
import { isOnline, watchConnection } from "./lib/connection";
import type { Me } from "./lib/contract";
import { asProblem, DataProvider, refresh } from "./lib/data";
import { startInstall } from "./lib/install";
import { startOutbox } from "./lib/outbox";
import { sendPendingExams } from "./lib/pending-exam";
import { checkPush } from "./lib/push";
import { startRollCall } from "./lib/roll-call";
import { navigate, ParamsContext, prepare, startRouter, usePlace, type Place } from "./lib/router";
import { closeSession, isSharedPhone, isStaff, keepUnread, startSession, trustSaved, useSessionState, type SessionState } from "./lib/session";
import { startLook } from "./lib/theme";
import { readOpenedNotice, startWorker, useOpenedNotice, whenNoticeArrives, whenPushExpires } from "./lib/worker";
import { findRoute, homeOf, loadRoute, type Match } from "./routes";
import { FocusShell, LearnerShell, PublicShell, Splash, StaffShell } from "./shell";
import { Button } from "./ui/button";
import { Questions } from "./ui/dialog";
import { Bones, Empty, ErrorState } from "./ui/states";
import { Toasts } from "./ui/toast";

const FORCED = "/cambiar-contrasena";
/** Antes de entrar o sin importar quién tenga la sesión abierta en el teléfono. */
const isOpen = (match: Match | null) => match?.route.shell === "public" && match.route.path !== FORCED;
/** Las que no le sirven a quien ya entró. */
const isEntrance = (path: string) => path === "/" || path === "/entrar" || path === "/recuperar";

function start() {
  startLook();
  readOpenedNotice();
  const stops = [
    startSession(),
    startRouter(loadRoute),
    startInstall(),
    startWorker(),
    watchConnection(() =>
      fetch(`${API_URL}/health`, { cache: "no-store", signal: AbortSignal.timeout(6000) }).then(
        () => true,
        () => false
      )
    )
  ];
  delete document.documentElement.dataset.slow;
  document.documentElement.dataset.ready = "";
  return () => stops.forEach((stop) => stop());
}

/** A dónde quería ir antes de que se le pidiera entrar. Solo direcciones de esta app. */
function wanted(search: string): string | null {
  const back = new URLSearchParams(search).get("volver");
  return back && /^\/(?![/\\])/.test(back) && !back.startsWith("/entrar") ? back : null;
}

/** En gestión sin ser del personal, o del lado del colaborador sin tener cursos. */
const isWrongSide = (me: Me, match: Match | null) =>
  match?.route.shell === "staff" ? !isStaff(me) : match?.route.shell === "learner" ? !me.learns && isStaff(me) : false;

/** Null: se queda donde está. */
function whereTo({ status, me, ended }: SessionState, { path, search }: Place, match: Match | null, leftNow: boolean): string | null {
  if (status === "starting" || status === "checking" || !path) {
    return null;
  }
  if (!me) {
    if (isOpen(match)) {
      return null;
    }
    // Quien sale a propósito no necesita volver. A quien se le venció la sesión, sí. En un teléfono
    // compartido que nadie usó, quien entra después suele ser otra persona.
    return path === "/" || (leftNow && ended !== "expired") ? "/entrar" : `/entrar?volver=${encodeURIComponent(path + search)}`;
  }
  if (me.mustChangePassword) {
    if (path === FORCED || (isOpen(match) && !isEntrance(path))) {
      return null;
    }
    const back = wanted(search) ?? (isEntrance(path) ? null : path + search);
    return back ? `${FORCED}?volver=${encodeURIComponent(back)}` : FORCED;
  }
  if (isEntrance(path) || path === FORCED) {
    return wanted(search) ?? homeOf(me);
  }
  return isWrongSide(me, match) ? homeOf(me) : null;
}

export function Root() {
  const session = useSessionState();
  const place = usePlace();
  useEffect(start, []);

  const wasIn = useRef(false);
  const match = place.path ? findRoute(place.path) : null;
  const { status, me } = session;
  // Hoy le pudieron dar otro papel: antes de sacar a alguien de una pantalla se pregunta si ya puede.
  const doubt = me !== null && !session.confirmed && !me.mustChangePassword && isWrongSide(me, match);
  const go = doubt ? null : whereTo(session, place, match, wasIn.current);
  useEffect(() => {
    wasIn.current = session.status === "in";
  }, [session.status]);
  useEffect(() => {
    if (go) {
      void navigate(go, { replace: true });
    }
  }, [go]);

  if (status === "checking" || doubt) {
    return <WhoIs saved={doubt} />;
  }
  if (status === "starting" || !place.path || go) {
    return <Splash />;
  }
  return (
    <>
      {me && !isOpen(match) ? (
        <DataProvider key={me.id} userId={me.id}>
          <Signed me={me} confirmed={session.confirmed} match={match} path={place.path} />
        </DataProvider>
      ) : (
        <PublicShell>
          <Screen match={match} path={place.path} />
        </PublicShell>
      )}
      <Toasts />
      <Questions />
    </>
  );
}

/** Hay sesión guardada y falta saber de quién es (viene de una versión anterior de la app) o qué puede hoy. */
function WhoIs({ saved }: { saved: boolean }) {
  const [problem, setProblem] = useState<ReturnType<typeof asProblem> | null>(null);
  const [round, setRound] = useState(0);
  useEffect(() => {
    let current = true;
    setProblem(null);
    refreshMe().catch((error: unknown) => {
      if (saved) {
        trustSaved();
      } else if (current) {
        setProblem(asProblem(error));
      }
    });
    return () => {
      current = false;
    };
  }, [round, saved]);
  if (!problem) {
    return <Splash />;
  }
  return (
    <PublicShell>
      <div style={{ maxWidth: 440 }}>
        <ErrorState problem={problem} onRetry={() => setRound((count) => count + 1)} />
        <div style={{ display: "grid", marginTop: 12 }}>
          <Button variant="quiet" onClick={() => closeSession()}>
            Entrar con otra cuenta
          </Button>
        </div>
      </div>
    </PublicShell>
  );
}

// ---------------------------------------------------------------------------
// Con sesión
// ---------------------------------------------------------------------------

const SIDE = "tsc_lado";

/** De qué lado estaba quien tiene los dos: Mi perfil y Avisos se abren sin sacarlo de ahí. */
function useSide(me: Me, match: Match | null): "learner" | "staff" {
  const shell = match?.route.shell;
  const [side, setSide] = useState<"learner" | "staff">(() => {
    if (!isStaff(me)) {
      return "learner";
    }
    return me.learns && sessionStorage.getItem(SIDE) === "learner" ? "learner" : "staff";
  });
  const next = shell === "learner" || shell === "staff" ? shell : side;
  useEffect(() => {
    setSide(next);
    sessionStorage.setItem(SIDE, next);
  }, [next]);
  return next;
}

function Signed({ me, confirmed, match, path }: { me: Me; confirmed: boolean; match: Match | null; path: string }) {
  const side = useSide(me, match);
  useEffect(() => startOutbox(me.id), [me.id]);
  useEffect(() => startRollCall(me.id), [me.id]);
  useEffect(() => sendPendingExams(me.id), [me.id]);
  useKeepFresh();
  useOpenedNotice((id) => {
    api.post<{ unread: number }>("/me/notices/read", { ids: [id] }).then(({ unread }) => keepUnread(unread), () => {});
  });
  useReadyOffline(me);
  useIdle(match?.route.shell === "focus");

  const allowed = !match?.route.allow || match.route.allow(me);
  const screen = allowed ? (
    <Screen match={match} path={path} home={homeOf(me)} />
  ) : confirmed ? (
    <Empty icon={TriangleAlert} title="Tu cuenta no tiene acceso a esta parte" action={<Button href={homeOf(me)}>Ir al inicio</Button>}>
      Si la necesitas, pídele a quien administra la plataforma que te dé el permiso.
    </Empty>
  ) : (
    <Bones />
  );
  if (match?.route.shell === "focus") {
    return <FocusShell>{screen}</FocusShell>;
  }
  if (me.mustChangePassword) {
    return <PublicShell>{screen}</PublicShell>;
  }
  return side === "staff" ? <StaffShell me={me}>{screen}</StaffShell> : <LearnerShell me={me}>{screen}</LearnerShell>;
}

/** Permisos, avisos sin leer y sesión, al día sin que nadie recargue. */
function useKeepFresh() {
  useEffect(() => {
    let last = 0;
    const look = () => {
      if (document.visibilityState === "visible" && Date.now() - last > 3 * 60_000) {
        last = Date.now();
        void refreshMe().catch(trustSaved);
      }
    };
    look();
    void checkPush();
    const timer = setInterval(look, 60_000);
    document.addEventListener("visibilitychange", look);
    const stopNotice = whenNoticeArrives(() => {
      last = 0;
      look();
      refresh("/me/", "/dashboard");
    });
    const stopRenew = whenPushExpires(() => void checkPush());
    return () => {
      clearInterval(timer);
      document.removeEventListener("visibilitychange", look);
      stopNotice();
      stopRenew();
    };
  }, []);
}

const FOR_LEARNERS = ["/inicio", "/cursos", "/cursos/x", "/cursos/x/clase/x", "/examen/x", "/examen/x/presentar", "/resultado/x", "/constancias", "/constancias/x", "/crecimiento", "/avisos", "/perfil"];

/** Trae con calma las pantallas del colaborador, para que abran aunque después se vaya la señal. */
function useReadyOffline(me: Me) {
  const { learns } = me;
  useEffect(() => {
    if (!learns) {
      return;
    }
    const timer = setTimeout(() => {
      if (isOnline()) {
        FOR_LEARNERS.forEach(prepare);
      }
    }, 5000);
    return () => clearTimeout(timer);
  }, [learns]);
}

const IDLE_MS = 20 * 60_000;

/** En un teléfono compartido, si nadie lo toca un rato se cierra la sesión. Nunca a media clase o examen. */
function useIdle(busy: boolean) {
  const latest = useRef(busy);
  latest.current = busy;
  useEffect(() => {
    if (!isSharedPhone()) {
      return;
    }
    let last = Date.now();
    const used = () => {
      last = Date.now();
    };
    const check = () => {
      if (latest.current) {
        used();
      } else if (Date.now() - last > IDLE_MS) {
        closeSession("idle");
      }
    };
    const timer = setInterval(check, 30_000);
    window.addEventListener("pointerdown", used);
    window.addEventListener("keydown", used);
    document.addEventListener("visibilitychange", check);
    return () => {
      clearInterval(timer);
      window.removeEventListener("pointerdown", used);
      window.removeEventListener("keydown", used);
      document.removeEventListener("visibilitychange", check);
    };
  }, []);
}

// ---------------------------------------------------------------------------
// Una pantalla
// ---------------------------------------------------------------------------

function Screen({ match, path, home = "/entrar" }: { match: Match | null; path: string; home?: string }) {
  const title = match?.route.title ?? "No existe";
  // Antes de que la pantalla ponga el suyo, que puede ser más preciso.
  useLayoutEffect(() => {
    document.title = `${title} · TSC Capacita`;
  }, [title, path]);
  if (!match) {
    return (
      <Empty icon={SearchX} title="Esta página no existe" action={<Button href={home}>Ir al inicio</Button>}>
        El enlace está incompleto o lo que buscas cambió de lugar.
      </Empty>
    );
  }
  const { Screen: Body } = match.route;
  return (
    <Catch key={path} home={home}>
      <ParamsContext.Provider value={match.params}>
        <Suspense fallback={<Bones />}>
          <Body />
        </Suspense>
      </ParamsContext.Provider>
    </Catch>
  );
}

const isMissingCode = (error: unknown) =>
  error instanceof Error &&
  (error.name === "ChunkLoadError" || /load chunk|dynamically imported module|importing a module script/i.test(error.message));

const RELOADED = "tsc_recarga";

/** Si algo truena, truena solo esa pantalla: el menú sigue vivo. */
class Catch extends Component<{ children: ReactNode; home: string }, { error: unknown }> {
  override state: { error: unknown } = { error: null };

  static getDerivedStateFromError(error: unknown) {
    return { error };
  }

  override componentDidCatch(error: unknown) {
    // Se publicó una versión nueva y el código de esta pantalla ya no existe: se recarga una vez.
    if (isMissingCode(error) && isOnline() && Date.now() - Number(sessionStorage.getItem(RELOADED) ?? 0) > 60_000) {
      sessionStorage.setItem(RELOADED, String(Date.now()));
      location.reload();
    }
  }

  override render() {
    const { error } = this.state;
    if (error === null) {
      return this.props.children;
    }
    if (isMissingCode(error)) {
      return (
        <Empty
          icon={CloudOff}
          title="No se pudo abrir esta pantalla"
          action={
            <Button icon={RotateCw} onClick={() => location.reload()}>
              Reintentar
            </Button>
          }
        >
          Es la primera vez que se abre en este teléfono y hace falta señal.
        </Empty>
      );
    }
    return (
      <Empty
        icon={TriangleAlert}
        title="Algo falló en esta pantalla"
        action={
          <span style={{ display: "flex", flexWrap: "wrap", justifyContent: "center", gap: 12 }}>
            <Button icon={RotateCw} variant="primary" onClick={() => this.setState({ error: null })}>
              Volver a intentar
            </Button>
            <Button icon={Home} href={this.props.home}>
              Ir al inicio
            </Button>
          </span>
        }
      >
        Lo que ya habías guardado está a salvo.
      </Empty>
    );
  }
}
