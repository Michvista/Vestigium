import { z } from 'zod';

/** A plain-English step, linked to one or more code lines. */
export const plainStepSchema = z.object({
  text: z.string().trim().min(1).max(300),
  lines: z.array(z.number().int().min(1).max(5000)).max(50).default([]),
});

/**
 * Everything needed to replay a solution: the code, its inputs, the plain-English steps and the
 * "Show as" choices. Saved solutions and shared links both store one of these.
 */
export const snapshotSchema = z.object({
  title: z.string().trim().max(120).default('Untitled solution'),
  code: z.string().max(50_000),
  inputs: z.record(z.string().max(64), z.string().max(20_000)).default({}),
  steps: z.array(plainStepSchema).max(100).default([]),
  prefs: z.record(z.string().max(200), z.string().max(40)).default({}),
  plainFirst: z.boolean().default(false),
});

export type Snapshot = z.infer<typeof snapshotSchema>;
