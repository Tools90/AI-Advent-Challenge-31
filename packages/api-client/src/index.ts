import type { AnalyzeNoteResponse, HealthResponse, Note, NoteInput } from "@ainotes/contracts";

export class ApiClientError extends Error {
  constructor(
    message: string,
    public readonly status: number,
  ) {
    super(message);
    this.name = "ApiClientError";
  }
}

export type ApiClientOptions = {
  baseUrl: string;
  fetchImpl?: typeof fetch;
};

export function createApiClient({ baseUrl, fetchImpl = fetch }: ApiClientOptions) {
  const root = baseUrl.replace(/\/$/, "");

  async function request<T>(path: string, init?: RequestInit): Promise<T> {
    const response = await fetchImpl(`${root}${path}`, {
      ...init,
      headers: {
        ...(init?.body ? { "Content-Type": "application/json" } : {}),
        ...(init?.headers ?? {}),
      },
    });
    const data = (await response.json().catch(() => ({}))) as { error?: string };
    if (!response.ok) {
      throw new ApiClientError(data.error ?? `HTTP ${response.status}`, response.status);
    }
    return data as T;
  }

  return {
    health: () => request<HealthResponse>("/health"),
    listNotes: (tag?: string) =>
      request<{ notes: Note[] }>(
        `/api/notes${tag?.trim() ? `?tag=${encodeURIComponent(tag.trim())}` : ""}`,
      ),
    createNote: (input: NoteInput) =>
      request<Note>("/api/notes", {
        method: "POST",
        body: JSON.stringify(input),
      }),
    analyzeNote: (id: string) =>
      request<AnalyzeNoteResponse>(`/api/notes/${encodeURIComponent(id)}/analyze`, {
        method: "POST",
      }),
    deleteNote: (id: string) =>
      request<{ ok: true }>(`/api/notes/${encodeURIComponent(id)}`, {
        method: "DELETE",
      }),
  };
}

export type ApiClient = ReturnType<typeof createApiClient>;

