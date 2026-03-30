import assert from "node:assert/strict";
import {
  createJsonFileSubmissionContract,
  createOpaqueFileEvaluationContract,
  createOpaqueFileSubmissionContract,
  deriveOfficialScorerComparator,
  listAuthoringMetricCapabilities,
  listAuthoringSubmissionKindsForMetric,
  listAuthoringSupportedMetricIds,
  listAuthoringSupportedSubmissionKinds,
  listOfficialScorerContractKindPairs,
  listOfficialScorerImageTags,
  listOfficialScorerImages,
  listOfficialScorerSubmissionKinds,
  listOfficialScorerTemplateIds,
  listSupportedMetricIds,
  resolveAuthoringArtifactSchema,
  resolveAuthoringMetricCapability,
  resolveAuthoringSubmissionKindCapability,
  resolveOciImageToDigest,
  resolveOfficialScorerChallengeType,
  resolveOfficialScorerImage,
  resolveOfficialScorerImageTag,
  resolveOfficialScorerLimits,
  resolveOfficialScorerMount,
  resolveTemplateForMetric,
  resolveTemplateForMetricAndSubmissionKind,
  submissionContractKindSchema,
  validateExpertScorerImage,
  validateOfficialScorerBinding,
  validateOfficialScorerContractKindsStructured,
  validateOfficialScorerMetric,
  validateOfficialScorerMetricStructured,
  validateScorerImage,
} from "../index.js";

const [tableMetricImage] = listOfficialScorerImages();
if (!tableMetricImage) {
  throw new Error("expected at least one official scorer image");
}

const tableMetricTag = resolveOfficialScorerImageTag(
  "official_table_metric_v1",
);
if (!tableMetricTag) {
  throw new Error("expected table metric scorer image tag");
}

