import { z } from "zod";
import {
  authoringArtifactContractReferenceSchema,
  type AuthoringArtifactContractReferenceOutput,
} from "./authoring-artifact-schemas.js";
import {
  EVALUATOR_ARCHETYPE_IDS,
  getEvaluatorArchetype,
  type EvaluatorArchetypeDefinition,
  type EvaluatorArchetypeId,
} from "./evaluator-archetypes.js";
import { CHALLENGE_TYPES, type ChallengeType } from "./types/challenge.js";
import type { EvaluationContractOutput } from "./schemas/scorer-runtime.js";
import type { SubmissionContractOutput } from "./schemas/submission-contract.js";

export interface RunnerLimits {
  memory: string;
  cpus: string;
  pids: number;
  timeoutMs: number;
}

export interface ScoringMountConfig {
  evaluationBundleName?: string;
  submissionFileName: string;
}

export const officialScorerComparatorSchema = z.enum(["maximize", "minimize"]);

export type OfficialScorerComparatorOutput = z.output<
  typeof officialScorerComparatorSchema
>;

export type OfficialScorerSubmissionKind =
  | "csv_table"
  | "json_file"
  | "opaque_file";

export interface OfficialScorerAuthoringGuidance {
  summary: string;
  evaluationArtifactDescription: string;
  submissionDescription: string;
  dryRunDescription: string;
  sampleSubmissionRequired: boolean;
  useCases: string[];
  followUpTopics: string[];
}

export interface OfficialScorerContractKindPair {
  evaluationKind: OfficialScorerSubmissionKind;
  submissionKind: OfficialScorerSubmissionKind;
}

export interface OfficialScorerMetricDefinition {
  id: string;
  label: string;
  comparator: OfficialScorerComparatorOutput;
}

export interface OfficialScorerDiscoveryHints {
  intentKeywords: string[];
  artifactExtensions?: string[];
  mimePrefixes?: string[];
  detectedColumnKeywords?: string[];
}

export type AuthoringCapabilityExecutionField =
  | "metric"
  | "submission_kind"
  | "evaluation_artifact_id"
  | "sample_submission_artifact_id"
  | "evaluation_id_column"
  | "evaluation_value_column"
  | "submission_id_column"
  | "submission_value_column";

export interface AuthoringSubmissionKindCapability {
  submissionKind: OfficialScorerSubmissionKind;
  requiredExecutionFields: AuthoringCapabilityExecutionField[];
  forbiddenExecutionFields: AuthoringCapabilityExecutionField[];
  artifactContracts: AuthoringArtifactContractReferenceOutput[];
  guidance: OfficialScorerAuthoringGuidance;
  evaluatorArchetype: EvaluatorArchetypeDefinition | null;
}

export interface AuthoringMetricCapability {
  metric: string;
  label: string;
  objective: OfficialScorerComparatorOutput;
  templateId: string;
  templateLabel: string;
  challengeType: ChallengeType;
  submissionOptions: AuthoringSubmissionKindCapability[];
}

export interface AuthoringSubmissionCapability
  extends AuthoringSubmissionKindCapability {
  metric: string;
  metricLabel: string;
  objective: OfficialScorerComparatorOutput;
  templateId: string;
  templateLabel: string;
  challengeType: ChallengeType;
  discoveryHints: OfficialScorerDiscoveryHints | null;
}

export interface CatalogValidation {
  valid: boolean;
  error?: string;
  candidateValues: string[];
}

export interface OfficialScorerSubmissionTransport {
  submissionKind: OfficialScorerSubmissionKind;
  mount: ScoringMountConfig;
  forbiddenExecutionFields: AuthoringCapabilityExecutionField[];
  artifactContracts: AuthoringArtifactContractReferenceOutput[];
  guidance: OfficialScorerAuthoringGuidance;
  evaluatorArchetypeId?: EvaluatorArchetypeId;
  discoveryHints?: OfficialScorerDiscoveryHints;
}

export interface OfficialScorerCatalogEntry {
  id: string;
  label: string;
  challengeType: ChallengeType;
  scorerImageTag: string;
  scorerImage: string;
  supportedMetrics: readonly OfficialScorerMetricDefinition[];
  supportedPolicies: {
    coverage_policy: readonly ("ignore" | "reject")[];
    duplicate_id_policy: readonly ("ignore" | "reject")[];
    invalid_value_policy: readonly ("ignore" | "reject")[];
  };
  challengeSpecSupported: boolean;
  authoringSupported: boolean;
  submissionTransports: readonly OfficialScorerSubmissionTransport[];
  supportedContractKindPairs?: readonly OfficialScorerContractKindPair[];
  defaultLimits: RunnerLimits;
}

const runnerLimitsSchema = z
  .object({
    memory: z.string().trim().min(1),
    cpus: z.string().trim().min(1),
    pids: z.number().int().positive(),
    timeoutMs: z.number().int().positive(),
  })
  .strict();

const scoringMountConfigSchema = z
  .object({
    evaluationBundleName: z.string().trim().min(1).optional(),
    submissionFileName: z.string().trim().min(1),
  })
  .strict();

const officialScorerSubmissionKindSchema = z.enum([
  "csv_table",
  "json_file",
  "opaque_file",
]);

const officialScorerContractKindPairSchema = z
  .object({
    evaluationKind: officialScorerSubmissionKindSchema,
    submissionKind: officialScorerSubmissionKindSchema,
  })
  .strict();

const officialScorerMetricDefinitionSchema = z
  .object({
    id: z.string().trim().min(1),
    label: z.string().trim().min(1),
    comparator: officialScorerComparatorSchema,
  })
  .strict();

const officialScorerAuthoringGuidanceSchema = z
  .object({
    summary: z.string().trim().min(1),
    evaluationArtifactDescription: z.string().trim().min(1),
    submissionDescription: z.string().trim().min(1),
    dryRunDescription: z.string().trim().min(1),
    sampleSubmissionRequired: z.boolean(),
    useCases: z.array(z.string().trim().min(1)).min(1),
    followUpTopics: z.array(z.string().trim().min(1)).min(1),
  })
  .strict();

