import type { ImageMime } from "./image.types.ts";

export type ImageSize = "1K" | "2K" | "4K";

export type ImageFile = { path: string; mime: string; bytes: number };

export type EditInput = {
  image: ImageFile;
  prompt: string;
  size: ImageSize;
  mark?: ImageFile;
  folder: string;
};

export type EditOutput = { image: ImageFile & { mime: ImageMime }; model: string; costUsd: number };