assert.equal(
  resolveOfficialScorerImage("official_table_metric_v1"),
  tableMetricImage,
);
assert.equal(
  tableMetricTag,
  "ghcr.io/andymolecule/gems-tabular-scorer:sha-b8e40bc102b7a462d923287e984e342d015cd0e0",
);
assert.ok(tableMetricImage.includes("@sha256:"));
assert.deepEqual(resolveOfficialScorerMount("official_table_metric_v1"), {
  evaluationBundleName: "ground_truth.csv",
  submissionFileName: "submission.csv",
});
assert.deepEqual(
  resolveOfficialScorerMount("official_exact_match_v1", {
    submissionKind: "json_file",
  }),
  {
    evaluationBundleName: "ground_truth.json",
    submissionFileName: "submission.json",
  },
);
assert.deepEqual(
  resolveOfficialScorerMount("official_exact_match_v1", {
    submissionKind: "opaque_file",
    evaluationContract: createOpaqueFileEvaluationContract({
      extension: ".txt",
      mime: "text/plain",
    }),
    submissionContract: createOpaqueFileSubmissionContract({
      extension: ".py",
      mime: "text/x-python",
    }),
  }),
  {
    evaluationBundleName: "ground_truth.txt",
    submissionFileName: "submission.py",
  },
);
assert.deepEqual(
  resolveOfficialScorerMount("official_structured_record_v1", {
    submissionKind: "json_file",
  }),
  {
    evaluationBundleName: "ground_truth.json",
    submissionFileName: "submission.json",
  },
);
assert.deepEqual(
  resolveOfficialScorerMount("official_code_execution_v1", {
    submissionKind: "opaque_file",
    evaluationContract: createOpaqueFileEvaluationContract({
      extension: ".zip",
      mime: "application/zip",
    }),
    submissionContract: createOpaqueFileSubmissionContract({
      extension: ".py",
      mime: "text/x-python",
    }),
  }),
  {
    evaluationBundleName: "evaluation_bundle.zip",
    submissionFileName: "submission.py",
  },
);
assert.ok(
  resolveOfficialScorerLimits("official_table_metric_v1"),
  "official table template should define runner limits",
);
assert.deepEqual(listOfficialScorerTemplateIds(), [
  "official_table_metric_v1",
  "official_ranking_metric_v1",
  "official_exact_match_v1",
  "official_structured_record_v1",
  "official_code_execution_v1",
]);
assert.deepEqual(listAuthoringSupportedMetricIds(), [
  "r2",
  "rmse",
  "mae",
  "pearson",
  "spearman",
  "accuracy",
  "f1",
  "ndcg",
  "exact_match",
  "validation_score",
  "pass_rate",
]);
assert.deepEqual(listAuthoringSupportedSubmissionKinds(), [
  "csv_table",
  "json_file",
  "opaque_file",
]);
const authoringCapabilities = listAuthoringMetricCapabilities();
const rmseCapability = authoringCapabilities.find(
  (capability) => capability.metric === "rmse",
);
assert.deepEqual(
  rmseCapability?.submissionOptions.map((option) => ({
    submissionKind: option.submissionKind,
    requiredExecutionFields: option.requiredExecutionFields,
  })),
  [
    {
      submissionKind: "csv_table",
      requiredExecutionFields: [
        "metric",
        "submission_kind",
        "evaluation_artifact_id",
        "evaluation_id_column",
        "evaluation_value_column",
        "submission_id_column",
        "submission_value_column",
      ],
    },
  ],
);
assert.equal(rmseCapability?.templateId, "official_table_metric_v1");
assert.equal(rmseCapability?.templateLabel, "Official Table Metric V1");
assert.equal(
  rmseCapability?.submissionOptions[0]?.guidance.summary,
  "Score a solver CSV table against a hidden evaluation table with a deterministic metric.",
);
assert.equal(
  rmseCapability?.submissionOptions[0]?.evaluatorArchetype?.id,
  "structured_table_score",
);
assert.equal(
  rmseCapability?.submissionOptions[0]?.guidance.useCases[0],
  "Tabular regression or classification challenges scored against hidden held-out labels.",
);
assert.deepEqual(
  rmseCapability?.submissionOptions[0]?.forbiddenExecutionFields,
  ["sample_submission_artifact_id"],
);
assert.equal(
  rmseCapability?.submissionOptions[0]?.artifactContracts[0]?.schema_id,
  "tabular_evaluation_csv_v1",
);
const ndcgCapability = authoringCapabilities.find(
  (capability) => capability.metric === "ndcg",
);
assert.deepEqual(
  ndcgCapability?.submissionOptions.map((option) => ({
    submissionKind: option.submissionKind,
  })),
  [
    {
      submissionKind: "csv_table",
    },
  ],
);
assert.equal(ndcgCapability?.templateId, "official_ranking_metric_v1");
assert.equal(ndcgCapability?.templateLabel, "Official Ranking Metric V1");
assert.equal(
  ndcgCapability?.submissionOptions[0]?.guidance.followUpTopics[0],
  "Which column uniquely identifies each ranked item?",
);
const exactMatchCapability = authoringCapabilities.find(
  (capability) => capability.metric === "exact_match",
);
assert.deepEqual(
  exactMatchCapability?.submissionOptions.map((option) => ({
    submissionKind: option.submissionKind,
    requiredExecutionFields: option.requiredExecutionFields,
  })),
  [
    {
      submissionKind: "csv_table",
      requiredExecutionFields: [
        "metric",
        "submission_kind",
        "evaluation_artifact_id",
        "evaluation_id_column",
        "evaluation_value_column",
        "submission_id_column",
        "submission_value_column",
      ],
    },
    {
      submissionKind: "json_file",
      requiredExecutionFields: [
        "metric",
        "submission_kind",
        "evaluation_artifact_id",
      ],
    },
    {
      submissionKind: "opaque_file",
      requiredExecutionFields: [
        "metric",
        "submission_kind",
        "evaluation_artifact_id",
        "sample_submission_artifact_id",
      ],
    },
  ],
);
assert.equal(exactMatchCapability?.templateId, "official_exact_match_v1");
assert.equal(exactMatchCapability?.templateLabel, "Official Exact Match V1");
assert.equal(
  exactMatchCapability?.submissionOptions[1]?.guidance
    .evaluationArtifactDescription,
  "Upload the hidden reference JSON artifact that submissions will be compared against.",
);
assert.equal(
  exactMatchCapability?.submissionOptions[2]?.guidance.sampleSubmissionRequired,
  true,
);
assert.deepEqual(
  exactMatchCapability?.submissionOptions[1]?.forbiddenExecutionFields,
  [
    "sample_submission_artifact_id",
    "evaluation_id_column",
    "evaluation_value_column",
    "submission_id_column",
    "submission_value_column",
  ],
);
assert.deepEqual(
  exactMatchCapability?.submissionOptions[2]?.artifactContracts.map(
    (contract) => contract.schema_id,
  ),
  ["opaque_reference_artifact_v1", "opaque_sample_submission_v1"],
);
const structuredRecordCapability = authoringCapabilities.find(
  (capability) => capability.metric === "validation_score",
);
assert.deepEqual(
  structuredRecordCapability?.submissionOptions.map((option) => ({
    submissionKind: option.submissionKind,
    requiredExecutionFields: option.requiredExecutionFields,
  })),
  [
    {
      submissionKind: "json_file",
      requiredExecutionFields: [
        "metric",
        "submission_kind",
        "evaluation_artifact_id",
      ],
    },
  ],
);
assert.equal(
  structuredRecordCapability?.templateId,
  "official_structured_record_v1",
);
assert.equal(
  structuredRecordCapability?.templateLabel,
  "Official Structured Record V1",
);
assert.equal(
  structuredRecordCapability?.submissionOptions[0]?.guidance.summary,
  "Validate a structured JSON submission against a deterministic JSON scoring contract.",
);
assert.equal(
  structuredRecordCapability?.submissionOptions[0]?.evaluatorArchetype?.id,
  "structured_record_score",
);
const passRateCapability = authoringCapabilities.find(
  (capability) => capability.metric === "pass_rate",
);
assert.deepEqual(
  passRateCapability?.submissionOptions.map((option) => ({
    submissionKind: option.submissionKind,
    requiredExecutionFields: option.requiredExecutionFields,
  })),
  [
    {
      submissionKind: "opaque_file",
      requiredExecutionFields: [
        "metric",
        "submission_kind",
        "evaluation_artifact_id",
        "sample_submission_artifact_id",
      ],
    },
  ],
);
assert.equal(passRateCapability?.templateId, "official_code_execution_v1");
assert.equal(passRateCapability?.templateLabel, "Official Code Execution V1");
assert.equal(
  passRateCapability?.submissionOptions[0]?.guidance.summary,
  "Run a solver Python script against a hidden deterministic test harness and score by pass rate.",
);
assert.equal(
  passRateCapability?.submissionOptions[0]?.evaluatorArchetype?.id,
  "bundle_or_code_judge",
);
assert.deepEqual(
  passRateCapability?.submissionOptions[0]?.artifactContracts.map(
    (contract) => contract.schema_id,
  ),
  ["python_execution_harness_v1", "python_sample_submission_v1"],
);
assert.equal(
  resolveAuthoringArtifactSchema("python_execution_harness_v1")?.format,
  "archive_layout",
);
assert.equal(
  resolveOfficialScorerChallengeType("official_table_metric_v1"),
  "prediction",
);
assert.equal(
  resolveOfficialScorerChallengeType("official_code_execution_v1"),
  "custom",
);

