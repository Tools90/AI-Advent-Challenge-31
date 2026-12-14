import { useEffect, useState } from "react";
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";
import { StatusBar } from "expo-status-bar";
import { createApiClient } from "@ainotes/api-client";
import type { Note } from "@ainotes/contracts";

const api = createApiClient({
  baseUrl: process.env.EXPO_PUBLIC_API_URL ?? "http://10.0.2.2:8787",
});

export default function App() {
  const [notes, setNotes] = useState<Note[]>([]);
  const [title, setTitle] = useState("");
  const [content, setContent] = useState("");
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [analyzing, setAnalyzing] = useState<string | null>(null);
  const [error, setError] = useState("");
  const [online, setOnline] = useState(false);
  const [aiLabel, setAiLabel] = useState("AI");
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
      const [data, health] = await Promise.all([api.listNotes(), api.health()]);
      setNotes(data.notes);
      setOnline(health.aiOnline ?? health.ollamaOnline ?? false);
      setAiLabel(`${health.provider === "deepseek" ? "cloud AI" : "AI"} · ${health.model}`);
      setError("");
    } catch (reason) {
      if (!silent) setError(reason instanceof Error ? reason.message : "Не удалось связаться с API");
    } finally {
      if (!silent) setLoading(false);
    }
  }

  useEffect(() => {
    void refresh();
    const timer = setInterval(() => void refresh(true), 2000);
    return () => clearInterval(timer);
  }, []);

  async function createNote() {
    if (!title.trim() || !content.trim() || saving) return;
    setSaving(true);
    setError("");
    try {
      const note = await api.createNote({ title: title.trim(), content: content.trim() });
      setNotes((items) => [note, ...items]);
      setTitle("");
      setContent("");
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Не удалось сохранить заметку");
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

  return (
    <KeyboardAvoidingView style={styles.screen} behavior={Platform.OS === "ios" ? "padding" : undefined}>
      <StatusBar style="light" />
      <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
        <View style={styles.header}>
          <Text style={styles.eyebrow}>DAY 31 · MOBILE</Text>
          <Text style={styles.title}>AI Notes</Text>
          <View style={[styles.status, online ? styles.statusOnline : styles.statusOffline]}>
            <View style={[styles.dot, online ? styles.dotOnline : styles.dotOffline]} />
            <Text style={styles.statusText}>
              {online ? `${aiLabel} online` : "AI offline"}
            </Text>
          </View>
        </View>

        <View style={styles.card}>
          <Text style={styles.cardTitle}>Новая заметка</Text>
          <TextInput
            style={styles.input}
            value={title}
            onChangeText={setTitle}
            placeholder="Заголовок"
            placeholderTextColor="#50627a"
            maxLength={120}
          />
          <TextInput
            style={[styles.input, styles.textarea]}
            value={content}
            onChangeText={setContent}
            placeholder="Текст заметки…"
            placeholderTextColor="#50627a"
            multiline
            textAlignVertical="top"
          />
          <Pressable
            style={[styles.primary, (!title.trim() || !content.trim() || saving) && styles.disabled]}
            onPress={() => void createNote()}
            disabled={saving || !title.trim() || !content.trim()}
          >
            <Text style={styles.primaryText}>{saving ? "Сохраняю…" : "Добавить заметку"}</Text>
          </Pressable>
        </View>

        {error ? <Text style={styles.error}>{error}</Text> : null}
        <Text style={styles.sectionTitle}>Заметки</Text>
        <TextInput
          style={styles.tagSearch}
          value={tagQuery}
          onChangeText={setTagQuery}
          placeholder="Поиск по тегам…"
          placeholderTextColor="#50627a"
        />
        {allTags.length > 0 && (
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.tagFilters}>
            {allTags.map((tag) => (
              <Pressable
                key={tag}
                onPress={() => setTagQuery(tag === tagQuery ? "" : tag)}
                style={[styles.tagChip, tag === tagQuery && styles.tagChipActive]}
              >
                <Text style={[styles.tagChipText, tag === tagQuery && styles.tagChipTextActive]}>{tag}</Text>
              </Pressable>
            ))}
          </ScrollView>
        )}

        {loading ? (
          <ActivityIndicator color="#22d3ee" style={styles.loader} />
        ) : notes.length === 0 ? (
          <Text style={styles.empty}>Пока пусто. Добавьте первую заметку.</Text>
        ) : filteredNotes.length === 0 ? (
          <Text style={styles.empty}>По тегу «{tagQuery}» заметок нет.</Text>
        ) : (
          filteredNotes.map((note) => (
            <View style={styles.note} key={note.id}>
              <Text style={styles.noteTitle}>{note.title}</Text>
              <Text style={styles.noteText}>{note.content}</Text>
              {note.analysisStatus === "pending" || note.analysisStatus === "processing" ? (
                <View style={styles.aiPending}>
                  <ActivityIndicator color="#22d3ee" size="small" />
                  <Text style={styles.aiPendingText}>AI анализирует заметку…</Text>
                </View>
              ) : note.analysisStatus === "error" ? (
                <Text style={styles.aiError}>
                  AI-анализ не удался: {note.analysisError || "неизвестная ошибка"}
                </Text>
              ) : note.summary ? (
                <View style={styles.aiBlock}>
                  <Text style={styles.aiLabel}>AI · РЕЗЮМЕ</Text>
                  <Text style={styles.aiText}>{note.summary}</Text>
                  <View style={styles.tags}>
                    {note.tags.map((tag) => (
                      <Pressable key={tag} onPress={() => setTagQuery(tag)} style={styles.tag}>
                        <Text style={styles.tagText}>{tag}</Text>
                      </Pressable>
                    ))}
                  </View>
                </View>
              ) : null}
              <Pressable
                style={[
                  styles.secondary,
                  (analyzing === note.id || note.analysisStatus === "pending" || note.analysisStatus === "processing") &&
                    styles.disabled,
                ]}
                onPress={() => void analyze(note.id)}
                disabled={
                  analyzing === note.id ||
                  note.analysisStatus === "pending" ||
                  note.analysisStatus === "processing"
                }
              >
                <Text style={styles.secondaryText}>
                  {analyzing === note.id || note.analysisStatus === "pending" || note.analysisStatus === "processing"
                    ? "AI-анализ…"
                    : note.analysisStatus === "error"
                      ? "Повторить AI-разбор"
                      : note.summary
                        ? "Обновить AI-разбор"
                        : "AI-разбор"}
                </Text>
              </Pressable>
            </View>
          ))
        )}
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: "#080d18" },
  content: { padding: 20, paddingBottom: 60, gap: 14 },
  header: { paddingTop: 28, paddingBottom: 8 },
  eyebrow: { color: "#67e8f9", fontSize: 10, fontWeight: "700", letterSpacing: 1.6 },
  title: { color: "#e8eef8", fontSize: 42, fontWeight: "800", letterSpacing: -2, marginTop: 6 },
  status: {
    alignSelf: "flex-start",
    flexDirection: "row",
    alignItems: "center",
    gap: 7,
    marginTop: 12,
    paddingHorizontal: 10,
    paddingVertical: 7,
    borderRadius: 999,
    borderWidth: 1,
  },
  statusOnline: { borderColor: "#14532d", backgroundColor: "#052e1b" },
  statusOffline: { borderColor: "#7f1d1d", backgroundColor: "#2b0c12" },
  dot: { width: 7, height: 7, borderRadius: 4 },
  dotOnline: { backgroundColor: "#34d399" },
  dotOffline: { backgroundColor: "#fb7185" },
  statusText: { color: "#9fb0c6", fontSize: 10, fontFamily: Platform.OS === "ios" ? "Courier" : "monospace" },
  card: { padding: 16, borderRadius: 18, borderWidth: 1, borderColor: "#1e2c40", backgroundColor: "#0e1828", gap: 10 },
  cardTitle: { color: "#e8eef8", fontSize: 18, fontWeight: "700", marginBottom: 2 },
  input: {
    borderWidth: 1,
    borderColor: "#26364d",
    borderRadius: 12,
    backgroundColor: "#07101d",
    color: "#e8eef8",
    paddingHorizontal: 12,
    paddingVertical: 11,
    fontSize: 14,
  },
  textarea: { minHeight: 130 },
  primary: { alignItems: "center", paddingVertical: 13, borderRadius: 11, backgroundColor: "#22d3ee" },
  primaryText: { color: "#04111d", fontWeight: "800", fontSize: 14 },
  disabled: { opacity: 0.5 },
  error: { color: "#fecaca", backgroundColor: "#3b0d16", borderWidth: 1, borderColor: "#7f1d1d", padding: 10, borderRadius: 10, fontSize: 12 },
  sectionTitle: { color: "#91a3bb", fontSize: 12, fontWeight: "700", letterSpacing: 1.4, textTransform: "uppercase", marginTop: 8 },
  tagSearch: {
    borderWidth: 1,
    borderColor: "#26364d",
    borderRadius: 11,
    backgroundColor: "#07101d",
    color: "#e8eef8",
    paddingHorizontal: 12,
    paddingVertical: 9,
    fontSize: 13,
  },
  tagFilters: { gap: 6, paddingVertical: 2 },
  tagChip: { borderWidth: 1, borderColor: "#26364d", borderRadius: 999, backgroundColor: "#0b1422", paddingHorizontal: 9, paddingVertical: 5 },
  tagChipActive: { borderColor: "#22d3ee", backgroundColor: "#082b35" },
  tagChipText: { color: "#8ba0b9", fontSize: 10, fontFamily: Platform.OS === "ios" ? "Courier" : "monospace" },
  tagChipTextActive: { color: "#a5f3fc" },
  loader: { marginTop: 24 },
  empty: { color: "#697d96", textAlign: "center", paddingVertical: 24, fontSize: 13 },
  note: { padding: 15, borderRadius: 16, borderWidth: 1, borderColor: "#22334a", backgroundColor: "#0b1422", gap: 9 },
  noteTitle: { color: "#e8eef8", fontSize: 17, fontWeight: "700" },
  noteText: { color: "#b3c1d4", fontSize: 13, lineHeight: 20 },
  aiBlock: { padding: 12, borderRadius: 11, borderWidth: 1, borderColor: "#1e4f5f", backgroundColor: "#082b35", gap: 7 },
  aiPending: { flexDirection: "row", alignItems: "center", gap: 8, padding: 10, borderRadius: 10, borderWidth: 1, borderStyle: "dashed", borderColor: "#226b7c" },
  aiPendingText: { color: "#67e8f9", fontSize: 12 },
  aiError: { color: "#fecaca", backgroundColor: "#3b0d16", borderWidth: 1, borderColor: "#7f1d1d", padding: 10, borderRadius: 10, fontSize: 12 },
  aiLabel: { color: "#67e8f9", fontSize: 9, fontWeight: "700", letterSpacing: 1.2 },
  aiText: { color: "#c6f6ff", fontSize: 13, lineHeight: 19 },
  tags: { flexDirection: "row", flexWrap: "wrap", gap: 6 },
  tag: { borderWidth: 1, borderColor: "#226b7c", borderRadius: 999, paddingHorizontal: 7, paddingVertical: 3 },
  tagText: { color: "#a5f3fc", fontSize: 10 },
  secondary: { alignSelf: "flex-start", paddingHorizontal: 12, paddingVertical: 9, borderRadius: 9, borderWidth: 1, borderColor: "#2b4d63", backgroundColor: "#0d2837" },
  secondaryText: { color: "#a5f3fc", fontWeight: "700", fontSize: 12 },
});





