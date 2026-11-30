import { memoriesController } from "../controllers/memories.controller.ts";
import type { Route } from "../types/http.types.ts";

export const memoriesRoutes: Route[] = [
  { method: "GET", path: "/memories/settings", handler: memoriesController.settings },
  { method: "PUT", path: "/memories/settings", handler: memoriesController.changeSettings },
  { method: "GET", path: "/memories/labels", handler: memoriesController.labels },
  { method: "POST", path: "/memories/run", handler: memoriesController.run },
];
