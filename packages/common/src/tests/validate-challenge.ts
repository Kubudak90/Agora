import assert from "node:assert/strict";
import { resolveOfficialScorerImage } from "../official-scorer-catalog.js";
import {
  buildChallengeExecutionPlanCache,
  canonicalizeChallengeSpec,
  challengeSpecSchema,
  parseChallengeSpecDocument,
  resolveChallengeExecutionFromPlanCache,
  resolveChallengeExecutionFromTrustedSpec,
  resolveChallengeRuntimeConfigFromPlanCache,
  resolvePinnedChallengeExecutionFromSpec,
  sanitizeChallengeSpecForPublish,
  trustedChallengeSpecSchema,
  validateChallengeScoreability,
  validateChallengeSpec,
  validateTrustedChallengeSpec,
} from "../schemas/challenge-spec.js";
import { createChallengeExecution } from "../schemas/execution-contract.js";
import {
  createCsvTableEvaluationContract,
  createJsonFileEvaluationContract,
  createOpaqueFileEvaluationContract,
} from "../schemas/scorer-runtime.js";
import {
  createCsvTableSubmissionContract,
  createJsonFileSubmissionContract,
  createOpaqueFileSubmissionContract,
} from "../schemas/submission-contract.js";
import {
  buildHostedSmokeTrustedChallengeSpec,
  buildLifecycleCodeExecutionTrustedChallengeSpec,
  buildLifecycleOpaqueExactMatchTrustedChallengeSpec,
  buildLifecyclePredictionTrustedChallengeSpec,
  buildLifecycleReproducibilityTrustedChallengeSpec,
} from "../smoke-challenge-specs.js";

const scorerImage = resolveOfficialScorerImage("official_table_metric_v1");
if (!scorerImage) {
  throw new Error("expected official_table_metric_v1 scorer image");
}

const sample = {
  schema_version: 5,
  id: "ch-001",
  title: "Predict assay response",
  domain: "omics",
  type: "prediction",
  description: "Predict the held-out labels.",
  execution: createChallengeExecution({
    template: "official_table_metric_v1",
    scorerImage,
    metric: "r2",
    comparator: "maximize",
    evaluationArtifactUri: "ipfs://QmHiddenLabels",
    evaluationContract: createCsvTableEvaluationContract({
      requiredColumns: ["sample_id", "label"],
      idColumn: "sample_id",
      valueColumn: "label",
    }),
    policies: {
      coverage_policy: "reject",
      duplicate_id_policy: "reject",
      invalid_value_policy: "reject",
    },
  }),
  artifacts: [
    {
      artifact_id: "artifact-train",
      role: "training_data",
      visibility: "public",
      uri: "ipfs://QmTrain",
      file_name: "train.csv",
    },
    {
      artifact_id: "artifact-hidden",
      role: "hidden_labels",
      visibility: "private",
      uri: "ipfs://QmHiddenLabels",
      file_name: "hidden_labels.csv",
    },
  ],
  submission_contract: createCsvTableSubmissionContract({
    requiredColumns: ["sample_id", "prediction"],
    idColumn: "sample_id",
    valueColumn: "prediction",
  }),
  reward: {
    total: "25",
    distribution: "winner_take_all",
  },
  deadline: "2026-03-20T00:00:00Z",
  dispute_window_hours: 0,
};

const result = trustedChallengeSpecSchema.safeParse(sample);
assert.equal(result.success, true, "sample spec should validate");

const minimumRewardSpec = trustedChallengeSpecSchema.safeParse({
  ...sample,
  reward: {
    ...sample.reward,
    total: "1",
  },
});
assert.equal(
  minimumRewardSpec.success,
  true,
  "trusted challenge specs should accept the on-chain minimum reward floor",
);

const belowMinimumRewardSpec = trustedChallengeSpecSchema.safeParse({
  ...sample,
  reward: {
    ...sample.reward,
    total: "0.99",
  },
});
assert.equal(
  belowMinimumRewardSpec.success,
  false,
  "trusted challenge specs should reject rewards below the on-chain minimum floor",
);