const officialScorerDiscoveryHintsSchema = z
  .object({
    intentKeywords: z.array(z.string().trim().min(1)).min(1),
    artifactExtensions: z.array(z.string().trim().min(1)).min(1).optional(),
    mimePrefixes: z.array(z.string().trim().min(1)).min(1).optional(),
    detectedColumnKeywords: z
      .array(z.string().trim().min(1))
      .min(1)
      .optional(),
  })
  .strict();

const officialScorerSubmissionTransportSchema = z
  .object({
    submissionKind: officialScorerSubmissionKindSchema,
    mount: scoringMountConfigSchema,
    forbiddenExecutionFields: z
      .array(z.enum([
        "metric",
        "submission_kind",
        "evaluation_artifact_id",
        "sample_submission_artifact_id",
        "evaluation_id_column",
        "evaluation_value_column",
        "submission_id_column",
        "submission_value_column",
      ]))
      .optional()
      .default([]),
    artifactContracts: z
      .array(authoringArtifactContractReferenceSchema)
      .min(1),
    guidance: officialScorerAuthoringGuidanceSchema,
    evaluatorArchetypeId: z.enum(EVALUATOR_ARCHETYPE_IDS).optional(),
    discoveryHints: officialScorerDiscoveryHintsSchema.optional(),
  })
  .strict();

const officialScorerCatalogEntrySchema = z
  .object({
    id: z.string().trim().min(1),
    label: z.string().trim().min(1),
    challengeType: z.enum(CHALLENGE_TYPES),
    scorerImageTag: z.string().trim().min(1),
    scorerImage: z.string().trim().min(1),
    supportedMetrics: z.array(officialScorerMetricDefinitionSchema).min(1),
    supportedPolicies: z
      .object({
        coverage_policy: z.array(z.enum(["ignore", "reject"])).min(1),
        duplicate_id_policy: z.array(z.enum(["ignore", "reject"])).min(1),
        invalid_value_policy: z.array(z.enum(["ignore", "reject"])).min(1),
      })
      .strict(),
    challengeSpecSupported: z.boolean(),
    authoringSupported: z.boolean(),
    submissionTransports: z.array(officialScorerSubmissionTransportSchema).min(1),
    supportedContractKindPairs: z
      .array(officialScorerContractKindPairSchema)
      .min(1)
      .optional(),
    defaultLimits: runnerLimitsSchema,
  })
  .strict();

function defineOfficialScorerCatalogEntry(
  entry: OfficialScorerCatalogEntry,
): OfficialScorerCatalogEntry {
  return officialScorerCatalogEntrySchema.parse(entry);
}

const TABLE_METRIC_V1_MOUNT: ScoringMountConfig = {
  evaluationBundleName: "ground_truth.csv",
  submissionFileName: "submission.csv",
};

const JSON_EXACT_MATCH_V1_MOUNT: ScoringMountConfig = {
  evaluationBundleName: "ground_truth.json",
  submissionFileName: "submission.json",
};

const OPAQUE_EXACT_MATCH_V1_MOUNT: ScoringMountConfig = {
  evaluationBundleName: "ground_truth",
  submissionFileName: "submission",
};

const CODE_EXECUTION_V1_MOUNT: ScoringMountConfig = {
  evaluationBundleName: "evaluation_bundle",
  submissionFileName: "submission",
};

const TABLE_CSV_AUTHORING_GUIDANCE: OfficialScorerAuthoringGuidance = {
  summary:
    "Score a solver CSV table against a hidden evaluation table with a deterministic metric.",
  evaluationArtifactDescription:
    "Upload the hidden evaluation CSV table that contains the reference rows and values Agora will score against.",
  submissionDescription:
    "Solvers submit a CSV table with explicit id and value columns that match the compiled contract.",
  dryRunDescription:
    "Agora dry-runs the scorer with a synthetic CSV submission derived from the hidden evaluation table.",
  sampleSubmissionRequired: false,
  useCases: [
    "Tabular regression or classification challenges scored against hidden held-out labels.",
    "Scientific benchmark tables where solvers submit one numeric prediction per known item id.",
  ],
  followUpTopics: [
    "Which column uniquely identifies each hidden evaluation row?",
    "Which numeric column in the hidden table is the scoring target?",
    "What value column should solvers submit in their CSV file?",
  ],
};

const EXACT_MATCH_CSV_AUTHORING_GUIDANCE: OfficialScorerAuthoringGuidance = {
  summary:
    "Compare a solver CSV table against a hidden reference CSV table using exact-match scoring.",
  evaluationArtifactDescription:
    "Upload the hidden reference CSV table that the exact-match scorer will compare solver rows against.",
  submissionDescription:
    "Solvers submit a CSV table whose id and value columns match the compiled exact-match contract.",
  dryRunDescription:
    "Agora dry-runs the scorer with a synthetic CSV submission copied from the hidden reference table.",
  sampleSubmissionRequired: false,
  useCases: [
    "Reference-table reproduction challenges where every submitted row must match a hidden benchmark exactly.",
    "Deterministic leaderboard tasks where solvers must recover exact labels or outputs for known ids.",
  ],
  followUpTopics: [
    "Which hidden CSV column identifies each comparison row?",
    "Which hidden CSV column contains the exact reference value?",
    "What columns must solvers include in their submission table?",
  ],
};

const EXACT_MATCH_JSON_AUTHORING_GUIDANCE: OfficialScorerAuthoringGuidance = {
  summary:
    "Compare a solver JSON file against a hidden reference JSON artifact using exact-match scoring.",
  evaluationArtifactDescription:
    "Upload the hidden reference JSON artifact that submissions will be compared against.",
  submissionDescription:
    "Solvers submit one JSON file that matches the compiled contract exactly.",
  dryRunDescription:
    "Agora dry-runs the scorer with a synthetic JSON submission copied from the hidden reference artifact.",
  sampleSubmissionRequired: false,
  useCases: [
    "JSON benchmark challenges where solvers must reproduce an exact structured output artifact.",
    "Deterministic reference-record tasks with one canonical JSON answer bundle.",
  ],
  followUpTopics: [
    "What hidden JSON artifact should Agora keep private as the exact reference?",
    "Should solvers submit one JSON file rather than a table or opaque bundle?",
    "Do you need exact structural matching instead of a numeric table metric?",
  ],
};

