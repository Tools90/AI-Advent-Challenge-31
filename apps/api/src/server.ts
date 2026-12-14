import Fastify from "fastify";
import cors from "@fastify/cors";
import dotenv from "dotenv";
import { randomUUID } from "node:crypto";
import { promises as fs, readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import {
  AnalyzeNoteResponseSchema,
  NoteInputSchema,
  type AnalyzeNoteResponse,
  type Note,
} from "@ainotes/contracts";

const ROOT_DIR = resolve(dirname(fileURLToPath(import.meta.url)), "../../..");
dotenv.config({ path: resolve(ROOT_DIR, ".env") });

const AI_PROVIDER = (process.env.AI_PROVIDER ?? "deepseek").toLowerCase();
const OLLAMA_URL = (process.env.OLLAMA_URL ?? "http://127.0.0.1:11434").replace(/\/$/, "");
const OLLAMA_MODEL = process.env.OLLAMA_MODEL ?? "qwen2.5:3b";
const DEEPSEEK_BASE_URL = (process.env.DEEPSEEK_BASE_URL ?? "https://api.deepseek.com").replace(/\/$/, "");
const DEEPSEEK_MODEL = process.env.DEEPSEEK_MODEL ?? "deepseek-chat";
const DEEPSEEK_KEY_FILE = process.env.DEEPSEEK_API_KEY_FILE ?? resolve(ROOT_DIR, "api_key.txt");
const DEEPSEEK_API_KEY = process.env.DEEPSEEK_API_KEY?.trim() || readKeyFile(DEEPSEEK_KEY_FILE);
const PORT = Number(process.env.PORT ?? 8787);
const DATA_FILE = process.env.DATA_FILE ?? resolve(dirname(fileURLToPath(import.meta.url)), "../data/notes.json");

function readKeyFile(path: string): string {
  try {
    return readFileSync(path, "utf8").trim();
  } catch {
    return "";
  }
}

function activeModel(): string {
  if (AI_PROVIDER === "deepseek") return DEEPSEEK_MODEL;
  if (AI_PROVIDER === "local") return OLLAMA_MODEL;
  return "local-stub";
}

const app = Fastify({ logger: true });
await app.register(cors, { origin: true });

function normalizeNote(note: Note): Note {
  const summary = note.summary ?? null;
  return {
    ...note,
    summary,
    tags: Array.isArray(note.tags) ? note.tags : [],
    analysisStatus: note.analysisStatus ?? (summary ? "done" : "pending"),
    analysisError: note.analysisError ?? null,
  };
}

async function loadNotes(): Promise<Note[]> {
  try {
    const raw = JSON.parse(await fs.readFile(DATA_FILE, "utf8")) as Note[];
    return raw.map(normalizeNote);
  } catch {
    return [];
  }
}

async function saveNotes(notes: Note[]): Promise<void> {
  await fs.mkdir(dirname(DATA_FILE), { recursive: true });
  const tmp = `${DATA_FILE}.tmp`;
  await fs.writeFile(tmp, JSON.stringify(notes, null, 2), "utf8");
  await fs.rename(tmp, DATA_FILE);
}

async function ollamaHealth(): Promise<{ online: boolean; error?: string }> {
  try {
    const response = await fetch(`${OLLAMA_URL}/api/tags`, { signal: AbortSignal.timeout(5000) });
    if (!response.ok) return { online: false, error: `Ollama HTTP ${response.status}` };
    return { online: true };
  } catch (error) {
    return { online: false, error: error instanceof Error ? error.message : String(error) };
  }
}

async function deepSeekHealth(): Promise<{ online: boolean; error?: string }> {
  if (!DEEPSEEK_API_KEY) return { online: false, error: "API-ключ DeepSeek не найден на сервере" };
  try {
    const response = await fetch(`${DEEPSEEK_BASE_URL}/models`, {
      headers: { Authorization: `Bearer ${DEEPSEEK_API_KEY}` },
      signal: AbortSignal.timeout(8000),
    });
    if (!response.ok) return { online: false, error: `DeepSeek HTTP ${response.status}` };
    return { online: true };
  } catch (error) {
    return { online: false, error: error instanceof Error ? error.message : String(error) };
  }
}

async function aiHealth(): Promise<{ online: boolean; error?: string }> {
  if (AI_PROVIDER === "deepseek") return deepSeekHealth();
  if (AI_PROVIDER === "local") return ollamaHealth();
  if (AI_PROVIDER === "local-stub") return { online: true };
  return { online: false, error: `Неизвестный AI_PROVIDER: ${AI_PROVIDER}` };
}

function parseAnalysis(content: string): { summary: string; tags: string[] } {
  const clean = content.replace(/^```(?:json)?\s*/i, "").replace(/\s*```$/, "").trim();
  const value = JSON.parse(clean) as { summary?: unknown; tags?: unknown };
  const summary = typeof value.summary === "string" ? value.summary.trim() : "";
  const tags = Array.isArray(value.tags)
    ? value.tags.filter((tag): tag is string => typeof tag === "string" && tag.trim().length > 0).slice(0, 6)
    : [];
  if (!summary) throw new Error("Модель вернула пустое summary");
  return { summary, tags };
}

function buildPrompt(note: Note): string {
  return `Сделай краткое резюме заметки и предложи 3-6 коротких тегов.
Верни строго JSON: {"summary":"...","tags":["..."]}.
Пиши по-русски, без markdown.

Заголовок: ${note.title}
Текст:
${note.content}`;
}

async function analyzeWithOllama(note: Note): Promise<AnalyzeNoteResponse> {
  const started = Date.now();
  let response: Response;
  try {
    response = await fetch(`${OLLAMA_URL}/api/chat`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        model: OLLAMA_MODEL,
        stream: false,
        format: "json",
        keep_alive: "5m",
        messages: [{ role: "user", content: buildPrompt(note) }],
        options: { temperature: 0.2, num_ctx: 4096, num_predict: 300 },
      }),
      signal: AbortSignal.timeout(180_000),
    });
  } catch (error) {
    throw new Error(`Ollama недоступна: ${error instanceof Error ? error.message : String(error)}`);
  }

  if (!response.ok) {
    throw new Error(`Ollama HTTP ${response.status}: ${(await response.text()).slice(0, 300)}`);
  }
  const data = (await response.json()) as { message?: { content?: string } };
  if (!data.message?.content) throw new Error("Ollama вернула пустой ответ");

  const analysis = parseAnalysis(data.message.content);
  return AnalyzeNoteResponseSchema.parse({
    ...analysis,
    model: OLLAMA_MODEL,
    latencyMs: Date.now() - started,
  });
}

