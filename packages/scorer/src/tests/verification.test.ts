import assert from "node:assert/strict";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import {
  createCsvTableSubmissionContract,
  resolveOfficialScorerMount,
} from "@agora/common";
import type { ScoringPipelineResult } from "../pipeline.js";
import { buildProofBundle } from "../proof.js";
import { verifyScoringReplay } from "../verification.js";

async function createReplayFixture() {
  const tempRoot = await fs.mkdtemp(
    path.join(os.tmpdir(), "agora-verify-replay-test-"),
  );
  const inputDir = path.join(tempRoot, "input");
  await fs.mkdir(inputDir, { recursive: true });

  const submissionPath = path.join(inputDir, "submission.csv");
  const runtimeConfigPath = path.join(inputDir, "agora-runtime.json");
  const outputPath = path.join(tempRoot, "score.json");

  await fs.writeFile(submissionPath, "id,prediction\n1,0.9\n", "utf8");
  await fs.writeFile(
    runtimeConfigPath,
    JSON.stringify({ version: "v1" }),
    "utf8",
  );
  await fs.writeFile(
    outputPath,
    JSON.stringify({ ok: true, score: 0.972079152067 }),
    "utf8",
  );

  const proof = await buildProofBundle({
    challengeId: "challenge-1",
    submissionId: "submission-1",
    score: 0.972079152067,
    containerImageDigest: "ghcr.io/example/scorer@sha256:abc",
    inputPaths: [submissionPath, runtimeConfigPath],
    outputPath,
    challengeSpecCid: "ipfs://challenge-spec",
    evaluationBundleCid: "ipfs://evaluation-bundle",
    replaySubmissionCid: "ipfs://replay-submission",
  });

  return {
    tempRoot,
    submissionPath,
    runtimeConfigPath,
    outputPath,
    proof,
  };
}

function createPipelineStub(input: {
  submissionPath: string;
  runtimeConfigPath: string;
  outputPath: string;
  score?: number;
  containerImageDigest?: string;
  ok?: boolean;
  error?: string;
}): typeof import("../pipeline.js").executeScoringPipeline {
  return (async (pipelineInput) => {
    assert.equal(
      pipelineInput.strictPull,
      true,
      "verification replay should always require a fresh image pull",
    );

    return {
      result: {
        ok: input.ok ?? true,
        score: input.score ?? 0.972079152067,
        details: { rows: 1 },
        outputPath: input.outputPath,
        log: input.ok === false ? "" : "ok",
        error: input.error,
        containerImageDigest:
          input.containerImageDigest ?? "ghcr.io/example/scorer@sha256:abc",
      },
      workspaceRoot: path.dirname(input.outputPath),
      inputDir: path.dirname(input.submissionPath),
      evaluationBundlePath: undefined,
      submissionPath: input.submissionPath,
      runtimeConfigPath: input.runtimeConfigPath,
      inputPaths: [input.submissionPath, input.runtimeConfigPath],
      cleanup: async () => undefined,
    } satisfies ScoringPipelineResult;
  }) as typeof import("../pipeline.js").executeScoringPipeline;
}

test("verifyScoringReplay matches score and proof evidence", async () => {
  const fixture = await createReplayFixture();
  try {
    const mount = resolveOfficialScorerMount("official_table_metric_v1");
    if (!mount) {
      throw new Error("expected official scorer mount");
    }

    const verification = await verifyScoringReplay(
      {
        challengeId: "challenge-1",
        submissionId: "submission-1",
        challengeSpecCid: "ipfs://challenge-spec",
        evaluationBundleCid: "ipfs://evaluation-bundle",
        replaySubmissionCid: "ipfs://replay-submission",
        image: "ghcr.io/example/scorer@sha256:abc",
        evaluationBundle: { cid: "ipfs://evaluation-bundle" },
        submission: { localPath: fixture.submissionPath },
        mount,
        submissionContract: createCsvTableSubmissionContract({
          requiredColumns: ["id", "prediction"],
          idColumn: "id",
          valueColumn: "prediction",
        }),
        metric: "rmse",
        expected: {
          score: fixture.proof.score,
          inputHash: fixture.proof.inputHash,
          outputHash: fixture.proof.outputHash,
          containerImageDigest: fixture.proof.containerImageDigest,
        },
      },
      {
        executeScoringPipeline: createPipelineStub(fixture),
      },
    );

    assert.equal(verification.match, true);
    assert.equal(verification.scoreMatch, true);
    assert.equal(verification.inputHashMatch, true);
    assert.equal(verification.outputHashMatch, true);
    assert.equal(verification.containerImageDigestMatch, true);
    assert.equal(verification.proof.inputHash, fixture.proof.inputHash);
    assert.equal(verification.proof.outputHash, fixture.proof.outputHash);
  } finally {
    await fs.rm(fixture.tempRoot, { recursive: true, force: true });
  }
});