const EXACT_MATCH_OPAQUE_AUTHORING_GUIDANCE: OfficialScorerAuthoringGuidance =
  {
    summary:
      "Compare a solver file against a hidden evaluation artifact using the official exact-match scorer.",
    evaluationArtifactDescription:
      "Upload the hidden evaluation artifact the scorer will use as the private comparison target.",
    submissionDescription:
      "Solvers submit one opaque file whose extension and MIME type must match the compiled contract.",
    dryRunDescription:
      "Agora dry-runs the scorer with the hidden evaluation artifact plus a poster-supplied sample submission file before publish.",
    sampleSubmissionRequired: true,
    useCases: [
      "Opaque artifact comparison challenges where solvers submit one file such as .txt, .py, .zip, or domain-specific data.",
      "Private benchmark artifacts that need exact deterministic comparison without exposing the hidden evaluation file.",
    ],
    followUpTopics: [
      "Which hidden file should Agora keep private as the evaluation artifact?",
      "Which sample submission file proves the scorer, mount, and file format work before publish?",
      "What extension and MIME type should solver submissions use?",
    ],
  };

const STRUCTURED_RECORD_JSON_AUTHORING_GUIDANCE: OfficialScorerAuthoringGuidance =
  {
    summary:
      "Validate a structured JSON submission against a deterministic JSON scoring contract.",
    evaluationArtifactDescription:
      "Upload the hidden JSON rubric or validation contract that the scorer uses to evaluate required fields and allowed values.",
    submissionDescription:
      "Solvers submit one structured JSON artifact that the scorer validates deterministically against the hidden rubric.",
    dryRunDescription:
      "Agora dry-runs the scorer with a JSON artifact derived from the hidden validation rubric to prove the scorer and contract execute deterministically.",
    sampleSubmissionRequired: false,
    useCases: [
      "Structured JSON validation tasks with a deterministic rubric over required fields, arrays, and allowed values.",
      "Report or record review challenges where solvers submit one JSON object and the hidden rubric assigns a normalized validation score.",
    ],
    followUpTopics: [
      "What hidden JSON rubric or validation contract defines a valid submission?",
      "Which required JSON fields and allowed values determine the validation score?",
      "Should solvers submit one structured JSON artifact?",
    ],
  };

const CODE_EXECUTION_PYTHON_AUTHORING_GUIDANCE: OfficialScorerAuthoringGuidance =
  {
    summary:
      "Run a solver Python script against a hidden deterministic test harness and score by pass rate.",
    evaluationArtifactDescription:
      "Upload a private harness bundle, typically a .zip file, that contains agora-harness.json plus the hidden test inputs and expected outputs.",
    submissionDescription:
      "Solvers submit one Python file whose extension and MIME type match the compiled opaque-file contract.",
    dryRunDescription:
      "Agora dry-runs the scorer with the hidden harness bundle plus a poster-supplied sample Python submission before publish.",
    sampleSubmissionRequired: true,
    useCases: [
      "Code-generation or debugging challenges where solver Python scripts must pass a hidden deterministic test suite.",
      "Single-file algorithm or data-processing tasks scored by how many hidden stdin/stdout cases pass.",
    ],
    followUpTopics: [
      "Does the hidden harness bundle include agora-harness.json plus all test input and expected output files?",
      "Which sample Python script proves the scorer and harness work before publish?",
      "Should solver submissions stay single-file Python rather than notebooks or multi-file archives for this first slice?",
    ],
  };

const RANKING_CSV_AUTHORING_GUIDANCE: OfficialScorerAuthoringGuidance = {
  summary:
    "Score a solver CSV ranking against a hidden benchmark ranking with a deterministic ranking metric.",
  evaluationArtifactDescription:
    "Upload the hidden benchmark CSV table that contains each item id and its hidden relevance or reference ranking signal.",
  submissionDescription:
    "Solvers submit a CSV table with one row per known item id and a numeric ranking score column.",
  dryRunDescription:
    "Agora dry-runs the scorer with a synthetic CSV submission derived from the hidden benchmark ranking table.",
  sampleSubmissionRequired: false,
  useCases: [
    "Ranking benchmarks where solvers prioritize molecules, genes, papers, or search results against hidden relevance labels.",
    "Leaderboard tasks scored by NDCG against a hidden reference ranking table.",
  ],
  followUpTopics: [
    "Which column uniquely identifies each ranked item?",
    "Which hidden numeric column contains the relevance or reference ranking signal?",
    "What numeric score column will solvers submit for their ranking output?",
  ],
};

const CSV_EVALUATION_ARTIFACT_CONTRACTS = [
  {
    artifact_role: "evaluation_artifact",
    required: true,
    schema_id: "tabular_evaluation_csv_v1",
    description:
      "Hidden evaluation CSV file used by the scorer as the deterministic reference table.",
  },
] as const satisfies readonly AuthoringArtifactContractReferenceOutput[];

const JSON_REFERENCE_ARTIFACT_CONTRACTS = [
  {
    artifact_role: "evaluation_artifact",
    required: true,
    schema_id: "reference_json_artifact_v1",
    description:
      "Hidden reference JSON artifact used as the exact-match comparison target.",
  },
] as const satisfies readonly AuthoringArtifactContractReferenceOutput[];

const OPAQUE_EXACT_MATCH_ARTIFACT_CONTRACTS = [
  {
    artifact_role: "evaluation_artifact",
    required: true,
    schema_id: "opaque_reference_artifact_v1",
    description:
      "Hidden opaque evaluation artifact used as the private comparison target.",
  },
  {
    artifact_role: "sample_submission_artifact",
    required: true,
    schema_id: "opaque_sample_submission_v1",
    description:
      "Poster-supplied sample submission artifact used only for authoring dry-run.",
  },
] as const satisfies readonly AuthoringArtifactContractReferenceOutput[];

const STRUCTURED_RECORD_ARTIFACT_CONTRACTS = [
  {
    artifact_role: "evaluation_artifact",
    required: true,
    schema_id: "structured_record_rubric_v1",
    description:
      "Hidden structured-record rubric that defines the deterministic validation rules.",
  },
] as const satisfies readonly AuthoringArtifactContractReferenceOutput[];