async function analyzeWithDeepSeek(note: Note): Promise<AnalyzeNoteResponse> {
  if (!DEEPSEEK_API_KEY) throw new Error("API-ключ DeepSeek не найден на сервере");
  const started = Date.now();
  let response: Response;
  try {
    response = await fetch(`${DEEPSEEK_BASE_URL}/chat/completions`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${DEEPSEEK_API_KEY}`,
      },
      body: JSON.stringify({
        model: DEEPSEEK_MODEL,
        stream: false,
        temperature: 0.2,
        max_tokens: 500,
        response_format: { type: "json_object" },
        messages: [
          {
            role: "system",
            content: "Ты кратко резюмируешь заметки и подбираешь теги. Отвечай только валидным JSON.",
          },
          { role: "user", content: buildPrompt(note) },
        ],
      }),
      signal: AbortSignal.timeout(120_000),
    });
  } catch (error) {
    throw new Error(`DeepSeek недоступен: ${error instanceof Error ? error.message : String(error)}`);
  }

  if (!response.ok) {
    throw new Error(`DeepSeek HTTP ${response.status}: ${(await response.text()).slice(0, 300)}`);
  }
  const data = (await response.json()) as { choices?: Array<{ message?: { content?: string } }> };
  const content = data.choices?.[0]?.message?.content;
  if (!content) throw new Error("DeepSeek вернул пустой ответ");

  const analysis = parseAnalysis(content);
  return AnalyzeNoteResponseSchema.parse({
    ...analysis,
    model: DEEPSEEK_MODEL,
    latencyMs: Date.now() - started,
  });
}

function analyzeWithStub(note: Note): AnalyzeNoteResponse {
  return AnalyzeNoteResponseSchema.parse({
    summary: `Локальная модель отключена, работает заглушка. Заметка «${note.title}»: ${note.content.slice(0, 160)}`,
    tags: ["local-stub", "заглушка"],
    model: "local-stub",
    latencyMs: 0,
  });
}

async function analyzeNote(note: Note): Promise<AnalyzeNoteResponse> {
  if (AI_PROVIDER === "deepseek") return analyzeWithDeepSeek(note);
  if (AI_PROVIDER === "local") return analyzeWithOllama(note);
  if (AI_PROVIDER === "local-stub") return analyzeWithStub(note);
  throw new Error(`Неизвестный AI_PROVIDER: ${AI_PROVIDER}`);
}

type AnalysisJob = Promise<AnalyzeNoteResponse | null>;
const analysisJobs = new Map<string, AnalysisJob>();
let analysisQueue: Promise<void> = Promise.resolve();

async function runAnalysis(id: string): Promise<AnalyzeNoteResponse | null> {
  const notes = await loadNotes();
  const note = notes.find((item) => item.id === id);
  if (!note) return null;
  note.analysisStatus = "processing";
  note.analysisError = null;
  await saveNotes(notes);
  try {
    const analysis = await analyzeNote(note);
    const latest = await loadNotes();
    const target = latest.find((item) => item.id === id);
    if (target) {
      target.summary = analysis.summary;
      target.tags = analysis.tags;
      target.analysisStatus = "done";
      target.analysisError = null;
      await saveNotes(latest);
    }
    return analysis;
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    const latest = await loadNotes();
    const target = latest.find((item) => item.id === id);
    if (target) {
      target.analysisStatus = "error";
      target.analysisError = message;
      await saveNotes(latest);
    }
    throw error;
  }
}

function enqueueAnalysis(id: string): AnalysisJob {
  const existing = analysisJobs.get(id);
  if (existing) return existing;
  const job = analysisQueue
    .then(() => runAnalysis(id))
    .finally(() => {
      analysisJobs.delete(id);
    });
  analysisQueue = job.then(
    () => undefined,
    () => undefined,
  );
  analysisJobs.set(id, job);
  return job;
}

function scheduleAnalysis(id: string): void {
  void enqueueAnalysis(id).catch((error) => {
    app.log.warn({ noteId: id, error: error instanceof Error ? error.message : String(error) }, "background analysis failed");
  });
}

async function resumePending(): Promise<void> {
  const notes = await loadNotes();
  for (const note of notes) {
    if (note.analysisStatus === "pending" || note.analysisStatus === "processing") {
      scheduleAnalysis(note.id);
    }
  }
}

app.get("/health", async () => {
  const health = await aiHealth();
  const model = activeModel();
  return {
    ok: health.online,
    model,
    provider: AI_PROVIDER,
    aiOnline: health.online,
    ollamaOnline: AI_PROVIDER === "local" ? health.online : false,
    ...(health.error ? { error: health.error } : {}),
  };
});

app.get<{ Querystring: { tag?: string } }>("/api/notes", async (request) => {
  const tag = (request.query.tag ?? "").trim().toLowerCase();
  const notes = await loadNotes();
  if (!tag) return { notes };
  return {
    notes: notes.filter((note) => note.tags.some((item) => item.toLowerCase().includes(tag))),
  };
});

app.post("/api/notes", async (request, reply) => {
  const parsed = NoteInputSchema.safeParse(request.body);
  if (!parsed.success) {
    return reply.status(400).send({ error: parsed.error.issues[0]?.message ?? "Некорректная заметка" });
  }
  const notes = await loadNotes();
  const note: Note = {
    id: randomUUID(),
    title: parsed.data.title,
    content: parsed.data.content,
    createdAt: new Date().toISOString(),
    summary: null,
    tags: [],
    analysisStatus: "pending",
    analysisError: null,
  };
  notes.unshift(note);
  await saveNotes(notes);
  setTimeout(() => scheduleAnalysis(note.id), 0);
  return reply.status(201).send(note);
});

app.post<{ Params: { id: string } }>("/api/notes/:id/analyze", async (request, reply) => {
  const notes = await loadNotes();
  const note = notes.find((item) => item.id === request.params.id);
  if (!note) return reply.status(404).send({ error: "Заметка не найдена" });
  try {
    const analysis = await enqueueAnalysis(note.id);
    if (!analysis) return reply.status(404).send({ error: "Заметка не найдена" });
    return analysis;
  } catch (error) {
    return reply.status(503).send({
      error: error instanceof Error ? error.message : "Ошибка AI-модели",
    });
  }
});

app.delete<{ Params: { id: string } }>("/api/notes/:id", async (request, reply) => {
  const notes = await loadNotes();
  const next = notes.filter((item) => item.id !== request.params.id);
  if (next.length === notes.length) return reply.status(404).send({ error: "Заметка не найдена" });
  await saveNotes(next);
  return { ok: true };
});

app.setErrorHandler((error, _request, reply) => {
  _request.log.error(error);
  const status = typeof (error as { statusCode?: unknown }).statusCode === "number" ? (error as { statusCode: number }).statusCode : 500;
  reply.status(status).send({ error: error instanceof Error ? error.message : "Внутренняя ошибка" });
});

await app.listen({ host: "0.0.0.0", port: PORT });
void resumePending();



