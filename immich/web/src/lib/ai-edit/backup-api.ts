import { request } from '#lib/ai-edit/ai-edit-api.ts';

export type BackupQuality = 'original' | 'saverHigh' | 'saver';
export type BackupSettings = { quality: BackupQuality };

export const getBackupSettings = () => request<BackupSettings>('GET', '/backup/settings');

export const updateBackupSettings = (settings: BackupSettings) =>
  request<BackupSettings>('PUT', '/backup/settings', settings);
