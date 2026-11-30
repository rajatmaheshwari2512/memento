import type { Base64ToFile } from "../utils/base64-file.ts";

export type GeminiReply = {
  status: unknown;
  contents: Array<{ type: unknown; text: unknown; image: Base64ToFile | undefined }>;
};
