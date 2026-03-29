import assert from "node:assert/strict";
import test from "node:test";
import { resolveOfficialScorerImage } from "@agora/common";
import { resolveAuthoringArtifacts } from "../src/lib/authoring-artifact-resolution.js";
import {
  compileAuthoringSession,
  compileAuthoringSessionOutcome,
} from "../src/lib/authoring-compiler.js";

const baseIntent = {
  title: "Gene expression regression",
  description: "Predict numeric response values for the holdout set.",
  payout_condition: "Lowest RMSE wins.",
  reward_total: "30",
  distribution: "winner_take_all" as const,
  deadline: "2026-12-31T00:00:00.000Z",
  dispute_window_hours: 0,
  domain: "omics",
  tags: [],
  timezone: "UTC",
};

const regressionArtifacts = [
  {
    id: "train",
    uri: "ipfs://bafytrain",
    file_name: "train.csv",
    mime_type: "text/csv",
    detected_columns: ["id", "feature_a", "feature_b", "label"],
  },
  {
    id: "labels",
    uri: "ipfs://bafylabels",
    file_name: "hidden_labels.csv",
    mime_type: "text/csv",
    detected_columns: ["id", "label"],
  },
];

const benchmarkArtifacts = [
  {
    id: "candidates",
    uri: "ipfs://bafycandidates",
    file_name: "mdm2_candidates.csv",
    mime_type: "text/csv",
    detected_columns: ["peptide_id", "sequence", "constraint_type"],
  },
  {
    id: "reference",
    uri: "ipfs://bafyreference",
    file_name: "mdm2_reference_ranking.csv",
    mime_type: "text/csv",
    detected_columns: ["peptide_id", "reference_rank"],
  },
  {
    id: "brief",
    uri: "ipfs://bafybrief",
    file_name: "mdm2_benchmark_notes.md",
    mime_type: "text/markdown",
  },
];

function buildRegressionDryRunDependencies() {
  const scorerImage = resolveOfficialScorerImage("official_table_metric_v1");
  if (!scorerImage) {
    throw new Error("expected official table scorer image");
  }
  return {
    resolvePinnedOfficialScorerImageImpl: () => scorerImage,
    getTextImpl: async (_uri: string) => "id,label\nrow-1,1.5\nrow-2,2.5\n",
    executeScoringPipelineImpl: async (_input: unknown) => ({
      result: {
        ok: true,
        score: 1,
        details: {
          selected_metric_value: 0,
          selected_metric: "rmse",
        },
        containerImageDigest:
          "ghcr.io/andymolecule/gems-tabular-scorer@sha256:1234",
        log: "",
        outputPath: "/tmp/output/score.json",
      },
      workspaceRoot: "/tmp/workspace",
      inputDir: "/tmp/workspace/input",
      evaluationBundlePath: "/tmp/workspace/input/ground_truth.csv",
      submissionPath: "/tmp/workspace/input/submission.csv",
      runtimeConfigPath: "/tmp/workspace/input/agora-runtime.json",
      inputPaths: [],
      cleanup: async () => undefined,
    }),
  };
}

function buildRankingDryRunDependencies() {
  const scorerImage = resolveOfficialScorerImage("official_ranking_metric_v1");
  if (!scorerImage) {
    throw new Error("expected official ranking scorer image");
  }
  return {
    resolvePinnedOfficialScorerImageImpl: () => scorerImage,
    getTextImpl: async (_uri: string) =>
      "peptide_id,reference_rank\npep-1,1\npep-2,2\n",
    executeScoringPipelineImpl: async (_input: unknown) => ({
      result: {
        ok: true,
        score: 0.97,
        details: {
          selected_metric_value: 0.97,
          selected_metric: "ndcg",
        },
        containerImageDigest:
          "ghcr.io/andymolecule/gems-ranking-scorer@sha256:5678",
        log: "",
        outputPath: "/tmp/output/score.json",
      },
      workspaceRoot: "/tmp/workspace",
      inputDir: "/tmp/workspace/input",
      evaluationBundlePath: "/tmp/workspace/input/ground_truth.csv",
      submissionPath: "/tmp/workspace/input/submission.csv",
      runtimeConfigPath: "/tmp/workspace/input/agora-runtime.json",
      inputPaths: [],
      cleanup: async () => undefined,
    }),
  };
}

function buildJsonDryRunDependencies() {
  const scorerImage = resolveOfficialScorerImage("official_exact_match_v1");
  if (!scorerImage) {
    throw new Error("expected official exact-match scorer image");
  }
  return {
    resolvePinnedOfficialScorerImageImpl: () => scorerImage,
    getTextImpl: async (_uri: string) =>
      JSON.stringify([
        { sample_id: "row-1", label: "active" },
        { sample_id: "row-2", label: "inactive" },
      ]),
    executeScoringPipelineImpl: async (_input: unknown) => ({
      result: {
        ok: true,
        score: 1,
        details: {
          selected_metric_value: 1,
          selected_metric: "exact_match",
        },
        containerImageDigest:
          "ghcr.io/andymolecule/gems-match-scorer@sha256:9999",
        log: "",
        outputPath: "/tmp/output/score.json",
      },
      workspaceRoot: "/tmp/workspace",
      inputDir: "/tmp/workspace/input",
      evaluationBundlePath: "/tmp/workspace/input/ground_truth.json",
      submissionPath: "/tmp/workspace/input/submission.json",
      runtimeConfigPath: "/tmp/workspace/input/agora-runtime.json",
      inputPaths: [],
      cleanup: async () => undefined,
    }),
  };
}

