"use client";

/** Mi perfil, para todos: quién eres para TSC, lo que sale de ti en tus cursos si los das, cómo te avisamos, cómo se ve la app y cómo entras. */
import { can, hasRole, useMe } from "@/lib/session";
import { Page, PageHeader, Stack } from "@/ui";
import { ProfileBio } from "./ProfileBio";
import { ProfileAccess } from "./ProfileAccess";
import { ProfileCard } from "./ProfileCard";
import { ProfileDevice } from "./ProfileDevice";
import { ProfileNotices } from "./ProfileNotices";
import { ProfileSignature } from "./ProfileSignature";
import styles from "./profile.module.css";

export default function Profile() {
  const me = useMe();
  const gives = hasRole(me, "TEACHER") || can(me, "COURSES_CREATE") || can(me, "TRAINING_RELEASE");
  return (
    <Page>
      <PageHeader title="Mi perfil" />
      <div className={styles.layout}>
        <div className={styles.who}>
          <ProfileCard />
        </div>
        <Stack gap={6}>
          {gives || me.bio ? <ProfileBio /> : null}
          {gives || me.signatureUrl ? <ProfileSignature /> : null}
          <ProfileNotices />
          <ProfileDevice />
          <ProfileAccess />
        </Stack>
      </div>
    </Page>
  );
}