const chainValidated = validateTrustedChallengeSpec(sample, 84532);
assert.equal(chainValidated.success, true, "chain validation should succeed");

// Testnet factory allows dispute_window_hours=0; test negative values instead
const tooShortDisputeWindow = validateTrustedChallengeSpec(
  {
    ...sample,
    dispute_window_hours: -1,
  },
  84532,
);
assert.equal(
  tooShortDisputeWindow.success,
  false,
  "chain validation should reject negative dispute windows",
);

if (!result.success) {
  throw new Error("Expected sample spec to parse");
}

const resolved = resolveChallengeExecutionFromTrustedSpec(result.data);
assert.equal(resolved.template, "official_table_metric_v1");
assert.equal(resolved.metric, "r2");
assert.equal(resolved.evaluationBundleCid, "ipfs://QmHiddenLabels");

const publicSpec = sanitizeChallengeSpecForPublish(result.data);
const pinnedValidation = validateChallengeSpec(publicSpec, 84532);
assert.equal(
  pinnedValidation.success,
  true,
  "sanitized public spec should validate for the public schema",
);
const pinnedResolved = resolvePinnedChallengeExecutionFromSpec(publicSpec);
assert.equal(pinnedResolved.template, "official_table_metric_v1");
assert.equal(pinnedResolved.metric, "r2");

const executionPlanCache = buildChallengeExecutionPlanCache(result.data);
const resolvedFromPlan = resolveChallengeExecutionFromPlanCache({
  execution_plan_json: executionPlanCache,
});
assert.equal(resolvedFromPlan.template, "official_table_metric_v1");
assert.equal(resolvedFromPlan.image, scorerImage);
assert.deepEqual(resolvedFromPlan.limits, {
  memory: "2g",
  cpus: "2",
  pids: 64,
  timeoutMs: 600_000,
});

const runtimeConfigFromPlan = resolveChallengeRuntimeConfigFromPlanCache({
  execution_plan_json: executionPlanCache,
});
assert.equal(runtimeConfigFromPlan.submissionContract?.kind, "csv_table");
if (runtimeConfigFromPlan.evaluationContract?.kind !== "csv_table") {
  throw new Error("expected csv_table evaluation contract from plan cache");
}
assert.equal(runtimeConfigFromPlan.evaluationContract.columns.id, "sample_id");

assert.throws(
  () =>
    resolveChallengeRuntimeConfigFromPlanCache({
      execution_plan_json: {
        ...executionPlanCache,
        submission_contract: {
          version: "v1",
          kind: "unsupported_submission_kind",
          file: {
            extension: ".json",
            mime: "application/json",
            max_bytes: 1024,
          },
        } as never,
      },
    }),
  /unsupported submission_contract/,
);

assert.throws(
  () =>
    resolveChallengeExecutionFromPlanCache({
      execution_plan_json: {
        ...executionPlanCache,
        mount: undefined as never,
      },
    }),
  /missing cached mount data/,
);

assert.throws(
  () =>
    resolveChallengeExecutionFromPlanCache({
      execution_plan_json: {
        ...executionPlanCache,
        limits: undefined as never,
      },
    }),
  /missing cached runner limits/,
);

const scoreability = validateChallengeScoreability(result.data);
assert.equal(scoreability.ok, true, "sample spec should be scoreable");

const exactMatchImage = resolveOfficialScorerImage("official_exact_match_v1");
if (!exactMatchImage) {
  throw new Error("expected official_exact_match_v1 scorer image");
}

const rankingImage = resolveOfficialScorerImage("official_ranking_metric_v1");
if (!rankingImage) {
  throw new Error("expected official_ranking_metric_v1 scorer image");
}

const jsonSample = trustedChallengeSpecSchema.safeParse({
  ...sample,
  id: "json-001",
  execution: createChallengeExecution({
    template: "official_exact_match_v1",
    scorerImage: exactMatchImage,
    metric: "exact_match",
    comparator: "maximize",
    evaluationArtifactUri: "ipfs://QmHiddenJson",
    evaluationContract: createJsonFileEvaluationContract(),
  }),
  artifacts: [
    sample.artifacts[0],
    {
      artifact_id: "artifact-hidden-json",
      role: "hidden_labels",
      visibility: "private",
      uri: "ipfs://QmHiddenJson",
      file_name: "hidden_labels.json",
    },
  ],
  submission_contract: createJsonFileSubmissionContract(),
});
assert.equal(jsonSample.success, true, "json spec should validate");

