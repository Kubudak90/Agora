import assert from "node:assert/strict";
import {
  SCORER_RUNTIME_CONFIG_FILE_NAME,
  buildScorerRuntimeConfig,
  createCsvTableEvaluationContract,
  createJsonFileEvaluationContract,
  createOpaqueFileEvaluationContract,
  createRuntimePolicies,
  resolveOfficialScorerMount,
} from "../index.js";
import {
  createCsvTableSubmissionContract,
  createJsonFileSubmissionContract,
  createOpaqueFileSubmissionContract,
} from "../schemas/submission-contract.js";

assert.equal(SCORER_RUNTIME_CONFIG_FILE_NAME, "agora-runtime.json");

const mount = resolveOfficialScorerMount("official_table_metric_v1");
assert.ok(mount, "official table template should define a mount");
assert.equal(mount?.evaluationBundleName, "ground_truth.csv");
assert.equal(mount?.submissionFileName, "submission.csv");

const runtime = buildScorerRuntimeConfig({
  template: "official_table_metric_v1",
  metric: "r2",
  mount: {
    evaluationBundleName: "ground_truth.csv",
    submissionFileName: "submission.csv",
  },
  submissionContract: createCsvTableSubmissionContract({
    requiredColumns: ["sample_id", "forecast"],
    idColumn: "sample_id",
    valueColumn: "forecast",
  }),
  evaluationContract: createCsvTableEvaluationContract({
    requiredColumns: ["id", "label"],
    idColumn: "id",
    valueColumn: "label",
  }),
  policies: createRuntimePolicies({
    coveragePolicy: "reject",
    duplicateIdPolicy: "reject",
    invalidValuePolicy: "reject",
  }),
});

assert.equal(runtime.template, "official_table_metric_v1");
assert.equal(runtime.metric, "r2");
assert.equal(runtime.mount.evaluation_bundle_name, "ground_truth.csv");
assert.equal(runtime.mount.submission_file_name, "submission.csv");
assert.equal(runtime.submission_contract?.kind, "csv_table");
assert.equal(runtime.submission_contract?.columns.id, "sample_id");
assert.equal(runtime.submission_contract?.columns.value, "forecast");
assert.equal(runtime.evaluation_contract?.kind, "csv_table");
assert.equal(runtime.evaluation_contract?.columns.value, "label");
assert.equal(runtime.policies.coverage_policy, "reject");

const jsonRuntime = buildScorerRuntimeConfig({
  template: "official_exact_match_v1",
  metric: "exact_match",
  mount: {
    evaluationBundleName: "ground_truth.json",
    submissionFileName: "submission.json",
  },
  submissionContract: createJsonFileSubmissionContract(),
  evaluationContract: createJsonFileEvaluationContract(),
});
assert.equal(jsonRuntime.submission_contract?.kind, "json_file");
assert.equal(jsonRuntime.evaluation_contract?.kind, "json_file");

const opaqueRuntime = buildScorerRuntimeConfig({
  template: "official_exact_match_v1",
  metric: "exact_match",
  mount: {
    evaluationBundleName: "ground_truth.txt",
    submissionFileName: "submission.py",
  },
  submissionContract: createOpaqueFileSubmissionContract({
    extension: ".py",
    mime: "text/x-python",
  }),
  evaluationContract: createOpaqueFileEvaluationContract({
    extension: ".txt",
    mime: "text/plain",
  }),
});
assert.equal(opaqueRuntime.submission_contract?.kind, "opaque_file");
assert.equal(opaqueRuntime.evaluation_contract?.kind, "opaque_file");
assert.equal(opaqueRuntime.mount.evaluation_bundle_name, "ground_truth.txt");
assert.equal(opaqueRuntime.mount.submission_file_name, "submission.py");

const codeExecutionRuntime = buildScorerRuntimeConfig({
  template: "official_code_execution_v1",
  metric: "pass_rate",
  mount: {
    evaluationBundleName: "evaluation_bundle.zip",
    submissionFileName: "submission.py",
  },
  submissionContract: createOpaqueFileSubmissionContract({
    extension: ".py",
    mime: "text/x-python",
  }),
  evaluationContract: createOpaqueFileEvaluationContract({
    extension: ".zip",
    mime: "application/zip",
  }),
});
assert.equal(codeExecutionRuntime.template, "official_code_execution_v1");
assert.equal(codeExecutionRuntime.metric, "pass_rate");
assert.equal(codeExecutionRuntime.submission_contract?.kind, "opaque_file");
assert.equal(codeExecutionRuntime.evaluation_contract?.kind, "opaque_file");
assert.equal(
  codeExecutionRuntime.mount.evaluation_bundle_name,
  "evaluation_bundle.zip",
);
assert.equal(codeExecutionRuntime.mount.submission_file_name, "submission.py");

console.log("scorer runtime tests passed");
