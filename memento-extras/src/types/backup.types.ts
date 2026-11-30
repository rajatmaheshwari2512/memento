import type { QUALITIES } from "../constants/backup.constants.ts";

export type BackupQuality = (typeof QUALITIES)[number];

export type BackupSettings = { quality: BackupQuality };