const hostedSmokeSpec = buildHostedSmokeTrustedChallengeSpec({
  id: "hosted-smoke-001",
  title: "Hosted smoke",
  deadlineIso: "2026-04-01T00:00:00Z",
  disputeWindowHours: 0,
  trainingDataUri: "ipfs://QmTrain",
  hiddenReferenceUri: "ipfs://QmHiddenLabels",
});
assert.equal(
  validateTrustedChallengeSpec(hostedSmokeSpec, 84532).success,
  true,
  "hosted smoke spec builder should emit a canonical trusted challenge spec",
);

const lifecycleReproducibilitySpec =
  buildLifecycleReproducibilityTrustedChallengeSpec({
    id: "lifecycle-repro-001",
    title: "Lifecycle reproducibility",
    deadlineIso: "2026-04-01T00:00:00Z",
    disputeWindowHours: 0,
    trainCid: "ipfs://QmTrain",
    expectedCid: "ipfs://QmExpected",
  });
assert.equal(
  validateTrustedChallengeSpec(lifecycleReproducibilitySpec, 84532).success,
  true,
  "lifecycle reproducibility builder should emit a canonical trusted challenge spec",
);

const lifecyclePredictionSpec = buildLifecyclePredictionTrustedChallengeSpec({
  id: "lifecycle-prediction-001",
  title: "Lifecycle prediction",
  deadlineIso: "2026-04-01T00:00:00Z",
  disputeWindowHours: 0,
  trainCid: "ipfs://QmTrain",
  testCid: "ipfs://QmTest",
  hiddenLabelsCid: "ipfs://QmHiddenLabels",
});
assert.equal(
  validateTrustedChallengeSpec(lifecyclePredictionSpec, 84532).success,
  true,
  "lifecycle prediction builder should emit a canonical trusted challenge spec",
);

const lifecycleOpaqueSpec = buildLifecycleOpaqueExactMatchTrustedChallengeSpec({
  id: "lifecycle-opaque-001",
  title: "Lifecycle opaque",
  deadlineIso: "2026-04-01T00:00:00Z",
  disputeWindowHours: 0,
  promptCid: "ipfs://QmPrompt",
  hiddenReferenceCid: "ipfs://QmReference",
});
assert.equal(
  validateTrustedChallengeSpec(lifecycleOpaqueSpec, 84532).success,
  true,
  "lifecycle opaque exact-match builder should emit a canonical trusted challenge spec",
);

const lifecycleCodeExecutionSpec =
  buildLifecycleCodeExecutionTrustedChallengeSpec({
    id: "lifecycle-code-001",
    title: "Lifecycle code execution",
    deadlineIso: "2026-04-01T00:00:00Z",
    disputeWindowHours: 0,
    promptCid: "ipfs://QmPrompt",
    hiddenHarnessCid: "ipfs://QmHarness",
  });
assert.equal(
  validateTrustedChallengeSpec(lifecycleCodeExecutionSpec, 84532).success,
  true,
  "lifecycle code-execution builder should emit a canonical trusted challenge spec",
);

const opaqueSample = trustedChallengeSpecSchema.safeParse({
  ...sample,
  id: "opaque-001",
  type: "custom",
  execution: createChallengeExecution({
    template: "official_exact_match_v1",
    scorerImage: exactMatchImage,
    metric: "exact_match",
    comparator: "maximize",
    evaluationArtifactUri: "ipfs://QmHiddenText",
    evaluationContract: createOpaqueFileEvaluationContract({
      extension: ".txt",
      mime: "text/plain",
    }),
  }),
  artifacts: [
    sample.artifacts[0],
    {
      artifact_id: "artifact-hidden-text",
      role: "hidden_labels",
      visibility: "private",
      uri: "ipfs://QmHiddenText",
      file_name: "hidden_labels.txt",
      mime_type: "text/plain",
    },
  ],
  submission_contract: createOpaqueFileSubmissionContract({
    extension: ".py",
    mime: "text/x-python",
  }),
});
assert.equal(opaqueSample.success, true, "opaque spec should validate");