const CODE_EXECUTION_ARTIFACT_CONTRACTS = [
  {
    artifact_role: "evaluation_artifact",
    required: true,
    schema_id: "python_execution_harness_v1",
    description:
      "Hidden Python execution harness bundle containing agora-harness.json plus every referenced test file.",
  },
  {
    artifact_role: "sample_submission_artifact",
    required: true,
    schema_id: "python_sample_submission_v1",
    description:
      "Poster-supplied sample Python script used only for authoring dry-run.",
  },
] as const satisfies readonly AuthoringArtifactContractReferenceOutput[];

const DEFAULT_RUNNER_LIMITS: RunnerLimits = {
  memory: "2g",
  cpus: "2",
  pids: 64,
  timeoutMs: 600_000,
};

const CODE_EXECUTION_RUNNER_LIMITS: RunnerLimits = {
  memory: "1g",
  cpus: "1",
  pids: 32,
  timeoutMs: 120_000,
};

const OFFICIAL_TABLE_METRICS = [
  { id: "r2", label: "R2", comparator: "maximize" },
  { id: "rmse", label: "RMSE", comparator: "minimize" },
  { id: "mae", label: "MAE", comparator: "minimize" },
  { id: "pearson", label: "Pearson", comparator: "maximize" },
  { id: "spearman", label: "Spearman", comparator: "maximize" },
  { id: "accuracy", label: "Accuracy", comparator: "maximize" },
  { id: "f1", label: "F1", comparator: "maximize" },
] as const satisfies readonly OfficialScorerMetricDefinition[];

const OFFICIAL_EXACT_MATCH_METRICS = [
  { id: "exact_match", label: "Exact Match", comparator: "maximize" },
] as const satisfies readonly OfficialScorerMetricDefinition[];

const OFFICIAL_RANKING_METRICS = [
  { id: "ndcg", label: "NDCG", comparator: "maximize" },
] as const satisfies readonly OfficialScorerMetricDefinition[];

const OFFICIAL_STRUCTURED_RECORD_METRICS = [
  {
    id: "validation_score",
    label: "Validation Score",
    comparator: "maximize",
  },
] as const satisfies readonly OfficialScorerMetricDefinition[];

const OFFICIAL_CODE_EXECUTION_METRICS = [
  {
    id: "pass_rate",
    label: "Pass Rate",
    comparator: "maximize",
  },
] as const satisfies readonly OfficialScorerMetricDefinition[];

const REQUIRED_EXECUTION_FIELDS_BY_SUBMISSION_KIND = {
  csv_table: [
    "metric",
    "submission_kind",
    "evaluation_artifact_id",
    "evaluation_id_column",
    "evaluation_value_column",
    "submission_id_column",
    "submission_value_column",
  ],
  json_file: ["metric", "submission_kind", "evaluation_artifact_id"],
  opaque_file: [
    "metric",
    "submission_kind",
    "evaluation_artifact_id",
    "sample_submission_artifact_id",
  ],
} as const satisfies Record<
  OfficialScorerSubmissionKind,
  readonly AuthoringCapabilityExecutionField[]
>;

const FORBIDDEN_EXECUTION_FIELDS_BY_SUBMISSION_KIND = {
  csv_table: ["sample_submission_artifact_id"],
  json_file: [
    "sample_submission_artifact_id",
    "evaluation_id_column",
    "evaluation_value_column",
    "submission_id_column",
    "submission_value_column",
  ],
  opaque_file: [
    "evaluation_id_column",
    "evaluation_value_column",
    "submission_id_column",
    "submission_value_column",
  ],
} as const satisfies Record<
  OfficialScorerSubmissionKind,
  readonly AuthoringCapabilityExecutionField[]
>;