function buildStructuredRecordDryRunDependencies() {
  const scorerImage = resolveOfficialScorerImage(
    "official_structured_record_v1",
  );
  if (!scorerImage) {
    throw new Error("expected official structured-record scorer image");
  }
  return {
    resolvePinnedOfficialScorerImageImpl: () => scorerImage,
    getTextImpl: async (_uri: string) =>
      JSON.stringify({
        required_fields: [
          "incident_id",
          "severity",
          "timeline",
          "actions_taken",
        ],
        non_empty_array_fields: ["timeline", "actions_taken"],
        allowed_string_values: {
          severity: ["low", "medium", "high"],
        },
      }),
    executeScoringPipelineImpl: async (input: unknown) => {
      const pipelineInput = input as {
        submission: {
          content?: string;
        };
        mount: {
          evaluationBundleName?: string;
          submissionFileName: string;
        };
      };
      assert.equal(pipelineInput.mount.evaluationBundleName, "ground_truth.json");
      assert.equal(pipelineInput.mount.submissionFileName, "submission.json");
      assert.deepEqual(JSON.parse(pipelineInput.submission.content ?? "{}"), {
        incident_id: "sample_incident_id",
        severity: "low",
        timeline: ["sample_timeline"],
        actions_taken: ["sample_actions_taken"],
      });
      return {
        result: {
          ok: true,
          score: 1,
          details: {
            selected_metric_value: 1,
            selected_metric: "validation_score",
          },
          containerImageDigest:
            "ghcr.io/andymolecule/gems-match-scorer@sha256:2222",
          log: "",
          outputPath: "/tmp/output/score.json",
        },
        workspaceRoot: "/tmp/workspace",
        inputDir: "/tmp/workspace/input",
        evaluationBundlePath: "/tmp/workspace/input/ground_truth.json",
        submissionPath: "/tmp/workspace/input/submission.json",
        runtimeConfigPath: "/tmp/workspace/input/agora-runtime.json",
        inputPaths: [],
        cleanup: async () => undefined,
      };
    },
  };
}

function buildOpaqueDryRunDependencies() {
  const scorerImage = resolveOfficialScorerImage("official_exact_match_v1");
  if (!scorerImage) {
    throw new Error("expected official exact-match scorer image");
  }
  return {
    resolvePinnedOfficialScorerImageImpl: () => scorerImage,
    getTextImpl: async (_uri: string) => {
      throw new Error("opaque dry-run should not fetch evaluation text");
    },
    executeScoringPipelineImpl: async (input: unknown) => {
      const pipelineInput = input as {
        mount: {
          evaluationBundleName?: string;
          submissionFileName: string;
        };
        submission: {
          cid?: string;
        };
      };
      assert.equal(pipelineInput.mount.evaluationBundleName, "ground_truth.txt");
      assert.equal(pipelineInput.mount.submissionFileName, "submission.py");
      assert.equal(pipelineInput.submission.cid, "ipfs://bafysamplepy");
      return {
        result: {
          ok: true,
          score: 1,
          details: {
            selected_metric_value: 1,
            selected_metric: "exact_match",
          },
          containerImageDigest:
            "ghcr.io/andymolecule/gems-match-scorer@sha256:4242",
          log: "",
          outputPath: "/tmp/output/score.json",
        },
        workspaceRoot: "/tmp/workspace",
        inputDir: "/tmp/workspace/input",
        evaluationBundlePath: "/tmp/workspace/input/ground_truth.txt",
        submissionPath: "/tmp/workspace/input/submission.py",
        runtimeConfigPath: "/tmp/workspace/input/agora-runtime.json",
        inputPaths: [],
        cleanup: async () => undefined,
      };
    },
  };
}

