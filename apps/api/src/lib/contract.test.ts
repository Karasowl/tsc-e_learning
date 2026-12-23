import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "node:test";
import type * as Contract from "../contract.js";
import type { NoticeKind } from "./notify.js";
import type { PermissionInfo } from "./permissions.js";
import type { ReinforcementMethod } from "./reinforcement.js";
import type { OrgSettings } from "./settings.js";
import type { TrainingStatus } from "./training-status.js";

// Si alguna de estas parejas deja de ser igual, no compila.
type Same<A, B> = [A] extends [B] ? ([B] extends [A] ? true : false) : false;
const same: [
  Same<Contract.OrgSettings, OrgSettings>,
  Same<Contract.TrainingStatus, TrainingStatus>,
  Same<Contract.PermissionInfo, PermissionInfo>,
  Same<Contract.NoticeKind, NoticeKind>,
  Same<Contract.ReinforcementMethod, ReinforcementMethod>
] = [true, true, true, true, true];

test("la web y la API tienen la misma copia del acuerdo", async () => {
  assert.ok(same.every(Boolean));
  const [api, web] = await Promise.all([
    readFile(new URL("../contract.ts", import.meta.url), "utf8"),
    readFile(new URL("../../../web/src/lib/contract.ts", import.meta.url), "utf8")
  ]);
  assert.equal(web, api, "Copia el archivo de la API a la web con `pnpm contract`.");
});
