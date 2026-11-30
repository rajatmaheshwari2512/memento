import type { IncomingMessage, ServerResponse } from "node:http";

export type Handler = (req: IncomingMessage, res: ServerResponse, params: Record<string, string>) => Promise<void>;

export type Route = { method: "GET" | "POST" | "PUT" | "DELETE"; path: string; handler: Handler };