function buildCodeExecutionDryRunDependencies() {
  const scorerImage = resolveOfficialScorerImage("official_code_execution_v1");
  if (!scorerImage) {
    throw new Error("expected official code-execution scorer image");
  }
  return {
    resolvePinnedOfficialScorerImageImpl: () => scorerImage,
    getTextImpl: async (_uri: string) => {
      throw new Error("code execution dry-run should not fetch harness text");
    },
    executeScoringPipelineImpl: async (input: unknown) => {
      const pipelineInput = input as {
        mount: {
          evaluationBundleName?: string;
          submissionFileName: string;
        };
        submission: {
          cid?: string;
        };
      };
      assert.equal(
        pipelineInput.mount.evaluationBundleName,
        "evaluation_bundle.zip",
      );
      assert.equal(pipelineInput.mount.submissionFileName, "submission.py");
      assert.equal(pipelineInput.submission.cid, "ipfs://bafysamplecode");
      return {
        result: {
          ok: true,
          score: 0.75,
          details: {
            selected_metric_value: 0.75,
            selected_metric: "pass_rate",
          },
          containerImageDigest:
            "ghcr.io/andymolecule/gems-code-executor@sha256:5656",
          log: "",
          outputPath: "/tmp/output/score.json",
        },
        workspaceRoot: "/tmp/workspace",
        inputDir: "/tmp/workspace/input",
        evaluationBundlePath: "/tmp/workspace/input/evaluation_bundle.zip",
        submissionPath: "/tmp/workspace/input/submission.py",
        runtimeConfigPath: "/tmp/workspace/input/agora-runtime.json",
        inputPaths: [],
        cleanup: async () => undefined,
      };
    },
  };
}

test("authoring compiler deterministically compiles a supported table regression challenge", async () => {
  const result = await compileAuthoringSession(
    {
      intent: baseIntent,
      uploadedArtifacts: regressionArtifacts,
      metricOverride: "rmse",
      submissionKindOverride: "csv_table",
      evaluationArtifactIdOverride: "labels",
      evaluationIdColumnOverride: "id",
      evaluationValueColumnOverride: "label",
      submissionIdColumnOverride: "id",
      submissionValueColumnOverride: "predicted_value",
    },
    buildRegressionDryRunDependencies(),
  );

  assert.equal(result.execution.template, "official_table_metric_v1");
  assert.equal(result.execution.metric, "rmse");
  assert.equal(result.execution.comparator, "minimize");
  assert.equal(result.challenge_type, "prediction");
  assert.equal(result.challenge_spec.execution.metric, "rmse");
  assert.equal(result.dry_run.status, "validated");
  assert.deepEqual(result.challenge_spec.domain, "omics");
});

test("authoring compiler rejects stale nonzero dispute windows on hosted Base Sepolia", async () => {
  const result = await compileAuthoringSessionOutcome(
    {
      intent: {
        ...baseIntent,
        dispute_window_hours: 168,
      },
      uploadedArtifacts: regressionArtifacts,
      metricOverride: "rmse",
      submissionKindOverride: "csv_table",
      evaluationArtifactIdOverride: "labels",
      evaluationIdColumnOverride: "id",
      evaluationValueColumnOverride: "label",
      submissionIdColumnOverride: "id",
      submissionValueColumnOverride: "predicted_value",
    },
    buildRegressionDryRunDependencies(),
  );

  assert.equal(result.state, "awaiting_input");
  assert.equal(
    result.validation.invalid_fields[0]?.field,
    "dispute_window_hours",
  );
  assert.equal(
    result.validation.invalid_fields[0]?.code,
    "AUTHORING_TESTNET_DISPUTE_WINDOW_LOCKED",
  );
  assert.equal(result.validation.invalid_fields[0]?.candidate_values?.[0], "0");
});

test("authoring compiler deterministically compiles a benchmark-style ranking challenge", async () => {
  const result = await compileAuthoringSession(
    {
      intent: {
        ...baseIntent,
        title: "MDM2 benchmark ranking challenge",
        description:
          "Rank candidate peptides against the hidden benchmark reference ranking.",
        payout_condition: "Highest NDCG wins.",
        domain: "drug_discovery",
      },
      uploadedArtifacts: benchmarkArtifacts,
      metricOverride: "ndcg",
      submissionKindOverride: "csv_table",
      evaluationArtifactIdOverride: "reference",
      evaluationIdColumnOverride: "peptide_id",
      evaluationValueColumnOverride: "reference_rank",
      submissionIdColumnOverride: "peptide_id",
      submissionValueColumnOverride: "predicted_score",
    },
    buildRankingDryRunDependencies(),
  );

  assert.equal(result.execution.template, "official_ranking_metric_v1");
  assert.equal(result.execution.metric, "ndcg");
  assert.equal(result.execution.comparator, "maximize");
  assert.equal(result.execution.evaluation_contract.columns.id, "peptide_id");
  assert.equal(
    result.execution.evaluation_contract.columns.value,
    "reference_rank",
  );
  assert.equal(result.submission_contract.columns.value, "predicted_score");
  assert.equal(result.challenge_type, "custom");
});

test("authoring compiler asks for an explicit metric instead of guessing from prompt text", async () => {
  const result = await compileAuthoringSessionOutcome(
    {
      intent: {
        ...baseIntent,
        title: "MDM2 benchmark ranking challenge",
        description:
          "Rank candidate peptides against the hidden benchmark reference ranking.",
        payout_condition: "Highest ranking quality wins.",
        domain: "drug_discovery",
      },
      uploadedArtifacts: benchmarkArtifacts,
    },
    {},
  );

  assert.equal(result.state, "awaiting_input");
  assert.equal(result.validation.missing_fields[0]?.field, "metric");
  assert.equal(
    result.validation.missing_fields[0]?.candidate_values?.includes("ndcg"),
    true,
  );
  assert.match(
    result.validation.missing_fields[0]?.message ?? "",
    /still needs the scoring metric/i,
  );
});