const rankingSample = trustedChallengeSpecSchema.safeParse({
  ...sample,
  id: "ranking-001",
  type: "custom",
  execution: createChallengeExecution({
    template: "official_ranking_metric_v1",
    scorerImage: rankingImage,
    metric: "ndcg",
    comparator: "maximize",
    evaluationArtifactUri: "ipfs://QmHiddenRanking",
    evaluationContract: createCsvTableEvaluationContract({
      requiredColumns: ["peptide_id", "reference_rank"],
      idColumn: "peptide_id",
      valueColumn: "reference_rank",
    }),
  }),
  artifacts: [
    sample.artifacts[0],
    {
      artifact_id: "artifact-hidden-ranking",
      role: "hidden_labels",
      visibility: "private",
      uri: "ipfs://QmHiddenRanking",
      file_name: "hidden_ranking.csv",
    },
  ],
  submission_contract: createCsvTableSubmissionContract({
    requiredColumns: ["peptide_id", "predicted_score"],
    idColumn: "peptide_id",
    valueColumn: "predicted_score",
  }),
});
assert.equal(rankingSample.success, true, "ranking spec should validate");
if (!opaqueSample.success) {
  throw new Error("Expected opaque sample spec to parse");
}
const opaqueResolved = resolveChallengeExecutionFromTrustedSpec(
  opaqueSample.data,
);
assert.equal(opaqueResolved.mount.evaluationBundleName, "ground_truth.txt");
assert.equal(opaqueResolved.mount.submissionFileName, "submission.py");

const mixedKindsSample = trustedChallengeSpecSchema.safeParse({
  ...sample,
  id: "json-mismatch-001",
  execution: createChallengeExecution({
    template: "official_exact_match_v1",
    scorerImage: exactMatchImage,
    metric: "exact_match",
    comparator: "maximize",
    evaluationArtifactUri: "ipfs://QmHiddenJson",
    evaluationContract: createCsvTableEvaluationContract({
      requiredColumns: ["id", "label"],
      idColumn: "id",
      valueColumn: "label",
      allowExtraColumns: false,
    }),
  }),
  artifacts: [
    sample.artifacts[0],
    {
      artifact_id: "artifact-hidden-json",
      role: "hidden_labels",
      visibility: "private",
      uri: "ipfs://QmHiddenJson",
      file_name: "hidden_labels.csv",
    },
  ],
  submission_contract: createJsonFileSubmissionContract(),
});
assert.equal(
  mixedKindsSample.success,
  false,
  "template-incompatible evaluation/submission kind pairs should fail",
);

const canonicalized = await canonicalizeChallengeSpec(result.data, {
  resolveOfficialPresetDigests: false,
});
assert.equal(
  canonicalized.execution.scorer_image,
  scorerImage,
  "challenge specs should keep the template scorer image",
);

const invalidMetric = challengeSpecSchema.safeParse({
  ...publicSpec,
  execution: { ...publicSpec.execution, metric: "custom_metric" },
});
assert.equal(invalidMetric.success, false, "unsupported metric should fail");

const wrongVisibility = trustedChallengeSpecSchema.safeParse({
  ...sample,
  artifacts: sample.artifacts.map((artifact) =>
    artifact.artifact_id === "artifact-hidden"
      ? { ...artifact, visibility: "public" as const }
      : artifact,
  ),
});
assert.equal(
  wrongVisibility.success,
  false,
  "evaluation artifact must remain private",
);

const parsedYaml = parseChallengeSpecDocument(`
schema_version: 5
id: yaml-001
title: YAML example
domain: omics
type: prediction
description: YAML parse test
deadline: 2026-03-20T00:00:00Z
`);
assert.equal(
  (parsedYaml as { id?: string }).id,
  "yaml-001",
  "YAML parsing should preserve object fields",
);
