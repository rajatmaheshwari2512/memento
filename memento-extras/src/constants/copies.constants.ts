export const SAVES_AT_ONCE = 20;
export const SAVES_WAITING = 50;
export const SAVE_WAIT_MS = 2 * 60_000;

export const SAVES_TOO_MANY = "Memento is saving a lot of photos right now. Try again in a minute.";
export const SAVES_TOO_LONG = "Memento was busy saving other photos for too long. Try again.";

export const COPY_TYPES = ["image/jpeg", "image/png"] as const;
export const MAX_COPY_BYTES = 100 * 1024 * 1024;

export const UPLOADS_FOLDER = "adjust-uploads";

export const LOW_DISK = "The server is low on disk space, so photos can't be saved right now. An admin needs to free some space.";

export const COPY_IN_TRASH = "This copy was made before and is in the trash, and it couldn't be restored. Restore it from the trash, or empty the trash, and try again.";