test("authoring compiler requires an explicit submission kind before compiling a metric", async () => {
  const result = await compileAuthoringSessionOutcome(
    {
      intent: baseIntent,
      uploadedArtifacts: regressionArtifacts,
      metricOverride: "rmse",
    },
    {},
  );

  assert.equal(result.state, "awaiting_input");
  assert.equal(result.validation.missing_fields[0]?.field, "submission_kind");
  assert.deepEqual(result.validation.missing_fields[0]?.candidate_values, [
    "csv_table",
  ]);
  assert.match(
    result.validation.missing_fields[0]?.message ?? "",
    /still needs the submission kind/i,
  );
});

test("authoring compiler deterministically compiles a json exact-match challenge", async () => {
  const result = await compileAuthoringSession(
    {
      intent: {
        ...baseIntent,
        title: "JSON exact match benchmark",
        description: "Match predictions against a hidden JSON evaluation set.",
        payout_condition: "Highest exact match wins.",
        domain: "other",
      },
      uploadedArtifacts: [
        {
          id: "reference-json",
          uri: "ipfs://bafyreferencejson",
          file_name: "hidden_reference.json",
          mime_type: "application/json",
        },
      ],
      metricOverride: "exact_match",
      submissionKindOverride: "json_file",
      evaluationArtifactIdOverride: "reference-json",
    },
    buildJsonDryRunDependencies(),
  );

  assert.equal(result.execution.template, "official_exact_match_v1");
  assert.equal(result.execution.metric, "exact_match");
  assert.equal(result.execution.evaluation_contract.kind, "json_file");
  assert.equal(result.submission_contract.kind, "json_file");
  assert.equal(result.challenge_type, "custom");
  assert.equal(result.challenge_spec.type, "custom");
  assert.equal(result.dry_run.status, "validated");
});

test("authoring compiler deterministically compiles a structured-record validation challenge", async () => {
  const result = await compileAuthoringSession(
    {
      intent: {
        ...baseIntent,
        title: "Incident report validation challenge",
        description:
          "Validate structured JSON incident reports against a hidden scoring rubric.",
        payout_condition: "Highest validation score wins.",
        domain: "other",
      },
      uploadedArtifacts: [
        {
          id: "report-schema",
          uri: "ipfs://bafyreportschema",
          file_name: "incident_report_schema.json",
          mime_type: "application/json",
        },
        {
          id: "validation-rubric",
          uri: "ipfs://bafyrubric",
          file_name: "incident_report_rubric.json",
          mime_type: "application/json",
        },
      ],
      metricOverride: "validation_score",
      submissionKindOverride: "json_file",
      evaluationArtifactIdOverride: "validation-rubric",
    },
    buildStructuredRecordDryRunDependencies(),
  );

  assert.equal(result.execution.template, "official_structured_record_v1");
  assert.equal(result.execution.metric, "validation_score");
  assert.equal(result.execution.evaluation_contract.kind, "json_file");
  assert.equal(result.submission_contract.kind, "json_file");
  assert.equal(result.challenge_type, "custom");
  assert.equal(result.challenge_spec.type, "custom");
  assert.equal(result.dry_run.status, "validated");
  assert.match(
    result.dry_run.summary ?? "",
    /structured JSON sample submission derived from the hidden validation rubric/i,
  );
});

test("authoring compiler asks for an explicit metric on structured-record challenges", async () => {
  const result = await compileAuthoringSessionOutcome(
    {
      intent: {
        ...baseIntent,
        title: "Incident report validation challenge",
        description:
          "Score one structured JSON incident report against a hidden rubric with required fields and allowed values.",
        payout_condition: "Highest validation score wins.",
        domain: "other",
      },
      uploadedArtifacts: [
        {
          id: "report-schema",
          uri: "ipfs://bafyreportschema",
          file_name: "incident_report_schema.json",
          mime_type: "application/json",
        },
        {
          id: "validation-rubric",
          uri: "ipfs://bafyrubric",
          file_name: "incident_report_rubric.json",
          mime_type: "application/json",
        },
      ],
    },
    {},
  );

  assert.equal(result.state, "awaiting_input");
  assert.equal(result.validation.missing_fields[0]?.field, "metric");
  assert.equal(
    result.validation.missing_fields[0]?.candidate_values?.includes(
      "validation_score",
    ),
    true,
  );
  assert.match(
    result.validation.missing_fields[0]?.message ?? "",
    /still needs the scoring metric/i,
  );
});

