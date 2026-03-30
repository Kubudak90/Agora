import { z } from "zod";
import {
  challengeArtifactsSchema,
  challengeDetailSchema,
  challengeLeaderboardEntrySchema,
  challengeSolverStatusSchema,
} from "./agent-api.js";

export const cliChallengeGetOutputSchema = z
  .object({
    challenge: challengeDetailSchema,
    artifacts: challengeArtifactsSchema,
    submissions: z.array(challengeLeaderboardEntrySchema),
    leaderboard: z.array(challengeLeaderboardEntrySchema),
    solver_status: challengeSolverStatusSchema.nullable(),
  })
  .strict();

export const cliChallengeStatusSummarySchema = z
  .object({
    countdown: z.string().min(1),
    submissions: z.number().int().nonnegative(),
    top_score: z.string().nullable(),
  })
  .strict();

export const cliChallengeStatusOutputSchema = z
  .object({
    challenge: challengeDetailSchema,
    summary: cliChallengeStatusSummarySchema,
    solver_status: challengeSolverStatusSchema.nullable(),
  })
  .strict();

export type CliChallengeGetOutput = z.infer<typeof cliChallengeGetOutputSchema>;
export type CliChallengeStatusOutput = z.infer<
  typeof cliChallengeStatusOutputSchema
>;