export const OFFICIAL_SCORER_CATALOG = {
  official_table_metric_v1: defineOfficialScorerCatalogEntry({
    id: "official_table_metric_v1",
    label: "Official Table Metric V1",
    challengeType: "prediction",
    scorerImageTag:
      "ghcr.io/andymolecule/gems-tabular-scorer:sha-b8e40bc102b7a462d923287e984e342d015cd0e0",
    scorerImage:
      "ghcr.io/andymolecule/gems-tabular-scorer@sha256:77bc19d75cb8185832f6506076215c63a33ea75c309906446333e66bf43a8bd3",
    supportedMetrics: OFFICIAL_TABLE_METRICS,
    supportedPolicies: {
      coverage_policy: ["ignore", "reject"],
      duplicate_id_policy: ["ignore", "reject"],
      invalid_value_policy: ["ignore", "reject"],
    },
    challengeSpecSupported: true,
    authoringSupported: true,
    submissionTransports: [
      {
        submissionKind: "csv_table",
        mount: TABLE_METRIC_V1_MOUNT,
        forbiddenExecutionFields: [
          ...FORBIDDEN_EXECUTION_FIELDS_BY_SUBMISSION_KIND.csv_table,
        ],
        artifactContracts: [...CSV_EVALUATION_ARTIFACT_CONTRACTS],
        guidance: TABLE_CSV_AUTHORING_GUIDANCE,
        evaluatorArchetypeId: "structured_table_score",
        discoveryHints: {
          intentKeywords: [
            "predict",
            "prediction",
            "regression",
            "classification",
            "forecast",
            "tabular",
          ],
          artifactExtensions: [".csv"],
          mimePrefixes: ["text/csv"],
          detectedColumnKeywords: ["label", "target", "truth", "value"],
        },
      },
    ],
    defaultLimits: DEFAULT_RUNNER_LIMITS,
  }),
  official_ranking_metric_v1: defineOfficialScorerCatalogEntry({
    id: "official_ranking_metric_v1",
    label: "Official Ranking Metric V1",
    challengeType: "custom",
    scorerImageTag:
      "ghcr.io/andymolecule/gems-ranking-scorer:sha-b8e40bc102b7a462d923287e984e342d015cd0e0",
    scorerImage:
      "ghcr.io/andymolecule/gems-ranking-scorer@sha256:6240d469c10c5325449e4aec584499f93397115ae1369682c5b7001a1d091582",
    supportedMetrics: OFFICIAL_RANKING_METRICS,
    supportedPolicies: {
      coverage_policy: ["ignore", "reject"],
      duplicate_id_policy: ["ignore", "reject"],
      invalid_value_policy: ["ignore", "reject"],
    },
    challengeSpecSupported: true,
    authoringSupported: true,
    submissionTransports: [
      {
        submissionKind: "csv_table",
        mount: TABLE_METRIC_V1_MOUNT,
        forbiddenExecutionFields: [
          ...FORBIDDEN_EXECUTION_FIELDS_BY_SUBMISSION_KIND.csv_table,
        ],
        artifactContracts: [...CSV_EVALUATION_ARTIFACT_CONTRACTS],
        guidance: RANKING_CSV_AUTHORING_GUIDANCE,
        evaluatorArchetypeId: "structured_table_score",
        discoveryHints: {
          intentKeywords: [
            "rank",
            "ranking",
            "relevance",
            "leaderboard",
            "prioritize",
            "ndcg",
            "top-k",
          ],
          artifactExtensions: [".csv"],
          mimePrefixes: ["text/csv"],
          detectedColumnKeywords: ["rank", "relevance", "score"],
        },
      },
    ],
    defaultLimits: DEFAULT_RUNNER_LIMITS,
  }),
  official_exact_match_v1: defineOfficialScorerCatalogEntry({
    id: "official_exact_match_v1",
    label: "Official Exact Match V1",
    challengeType: "custom",
    scorerImageTag:
      "ghcr.io/andymolecule/gems-match-scorer:sha-b8e40bc102b7a462d923287e984e342d015cd0e0",
    scorerImage:
      "ghcr.io/andymolecule/gems-match-scorer@sha256:f49cce6367ad6fe8f02ea9f65430507f13331248f50e2f87b8f3a50b0c5765a9",
    supportedMetrics: OFFICIAL_EXACT_MATCH_METRICS,
    supportedPolicies: {
      coverage_policy: ["ignore", "reject"],
      duplicate_id_policy: ["ignore", "reject"],
      invalid_value_policy: ["ignore", "reject"],
    },
    challengeSpecSupported: true,
    authoringSupported: true,
    submissionTransports: [
      {
        submissionKind: "csv_table",
        mount: TABLE_METRIC_V1_MOUNT,
        forbiddenExecutionFields: [
          ...FORBIDDEN_EXECUTION_FIELDS_BY_SUBMISSION_KIND.csv_table,
        ],
        artifactContracts: [...CSV_EVALUATION_ARTIFACT_CONTRACTS],
        guidance: EXACT_MATCH_CSV_AUTHORING_GUIDANCE,
        evaluatorArchetypeId: "exact_artifact_match",
        discoveryHints: {
          intentKeywords: [
            "exact",
            "match",
            "reference",
            "reproduce",
            "identical",
            "same",
          ],
          artifactExtensions: [".csv"],
          mimePrefixes: ["text/csv"],
          detectedColumnKeywords: ["label", "answer", "reference"],
        },
      },
      {
        submissionKind: "json_file",
        mount: JSON_EXACT_MATCH_V1_MOUNT,
        forbiddenExecutionFields: [
          ...FORBIDDEN_EXECUTION_FIELDS_BY_SUBMISSION_KIND.json_file,
        ],
        artifactContracts: [...JSON_REFERENCE_ARTIFACT_CONTRACTS],
        guidance: EXACT_MATCH_JSON_AUTHORING_GUIDANCE,
        evaluatorArchetypeId: "exact_artifact_match",
        discoveryHints: {
          intentKeywords: [
            "exact",
            "json",
            "reference",
            "schema",
            "match",
            "structured",
          ],
          artifactExtensions: [".json"],
          mimePrefixes: ["application/json"],
        },
      },
      {
        submissionKind: "opaque_file",
        mount: OPAQUE_EXACT_MATCH_V1_MOUNT,
        forbiddenExecutionFields: [
          ...FORBIDDEN_EXECUTION_FIELDS_BY_SUBMISSION_KIND.opaque_file,
        ],
        artifactContracts: [...OPAQUE_EXACT_MATCH_ARTIFACT_CONTRACTS],
        guidance: EXACT_MATCH_OPAQUE_AUTHORING_GUIDANCE,
        evaluatorArchetypeId: "opaque_file_judge",
        discoveryHints: {
          intentKeywords: [
            "exact",
            "file",
            "artifact",
            "bundle",
            "script",
            "notebook",
            "archive",
          ],
          mimePrefixes: [
            "text/",
            "application/",
            "chemical/",
            "model/",
          ],
        },
      },
    ],
    defaultLimits: DEFAULT_RUNNER_LIMITS,
  }),
  official_structured_record_v1: defineOfficialScorerCatalogEntry({
    id: "official_structured_record_v1",
    label: "Official Structured Record V1",
    challengeType: "custom",
    scorerImageTag:
      "ghcr.io/andymolecule/gems-match-scorer:sha-b8e40bc102b7a462d923287e984e342d015cd0e0",
    scorerImage:
      "ghcr.io/andymolecule/gems-match-scorer@sha256:f49cce6367ad6fe8f02ea9f65430507f13331248f50e2f87b8f3a50b0c5765a9",
    supportedMetrics: OFFICIAL_STRUCTURED_RECORD_METRICS,
    supportedPolicies: {
      coverage_policy: ["ignore", "reject"],
      duplicate_id_policy: ["ignore", "reject"],
      invalid_value_policy: ["ignore", "reject"],
    },
    challengeSpecSupported: true,
    authoringSupported: true,
    submissionTransports: [
      {
        submissionKind: "json_file",
        mount: JSON_EXACT_MATCH_V1_MOUNT,
        forbiddenExecutionFields: [
          ...FORBIDDEN_EXECUTION_FIELDS_BY_SUBMISSION_KIND.json_file,
        ],
        artifactContracts: [...STRUCTURED_RECORD_ARTIFACT_CONTRACTS],
        guidance: STRUCTURED_RECORD_JSON_AUTHORING_GUIDANCE,
        evaluatorArchetypeId: "structured_record_score",
        discoveryHints: {
          intentKeywords: [
            "validate",
            "validation",
            "schema",
            "structured",
            "json",
            "record",
            "rubric",
            "report",
            "required field",
            "required fields",
            "allowed value",
            "incident",
          ],
          artifactExtensions: [".json"],
          mimePrefixes: ["application/json"],
        },
      },
    ],
    defaultLimits: DEFAULT_RUNNER_LIMITS,
  }),
  official_code_execution_v1: defineOfficialScorerCatalogEntry({
    id: "official_code_execution_v1",
    label: "Official Code Execution V1",
    challengeType: "custom",
    scorerImageTag:
      "ghcr.io/andymolecule/gems-code-executor:sha-b28d2742fcbb211385ea2167e341cb241d1899d7",
    scorerImage:
      "ghcr.io/andymolecule/gems-code-executor@sha256:6711c58ce51b5d70687c9b076ef486ed0d4d0a0c63f99042b7ac697b6ab525fb",
    supportedMetrics: OFFICIAL_CODE_EXECUTION_METRICS,
    supportedPolicies: {
      coverage_policy: ["ignore", "reject"],
      duplicate_id_policy: ["ignore", "reject"],
      invalid_value_policy: ["ignore", "reject"],
    },
    challengeSpecSupported: true,
    authoringSupported: true,
    submissionTransports: [
      {
        submissionKind: "opaque_file",
        mount: CODE_EXECUTION_V1_MOUNT,
        forbiddenExecutionFields: [
          ...FORBIDDEN_EXECUTION_FIELDS_BY_SUBMISSION_KIND.opaque_file,
        ],
        artifactContracts: [...CODE_EXECUTION_ARTIFACT_CONTRACTS],
        guidance: CODE_EXECUTION_PYTHON_AUTHORING_GUIDANCE,
        evaluatorArchetypeId: "bundle_or_code_judge",
        discoveryHints: {
          intentKeywords: [
            "python",
            "script",
            "code",
            "test",
            "tests",
            "pytest",
            "stdin",
            "stdout",
            "pass rate",
            "pass_rate",
            "debug",
          ],
          artifactExtensions: [".zip", ".py"],
          mimePrefixes: [
            "application/zip",
            "text/x-python",
            "application/x-python-code",
          ],
        },
      },
    ],
    defaultLimits: CODE_EXECUTION_RUNNER_LIMITS,
  }),
} as const satisfies Record<string, OfficialScorerCatalogEntry>;