test("verifyScoringReplay flags score mismatch when the replayed score exceeds tolerance", async () => {
  const fixture = await createReplayFixture();
  try {
    const mount = resolveOfficialScorerMount("official_table_metric_v1");
    if (!mount) {
      throw new Error("expected official scorer mount");
    }

    const verification = await verifyScoringReplay(
      {
        challengeId: "challenge-1",
        submissionId: "submission-1",
        challengeSpecCid: "ipfs://challenge-spec",
        evaluationBundleCid: "ipfs://evaluation-bundle",
        replaySubmissionCid: "ipfs://replay-submission",
        image: "ghcr.io/example/scorer@sha256:abc",
        evaluationBundle: { cid: "ipfs://evaluation-bundle" },
        submission: { localPath: fixture.submissionPath },
        mount,
        submissionContract: createCsvTableSubmissionContract({
          requiredColumns: ["id", "prediction"],
          idColumn: "id",
          valueColumn: "prediction",
        }),
        metric: "rmse",
        expected: {
          score: fixture.proof.score,
          tolerance: 0.001,
          inputHash: fixture.proof.inputHash,
          outputHash: fixture.proof.outputHash,
          containerImageDigest: fixture.proof.containerImageDigest,
        },
      },
      {
        executeScoringPipeline: createPipelineStub({
          ...fixture,
          score: fixture.proof.score + 0.01,
        }),
      },
    );

    assert.equal(verification.scoreMatch, false);
    assert.equal(verification.match, false);
    assert.ok(verification.delta > verification.tolerance);
  } finally {
    await fs.rm(fixture.tempRoot, { recursive: true, force: true });
  }
});

test("verifyScoringReplay flags proof drift even when the score matches", async () => {
  const fixture = await createReplayFixture();
  try {
    const mount = resolveOfficialScorerMount("official_table_metric_v1");
    if (!mount) {
      throw new Error("expected official scorer mount");
    }

    const verification = await verifyScoringReplay(
      {
        challengeId: "challenge-1",
        submissionId: "submission-1",
        challengeSpecCid: "ipfs://challenge-spec",
        evaluationBundleCid: "ipfs://evaluation-bundle",
        replaySubmissionCid: "ipfs://replay-submission",
        image: "ghcr.io/example/scorer@sha256:abc",
        evaluationBundle: { cid: "ipfs://evaluation-bundle" },
        submission: { localPath: fixture.submissionPath },
        mount,
        submissionContract: createCsvTableSubmissionContract({
          requiredColumns: ["id", "prediction"],
          idColumn: "id",
          valueColumn: "prediction",
        }),
        metric: "rmse",
        expected: {
          score: fixture.proof.score,
          inputHash: "wrong-input-hash",
          outputHash: fixture.proof.outputHash,
          containerImageDigest: fixture.proof.containerImageDigest,
        },
      },
      {
        executeScoringPipeline: createPipelineStub(fixture),
      },
    );

    assert.equal(verification.scoreMatch, true);
    assert.equal(verification.inputHashMatch, false);
    assert.equal(verification.outputHashMatch, true);
    assert.equal(verification.containerImageDigestMatch, true);
    assert.equal(verification.match, false);
  } finally {
    await fs.rm(fixture.tempRoot, { recursive: true, force: true });
  }
});

test("verifyScoringReplay surfaces scorer rejection errors", async () => {
  const fixture = await createReplayFixture();
  try {
    const mount = resolveOfficialScorerMount("official_table_metric_v1");
    if (!mount) {
      throw new Error("expected official scorer mount");
    }

    await assert.rejects(
      () =>
        verifyScoringReplay(
          {
            challengeId: "challenge-1",
            submissionId: "submission-1",
            challengeSpecCid: "ipfs://challenge-spec",
            evaluationBundleCid: "ipfs://evaluation-bundle",
            replaySubmissionCid: "ipfs://replay-submission",
            image: "ghcr.io/example/scorer@sha256:abc",
            evaluationBundle: { cid: "ipfs://evaluation-bundle" },
            submission: { localPath: fixture.submissionPath },
            mount,
            submissionContract: createCsvTableSubmissionContract({
              requiredColumns: ["id", "prediction"],
              idColumn: "id",
              valueColumn: "prediction",
            }),
            metric: "rmse",
            expected: {
              score: fixture.proof.score,
            },
          },
          {
            executeScoringPipeline: createPipelineStub({
              ...fixture,
              ok: false,
              error: "scorer rejected submission",
            }),
          },
        ),
      /scorer rejected submission/,
    );
  } finally {
    await fs.rm(fixture.tempRoot, { recursive: true, force: true });
  }
});
