import {
  type ExecuteScoringPipelineInput,
  executeScoringPipeline,
} from "./pipeline.js";
import { buildProofBundle } from "./proof.js";
import { scoreToWad, wadToScore } from "./staging.js";

export interface ReplayVerificationExpectation {
  score: number;
  tolerance?: number;
  inputHash?: string | null;
  outputHash?: string | null;
  containerImageDigest?: string | null;
}

export interface VerifyScoringReplayInput
  extends Omit<ExecuteScoringPipelineInput, "keepWorkspace"> {
  challengeId: string;
  submissionId: string;
  challengeSpecCid?: string | null;
  evaluationBundleCid?: string | null;
  replaySubmissionCid?: string | null;
  expected: ReplayVerificationExpectation;
}

export interface ReplayVerificationResult {
  localScore: number;
  expectedScore: number;
  delta: number;
  tolerance: number;
  scoreMatch: boolean;
  inputHashMatch: boolean | null;
  outputHashMatch: boolean | null;
  containerImageDigestMatch: boolean | null;
  match: boolean;
  proof: {
    inputHash: string;
    outputHash: string;
    containerImageDigest: string;
  };
}

type VerifyScoringReplayDeps = {
  executeScoringPipeline: typeof executeScoringPipeline;
};

function computeScoreMatch(input: {
  localScore: number;
  expectedScore: number;
  tolerance: number;
}) {
  const deltaWad = computeScoreDeltaWad({
    localScore: input.localScore,
    expectedScore: input.expectedScore,
  });
  const toleranceWad = scoreToWad(input.tolerance);
  return deltaWad <= toleranceWad;
}

function computeScoreDeltaWad(input: {
  localScore: number;
  expectedScore: number;
}) {
  const localScoreWad = scoreToWad(input.localScore);
  const expectedScoreWad = scoreToWad(input.expectedScore);
  return localScoreWad >= expectedScoreWad
    ? localScoreWad - expectedScoreWad
    : expectedScoreWad - localScoreWad;
}

function computeScoreDelta(input: {
  localScore: number;
  expectedScore: number;
}) {
  const deltaWad = computeScoreDeltaWad({
    localScore: input.localScore,
    expectedScore: input.expectedScore,
  });
  return wadToScore(deltaWad);
}

function compareOptionalProofValue(
  actual: string,
  expected?: string | null,
): boolean | null {
  if (!expected) {
    return null;
  }
  return actual === expected;
}

export async function verifyScoringReplay(
  input: VerifyScoringReplayInput,
  deps: VerifyScoringReplayDeps = {
    executeScoringPipeline,
  },
): Promise<ReplayVerificationResult> {
  const run = await deps.executeScoringPipeline({
    ...input,
    strictPull: input.strictPull ?? true,
  });

  try {
    if (!run.result.ok) {
      throw new Error(
        run.result.error ?? "Verification scorer rejected the submission.",
      );
    }

    const proof = await buildProofBundle({
      challengeId: input.challengeId,
      submissionId: input.submissionId,
      score: run.result.score,
      containerImageDigest: run.result.containerImageDigest,
      inputPaths: run.inputPaths,
      outputPath: run.result.outputPath,
      challengeSpecCid: input.challengeSpecCid ?? undefined,
      evaluationBundleCid: input.evaluationBundleCid ?? undefined,
      replaySubmissionCid: input.replaySubmissionCid ?? undefined,
    });

    const tolerance = input.expected.tolerance ?? 0.001;
    const scoreMatch = computeScoreMatch({
      localScore: run.result.score,
      expectedScore: input.expected.score,
      tolerance,
    });
    const inputHashMatch = compareOptionalProofValue(
      proof.inputHash,
      input.expected.inputHash,
    );
    const outputHashMatch = compareOptionalProofValue(
      proof.outputHash,
      input.expected.outputHash,
    );
    const containerImageDigestMatch = compareOptionalProofValue(
      proof.containerImageDigest,
      input.expected.containerImageDigest,
    );
    const proofMatch =
      inputHashMatch !== false &&
      outputHashMatch !== false &&
      containerImageDigestMatch !== false;

    return {
      localScore: run.result.score,
      expectedScore: input.expected.score,
      delta: computeScoreDelta({
        localScore: run.result.score,
        expectedScore: input.expected.score,
      }),
      tolerance,
      scoreMatch,
      inputHashMatch,
      outputHashMatch,
      containerImageDigestMatch,
      match: scoreMatch && proofMatch,
      proof: {
        inputHash: proof.inputHash,
        outputHash: proof.outputHash,
        containerImageDigest: proof.containerImageDigest,
      },
    };
  } finally {
    await run.cleanup();
  }
}