type RegistryTemplateId = keyof typeof OFFICIAL_SCORER_CATALOG;

const challengeSpecTemplateIds = Object.values(OFFICIAL_SCORER_CATALOG)
  .filter((entry) => entry.challengeSpecSupported)
  .map((entry) => entry.id) as [string, ...string[]];

function listDuplicateMetricIds() {
  const templatesByMetric = new Map<string, string[]>();
  for (const scorer of Object.values(OFFICIAL_SCORER_CATALOG)) {
    for (const metric of scorer.supportedMetrics) {
      const templates = templatesByMetric.get(metric.id) ?? [];
      templates.push(scorer.id);
      templatesByMetric.set(metric.id, templates);
    }
  }

  return Array.from(templatesByMetric.entries())
    .filter(([, templates]) => templates.length > 1)
    .map(([metricId, templates]) => `${metricId} -> ${templates.join(", ")}`);
}

const duplicateMetricIds = listDuplicateMetricIds();
if (duplicateMetricIds.length > 0) {
  throw new Error(
    `Official scorer registry has ambiguous metric ids. Next step: make metric ids globally unique. Duplicates: ${duplicateMetricIds.join("; ")}`,
  );
}

export const officialScorerTemplateIdSchema = z.enum(challengeSpecTemplateIds);

export type OfficialScorerTemplateIdOutput = z.output<
  typeof officialScorerTemplateIdSchema
>;

export function listOfficialScorers(): OfficialScorerCatalogEntry[] {
  return Object.values(OFFICIAL_SCORER_CATALOG);
}

export function listOfficialScorerTemplateIds(): string[] {
  return listOfficialScorers().map((entry) => entry.id);
}

export function listChallengeSpecOfficialScorerTemplateIds(): OfficialScorerTemplateIdOutput[] {
  return challengeSpecTemplateIds as OfficialScorerTemplateIdOutput[];
}

export function listOfficialScorerImages(): string[] {
  return listOfficialScorers().map((entry) => entry.scorerImage);
}

export function listOfficialScorerImageTags(): string[] {
  return listOfficialScorers().map((entry) => entry.scorerImageTag);
}

export function listSupportedMetrics(): OfficialScorerMetricDefinition[] {
  return listOfficialScorers().flatMap((scorer) => scorer.supportedMetrics);
}

export function listSupportedMetricIds(): string[] {
  return listSupportedMetrics().map((metric) => metric.id);
}

export function listAuthoringSupportedMetricIds(): string[] {
  return listAuthoringMetricCapabilities().map((capability) => capability.metric);
}

export function listAuthoringSupportedSubmissionKinds(): OfficialScorerSubmissionKind[] {
  return Array.from(
    new Set(
      listAuthoringSubmissionCapabilities().map(
        (capability) => capability.submissionKind,
      ),
    ),
  );
}

function resolveEvaluatorArchetypeCapability(
  archetypeId?: EvaluatorArchetypeId,
): EvaluatorArchetypeDefinition | null {
  return archetypeId ? getEvaluatorArchetype(archetypeId) ?? null : null;
}

export function listAuthoringSubmissionCapabilities(): AuthoringSubmissionCapability[] {
  return listOfficialScorers()
    .filter(
      (scorer) => scorer.authoringSupported && scorer.challengeSpecSupported,
    )
    .flatMap((scorer) =>
      scorer.supportedMetrics.flatMap((metric) =>
        scorer.submissionTransports.map((transport) => ({
          templateId: scorer.id,
          templateLabel: scorer.label,
          metric: metric.id,
          metricLabel: metric.label,
          objective: metric.comparator,
          challengeType: scorer.challengeType,
          submissionKind: transport.submissionKind,
          requiredExecutionFields: [
            ...REQUIRED_EXECUTION_FIELDS_BY_SUBMISSION_KIND[
              transport.submissionKind
            ],
          ],
          forbiddenExecutionFields: [...transport.forbiddenExecutionFields],
          artifactContracts: [...transport.artifactContracts],
          guidance: transport.guidance,
          evaluatorArchetype: resolveEvaluatorArchetypeCapability(
            transport.evaluatorArchetypeId,
          ),
          discoveryHints: transport.discoveryHints ?? null,
        })),
      ),
    );
}

export function resolveAuthoringSubmissionCapability(
  metricId: string,
  submissionKind: OfficialScorerSubmissionKind,
): AuthoringSubmissionCapability | null {
  return (
    listAuthoringSubmissionCapabilities().find(
      (capability) =>
        capability.metric === metricId &&
        capability.submissionKind === submissionKind,
    ) ?? null
  );
}

