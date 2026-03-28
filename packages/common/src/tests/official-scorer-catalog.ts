import assert from "node:assert/strict";
import {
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
  listOfficialScorerTemplateIds,
  listSupportedMetricIds,
  resolveOciImageToDigest,
  resolveOfficialScorerImage,
  resolveOfficialScorerImageTag,
  resolveOfficialScorerLimits,
  resolveOfficialScorerMount,
  resolveAuthoringSubmissionKindCapability,
  resolveTemplateForMetric,
  resolveTemplateForMetricAndSubmissionKind,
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
  "ghcr.io/andymolecule/gems-tabular-scorer:sha-d7f82f1065efa6e22db6a06c0621d59af738681f",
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
assert.ok(
  resolveOfficialScorerLimits("official_table_metric_v1"),
  "official table template should define runner limits",
);
assert.deepEqual(listOfficialScorerTemplateIds(), [
  "official_table_metric_v1",
  "official_ranking_metric_v1",
  "official_exact_match_v1",
  "official_structured_record_v1",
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
    templateId: option.templateId,
    submissionKind: option.submissionKind,
    requiredExecutionFields: option.requiredExecutionFields,
  })),
  [
    {
      templateId: "official_table_metric_v1",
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
const ndcgCapability = authoringCapabilities.find(
  (capability) => capability.metric === "ndcg",
);
assert.deepEqual(
  ndcgCapability?.submissionOptions.map((option) => ({
    templateId: option.templateId,
    templateLabel: option.templateLabel,
    submissionKind: option.submissionKind,
  })),
  [
    {
      templateId: "official_ranking_metric_v1",
      templateLabel: "Official Ranking Metric V1",
      submissionKind: "csv_table",
    },
  ],
);
assert.equal(
  ndcgCapability?.submissionOptions[0]?.guidance.followUpTopics[0],
  "Which column uniquely identifies each ranked item?",
);
const exactMatchCapability = authoringCapabilities.find(
  (capability) => capability.metric === "exact_match",
);
assert.deepEqual(
  exactMatchCapability?.submissionOptions.map((option) => ({
    templateId: option.templateId,
    submissionKind: option.submissionKind,
    requiredExecutionFields: option.requiredExecutionFields,
  })),
  [
    {
      templateId: "official_exact_match_v1",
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
      templateId: "official_exact_match_v1",
      submissionKind: "json_file",
      requiredExecutionFields: [
        "metric",
        "submission_kind",
        "evaluation_artifact_id",
      ],
    },
    {
      templateId: "official_exact_match_v1",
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
assert.equal(
  exactMatchCapability?.submissionOptions[1]?.guidance.evaluationArtifactDescription,
  "Upload the hidden reference JSON artifact that submissions will be compared against.",
);
assert.equal(
  exactMatchCapability?.submissionOptions[2]?.guidance.sampleSubmissionRequired,
  true,
);
const structuredRecordCapability = authoringCapabilities.find(
  (capability) => capability.metric === "validation_score",
);
assert.deepEqual(
  structuredRecordCapability?.submissionOptions.map((option) => ({
    templateId: option.templateId,
    templateLabel: option.templateLabel,
    submissionKind: option.submissionKind,
    requiredExecutionFields: option.requiredExecutionFields,
  })),
  [
    {
      templateId: "official_structured_record_v1",
      templateLabel: "Official Structured Record V1",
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
  structuredRecordCapability?.submissionOptions[0]?.guidance.summary,
  "Validate a structured JSON submission against a deterministic JSON scoring contract.",
);
assert.equal(
  structuredRecordCapability?.submissionOptions[0]?.evaluatorArchetype?.id,
  "structured_record_score",
);
assert.deepEqual(listAuthoringSubmissionKindsForMetric("rmse"), ["csv_table"]);
assert.deepEqual(listAuthoringSubmissionKindsForMetric("ndcg"), ["csv_table"]);
assert.deepEqual(listAuthoringSubmissionKindsForMetric("validation_score"), [
  "json_file",
]);
assert.equal(
  resolveAuthoringSubmissionKindCapability("exact_match", "opaque_file")
    ?.guidance.dryRunDescription,
  "Agora dry-runs the scorer with the hidden evaluation artifact plus a poster-supplied sample submission file before publish.",
);
assert.equal(
  resolveAuthoringSubmissionKindCapability("validation_score", "json_file")
    ?.templateId,
  "official_structured_record_v1",
);
assert.equal(
  resolveAuthoringSubmissionKindCapability("ndcg", "csv_table")?.templateId,
  "official_ranking_metric_v1",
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
]);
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
  resolveTemplateForMetricAndSubmissionKind(
    "validation_score",
    "json_file",
    {
      authoringSupported: true,
      challengeSpecSupported: true,
    },
  )?.id,
  "official_structured_record_v1",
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
