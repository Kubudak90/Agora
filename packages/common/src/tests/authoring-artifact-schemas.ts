import assert from "node:assert/strict";
import {
  listAuthoringArtifactSchemas,
  resolveAuthoringArtifactSchema,
} from "../index.js";

const schemaIds = listAuthoringArtifactSchemas().map(
  (definition) => definition.schema_id,
);

assert.deepEqual(schemaIds, [
  "tabular_evaluation_csv_v1",
  "reference_json_artifact_v1",
  "opaque_reference_artifact_v1",
  "opaque_sample_submission_v1",
  "structured_record_rubric_v1",
  "python_execution_harness_v1",
  "python_sample_submission_v1",
]);

const rubricSchema = resolveAuthoringArtifactSchema(
  "structured_record_rubric_v1",
);
assert.ok(rubricSchema, "structured record rubric schema should resolve");
assert.equal(rubricSchema?.format, "json_schema");
assert.equal(rubricSchema?.file_constraints?.extension, ".json");

const codeHarnessSchema = resolveAuthoringArtifactSchema(
  "python_execution_harness_v1",
);
assert.ok(codeHarnessSchema, "python execution harness schema should resolve");
assert.equal(codeHarnessSchema?.format, "archive_layout");
assert.equal(codeHarnessSchema?.archive_layout?.manifest_file, "agora-harness.json");
assert.equal(
  codeHarnessSchema?.archive_layout?.required_paths.includes(
    "agora-harness.json",
  ),
  true,
);

console.log("authoring artifact schema registry validation passed");