export function listAuthoringMetricCapabilities(): AuthoringMetricCapability[] {
  const groupedByMetric = new Map<string, AuthoringMetricCapability>();
  for (const capability of listAuthoringSubmissionCapabilities()) {
    const existing = groupedByMetric.get(capability.metric);
    const submissionOption = {
      submissionKind: capability.submissionKind,
      requiredExecutionFields: capability.requiredExecutionFields,
      forbiddenExecutionFields: capability.forbiddenExecutionFields,
      artifactContracts: capability.artifactContracts,
      guidance: capability.guidance,
      evaluatorArchetype: capability.evaluatorArchetype,
    };

    if (existing) {
      if (
        existing.templateId !== capability.templateId ||
        existing.templateLabel !== capability.templateLabel
      ) {
        throw new Error(
          `Official scorer registry is ambiguous for metric ${capability.metric}. Next step: make metric ids globally unique across templates.`,
        );
      }
      existing.submissionOptions.push(submissionOption);
      continue;
    }

    groupedByMetric.set(capability.metric, {
      metric: capability.metric,
      label: capability.metricLabel,
      objective: capability.objective,
      templateId: capability.templateId,
      templateLabel: capability.templateLabel,
      challengeType: capability.challengeType,
      submissionOptions: [submissionOption],
    });
  }

  return Array.from(groupedByMetric.values());
}

export function resolveAuthoringMetricCapability(
  metricId: string,
): AuthoringMetricCapability | null {
  return (
    listAuthoringMetricCapabilities().find(
      (capability) => capability.metric === metricId,
    ) ?? null
  );
}

export function resolveOfficialScorerChallengeType(
  templateId: string,
): ChallengeType | null {
  return lookupOfficialScorer(templateId)?.challengeType ?? null;
}

export function listAuthoringSubmissionKindsForMetric(
  metricId: string,
): OfficialScorerSubmissionKind[] {
  return (
    resolveAuthoringMetricCapability(metricId)?.submissionOptions.map(
      (option) => option.submissionKind,
    ) ?? []
  );
}

export function resolveAuthoringSubmissionKindCapability(
  metricId: string,
  submissionKind: OfficialScorerSubmissionKind,
): AuthoringSubmissionKindCapability | null {
  return (
    resolveAuthoringMetricCapability(metricId)?.submissionOptions.find(
      (option) => option.submissionKind === submissionKind,
    ) ?? null
  );
}

export function resolveOfficialScorerSubmissionTransport(
  templateId: string,
  submissionKind: OfficialScorerSubmissionKind,
): OfficialScorerSubmissionTransport | null {
  return (
    lookupOfficialScorer(templateId)?.submissionTransports.find(
      (transport) => transport.submissionKind === submissionKind,
    ) ?? null
  );
}

export function listOfficialScorerSubmissionTransports(
  templateId: string,
): OfficialScorerSubmissionTransport[] {
  return [...(lookupOfficialScorer(templateId)?.submissionTransports ?? [])];
}

export function resolveOfficialScorerAuthoringGuidance(
  templateId: string,
  submissionKind: OfficialScorerSubmissionKind,
): OfficialScorerAuthoringGuidance | null {
  return (
    resolveOfficialScorerSubmissionTransport(templateId, submissionKind)
      ?.guidance ?? null
  );
}

export function resolveOfficialScorerAuthoringGuidanceForMetric(
  metricId: string,
  submissionKind: OfficialScorerSubmissionKind,
): OfficialScorerAuthoringGuidance | null {
  return (
    resolveAuthoringSubmissionKindCapability(metricId, submissionKind)?.guidance ??
    null
  );
}

export function lookupOfficialScorer(
  templateId: string,
): OfficialScorerCatalogEntry | undefined {
  return OFFICIAL_SCORER_CATALOG[templateId as RegistryTemplateId];
}

export function resolveOfficialScorerImage(templateId: string): string | null {
  return lookupOfficialScorer(templateId)?.scorerImage ?? null;
}

export function resolveOfficialScorerImageTag(
  templateId: string,
): string | null {
  return lookupOfficialScorer(templateId)?.scorerImageTag ?? null;
}

export function resolvePinnedOfficialScorerImage(
  templateId: string,
): string | null {
  return resolveOfficialScorerImage(templateId);
}

export function resolveOfficialScorerLimits(
  templateId: string,
): RunnerLimits | null {
  return lookupOfficialScorer(templateId)?.defaultLimits ?? null;
}

export function listOfficialScorerSubmissionKinds(
  templateId: string,
): OfficialScorerSubmissionKind[] {
  return listOfficialScorerSubmissionTransports(templateId).map(
    (transport) => transport.submissionKind,
  );
}

export function listOfficialScorerContractKindPairs(
  templateId: string,
): OfficialScorerContractKindPair[] {
  const scorer = lookupOfficialScorer(templateId);
  if (!scorer) {
    return [];
  }
  if (scorer.supportedContractKindPairs?.length) {
    return [...scorer.supportedContractKindPairs];
  }
  return scorer.submissionTransports.map((transport) => ({
    evaluationKind: transport.submissionKind,
    submissionKind: transport.submissionKind,
  }));
}

export function resolveOfficialScorerMount(
  templateId: string,
  options: {
    submissionKind?: OfficialScorerSubmissionKind | null;
    submissionContract?: SubmissionContractOutput | null;
    evaluationContract?: EvaluationContractOutput | null;
  } = {},
): ScoringMountConfig | null {
  const scorer = lookupOfficialScorer(templateId);
  if (!scorer) {
    return null;
  }

  const submissionTransport = options.submissionKind
    ? resolveOfficialScorerSubmissionTransport(
        templateId,
        options.submissionKind,
      )
    : scorer.submissionTransports.length === 1
      ? (scorer.submissionTransports[0] ?? null)
      : null;
  const mount = submissionTransport?.mount ?? null;
  if (!mount) {
    return null;
  }

  return resolveDerivedScoringMount({
    mount,
    submissionContract: options.submissionContract,
    evaluationContract: options.evaluationContract,
  });
}

