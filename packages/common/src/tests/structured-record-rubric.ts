import assert from "node:assert/strict";
import {
  STRUCTURED_RECORD_RUBRIC_EXPECTED_KEYS_SUMMARY,
  parseStructuredRecordRubric,
  structuredRecordRubricSchema,
} from "../index.js";

const rubric = parseStructuredRecordRubric({
  required_fields: ["incident_id", "severity", "incident_id"],
  non_empty_array_fields: ["timeline", "actions_taken", "timeline"],
  allowed_string_values: {
    severity: ["low", "medium", "high", "high"],
  },
});

assert.deepEqual(rubric, {
  required_fields: ["incident_id", "severity"],
  non_empty_array_fields: ["timeline", "actions_taken"],
  allowed_string_values: {
    severity: ["low", "medium", "high"],
  },
});

const aliasRubric = parseStructuredRecordRubric({
  required_sections: ["summary", "timeline"],
});
assert.deepEqual(aliasRubric.required_fields, ["summary", "timeline"]);

const typoResult = structuredRecordRubricSchema.safeParse({
  required_feilds: ["incident_id"],
});
assert.equal(typoResult.success, false);
assert.equal(
  typoResult.success
    ? null
    : typoResult.error.issues.some((issue) => issue.code === "unrecognized_keys"),
  true,
);

const emptyResult = structuredRecordRubricSchema.safeParse({});
assert.equal(emptyResult.success, false);
assert.match(
  emptyResult.success ? "" : emptyResult.error.issues[0]?.message ?? "",
  /must declare at least one deterministic validation rule/i,
);

assert.match(
  STRUCTURED_RECORD_RUBRIC_EXPECTED_KEYS_SUMMARY,
  /required_fields/,
);

console.log("structured record rubric schema validation passed");
