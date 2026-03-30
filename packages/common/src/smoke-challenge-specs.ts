import { resolveOfficialScorerImage } from "./official-scorer-catalog.js";
import type { TrustedChallengeSpecOutput } from "./schemas/challenge-spec.js";
import { trustedChallengeSpecSchema } from "./schemas/challenge-spec.js";
import { createChallengeExecution } from "./schemas/execution-contract.js";
import {
  createCsvTableEvaluationContract,
  createOpaqueFileEvaluationContract,
} from "./schemas/scorer-runtime.js";
import {
  createCsvTableSubmissionContract,
  createOpaqueFileSubmissionContract,
} from "./schemas/submission-contract.js";

const ZERO_ADDRESS = "0x0000000000000000000000000000000000000000" as const;

function requireOfficialScorerImage(templateId: string) {
  const image = resolveOfficialScorerImage(templateId);
  if (!image) {
    throw new Error(
      `Missing pinned scorer image for ${templateId}. Next step: fix the official scorer catalog and retry.`,
    );
  }
  return image;
}

export function buildHostedSmokeTrustedChallengeSpec(input: {
  id: string;
  title: string;
  deadlineIso: string;
  disputeWindowHours: number;
  trainingDataUri: string;
  hiddenReferenceUri: string;
  rewardTotalUsdc?: string;
}): TrustedChallengeSpecOutput {
  const scorerImage = requireOfficialScorerImage("official_table_metric_v1");
  return trustedChallengeSpecSchema.parse({
    schema_version: 5,
    id: input.id,
    title: input.title,
    domain: "longevity",
    type: "reproducibility",
    description: "Automated end-to-end validation challenge.",
    execution: createChallengeExecution({
      template: "official_table_metric_v1",
      scorerImage,
      metric: "r2",
      comparator: "maximize",
      evaluationArtifactUri: input.hiddenReferenceUri,
      evaluationContract: createCsvTableEvaluationContract({
        requiredColumns: ["id", "value"],
        idColumn: "id",
        valueColumn: "value",
      }),
      policies: {
        coverage_policy: "reject",
        duplicate_id_policy: "reject",
        invalid_value_policy: "reject",
      },
    }),
    artifacts: [
      {
        artifact_id: "artifact-source",
        role: "source_data",
        visibility: "public",
        uri: input.trainingDataUri,
        file_name: "training_data.csv",
      },
      {
        artifact_id: "artifact-hidden",
        role: "reference_output",
        visibility: "private",
        uri: input.hiddenReferenceUri,
        file_name: "ground_truth.csv",
      },
    ],
    submission_contract: createCsvTableSubmissionContract({
      requiredColumns: ["id", "value"],
      idColumn: "id",
      valueColumn: "value",
    }),
    reward: {
      total: input.rewardTotalUsdc ?? "1",
      distribution: "winner_take_all",
    },
    deadline: input.deadlineIso,
    tags: ["e2e", "reproducibility"],
    minimum_score: 0,
    dispute_window_hours: input.disputeWindowHours,
    lab_tba: ZERO_ADDRESS,
  });
}

export function buildLifecycleReproducibilityTrustedChallengeSpec(input: {
  id: string;
  title: string;
  deadlineIso: string;
  disputeWindowHours: number;
  trainCid: string;
  expectedCid: string;
  rewardTotalUsdc?: string;
}): TrustedChallengeSpecOutput {
  const scorerImage = requireOfficialScorerImage("official_table_metric_v1");
  return trustedChallengeSpecSchema.parse({
    schema_version: 5,
    id: input.id,
    title: input.title,
    description:
      "End-to-end reproducibility flow using canonical worker scoring and settlement projection.",
    domain: "other",
    type: "prediction",
    artifacts: [
      {
        artifact_id: "artifact-source",
        role: "source_data",
        visibility: "public",
        uri: input.trainCid,
      },
      {
        artifact_id: "artifact-hidden",
        role: "reference_output",
        visibility: "private",
        uri: input.expectedCid,
      },
    ],
    submission_privacy_mode: "sealed",
    execution: createChallengeExecution({
      template: "official_table_metric_v1",
      scorerImage,
      metric: "r2",
      comparator: "maximize",
      evaluationArtifactUri: input.expectedCid,
      evaluationContract: createCsvTableEvaluationContract({
        requiredColumns: ["sample_id", "normalized_signal", "condition"],
        idColumn: "sample_id",
        valueColumn: "normalized_signal",
        allowExtraColumns: true,
      }),
      policies: {
        coverage_policy: "reject",
        duplicate_id_policy: "reject",
        invalid_value_policy: "reject",
      },
    }),
    submission_contract: createCsvTableSubmissionContract({
      requiredColumns: ["sample_id", "normalized_signal", "condition"],
      idColumn: "sample_id",
      valueColumn: "normalized_signal",
    }),
    reward: {
      total: input.rewardTotalUsdc ?? "1",
      distribution: "top_3",
    },
    deadline: input.deadlineIso,
    dispute_window_hours: input.disputeWindowHours,
    lab_tba: ZERO_ADDRESS,
  });
}

