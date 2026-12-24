/** Tableros de instructor, administración y superadministración. Contrato, sección 11. */
import type { FastifyInstance } from "fastify";
import type { AdminDashboard, InstructorDashboard, SuperadminDashboard } from "../contract.js";
import { authorizeAdmin, authorizeStaff, authorizeSuperAdmin } from "../lib/auth.js";
import { adminDashboard, instructorDashboard, superadminDashboard } from "../lib/dashboard.js";

export async function registerDashboardRoutes(server: FastifyInstance) {
  server.get("/dashboard/instructor", async (request): Promise<InstructorDashboard> =>
    instructorDashboard(await authorizeStaff(request), new Date())
  );

  server.get("/dashboard/admin", async (request): Promise<AdminDashboard> => adminDashboard(await authorizeAdmin(request), new Date()));

  server.get("/dashboard/superadmin", async (request): Promise<SuperadminDashboard> =>
    superadminDashboard(await authorizeSuperAdmin(request), new Date())
  );
}
