export type AiEditUsage = {
  today: { used: number; limit: number };
  thisMonth: { used: number; limit: number; estimatedCostUsd: number };
};

export const editsLeft = ({ today, thisMonth }: AiEditUsage) =>
  Math.max(0, Math.min(today.limit - today.used, thisMonth.limit - thisMonth.used));

export type AiEditCreated = { editId: string; imageUrl: string; usage: AiEditUsage };

const BASE = '/extras';

export const IMAGE_UNAVAILABLE = 'image_unavailable';

export const PHOTO_TOO_LARGE = 'photo_too_large';

// status 0: the service couldn't be reached.
export class AiEditError extends Error {
  readonly status: number;
  readonly usage?: AiEditUsage;
  readonly code?: string;
  readonly fromService: boolean;

  constructor(
    status: number,
    message: string,
    details: { usage?: AiEditUsage; code?: string; fromService?: boolean; cause?: unknown } = {},
  ) {
    super(message, { cause: details.cause });
    this.status = status;
    this.usage = details.usage;
    this.code = details.code;
    this.fromService = details.fromService ?? false;
  }
}

const UNREACHABLE = "Couldn't reach Memento's extras service. Check your connection.";

export const errorMessage = (error: unknown) => (error instanceof Error ? error.message : String(error));

export async function request<T>(
  method: 'GET' | 'POST' | 'PUT' | 'DELETE',
  path: string,
  body?: unknown,
  timeoutMs?: number,
): Promise<T> {
  let response: Response;
  try {
    response = await fetch(BASE + path, {
      method,
      headers: { 'content-type': body instanceof Blob ? body.type : 'application/json' },
      body: body === undefined || body instanceof Blob ? body : JSON.stringify(body),
      signal: timeoutMs ? AbortSignal.timeout(timeoutMs) : undefined,
    });
  } catch (error) {
    throw new AiEditError(0, UNREACHABLE, { cause: error });
  }
  if (response.status === 204) {
    return undefined as T;
  }
  let data: { error?: string; code?: string; usage?: AiEditUsage } | null = null;
  try {
    data = (await response.json()) as { error?: string; code?: string; usage?: AiEditUsage };
  } catch {
  }
  if (!response.ok) {
    throw new AiEditError(response.status, data?.error ?? `AI edit failed (${response.status}).`, {
      usage: data?.usage,
      code: data?.code,
      fromService: typeof data?.error === 'string',
    });
  }
  return data as T;
}

export const getAiEditUsage = () => request<AiEditUsage>('GET', '/limits');

export type MementoFlags = {
  gemini: { enabled: boolean; tools: boolean; allow4k: boolean; dailyLimitPerUser: number; monthlyLimitTotal: number };
  liveAlbums: { enabled: boolean };
  askPhotos: { enabled: boolean };
  captions: { enabled: boolean };
  adjust: { enabled: boolean };
  themedMemories: { enabled: boolean; topics: boolean; peopleAndCalendar: boolean };
  creations: { enabled: boolean };
  reduceNoise: { enabled: boolean };
  storageSaver: { enabled: boolean };
};
export type MementoFlagsResponse = { flags: MementoFlags; defaults: MementoFlags };

export const getMementoFlags = () => request<MementoFlagsResponse>('GET', '/flags');

export const updateMementoFlags = (flags: MementoFlags) => request<MementoFlagsResponse>('PUT', '/flags', flags);

export type AiEditOptions = {
  fromEditId?: string;
  tools?: string[];
  mark?: Blob;
  photo?: Blob;
};

const base64 = (blob: Blob) =>
  new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.addEventListener('load', () => resolve(String(reader.result).replace(/^data:[^,]*,/, '')));
    reader.addEventListener('error', () => reject(reader.error ?? new Error("Couldn't read the highlighted copy.")));
    reader.readAsDataURL(blob);
  });

export const createAiEdit = async (assetId: string, prompt: string, options: AiEditOptions = {}) =>
  request<AiEditCreated>('POST', options.mark ? '/edits/area' : '/edits', {
    assetId,
    prompt,
    fromEditId: options.fromEditId,
    tools: options.tools?.length ? options.tools : undefined,
    mark: options.mark ? await base64(options.mark) : undefined,
    photo: options.photo ? await base64(options.photo) : undefined,
  });

export const saveAiEdit = (editId: string, whole = false) =>
  request<{ assetId: string }>('POST', `/edits/${encodeURIComponent(editId)}/save`, whole ? { whole: true } : {});

export const reportAlignment = (
  editId: string,
  report: {
    scaleX: number;
    offsetX: number;
    scaleY: number;
    offsetY: number;
    error: number;
    patches: number;
    refused: boolean;
  },
) => request<void>('POST', `/edits/${encodeURIComponent(editId)}/alignment`, report).catch(() => {});

export const saveAiEditArea = (editId: string, image: Blob) =>
  request<{ assetId: string }>('POST', `/edits/${encodeURIComponent(editId)}/save-area`, image);

export const discardAiEdit = (editId: string) => request<void>('DELETE', `/edits/${encodeURIComponent(editId)}`, {});

export const aiEditImageUrl = (editId: string) => `${BASE}/edits/${encodeURIComponent(editId)}/image`;

export async function getAiEditImage(editId: string): Promise<Blob> {
  let response: Response;
  try {
    response = await fetch(aiEditImageUrl(editId));
  } catch (error) {
    throw new AiEditError(0, UNREACHABLE, { cause: error });
  }
  if (!response.ok) {
    throw new AiEditError(response.status, `Couldn't load the edited photo (${response.status}).`, {
      code: IMAGE_UNAVAILABLE,
    });
  }
  return response.blob();
}

export const saveAdjustedCopy = (assetId: string, image: Blob) =>
  request<{ assetId: string }>('POST', `/adjust/${encodeURIComponent(assetId)}/save`, image);