export function buildLifecyclePredictionTrustedChallengeSpec(input: {
  id: string;
  title: string;
  deadlineIso: string;
  disputeWindowHours: number;
  trainCid: string;
  testCid: string;
  hiddenLabelsCid: string;
  rewardTotalUsdc?: string;
}): TrustedChallengeSpecOutput {
  const scorerImage = requireOfficialScorerImage("official_table_metric_v1");
  return trustedChallengeSpecSchema.parse({
    schema_version: 5,
    id: input.id,
    title: input.title,
    description:
      "End-to-end prediction flow using the regression scorer, hidden labels, and on-chain settlement.",
    domain: "other",
    type: "prediction",
    artifacts: [
      {
        artifact_id: "artifact-train",
        role: "training_data",
        visibility: "public",
        uri: input.trainCid,
      },
      {
        artifact_id: "artifact-features",
        role: "evaluation_features",
        visibility: "public",
        uri: input.testCid,
      },
      {
        artifact_id: "artifact-hidden",
        role: "hidden_labels",
        visibility: "private",
        uri: input.hiddenLabelsCid,
      },
    ],
    submission_privacy_mode: "sealed",
    execution: createChallengeExecution({
      template: "official_table_metric_v1",
      scorerImage,
      metric: "r2",
      comparator: "maximize",
      evaluationArtifactUri: input.hiddenLabelsCid,
      evaluationContract: createCsvTableEvaluationContract({
        requiredColumns: ["id", "label"],
        idColumn: "id",
        valueColumn: "label",
      }),
      policies: {
        coverage_policy: "reject",
        duplicate_id_policy: "reject",
        invalid_value_policy: "reject",
      },
    }),
    submission_contract: createCsvTableSubmissionContract({
      requiredColumns: ["id", "prediction"],
      idColumn: "id",
      valueColumn: "prediction",
    }),
    reward: {
      total: input.rewardTotalUsdc ?? "1",
      distribution: "top_3",
    },
    deadline: input.deadlineIso,
    dispute_window_hours: input.disputeWindowHours,
    lab_tba: ZERO_ADDRESS,
  });
}

export function buildLifecycleOpaqueExactMatchTrustedChallengeSpec(input: {
  id: string;
  title: string;
  deadlineIso: string;
  disputeWindowHours: number;
  promptCid: string;
  hiddenReferenceCid: string;
  rewardTotalUsdc?: string;
}): TrustedChallengeSpecOutput {
  const scorerImage = requireOfficialScorerImage("official_exact_match_v1");
  return trustedChallengeSpecSchema.parse({
    schema_version: 5,
    id: input.id,
    title: input.title,
    description:
      "End-to-end opaque exact-match flow using a Python submission artifact.",
    domain: "other",
    type: "custom",
    artifacts: [
      {
        artifact_id: "artifact-prompt",
        role: "supporting_context",
        visibility: "public",
        uri: input.promptCid,
        file_name: "solver_prompt.md",
        mime_type: "text/markdown",
      },
      {
        artifact_id: "artifact-hidden-script",
        role: "hidden_labels",
        visibility: "private",
        uri: input.hiddenReferenceCid,
        file_name: "reference_solution.py",
        mime_type: "text/x-python",
      },
    ],
    submission_privacy_mode: "sealed",
    execution: createChallengeExecution({
      template: "official_exact_match_v1",
      scorerImage,
      metric: "exact_match",
      comparator: "maximize",
      evaluationArtifactUri: input.hiddenReferenceCid,
      evaluationContract: createOpaqueFileEvaluationContract({
        extension: ".py",
        mime: "text/x-python",
      }),
      policies: {
        coverage_policy: "ignore",
        duplicate_id_policy: "ignore",
        invalid_value_policy: "ignore",
      },
    }),
    submission_contract: createOpaqueFileSubmissionContract({
      extension: ".py",
      mime: "text/x-python",
    }),
    reward: {
      total: input.rewardTotalUsdc ?? "1",
      distribution: "top_3",
    },
    deadline: input.deadlineIso,
    dispute_window_hours: input.disputeWindowHours,
    lab_tba: ZERO_ADDRESS,
  });
}

export function buildLifecycleCodeExecutionTrustedChallengeSpec(input: {
  id: string;
  title: string;
  deadlineIso: string;
  disputeWindowHours: number;
  promptCid: string;
  hiddenHarnessCid: string;
  rewardTotalUsdc?: string;
}): TrustedChallengeSpecOutput {
  const scorerImage = requireOfficialScorerImage("official_code_execution_v1");
  return trustedChallengeSpecSchema.parse({
    schema_version: 5,
    id: input.id,
    title: input.title,
    description:
      "End-to-end Python execution flow using a hidden deterministic stdin/stdout harness bundle.",
    domain: "other",
    type: "custom",
    artifacts: [
      {
        artifact_id: "artifact-prompt",
        role: "supporting_context",
        visibility: "public",
        uri: input.promptCid,
        file_name: "solver_prompt.md",
        mime_type: "text/markdown",
      },
      {
        artifact_id: "artifact-hidden-harness",
        role: "evaluation_harness",
        visibility: "private",
        uri: input.hiddenHarnessCid,
        file_name: "hidden_harness.zip",
        mime_type: "application/zip",
      },
    ],
    submission_privacy_mode: "sealed",
    execution: createChallengeExecution({
      template: "official_code_execution_v1",
      scorerImage,
      metric: "pass_rate",
      comparator: "maximize",
      evaluationArtifactUri: input.hiddenHarnessCid,
      evaluationContract: createOpaqueFileEvaluationContract({
        extension: ".zip",
        mime: "application/zip",
      }),
      policies: {
        coverage_policy: "ignore",
        duplicate_id_policy: "ignore",
        invalid_value_policy: "ignore",
      },
    }),
    submission_contract: createOpaqueFileSubmissionContract({
      extension: ".py",
      mime: "text/x-python",
    }),
    reward: {
      total: input.rewardTotalUsdc ?? "1",
      distribution: "top_3",
    },
    deadline: input.deadlineIso,
    dispute_window_hours: input.disputeWindowHours,
    lab_tba: ZERO_ADDRESS,
  });
}