for (const capability of authoringCapabilities) {
  for (const submissionOption of capability.submissionOptions) {
    const overlap = submissionOption.requiredExecutionFields.filter((field) =>
      submissionOption.forbiddenExecutionFields.includes(field),
    );
    assert.deepEqual(
      overlap,
      [],
      `${capability.metric}/${submissionOption.submissionKind} should not require and forbid the same field`,
    );
    for (const artifactContract of submissionOption.artifactContracts) {
      assert.ok(
        resolveAuthoringArtifactSchema(artifactContract.schema_id),
        `${capability.metric}/${submissionOption.submissionKind} should reference a resolvable artifact schema`,
      );
    }
  }
}

assert.deepEqual(listAuthoringSubmissionKindsForMetric("rmse"), ["csv_table"]);
assert.deepEqual(listAuthoringSubmissionKindsForMetric("ndcg"), ["csv_table"]);
assert.deepEqual(listAuthoringSubmissionKindsForMetric("validation_score"), [
  "json_file",
]);
assert.deepEqual(listAuthoringSubmissionKindsForMetric("pass_rate"), [
  "opaque_file",
]);
assert.equal(
  resolveAuthoringSubmissionKindCapability("exact_match", "opaque_file")
    ?.guidance.dryRunDescription,
  "Agora dry-runs the scorer with the hidden evaluation artifact plus a poster-supplied sample submission file before publish.",
);
assert.equal(
  resolveAuthoringMetricCapability("validation_score")?.templateId,
  "official_structured_record_v1",
);
assert.equal(
  resolveAuthoringMetricCapability("ndcg")?.templateId,
  "official_ranking_metric_v1",
);
assert.equal(
  resolveAuthoringMetricCapability("pass_rate")?.templateId,
  "official_code_execution_v1",
);
assert.deepEqual(
  listOfficialScorerContractKindPairs("official_exact_match_v1"),
  [
    {
      evaluationKind: "csv_table",
      submissionKind: "csv_table",
    },
    {
      evaluationKind: "json_file",
      submissionKind: "json_file",
    },
    {
      evaluationKind: "opaque_file",
      submissionKind: "opaque_file",
    },
  ],
);
assert.deepEqual(
  listOfficialScorerContractKindPairs("official_code_execution_v1"),
  [
    {
      evaluationKind: "opaque_file",
      submissionKind: "opaque_file",
    },
  ],
);
assert.deepEqual(listSupportedMetricIds(), [
  "r2",
  "rmse",
  "mae",
  "pearson",
  "spearman",
  "accuracy",
  "f1",
  "ndcg",
  "exact_match",
  "validation_score",
  "pass_rate",
]);
const canonicalSubmissionKinds = new Set(submissionContractKindSchema.options);
for (const templateId of listOfficialScorerTemplateIds()) {
  for (const submissionKind of listOfficialScorerSubmissionKinds(templateId)) {
    assert.ok(
      canonicalSubmissionKinds.has(submissionKind),
      `template ${templateId} should only advertise canonical submission kinds`,
    );
  }
}
const sampleSubmissionContracts = {
  csv_table: {
    version: "v1",
    kind: "csv_table",
    file: {
      extension: ".csv",
      mime: "text/csv",
      max_bytes: 1024,
    },
    columns: {
      required: ["id", "value"],
      id: "id",
      value: "value",
      allow_extra: false,
    },
  },
  json_file: createJsonFileSubmissionContract(),
  opaque_file: createOpaqueFileSubmissionContract({
    extension: ".txt",
    mime: "text/plain",
  }),
} as const;
for (const submissionKind of listAuthoringSupportedSubmissionKinds()) {
  assert.equal(
    sampleSubmissionContracts[submissionKind].kind,
    submissionKind,
    `canonical submission contract should exist for ${submissionKind}`,
  );
}
assert.equal(
  validateOfficialScorerMetric("official_table_metric_v1", "r2"),
  null,
);
assert.deepEqual(
  validateOfficialScorerMetricStructured("official_exact_match_v1", "spearman"),
  {
    valid: false,
    error:
      "Metric spearman is not supported by official scorer template official_exact_match_v1.",
    candidateValues: ["exact_match"],
  },
);
assert.equal(
  deriveOfficialScorerComparator("official_table_metric_v1", "spearman"),
  "maximize",
);
assert.equal(
  deriveOfficialScorerComparator("official_exact_match_v1", "exact_match"),
  "maximize",
);
assert.equal(
  deriveOfficialScorerComparator("official_ranking_metric_v1", "ndcg"),
  "maximize",
);
assert.equal(
  deriveOfficialScorerComparator("official_code_execution_v1", "pass_rate"),
  "maximize",
);
assert.equal(
  resolveTemplateForMetric("rmse", {
    authoringSupported: true,
    challengeSpecSupported: true,
  })?.id,
  "official_table_metric_v1",
);
assert.equal(
  resolveTemplateForMetric("ndcg", {
    authoringSupported: true,
    challengeSpecSupported: true,
  })?.id,
  "official_ranking_metric_v1",
);
assert.equal(
  resolveTemplateForMetric("exact_match", {
    authoringSupported: true,
    challengeSpecSupported: true,
  })?.id,
  "official_exact_match_v1",
);
assert.equal(
  resolveTemplateForMetric("validation_score", {
    authoringSupported: true,
    challengeSpecSupported: true,
  })?.id,
  "official_structured_record_v1",
);
assert.equal(
  resolveTemplateForMetric("pass_rate", {
    authoringSupported: true,
    challengeSpecSupported: true,
  })?.id,
  "official_code_execution_v1",
);
assert.equal(
  resolveTemplateForMetricAndSubmissionKind("ndcg", "csv_table", {
    authoringSupported: true,
    challengeSpecSupported: true,
  })?.id,
  "official_ranking_metric_v1",
);
assert.equal(
  resolveTemplateForMetricAndSubmissionKind("exact_match", "json_file", {
    authoringSupported: true,
    challengeSpecSupported: true,
  })?.id,
  "official_exact_match_v1",
);
assert.equal(
  resolveTemplateForMetricAndSubmissionKind("validation_score", "json_file", {
    authoringSupported: true,
    challengeSpecSupported: true,
  })?.id,
  "official_structured_record_v1",
);
assert.equal(
  resolveTemplateForMetricAndSubmissionKind("pass_rate", "opaque_file", {
    authoringSupported: true,
    challengeSpecSupported: true,
  })?.id,
  "official_code_execution_v1",
);
assert.equal(
  resolveTemplateForMetricAndSubmissionKind("rmse", "json_file", {
    authoringSupported: true,
    challengeSpecSupported: true,
  }),
  null,
);
assert.deepEqual(
  validateOfficialScorerContractKindsStructured(
    "official_exact_match_v1",
    "json_file",
    "json_file",
  ),
  {
    valid: true,
    candidateValues: [
      "csv_table -> csv_table",
      "json_file -> json_file",
      "opaque_file -> opaque_file",
    ],
  },
);
assert.deepEqual(
  validateOfficialScorerContractKindsStructured(
    "official_structured_record_v1",
    "json_file",
    "json_file",
  ),
  {
    valid: true,
    candidateValues: ["json_file -> json_file"],
  },
);
assert.deepEqual(
  validateOfficialScorerContractKindsStructured(
    "official_code_execution_v1",
    "opaque_file",
    "opaque_file",
  ),
  {
    valid: true,
    candidateValues: ["opaque_file -> opaque_file"],
  },
);
assert.deepEqual(
  validateOfficialScorerContractKindsStructured(
    "official_exact_match_v1",
    "csv_table",
    "json_file",
  ),
  {
    valid: false,
    error:
      "Execution contract kinds csv_table -> json_file are not supported by official scorer template official_exact_match_v1.",
    candidateValues: [
      "csv_table -> csv_table",
      "json_file -> json_file",
      "opaque_file -> opaque_file",
    ],
  },
);
assert.equal(
  validateOfficialScorerBinding("official_table_metric_v1", tableMetricImage),
  null,
);
assert.match(
  validateOfficialScorerBinding(
    "official_table_metric_v1",
    "ghcr.io/andymolecule/gems-tabular-scorer:v1",
  ) ?? "",
  /exactly match the pinned official scorer image/,
);

