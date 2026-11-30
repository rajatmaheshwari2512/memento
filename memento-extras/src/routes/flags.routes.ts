import { flagsController } from "../controllers/flags.controller.ts";
import type { Route } from "../types/http.types.ts";

export const flagsRoutes: Route[] = [
  { method: "GET", path: "/flags", handler: flagsController.get },
  { method: "PUT", path: "/flags", handler: flagsController.update },
];
