import { askController } from "../controllers/ask.controller.ts";
import type { Route } from "../types/http.types.ts";

export const askRoutes: Route[] = [
  { method: "POST", path: "/ask", handler: askController.ask },
];
