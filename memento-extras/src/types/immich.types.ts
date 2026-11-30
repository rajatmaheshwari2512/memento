import type { ImageFile } from "./edit-provider.types.ts";

export type Credential = { name: string; value: string };

export type User = { id: string; name: string; isAdmin: boolean };

export type Auth = { user: User; cred: Credential };

export type Asset = {
  id: string;
  type: string;
  ownerId: string;
  isTrashed: boolean;
  isLocked: boolean;
  originalFileName: string;
  originalMimeType: string | null;
  fileCreatedAt: string;
  dateTimeOriginal: string | null;
  localDateTime: string | null;
  inTimeline: boolean;
  latitude: number | null;
  longitude: number | null;
  stackPrimaryAssetId: string | null;
  width: number | null;
  height: number | null;
  shownWidth: number | null;
  shownHeight: number | null;
  fileSize: number | null;
  durationMs: number | null;
  isHidden: boolean;
};

export type SourceImage = ImageFile & { from: "original" | "preview" };

export type Album = { id: string; albumName: string; ownerId: string };

export type AlbumJson = { id: string; albumName: string; albumUsers?: Array<{ role: string; user: { id: string } }> };

export type AddResult = { id: string; success: boolean; error?: string };

export type PersonEntry = { id: string; name: string; birthDate: string | null };

export type AssetJson = { id: string; fileCreatedAt: string } & Record<string, unknown>;

export type SearchPage = { items: AssetJson[]; nextCursor: string | null };

export type Uploaded = { id: string; status: string };

export type NewApiKey = { id: string; secret: string };

export type SmartSearch = { query: string; language: string; filter: Record<string, unknown>; size: number };
export type MetadataSearch = {
  filter: Record<string, unknown>;
  size: number;
  cursor?: string;
  withExif?: boolean;
  withPeople?: boolean;
  orderBy?: { field: "fileCreatedAt"; direction: "asc" | "desc" };
};

export type TimelineMonth = {
  id: string[];
  ownerId: string[];
  isFavorite: boolean[];
  isImage: boolean[];
  fileCreatedAt: string[];
  localOffsetHours: number[];
  city?: Array<string | null>;
  latitude?: Array<number | null>;
  longitude?: Array<number | null>;
};

export type NewMemory = {
  type: "on_this_day";
  data: { year: number };
  memoryAt: string;
  showAt: string;
  hideAt: string;
  assetIds: string[];
  isSaved: false;
};