function normalizeContractExtension(extension?: string | null) {
  const trimmed = extension?.trim();
  if (!trimmed) {
    return null;
  }
  const normalized = trimmed.startsWith(".") ? trimmed : `.${trimmed}`;
  return normalized.toLowerCase();
}

function deriveOpaqueMountFileName(
  baseName: string | undefined,
  extension?: string | null,
) {
  if (!baseName) {
    return undefined;
  }
  const normalizedExtension = normalizeContractExtension(extension);
  return normalizedExtension ? `${baseName}${normalizedExtension}` : baseName;
}

function resolveDerivedScoringMount(input: {
  mount: ScoringMountConfig;
  submissionContract?: SubmissionContractOutput | null;
  evaluationContract?: EvaluationContractOutput | null;
}): ScoringMountConfig {
  return {
    ...(input.mount.evaluationBundleName
      ? {
          evaluationBundleName:
            input.evaluationContract?.kind === "opaque_file"
              ? deriveOpaqueMountFileName(
                  input.mount.evaluationBundleName,
                  input.evaluationContract.file.extension,
                )
              : input.mount.evaluationBundleName,
        }
      : {}),
    submissionFileName:
      input.submissionContract?.kind === "opaque_file"
        ? deriveOpaqueMountFileName(
            input.mount.submissionFileName,
            input.submissionContract.file.extension,
          ) ?? input.mount.submissionFileName
        : input.mount.submissionFileName,
  };
}

export function getOfficialScorerMetric(
  templateId: string,
  metricId: string,
): OfficialScorerMetricDefinition | undefined {
  return lookupOfficialScorer(templateId)?.supportedMetrics.find(
    (metric) => metric.id === metricId,
  );
}

export function validateOfficialScorerTemplateStructured(
  templateId: string,
): CatalogValidation {
  if (lookupOfficialScorer(templateId)) {
    return {
      valid: true,
      candidateValues: listOfficialScorerTemplateIds(),
    };
  }

  return {
    valid: false,
    error: `Unknown official scorer template: ${templateId}`,
    candidateValues: listOfficialScorerTemplateIds(),
  };
}

export function validateOfficialScorerMetricStructured(
  templateId: string,
  metricId: string,
): CatalogValidation {
  const scorer = lookupOfficialScorer(templateId);
  if (!scorer) {
    return {
      valid: false,
      error: `Unknown official scorer template: ${templateId}`,
      candidateValues: listOfficialScorerTemplateIds(),
    };
  }

  const metric = getOfficialScorerMetric(templateId, metricId);
  if (metric) {
    return {
      valid: true,
      candidateValues: scorer.supportedMetrics.map((candidate) => candidate.id),
    };
  }

  return {
    valid: false,
    error: `Metric ${metricId} is not supported by official scorer template ${templateId}.`,
    candidateValues: scorer.supportedMetrics.map((candidate) => candidate.id),
  };
}

export function validateOfficialScorerContractKindsStructured(
  templateId: string,
  evaluationKind: OfficialScorerSubmissionKind,
  submissionKind: OfficialScorerSubmissionKind,
): CatalogValidation {
  const scorer = lookupOfficialScorer(templateId);
  if (!scorer) {
    return {
      valid: false,
      error: `Unknown official scorer template: ${templateId}`,
      candidateValues: listOfficialScorerTemplateIds(),
    };
  }

  const candidateValues = listOfficialScorerContractKindPairs(templateId).map(
    (pair) => `${pair.evaluationKind} -> ${pair.submissionKind}`,
  );
  const valid = listOfficialScorerContractKindPairs(templateId).some(
    (pair) =>
      pair.evaluationKind === evaluationKind &&
      pair.submissionKind === submissionKind,
  );
  if (valid) {
    return {
      valid: true,
      candidateValues,
    };
  }

  return {
    valid: false,
    error: `Execution contract kinds ${evaluationKind} -> ${submissionKind} are not supported by official scorer template ${templateId}.`,
    candidateValues,
  };
}

export function validateOfficialScorerMetric(
  templateId: string,
  metricId: string,
): string | null {
  return (
    validateOfficialScorerMetricStructured(templateId, metricId).error ?? null
  );
}

export function deriveOfficialScorerComparator(
  templateId: string,
  metricId: string,
): OfficialScorerComparatorOutput | null {
  return getOfficialScorerMetric(templateId, metricId)?.comparator ?? null;
}

export function resolveTemplateForMetric(
  metricId: string,
  options: {
    authoringSupported?: boolean;
    challengeSpecSupported?: boolean;
  } = {},
): OfficialScorerCatalogEntry | null {
  const matches = listOfficialScorers().filter((entry) => {
    if (options.authoringSupported === true && !entry.authoringSupported) {
      return false;
    }
    if (
      options.challengeSpecSupported === true &&
      !entry.challengeSpecSupported
    ) {
      return false;
    }
    return entry.supportedMetrics.some((metric) => metric.id === metricId);
  });

  if (matches.length > 1) {
    throw new Error(
      `Official scorer registry is ambiguous for metric ${metricId}. Next step: make metric ids globally unique across templates.`,
    );
  }

  return matches.length === 1 ? (matches[0] ?? null) : null;
}

export function resolveTemplateForMetricAndSubmissionKind(
  metricId: string,
  submissionKind: OfficialScorerSubmissionKind,
  options: {
    authoringSupported?: boolean;
    challengeSpecSupported?: boolean;
  } = {},
): OfficialScorerCatalogEntry | null {
  const scorer = resolveTemplateForMetric(metricId, options);
  if (!scorer) {
    return null;
  }
  return scorer.submissionTransports.some(
    (transport) => transport.submissionKind === submissionKind,
  )
    ? scorer
    : null;
}

export function isOfficialScorerImage(image: string): boolean {
  const trimmed = image.trim();
  return listOfficialScorerImages().some(
    (officialImage) => trimmed === officialImage,
  );
}

export function validateOfficialScorerBinding(
  templateId: string,
  image: string,
): string | null {
  const officialImage = resolveOfficialScorerImage(templateId);
  if (!officialImage) {
    return `Unknown official scorer template: ${templateId}`;
  }

  if (image.trim() === officialImage) {
    return null;
  }

  return "execution.scorer_image must exactly match the pinned official scorer image for the selected template. Next step: use the registry-pinned image and retry.";
}
