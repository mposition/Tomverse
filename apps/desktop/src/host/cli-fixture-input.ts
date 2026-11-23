import { z } from "zod";

export const cliFixtureInput = z.object({
  executable: z.string().min(1).max(4096),
  version: z.string().regex(/^\d+\.\d+\.\d+(?:-[\w.-]+)?$/).max(48),
  model: z.string().regex(/^[\w.:-]{1,160}$/),
  origin: z.url().regex(/^http:\/\/127\.0\.0\.1:[1-9][0-9]{0,4}$/),
  allowSavedHistory: z.literal(true).optional(),
  allowFileEdits: z.literal(true).optional(),
}).strict().refine((fixture) => !fixture.allowFileEdits || fixture.allowSavedHistory === true);

export type CliFixtureInput = z.infer<typeof cliFixtureInput>;