test("authoring compiler surfaces malformed structured-record rubrics with expected-key guidance", async () => {
  const result = await compileAuthoringSessionOutcome(
    {
      intent: {
        ...baseIntent,
        title: "Incident report validation challenge",
        description:
          "Validate one structured JSON incident report against a hidden rubric.",
        payout_condition: "Highest validation score wins.",
        domain: "other",
      },
      uploadedArtifacts: [
        {
          id: "validation-rubric",
          uri: "ipfs://bafyrubric",
          file_name: "incident_report_rubric.json",
          mime_type: "application/json",
        },
      ],
      metricOverride: "validation_score",
      submissionKindOverride: "json_file",
      evaluationArtifactIdOverride: "validation-rubric",
    },
    {
      resolvePinnedOfficialScorerImageImpl: () => {
        const scorerImage = resolveOfficialScorerImage(
          "official_structured_record_v1",
        );
        if (!scorerImage) {
          throw new Error("expected official structured-record scorer image");
        }
        return scorerImage;
      },
      getTextImpl: async () =>
        JSON.stringify({
          required_feilds: ["incident_id"],
        }),
      executeScoringPipelineImpl: async () => {
        throw new Error("malformed rubric should fail before pipeline execution");
      },
    },
  );

  assert.equal(result.state, "awaiting_input");
  assert.equal(
    result.validation.dry_run_failure?.code,
    "AUTHORING_DRY_RUN_EVALUATION_FORMAT_UNSUPPORTED",
  );
  assert.match(
    result.validation.dry_run_failure?.message ?? "",
    /unsupported keys: required_feilds/i,
  );
  assert.match(
    result.validation.dry_run_failure?.message ?? "",
    /expected rubric keys: required_fields, required_sections, non_empty_array_fields, allowed_string_values/i,
  );
});

test("authoring compiler deterministically compiles an opaque-file exact-match challenge with a sample submission", async () => {
  const result = await compileAuthoringSession(
    {
      intent: {
        ...baseIntent,
        title: "Opaque exact match benchmark",
        description: "Score a private text artifact against a hidden text file.",
        payout_condition: "Highest exact match wins.",
        domain: "other",
      },
      uploadedArtifacts: [
        {
          id: "reference-text",
          uri: "ipfs://bafyreferencetxt",
          file_name: "hidden_reference",
          mime_type: "text/plain",
        },
        {
          id: "sample-script",
          uri: "ipfs://bafysamplepy",
          file_name: "sample_submission",
          mime_type: "text/x-python",
        },
      ],
      metricOverride: "exact_match",
      submissionKindOverride: "opaque_file",
      evaluationArtifactIdOverride: "reference-text",
      sampleSubmissionArtifactIdOverride: "sample-script",
    },
    buildOpaqueDryRunDependencies(),
  );

  assert.equal(result.execution.template, "official_exact_match_v1");
  assert.equal(result.execution.evaluation_contract.kind, "opaque_file");
  assert.equal(result.execution.evaluation_contract.file.extension, ".txt");
  assert.equal(result.submission_contract.kind, "opaque_file");
  assert.equal(result.submission_contract.file.extension, ".py");
  assert.equal(result.challenge_type, "custom");
  assert.equal(result.challenge_spec.artifacts.length, 1);
  assert.equal(result.challenge_spec.artifacts[0]?.artifact_id, "reference-text");
  assert.equal(result.dry_run.status, "validated");
});

test("authoring compiler deterministically compiles a python execution challenge", async () => {
  const result = await compileAuthoringSession(
    {
      intent: {
        ...baseIntent,
        title: "Python test harness challenge",
        description:
          "Run one Python script against a hidden deterministic stdin/stdout test harness.",
        payout_condition: "Highest pass rate wins.",
        domain: "other",
      },
      uploadedArtifacts: [
        {
          id: "hidden-harness",
          uri: "ipfs://bafyharnesszip",
          file_name: "hidden_harness",
          mime_type: "application/zip",
        },
        {
          id: "sample-code",
          uri: "ipfs://bafysamplecode",
          file_name: "sample_solution",
          mime_type: "text/x-python",
        },
      ],
      metricOverride: "pass_rate",
      submissionKindOverride: "opaque_file",
      evaluationArtifactIdOverride: "hidden-harness",
      sampleSubmissionArtifactIdOverride: "sample-code",
    },
    buildCodeExecutionDryRunDependencies(),
  );

  assert.equal(result.execution.template, "official_code_execution_v1");
  assert.equal(result.execution.metric, "pass_rate");
  assert.equal(result.execution.evaluation_contract.kind, "opaque_file");
  assert.equal(result.execution.evaluation_contract.file.extension, ".zip");
  assert.equal(result.submission_contract.kind, "opaque_file");
  assert.equal(result.submission_contract.file.extension, ".py");
  assert.equal(result.challenge_type, "custom");
  assert.equal(result.challenge_spec.type, "custom");
  assert.equal(result.dry_run.status, "validated");
});

