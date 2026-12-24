"use client";

/** Qué atender hoy: primero lo urgente, cada cosa con cuántos son y con la lista donde se arregla. */
import { useState } from "react";
import { ChevronDown, ChevronUp, CircleAlert } from "lucide-react";
import type { TaskItem } from "@/lib/contract";
import { TaskList } from "@/parts/rows";
import { Callout, Card, cx, Section } from "@/ui";
import styles from "./dashboards.module.css";

/** Con `shown` cosas basta para empezar. Lo urgente sale siempre completo. */
export function Tasks({ tasks, shown }: { tasks: TaskItem[]; shown: number }) {
  const [all, setAll] = useState(false);
  const urgent = tasks.filter((task) => task.tone === "RED");
  const others = tasks.filter((task) => task.tone !== "RED");
  const few = Math.max(1, shown - urgent.length);
  // Por una sola no vale la pena otro toque.
  const extra = others.length > few + 1 ? others.length - few : 0;
  return (
    <Section title="Qué atender hoy">
      {tasks.length === 0 ? (
        <Callout tone="ok" title="Todo está al día">
          No hay nada esperando por ti. Lo que necesite tu atención va a salir aquí.
        </Callout>
      ) : (
        <Card flush>
          {urgent.length > 0 ? (
            <div className={styles.group}>
              <h3 className={cx(styles.groupName, styles.urgent)}>
                <CircleAlert aria-hidden />
                Urgente
              </h3>
              <TaskList tasks={urgent} label="Urgente" />
            </div>
          ) : null}
          {others.length > 0 ? (
            <div className={styles.group}>
              {urgent.length > 0 ? <h3 className={styles.groupName}>También está pendiente</h3> : null}
              <TaskList tasks={extra && !all ? others.slice(0, few) : others} label="Pendiente" />
            </div>
          ) : null}
          {extra ? (
            <button type="button" className={styles.more} aria-expanded={all} onClick={() => setAll(!all)}>
              {all ? "Ver menos" : `Ver ${extra} más`}
              {all ? <ChevronUp aria-hidden /> : <ChevronDown aria-hidden />}
            </button>
          ) : null}
        </Card>
      )}
    </Section>
  );
}
