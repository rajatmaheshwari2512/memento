import type { FileHandle } from "node:fs/promises";
import type { ImageFile, ImageSize } from "./edit-provider.types.ts";
import type { ImageMime } from "./image.types.ts";
import type { Usage } from "./limits.types.ts";

export type EditRecord = {
  id: string;
  userId: string;
  assetId: string;
  mime: ImageMime;
  model: string;
  size: ImageSize;
  area?: boolean;
  createdAt: string;
  parentEditId: string | null;
  savedAssetId: string | null;
  saved: boolean;
};

export type EditRequest = {
  assetId: string;
  fromEditId: string | null;
  prompt: string;
  tools: string[];
  mark: EditMark | null;
  photo: EditMark | null;
};

export type AlignmentReport = {
  scaleX: number; offsetX: number; scaleY: number; offsetY: number; error: number; patches: number; refused: boolean;
};

export type EditMark = ImageFile & { mime: ImageMime };

export type EditMade = { editId: string; size: ImageSize; usage: Usage };

// An edit result to show: its file, opened (the caller reads it to the end, which closes it), its
// size, and the name it downloads under.
export type EditImage = { record: EditRecord; file: FileHandle; size: number; filename: string };

export type EditSource = ImageFile & { from: "original" | "preview" | "app" | "edit" };