test("authoring compiler asks for an explicit metric on execution challenges", async () => {
  const result = await compileAuthoringSessionOutcome(
    {
      intent: {
        ...baseIntent,
        title: "Python test harness challenge",
        description:
          "Run one Python script against a hidden test bundle and score by pass rate.",
        payout_condition: "Highest pass rate wins.",
        domain: "other",
      },
      uploadedArtifacts: [
        {
          id: "hidden-harness",
          uri: "ipfs://bafyharnesszip",
          file_name: "hidden_tests.zip",
          mime_type: "application/zip",
        },
        {
          id: "sample-code",
          uri: "ipfs://bafysamplecode",
          file_name: "sample_solution.py",
          mime_type: "text/x-python",
        },
      ],
      submissionKindOverride: "opaque_file",
      evaluationArtifactIdOverride: "hidden-harness",
      sampleSubmissionArtifactIdOverride: "sample-code",
    },
    {},
  );

  assert.equal(result.state, "awaiting_input");
  assert.equal(result.validation.missing_fields[0]?.field, "metric");
  assert.equal(
    result.validation.missing_fields[0]?.candidate_values?.includes(
      "pass_rate",
    ),
    true,
  );
  assert.match(
    result.validation.missing_fields[0]?.message ?? "",
    /still needs the scoring metric/i,
  );
});

test("authoring artifact resolution rejects opaque sample artifacts when Agora cannot infer a concrete file type", () => {
  assert.throws(
    () =>
      resolveAuthoringArtifacts({
        uploadedArtifacts: [
          {
            id: "reference-text",
            uri: "ipfs://bafyreferencetxt",
            file_name: "hidden_reference",
            mime_type: "text/plain",
          },
          {
            id: "sample-blob",
            uri: "ipfs://bafysampleblob",
            file_name: "sample_submission",
            mime_type: "application/octet-stream",
          },
        ],
        evaluationArtifactId: "reference-text",
        sampleSubmissionArtifactId: "sample-blob",
        submissionKind: "opaque_file",
        metric: "exact_match",
        comparator: "maximize",
        template: "official_exact_match_v1",
        scorerImage:
          resolveOfficialScorerImage("official_exact_match_v1") ?? "",
      }),
    /could not determine the sample submission file type/i,
  );
});

test("authoring compiler returns structured validation for unsupported metric and submission_kind pairs", async () => {
  const result = await compileAuthoringSessionOutcome(
    {
      intent: {
        ...baseIntent,
        title: "JSON regression benchmark",
        description: "Score a JSON submission against a hidden regression set.",
        payout_condition: "Lowest RMSE wins.",
        domain: "other",
      },
      uploadedArtifacts: [
        {
          id: "reference-json",
          uri: "ipfs://bafyreferencejson",
          file_name: "hidden_reference.json",
          mime_type: "application/json",
        },
      ],
      metricOverride: "rmse",
      submissionKindOverride: "json_file",
      evaluationArtifactIdOverride: "reference-json",
    },
    buildJsonDryRunDependencies(),
  );

  assert.equal(result.state, "awaiting_input");
  assert.deepEqual(result.validation.missing_fields, []);
  assert.equal(result.validation.invalid_fields[0]?.field, "submission_kind");
  assert.equal(
    result.validation.invalid_fields[0]?.code,
    "AUTHORING_INPUT_REQUIRED",
  );
  assert.match(
    result.validation.invalid_fields[0]?.message ?? "",
    /does not support submission kind json_file/i,
  );
  assert.deepEqual(result.validation.invalid_fields[0]?.candidate_values, [
    "csv_table",
  ]);
});

test("authoring compiler requires a sample submission artifact for opaque-file challenges", async () => {
  const result = await compileAuthoringSessionOutcome(
    {
      intent: {
        ...baseIntent,
        title: "Opaque exact match benchmark",
        description: "Score a private text artifact against a hidden text file.",
        payout_condition: "Highest exact match wins.",
        domain: "other",
      },
      uploadedArtifacts: [
        {
          id: "reference-text",
          uri: "ipfs://bafyreferencetxt",
          file_name: "hidden_reference.txt",
          mime_type: "text/plain",
        },
      ],
      metricOverride: "exact_match",
      submissionKindOverride: "opaque_file",
      evaluationArtifactIdOverride: "reference-text",
    },
    buildOpaqueDryRunDependencies(),
  );

  assert.equal(result.state, "awaiting_input");
  assert.deepEqual(
    result.validation.missing_fields.map((issue) => issue.field),
    ["sample_submission_artifact"],
  );
  assert.match(
    result.validation.missing_fields[0]?.message ?? "",
    /poster-supplied sample submission file before publish/i,
  );
  assert.equal(
    result.authoringIr.execution.sample_submission_artifact_id,
    null,
  );
});