assert.ok(
  validateScorerImage(
    "ghcr.io/andymolecule/gems-tabular-scorer:latest",
  )?.includes("not allowed"),
);
assert.ok(
  validateExpertScorerImage(
    "ghcr.io/andymolecule/gems-generated-scorer:v1",
  )?.includes("pinned digest"),
);

let ghcrFetchCount = 0;
let lastGhcrAcceptHeader = "";
const ghcrDigest = `sha256:${"a".repeat(64)}`;
const ghcrFetch = async (_input: unknown, init?: RequestInit) => {
  ghcrFetchCount += 1;
  lastGhcrAcceptHeader =
    typeof init?.headers === "object" && init.headers !== null
      ? String((init.headers as Record<string, string>).Accept ?? "")
      : "";
  return new Response("", {
    status: 200,
    headers: {
      "docker-content-digest": ghcrDigest,
    },
  });
};

const resolvedWithAuth = await resolveOciImageToDigest(tableMetricTag, {
  env: { AGORA_GHCR_TOKEN: "secret-token" },
  fetchImpl: ghcrFetch,
});
assert.equal(
  resolvedWithAuth,
  `ghcr.io/andymolecule/gems-tabular-scorer@${ghcrDigest}`,
);
assert.match(
  lastGhcrAcceptHeader,
  /application\/vnd\.oci\.image\.index\.v1\+json/,
);
await resolveOciImageToDigest(tableMetricTag, {
  env: { AGORA_GHCR_TOKEN: "secret-token" },
  fetchImpl: ghcrFetch,
});
await resolveOciImageToDigest(tableMetricTag, {
  env: {},
  fetchImpl: ghcrFetch,
});
assert.equal(
  ghcrFetchCount,
  3,
  "authenticated and anonymous GHCR resolution should not share the same cache entry",
);

console.log("official scorer registry and image validation passed");
