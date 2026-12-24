"use client";

/** Mi perfil, para todos: quién eres para TSC, cómo te avisamos, cómo se ve la app y cómo entras. */
import { hasRole, useMe } from "@/lib/session";
import { Page, PageHeader, Stack } from "@/ui";
import { ProfileAccess } from "./ProfileAccess";
import { ProfileCard } from "./ProfileCard";
import { ProfileDevice } from "./ProfileDevice";
import { ProfileNotices } from "./ProfileNotices";
import { ProfileSignature } from "./ProfileSignature";
import styles from "./profile.module.css";

export default function Profile() {
  const me = useMe();
  return (
    <Page>
      <PageHeader title="Mi perfil" />
      <div className={styles.layout}>
        <div className={styles.who}>
          <ProfileCard />
        </div>
        <Stack gap={6}>
          <ProfileNotices />
          <ProfileDevice />
          <ProfileAccess />
          {hasRole(me, "TEACHER") || me.signatureUrl ? <ProfileSignature /> : null}
        </Stack>
      </div>
    </Page>
  );
}