test("authoring compiler returns structured missing-field validation when execution fields are incomplete", async () => {
  const result = await compileAuthoringSessionOutcome(
    {
      intent: {
        ...baseIntent,
        title: "Structured MDM2 benchmark",
        description:
          "Rank candidate peptides against the hidden benchmark reference ranking.",
        payout_condition: "Highest NDCG wins.",
        domain: "drug_discovery",
      },
      uploadedArtifacts: benchmarkArtifacts,
      metricOverride: "ndcg",
      submissionKindOverride: "csv_table",
    },
    {},
  );

  assert.equal(result.state, "awaiting_input");
  assert.deepEqual(
    result.validation.missing_fields.map((issue) => issue.field),
    [
      "evaluation_artifact",
      "evaluation_id_column",
      "evaluation_value_column",
      "submission_id_column",
      "submission_value_column",
    ],
  );
  assert.equal(
    result.authoringIr.execution.compile_error_codes[0],
    "AUTHORING_INPUT_REQUIRED",
  );
  assert.equal(
    result.authoringIr.validation_snapshot?.missing_fields[0]?.field,
    "evaluation_artifact",
  );
});

test("authoring compiler converts late invalid spec enums into structured validation", async () => {
  const result = await compileAuthoringSessionOutcome(
    {
      intent: {
        ...baseIntent,
        domain: "biology" as never,
      },
      uploadedArtifacts: regressionArtifacts,
      metricOverride: "rmse",
      submissionKindOverride: "csv_table",
      evaluationArtifactIdOverride: "labels",
      evaluationIdColumnOverride: "id",
      evaluationValueColumnOverride: "label",
      submissionIdColumnOverride: "id",
      submissionValueColumnOverride: "predicted_value",
    },
    buildRegressionDryRunDependencies(),
  );

  assert.equal(result.state, "awaiting_input");
  assert.deepEqual(result.validation.missing_fields, []);
  assert.equal(result.validation.invalid_fields[0]?.field, "domain");
  assert.deepEqual(result.validation.invalid_fields[0]?.candidate_values, [
    "longevity",
    "drug_discovery",
    "protein_design",
    "omics",
    "neuroscience",
    "other",
  ]);
});

test("authoring compiler surfaces dry-run failures as validation.dry_run_failure", async () => {
  const result = await compileAuthoringSessionOutcome(
    {
      intent: {
        ...baseIntent,
        title: "MDM2 benchmark ranking challenge",
        description:
          "Rank candidate peptides against the hidden benchmark reference ranking.",
        payout_condition: "Highest NDCG wins.",
        domain: "drug_discovery",
      },
      uploadedArtifacts: benchmarkArtifacts,
      metricOverride: "ndcg",
      submissionKindOverride: "csv_table",
      evaluationArtifactIdOverride: "reference",
      evaluationIdColumnOverride: "peptide_id",
      evaluationValueColumnOverride: "reference_rank",
      submissionIdColumnOverride: "peptide_id",
      submissionValueColumnOverride: "predicted_score",
    },
    {
      resolvePinnedOfficialScorerImageImpl: () => {
        const scorerImage = resolveOfficialScorerImage(
          "official_ranking_metric_v1",
        );
        if (!scorerImage) {
          throw new Error("expected official ranking scorer image");
        }
        return scorerImage;
      },
      getTextImpl: async (_uri: string) =>
        "peptide_id,reference_rank\npep-1,1\npep-2,2\n",
      executeScoringPipelineImpl: async () => ({
        result: {
          ok: false,
          error:
            "Expected predicted_score column but submission.csv did not contain it.",
          containerImageDigest:
            "ghcr.io/andymolecule/gems-ranking-scorer@sha256:3333333333333333333333333333333333333333333333333333333333333333",
          log: "",
          outputPath: "/tmp/output/score.json",
        },
        workspaceRoot: "/tmp/workspace",
        inputDir: "/tmp/workspace/input",
        evaluationBundlePath: "/tmp/workspace/input/ground_truth.csv",
        submissionPath: "/tmp/workspace/input/submission.csv",
        runtimeConfigPath: "/tmp/workspace/input/agora-runtime.json",
        inputPaths: [],
        cleanup: async () => undefined,
      }),
    },
  );

  assert.equal(result.state, "awaiting_input");
  assert.equal(
    result.validation.dry_run_failure?.code,
    "AUTHORING_DRY_RUN_REJECTED",
  );
  assert.equal(result.validation.missing_fields.length, 0);
  assert.equal(
    result.authoringIr.validation_snapshot?.dry_run_failure?.code,
    "AUTHORING_DRY_RUN_REJECTED",
  );
});

test("authoring compiler auto-heals a stale evaluation artifact id when only one artifact remains", async () => {
  const result = await compileAuthoringSessionOutcome(
    {
      intent: baseIntent,
      uploadedArtifacts: [
        regressionArtifacts[1] as (typeof regressionArtifacts)[number],
      ],
      metricOverride: "rmse",
      submissionKindOverride: "csv_table",
      evaluationArtifactIdOverride: "stale-artifact-id",
      evaluationIdColumnOverride: "id",
      evaluationValueColumnOverride: "label",
      submissionIdColumnOverride: "id",
      submissionValueColumnOverride: "predicted_value",
    },
    buildRegressionDryRunDependencies(),
  );

  assert.equal(result.state, "ready");
  assert.equal(result.authoringIr.execution.evaluation_artifact_id, "labels");
  assert.equal(
    result.authoringIr.assessment.reason_codes.includes(
      "evaluation_artifact_rebound_to_only_uploaded_file",
    ),
    true,
  );
  assert.equal(
    result.authoringIr.assessment.warnings.includes(
      "stale_evaluation_artifact_id_cleared",
    ),
    true,
  );
});

