export const MAX_JSON_BYTES = 16 * 1024;

export const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export const LOGIN_TOKEN = /^[A-Za-z0-9._~+/=-]{16,512}$/;

export const LOGIN_CACHE_MS = 60_000;

export const SECRET_BOX_VERSION = 1;

export const REQUEST_TIMEOUT_MS = 5 * 60_000;

export const UPLOAD_TIMEOUT_MS = 3 * 60_000;
