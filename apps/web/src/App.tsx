import { useEffect, useState } from "react";
import { createApiClient } from "@ainotes/api-client";
import type { HealthResponse, Note } from "@ainotes/contracts";

const api = createApiClient({ baseUrl: import.meta.env.VITE_API_URL ?? "" });

function formatDate(value: string): string {
  return new Intl.DateTimeFormat("ru", {
    day: "2-digit",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
  }).format(new Date(value));
}

export function App() {
  const [notes, setNotes] = useState<Note[]>([]);
  const [title, setTitle] = useState("");
  const [content, setContent] = useState("");
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [analyzing, setAnalyzing] = useState<string | null>(null);
  const [error, setError] = useState("");
  const [health, setHealth] = useState<HealthResponse | null>(null);
  const [tagQuery, setTagQuery] = useState("");

  const allTags = Array.from(new Set(notes.flatMap((note) => note.tags))).sort((a, b) =>
    a.localeCompare(b),
  );
  const normalizedTag = tagQuery.trim().toLowerCase();
  const filteredNotes = normalizedTag
    ? notes.filter((note) => note.tags.some((tag) => tag.toLowerCase().includes(normalizedTag)))
    : notes;

  async function refresh(silent = false) {
    try {
      const [notesData, healthData] = await Promise.all([api.listNotes(), api.health()]);
      setNotes(notesData.notes);
      setHealth(healthData);
      setError("");
    } catch (reason) {
      if (!silent) setError(reason instanceof Error ? reason.message : "Не удалось загрузить данные");
    } finally {
      if (!silent) setLoading(false);
    }
  }

  useEffect(() => {
    void refresh();
    const timer = window.setInterval(() => void refresh(true), 2000);
    return () => window.clearInterval(timer);
  }, []);

  async function createNote(event: React.FormEvent) {
    event.preventDefault();
    if (!title.trim() || !content.trim() || saving) return;
    setSaving(true);
    setError("");
    try {
      const note = await api.createNote({ title: title.trim(), content: content.trim() });
      setNotes((items) => [note, ...items]);
      setTitle("");
      setContent("");
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Не удалось создать заметку");
    } finally {
      setSaving(false);
    }
  }

  async function analyze(id: string) {
    setAnalyzing(id);
    setError("");
    try {
      const result = await api.analyzeNote(id);
      setNotes((items) =>
        items.map((note) =>
          note.id === id
            ? { ...note, summary: result.summary, tags: result.tags, analysisStatus: "done", analysisError: null }
            : note,
        ),
      );
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "AI-разбор не удался");
    } finally {
      setAnalyzing(null);
    }
  }

  async function remove(id: string) {
    try {
      await api.deleteNote(id);
      setNotes((items) => items.filter((note) => note.id !== id));
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Не удалось удалить заметку");
    }
  }

  return (
    <main className="shell">
      <header className="hero">
        <div>
          <p className="eyebrow">Day 31 · AI Notes · demo deploy v2</p>
          <h1>Заметки с AI</h1>
          <p className="subtitle">Резюме и теги появляются автоматически. Ключи API остаются на сервере.</p>
        </div>
        <div className={`health ${(health?.aiOnline ?? health?.ollamaOnline) ? "online" : "offline"}`}>
          <span className="dot" />
          {health
            ? (health.aiOnline ?? health.ollamaOnline)
              ? `${health.provider === "deepseek" ? "cloud AI" : "AI"} · ${health.model}`
              : "AI недоступен"
            : "проверка AI…"}
        </div>
      </header>

      <section className="grid">
        <form className="card editor" onSubmit={createNote}>
          <div className="card-head">
            <div>
              <p className="eyebrow">Новая заметка</p>
              <h2>Что записать?</h2>
            </div>
            <span className="key-hint">⌘ / Ctrl + Enter</span>
          </div>
          <input
            value={title}
            onChange={(event) => setTitle(event.target.value)}
            placeholder="Заголовок"
            maxLength={120}
          />
          <textarea
            value={content}
            onChange={(event) => setContent(event.target.value)}
            onKeyDown={(event) => {
              if ((event.metaKey || event.ctrlKey) && event.key === "Enter") {
                event.preventDefault();
                event.currentTarget.form?.requestSubmit();
              }
            }}
            placeholder="Текст заметки…"
            rows={10}
          />
          <button className="primary" disabled={saving || !title.trim() || !content.trim()}>
            {saving ? "Сохраняю…" : "Добавить заметку"}
          </button>
        </form>

        <section className="card notes">
          <div className="card-head">
            <div>
              <p className="eyebrow">Ваше пространство</p>
              <h2>Заметки</h2>
            </div>
            <span className="count">
              {normalizedTag ? `${filteredNotes.length}/${notes.length}` : notes.length}
            </span>
          </div>
          <div className="tag-search-row">
            <input
              value={tagQuery}
              onChange={(event) => setTagQuery(event.target.value)}
              placeholder="Поиск по тегам…"
              aria-label="Поиск по тегам"
            />
            {tagQuery && (
              <button className="clear-search" type="button" onClick={() => setTagQuery("")}>
                Сбросить
              </button>
            )}
          </div>
          {allTags.length > 0 && (
            <div className="tag-filters">
              {allTags.map((tag) => (
                <button
                  key={tag}
                  type="button"
                  className={`tag-filter ${tag === tagQuery ? "active" : ""}`}
                  onClick={() => setTagQuery(tag === tagQuery ? "" : tag)}
                >
                  {tag}
                </button>
              ))}
            </div>
          )}
          {error && <div className="alert">{error}</div>}
          {loading ? (
            <div className="empty">Загружаю заметки…</div>
          ) : notes.length === 0 ? (
            <div className="empty">Пока пусто. Добавьте первую заметку и запустите AI-разбор.</div>
          ) : filteredNotes.length === 0 ? (
            <div className="empty">По тегу «{tagQuery}» заметок нет.</div>
          ) : (
            <div className="note-list">
              {filteredNotes.map((note) => (
                <article className="note" key={note.id}>
                  <div className="note-top">
                    <div>
                      <h3>{note.title}</h3>
                      <p className="date">{formatDate(note.createdAt)}</p>
                    </div>
                    <button className="icon" onClick={() => void remove(note.id)} title="Удалить">
                      ×
                    </button>
                  </div>
                  <p className="note-text">{note.content}</p>
                  {(note.analysisStatus === "pending" || note.analysisStatus === "processing") ? (
                    <div className="ai-pending">
                      <span className="spinner" /> AI анализирует заметку…
                    </div>
                  ) : note.analysisStatus === "error" ? (
                    <div className="ai-error">
                      AI-анализ не удался: {note.analysisError || "неизвестная ошибка"}
                    </div>
                  ) : note.summary ? (
                    <div className="ai-block">
                      <p className="ai-label">AI · краткое резюме</p>
                      <p>{note.summary}</p>
                      <div className="tags">
                        {note.tags.map((tag) => (
                          <button
                            key={tag}
                            type="button"
                            className="tag-link"
                            onClick={() => setTagQuery(tag)}
                            title="Найти заметки с этим тегом"
                          >
                            {tag}
                          </button>
                        ))}
                      </div>
                    </div>
                  ) : null}
                  <button
                    className="secondary"
                    onClick={() => void analyze(note.id)}
                    disabled={
                      analyzing === note.id ||
                      note.analysisStatus === "pending" ||
                      note.analysisStatus === "processing"
                    }
                  >
                    {analyzing === note.id || note.analysisStatus === "pending" || note.analysisStatus === "processing"
                      ? "AI-анализ…"
                      : note.analysisStatus === "error"
                        ? "Повторить AI-разбор"
                        : note.summary
                          ? "Обновить AI-разбор"
                          : "AI-разбор"}
                  </button>
                </article>
              ))}
            </div>
          )}
        </section>
      </section>
    </main>
  );
}






