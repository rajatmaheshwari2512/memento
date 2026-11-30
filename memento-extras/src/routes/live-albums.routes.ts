import { liveAlbumsController } from "../controllers/live-albums.controller.ts";
import type { Route } from "../types/http.types.ts";

export const liveAlbumsRoutes: Route[] = [
  { method: "GET", path: "/live-albums", handler: liveAlbumsController.list },
  { method: "POST", path: "/live-albums", handler: liveAlbumsController.create },
  { method: "PUT", path: "/live-albums/:id", handler: liveAlbumsController.update },
  { method: "DELETE", path: "/live-albums/:id", handler: liveAlbumsController.remove },
  { method: "POST", path: "/live-albums/:id/check", handler: liveAlbumsController.check },
];
