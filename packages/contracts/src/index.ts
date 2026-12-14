import { z } from "zod";

export const NoteInputSchema = z.object({
  title: z.string().trim().min(1).max(120),
  content: z.string().trim().min(1).max(20000),
});

export const AnalysisStatusSchema = z.enum(["pending", "processing", "done", "error"]);

export const NoteSchema = NoteInputSchema.extend({
  id: z.string(),
  createdAt: z.string(),
  summary: z.string().nullable(),
  tags: z.array(z.string()),
  analysisStatus: AnalysisStatusSchema.default("pending"),
  analysisError: z.string().nullable().optional(),
});

export const AnalyzeNoteResponseSchema = z.object({
  summary: z.string(),
  tags: z.array(z.string()),
  model: z.string(),
  latencyMs: z.number(),
});

export const HealthResponseSchema = z.object({
  ok: z.boolean(),
  model: z.string(),
  provider: z.string().optional(),
  aiOnline: z.boolean().optional(),
  ollamaOnline: z.boolean().optional(),
  error: z.string().optional(),
});

export const ApiErrorSchema = z.object({
  error: z.string(),
});

export type NoteInput = z.infer<typeof NoteInputSchema>;
export type Note = z.infer<typeof NoteSchema>;
export type AnalyzeNoteResponse = z.infer<typeof AnalyzeNoteResponseSchema>;
export type HealthResponse = z.infer<typeof HealthResponseSchema>;
export type ApiError = z.infer<typeof ApiErrorSchema>;