test("authoring compiler returns artifact candidates when a stale evaluation artifact id cannot be auto-healed", async () => {
  const result = await compileAuthoringSessionOutcome(
    {
      intent: {
        ...baseIntent,
        title: "Benchmark ranking challenge",
        description: "Rank candidates against a hidden reference.",
        payout_condition: "Highest NDCG wins.",
        domain: "drug_discovery",
      },
      uploadedArtifacts: benchmarkArtifacts,
      metricOverride: "ndcg",
      submissionKindOverride: "csv_table",
      evaluationArtifactIdOverride: "stale-artifact-id",
      evaluationIdColumnOverride: "peptide_id",
      evaluationValueColumnOverride: "reference_rank",
      submissionIdColumnOverride: "peptide_id",
      submissionValueColumnOverride: "predicted_score",
    },
    buildRankingDryRunDependencies(),
  );

  assert.equal(result.state, "awaiting_input");
  assert.equal(result.authoringIr.execution.evaluation_artifact_id, null);
  assert.deepEqual(result.validation.missing_fields, [
    {
      field: "evaluation_artifact",
      code: "AUTHORING_EVALUATION_ARTIFACT_MISSING",
      message:
        "Agora could not find the selected evaluation artifact. Next step: upload the evaluation file or use one of the current artifact IDs and retry.",
      next_action:
        "upload the evaluation file or use one of the current artifact IDs and retry.",
      blocking_layer: "input",
      candidate_values: ["candidates", "reference", "brief"],
    },
  ]);
});

test("authoring compiler classifies missing scorer registry entries as platform blockers", async () => {
  const result = await compileAuthoringSessionOutcome(
    {
      intent: {
        ...baseIntent,
        title: "Benchmark ranking challenge",
        description: "Rank candidates against a hidden reference.",
        payout_condition: "Highest NDCG wins.",
        domain: "drug_discovery",
      },
      uploadedArtifacts: benchmarkArtifacts,
      metricOverride: "ndcg",
      submissionKindOverride: "csv_table",
      evaluationArtifactIdOverride: "reference",
      evaluationIdColumnOverride: "peptide_id",
      evaluationValueColumnOverride: "reference_rank",
      submissionIdColumnOverride: "peptide_id",
      submissionValueColumnOverride: "predicted_score",
    },
    {
      resolvePinnedOfficialScorerImageImpl: () => null,
    },
  );

  assert.equal(result.state, "awaiting_input");
  assert.equal(
    result.authoringIr.execution.compile_error_codes[0],
    "AUTHORING_PLATFORM_UNAVAILABLE",
  );
  assert.deepEqual(result.validation.invalid_fields, [
    {
      field: "metric",
      code: "AUTHORING_PLATFORM_UNAVAILABLE",
      message:
        "Agora could not resolve the scoring configuration for the selected metric. Next step: retry later or choose a supported metric and retry.",
      next_action: "retry later or choose a supported metric and retry.",
      blocking_layer: "platform",
      candidate_values: [],
    },
  ]);
  assert.equal(
    result.authoringIr.validation_snapshot?.invalid_fields[0]?.blocking_layer,
    "platform",
  );
});

test("authoring artifact resolution builds the explicit table execution contract", () => {
  const resolved = resolveAuthoringArtifacts({
    uploadedArtifacts: benchmarkArtifacts,
    evaluationArtifactId: "reference",
    submissionKind: "csv_table",
    evaluationIdColumn: "peptide_id",
    evaluationValueColumn: "reference_rank",
    submissionIdColumn: "peptide_id",
    submissionValueColumn: "predicted_score",
    metric: "ndcg",
    comparator: "maximize",
    template: "official_ranking_metric_v1",
    scorerImage: "ghcr.io/andymolecule/gems-ranking-scorer:v1@sha256:test",
  });

  assert.equal(resolved.resolvedArtifacts[0]?.role, "supporting_context");
  assert.equal(resolved.resolvedArtifacts[1]?.role, "hidden_evaluation");
  assert.equal(resolved.resolvedArtifacts[1]?.visibility, "private");
  if (resolved.execution.evaluation_contract.kind !== "csv_table") {
    throw new Error("expected csv_table evaluation contract");
  }
  assert.equal(resolved.execution.evaluation_contract.columns.id, "peptide_id");
  assert.equal(
    resolved.execution.evaluation_contract.columns.value,
    "reference_rank",
  );
  if (resolved.submissionContract.kind !== "csv_table") {
    throw new Error("expected csv_table submission contract");
  }
  assert.equal(resolved.submissionContract.columns.value, "predicted_score");
});
