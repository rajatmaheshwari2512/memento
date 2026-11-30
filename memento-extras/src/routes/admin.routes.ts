import { adminController } from "../controllers/admin.controller.ts";
import type { Route } from "../types/http.types.ts";

export const adminRoutes: Route[] = [
  { method: "GET", path: "/admin/settings", handler: adminController.settings },
  { method: "GET", path: "/admin/usage", handler: adminController.usage },
  { method: "PUT", path: "/admin/users/:id/limits", handler: adminController.setDailyLimit },
];
