import { editsController } from "../controllers/edits.controller.ts";
import type { Route } from "../types/http.types.ts";

export const editsRoutes: Route[] = [
  { method: "GET", path: "/limits", handler: editsController.limits },
  { method: "POST", path: "/edits", handler: editsController.create },
  { method: "POST", path: "/edits/area", handler: editsController.createArea },
  { method: "GET", path: "/edits/:id/image", handler: editsController.image },
  { method: "POST", path: "/edits/:id/save", handler: editsController.save },
  { method: "POST", path: "/edits/:id/save-area", handler: editsController.saveArea },
  { method: "POST", path: "/edits/:id/alignment", handler: editsController.alignment },
  { method: "DELETE", path: "/edits/:id", handler: editsController.discard },
];
