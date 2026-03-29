import {
  AUTHORING_DISTRIBUTION_VALUES,
  AgoraError,
  type AuthoringArtifactOutput,
  type AuthoringSessionValidationOutput,
  type AuthoringValidationFieldOutput,
  CHAIN_IDS,
  CHALLENGE_DOMAINS,
  CHALLENGE_LIMITS,
  type ChallengeAuthoringIrOutput,
  type ChallengeIntentOutput,
  type CompilationResultOutput,
  type OfficialScorerTemplateIdOutput,
  type PartialChallengeIntentOutput,
  type TrustedChallengeSpecOutput,
  canonicalizeChallengeSpec,
  challengeIntentSchema,
  deriveOfficialScorerComparator,
  hasSubmissionSealPublicEnv,
  listAuthoringSupportedMetricIds,
  listAuthoringSupportedSubmissionKinds,
  listAuthoringSubmissionKindsForMetric,
  resolveAuthoringMetricCapability,
  readApiServerRuntimeConfig,
  readAuthoringCompilerRuntimeConfig,
  resolveAuthoringSubmissionKindCapability,
  resolveDefaultSubmissionPrivacyMode,
  resolvePinnedOfficialScorerImage,
  resolveTemplateForMetric,
  trustedChallengeSpecSchemaForChain,
} from "@agora/common";
import type { getText } from "@agora/ipfs";
import type { executeScoringPipeline } from "@agora/scorer";
import { resolveAuthoringArtifactsResult } from "./authoring-artifact-resolution.js";
import {
  buildAuthoringChecklist,
  parsePayoutThreshold,
} from "./authoring-checklist.js";
import { executeAuthoringDryRunResult } from "./authoring-dry-run.js";
import { buildAuthoringIr } from "./authoring-ir.js";
import {
  type AuthoringStepFailure,
  type AuthoringStepResult,
  stepFailure,
  stepOk,
} from "./authoring-step.js";
import {
  buildScoringIntentHints,
  prioritizeMetricCandidateValues,
} from "./authoring-scoring-intent.js";
import {
  buildAuthoringValidationIssue,
  emptyAuthoringValidation,
} from "./authoring-validation.js";

export interface AuthoringSessionOutcome {
  state: "ready" | "awaiting_input" | "rejected";
  compilation?: CompilationResultOutput;
  authoringIr: ChallengeAuthoringIrOutput;
  validation: AuthoringSessionValidationOutput;
  failureMessage?: string;
}

interface SessionCompilationProposal {
  template: OfficialScorerTemplateIdOutput;
  metric: string;
  submissionKind: "csv_table" | "json_file" | "opaque_file";
  comparator: "maximize" | "minimize";
  evaluationArtifactIndex: number;
  sampleSubmissionArtifactIndex: number | null;
  evaluationIdColumn: string | null;
  evaluationValueColumn: string | null;
  submissionIdColumn: string | null;
  submissionValueColumn: string | null;
  reasonCodes: string[];
  warnings: string[];
}

interface SessionCompilationCandidate {
  proposal: SessionCompilationProposal;
  compilation: CompilationResultOutput;
}

const challengeIntentFieldSchemas = challengeIntentSchema.shape;
const challengeIntentFieldNames = Object.keys(
  challengeIntentFieldSchemas,
) as Array<keyof typeof challengeIntentFieldSchemas>;

function deriveCompiledChallengeType(input: {
  template: OfficialScorerTemplateIdOutput;
}): TrustedChallengeSpecOutput["type"] {
  return input.template === "official_table_metric_v1"
    ? "prediction"
    : "custom";
}

function artifactIdentifier(artifact: AuthoringArtifactOutput, index: number) {
  return artifact.id?.trim() || `artifact-${index + 1}`;
}

function normalizeSubmissionKind(
  value?: string | null,
): "csv_table" | "json_file" | "opaque_file" | null {
  const trimmed = value?.trim();
  if (
    trimmed === "csv_table" ||
    trimmed === "json_file" ||
    trimmed === "opaque_file"
  ) {
    return trimmed;
  }
  return null;
}

function findArtifactIndexById(
  uploadedArtifacts: AuthoringArtifactOutput[],
  artifactId: string | null | undefined,
) {
  if (!artifactId) {
    return null;
  }

  return uploadedArtifacts.findIndex(
    (artifact, index) => artifactIdentifier(artifact, index) === artifactId,
  );
}

function defaultEvaluationArtifactIndex(
  uploadedArtifacts: AuthoringArtifactOutput[],
) {
  return uploadedArtifacts.length === 1 ? 0 : null;
}

function listArtifactCandidateValues(
  uploadedArtifacts: AuthoringArtifactOutput[],
) {
  return uploadedArtifacts.map(artifactIdentifier);
}

function resolveRetainedEvaluationArtifactId(input: {
  uploadedArtifacts: AuthoringArtifactOutput[];
  selectedArtifactId?: string | null;
}) {
  if (!input.selectedArtifactId) {
    return null;
  }

  const artifactIndex = findArtifactIndexById(
    input.uploadedArtifacts,
    input.selectedArtifactId,
  );
  return artifactIndex !== null && artifactIndex >= 0
    ? input.selectedArtifactId
    : null;
}

function resolveRetainedArtifactId(input: {
  uploadedArtifacts: AuthoringArtifactOutput[];
  selectedArtifactId?: string | null;
}) {
  return resolveRetainedEvaluationArtifactId(input);
}

function buildUnsupportedMetricSubmissionKindMessage(input: {
  metric: string;
  submissionKind: string;
  supportedSubmissionKinds: string[];
}) {
  const supportedKindsSummary =
    input.supportedSubmissionKinds.length > 0
      ? ` Supported submission kinds for ${input.metric}: ${input.supportedSubmissionKinds.join(", ")}.`
      : "";
  return `The metric ${input.metric} does not support submission kind ${input.submissionKind} in the current official authoring registry.${supportedKindsSummary} Next step: choose a supported metric/submission kind pair and retry.`;
}

function buildMissingExecutionFieldsMessage(input: {
  submissionKind: "csv_table" | "json_file" | "opaque_file";
  guidance:
    | NonNullable<
        ReturnType<typeof resolveAuthoringSubmissionKindCapability>
      >["guidance"]
    | null;
}) {
  const dryRunSentence = input.guidance?.dryRunDescription
    ? ` ${input.guidance.dryRunDescription}`
    : "";

  if (input.submissionKind === "csv_table") {
    return `Agora still needs the hidden evaluation artifact and the table column mappings this scorer requires before it can continue.${dryRunSentence} Next step: provide the missing fields and retry.`;
  }
  if (input.submissionKind === "opaque_file") {
    return `Agora still needs the hidden evaluation artifact and a sample submission artifact before it can continue.${dryRunSentence} Next step: provide the missing fields and retry.`;
  }
  return `Agora still needs the hidden evaluation artifact before it can continue.${dryRunSentence} Next step: provide the missing fields and retry.`;
}

function buildMissingMetricMessage(input: {
  suggestedMetric: string | null;
  suggestedSubmissionKind: string | null;
  followUpTopics: string[];
}) {
  const capabilitySummary =
    input.suggestedMetric && input.suggestedSubmissionKind
      ? ` Based on the current prompt and uploaded artifacts, ${input.suggestedMetric} with ${input.suggestedSubmissionKind} looks like the closest supported official scorer capability and transport.`
      : "";
  const followUpSummary =
    input.followUpTopics.length > 0
      ? ` Follow-up topics: ${input.followUpTopics.join("; ")}.`
      : "";
  return `Agora still needs the scoring metric before it can continue.${capabilitySummary}${followUpSummary} Next step: provide the metric and retry.`;
}

function buildDeterministicProposal(input: {
  intent?: ChallengeIntentOutput | PartialChallengeIntentOutput | null;
  uploadedArtifacts: AuthoringArtifactOutput[];
  metricOverride?: string | null;
  submissionKindOverride?: string | null;
  evaluationArtifactIdOverride?: string | null;
  sampleSubmissionArtifactIdOverride?: string | null;
  evaluationIdColumnOverride?: string | null;
  evaluationValueColumnOverride?: string | null;
  submissionIdColumnOverride?: string | null;
  submissionValueColumnOverride?: string | null;
}): AuthoringStepResult<SessionCompilationProposal> {
  const metric = input.metricOverride?.trim() || null;
  const candidateMetricValues = listAuthoringSupportedMetricIds();
  const candidateSubmissionKindValues = listAuthoringSupportedSubmissionKinds();
  const scoringIntentHints = buildScoringIntentHints({
    intent: input.intent,
    uploadedArtifacts: input.uploadedArtifacts,
    metric,
    submissionKind: input.submissionKindOverride,
    sampleSubmissionArtifactId: input.sampleSubmissionArtifactIdOverride,
  });
  const submissionKind =
    input.submissionKindOverride?.trim() ||
    scoringIntentHints.suggestedSubmissionKind ||
    "csv_table";

  if (
    submissionKind !== "csv_table" &&
    submissionKind !== "json_file" &&
    submissionKind !== "opaque_file"
  ) {
    return stepFailure({
      kind: "awaiting_input",
      code: "AUTHORING_INPUT_REQUIRED",
      message:
        "Agora does not support that submission format in standard authoring yet. Next step: choose a supported submission kind and retry.",
      nextAction: "choose a supported submission kind and retry.",
      blockingLayer: "input",
      field: "submission_kind",
      missingFields: [],
      candidateValues: candidateSubmissionKindValues,
      reasonCodes: ["unsupported_submission_kind"],
      warnings: [],
    });
  }

  if (!metric) {
    return stepFailure({
      kind: "awaiting_input",
      code: "AUTHORING_INPUT_REQUIRED",
      message: buildMissingMetricMessage({
        suggestedMetric: scoringIntentHints.suggestedMetric,
        suggestedSubmissionKind:
          scoringIntentHints.suggestedCapability?.submissionKind ?? null,
        followUpTopics: scoringIntentHints.followUpTopics,
      }),
      nextAction: "provide the metric and retry.",
      blockingLayer: "input",
      field: "metric",
      missingFields: ["metric"],
      candidateValues: prioritizeMetricCandidateValues({
        suggestedMetric: scoringIntentHints.suggestedMetric,
        candidateValues: candidateMetricValues,
      }),
      reasonCodes: ["missing_metric_definition"],
      warnings: [],
    });
  }

  const metricCapability = resolveAuthoringMetricCapability(metric);
  const template =
    resolveTemplateForMetric(metric, {
      authoringSupported: true,
      challengeSpecSupported: true,
    }) ?? null;
  const submissionKindCapability = resolveAuthoringSubmissionKindCapability(
    metric,
    submissionKind,
  );
  if (!template) {
    return stepFailure({
      kind: "awaiting_input",
      code: "AUTHORING_INPUT_REQUIRED",
      message:
        "Agora could not resolve an official scorer capability for the selected metric. Next step: choose a supported metric and retry.",
      nextAction: "choose a supported metric and retry.",
      blockingLayer: "input",
      field: "metric",
      missingFields: ["metric"],
      candidateValues: candidateMetricValues,
      reasonCodes: ["unsupported_metric_definition"],
      warnings: [],
    });
  }
  if (!metricCapability || !submissionKindCapability) {
    const metricScopedSubmissionKinds =
      listAuthoringSubmissionKindsForMetric(metric);
    return stepFailure({
      kind: "awaiting_input",
      code: "AUTHORING_INPUT_REQUIRED",
      message: buildUnsupportedMetricSubmissionKindMessage({
        metric,
        submissionKind,
        supportedSubmissionKinds: metricScopedSubmissionKinds,
      }),
      nextAction: "choose a supported metric/submission kind pair and retry.",
      blockingLayer: "input",
      field: "submission_kind",
      missingFields: [],
      candidateValues:
        metricScopedSubmissionKinds.length > 0
          ? metricScopedSubmissionKinds
          : candidateSubmissionKindValues,
      reasonCodes: ["unsupported_metric_submission_kind_pair"],
      warnings: [],
    });
  }

  const comparator = deriveOfficialScorerComparator(template.id, metric);
  if (!comparator) {
    return stepFailure({
      kind: "awaiting_input",
      code: "AUTHORING_INPUT_REQUIRED",
      message:
        "Agora could not derive the comparator for the selected metric. Next step: choose a supported metric and retry.",
      nextAction: "choose a supported metric and retry.",
      blockingLayer: "input",
      field: "metric",
      missingFields: ["metric"],
      candidateValues: candidateMetricValues,
      reasonCodes: ["metric_comparator_unknown"],
      warnings: [],
    });
  }

  if (
    submissionKind !== "csv_table" &&
    [
      input.evaluationIdColumnOverride,
      input.evaluationValueColumnOverride,
      input.submissionIdColumnOverride,
      input.submissionValueColumnOverride,
    ].some((value) => typeof value === "string" && value.trim().length > 0)
  ) {
    return stepFailure({
      kind: "awaiting_input",
      code: "AUTHORING_INPUT_REQUIRED",
      message:
        "File-based challenges do not accept table column mappings. Next step: clear the column fields or switch back to csv_table and retry.",
      nextAction:
        "clear the column fields or switch back to csv_table and retry.",
      blockingLayer: "input",
      field: "submission_kind",
      missingFields: [],
      candidateValues: candidateSubmissionKindValues,
      reasonCodes: ["family_specific_fields_incompatible"],
      warnings: [],
    });
  }

  const reasonCodes = ["structured_contract_supplied"];
  const warnings: string[] = [];
  let explicitEvaluationArtifactIndex = findArtifactIndexById(
    input.uploadedArtifacts,
    input.evaluationArtifactIdOverride,
  );
  if (
    input.evaluationArtifactIdOverride &&
    explicitEvaluationArtifactIndex === -1
  ) {
    const fallbackEvaluationArtifactIndex = defaultEvaluationArtifactIndex(
      input.uploadedArtifacts,
    );
    if (fallbackEvaluationArtifactIndex !== null) {
      explicitEvaluationArtifactIndex = fallbackEvaluationArtifactIndex;
      reasonCodes.push("evaluation_artifact_rebound_to_only_uploaded_file");
      warnings.push("stale_evaluation_artifact_id_cleared");
    } else {
      return stepFailure({
        kind: "awaiting_input",
        code: "AUTHORING_EVALUATION_ARTIFACT_MISSING",
        message:
          "Agora could not find the selected evaluation artifact. Next step: upload the evaluation file or use one of the current artifact IDs and retry.",
        nextAction:
          "upload the evaluation file or use one of the current artifact IDs and retry.",
        blockingLayer: "input",
        field: "evaluation_artifact",
        missingFields: ["evaluation_artifact"],
        candidateValues: listArtifactCandidateValues(input.uploadedArtifacts),
        reasonCodes: ["evaluation_artifact_missing"],
        warnings: ["stale_evaluation_artifact_id_cleared"],
      });
    }
  }

  const evaluationArtifactIndex =
    explicitEvaluationArtifactIndex !== null
      ? explicitEvaluationArtifactIndex
      : defaultEvaluationArtifactIndex(input.uploadedArtifacts);
  let sampleSubmissionArtifactIndex: number | null = null;
  if (submissionKind === "opaque_file") {
    const explicitSampleSubmissionArtifactIndex = findArtifactIndexById(
      input.uploadedArtifacts,
      input.sampleSubmissionArtifactIdOverride ?? null,
    );
    if (
      input.sampleSubmissionArtifactIdOverride &&
      explicitSampleSubmissionArtifactIndex === -1
    ) {
      return stepFailure({
        kind: "awaiting_input",
        code: "AUTHORING_SAMPLE_SUBMISSION_ARTIFACT_MISSING",
        message:
          "Agora could not find the selected sample submission artifact. Next step: upload the sample file or use one of the current artifact IDs and retry.",
        nextAction:
          "upload the sample file or use one of the current artifact IDs and retry.",
        blockingLayer: "input",
        field: "sample_submission_artifact",
        missingFields: ["sample_submission_artifact"],
        candidateValues: listArtifactCandidateValues(input.uploadedArtifacts),
        reasonCodes: ["sample_submission_artifact_missing"],
        warnings: [],
      });
    }
    sampleSubmissionArtifactIndex =
      explicitSampleSubmissionArtifactIndex !== null
        ? explicitSampleSubmissionArtifactIndex
        : null;
  }
  const evaluationIdColumn = input.evaluationIdColumnOverride?.trim() || null;
  const evaluationValueColumn =
    input.evaluationValueColumnOverride?.trim() || null;
  const submissionIdColumn =
    submissionKind === "csv_table"
      ? input.submissionIdColumnOverride?.trim() || evaluationIdColumn
      : null;
  const submissionValueColumn =
    submissionKind === "csv_table"
      ? input.submissionValueColumnOverride?.trim() || null
      : null;

  const missingFields: AuthoringValidationFieldOutput[] = [];
  if (evaluationArtifactIndex === null) {
    missingFields.push("evaluation_artifact");
  }
  if (submissionKind === "opaque_file" && sampleSubmissionArtifactIndex === null) {
    missingFields.push("sample_submission_artifact");
  }

  if (submissionKind === "csv_table") {
    if (!evaluationIdColumn) {
      missingFields.push("evaluation_id_column");
    }
    if (!evaluationValueColumn) {
      missingFields.push("evaluation_value_column");
    }
    if (!submissionIdColumn) {
      missingFields.push("submission_id_column");
    }
    if (!submissionValueColumn) {
      missingFields.push("submission_value_column");
    }
  }

  if (missingFields.length > 0) {
    const field = missingFields[0] ?? "execution";
    return stepFailure({
      kind: "awaiting_input",
      code: "AUTHORING_INPUT_REQUIRED",
      message: buildMissingExecutionFieldsMessage({
        submissionKind,
        guidance: submissionKindCapability?.guidance ?? null,
      }),
      nextAction: "provide the missing fields and retry.",
      blockingLayer: "input",
      field,
      missingFields,
      candidateValues:
        field === "evaluation_artifact" ||
        field === "sample_submission_artifact"
          ? listArtifactCandidateValues(input.uploadedArtifacts)
          : [],
      reasonCodes: ["structured_fields_incomplete"],
      warnings: [],
    });
  }

  if (evaluationArtifactIndex === null) {
    throw new Error(
      "Deterministic authoring resolution returned an incomplete execution contract. Next step: retry the submit request.",
    );
  }
  if (
    sampleSubmissionArtifactIndex !== null &&
    sampleSubmissionArtifactIndex === evaluationArtifactIndex
  ) {
    return stepFailure({
      kind: "awaiting_input",
      code: "AUTHORING_SAMPLE_SUBMISSION_ARTIFACT_INVALID",
      message:
        "The sample submission artifact must be different from the hidden evaluation artifact. Next step: choose a separate sample submission file and retry.",
      nextAction: "choose a separate sample submission file and retry.",
      blockingLayer: "input",
      field: "sample_submission_artifact",
      missingFields: [],
      candidateValues: listArtifactCandidateValues(input.uploadedArtifacts),
      reasonCodes: ["sample_submission_artifact_invalid"],
      warnings: [],
    });
  }

  return stepOk({
    template: template.id as OfficialScorerTemplateIdOutput,
    metric,
    submissionKind,
    comparator,
    evaluationArtifactIndex,
    sampleSubmissionArtifactIndex,
    evaluationIdColumn,
    evaluationValueColumn,
    submissionIdColumn,
    submissionValueColumn,
    reasonCodes,
    warnings,
  });
}

function resolvePinnedOfficialScorerImageResult(
  template: OfficialScorerTemplateIdOutput,
  dependencies: {
    resolvePinnedOfficialScorerImageImpl?: typeof resolvePinnedOfficialScorerImage;
  },
): AuthoringStepResult<string> {
  const scorerImage = (
    dependencies.resolvePinnedOfficialScorerImageImpl ??
    resolvePinnedOfficialScorerImage
  )(template);
  if (!scorerImage) {
    return stepFailure({
      kind: "platform_error",
      code: "AUTHORING_PLATFORM_UNAVAILABLE",
      message:
        "Agora could not resolve the scoring configuration for the selected metric. Next step: retry later or choose a supported metric and retry.",
      nextAction: "retry later or choose a supported metric and retry.",
      blockingLayer: "platform",
      field: "metric",
      missingFields: [],
      candidateValues: [],
      reasonCodes: ["official_scorer_unavailable"],
      warnings: [],
    });
  }
  return stepOk(scorerImage);
}

function buildValidationFromStepFailure(
  failure: AuthoringStepFailure,
): AuthoringSessionValidationOutput {
  if (failure.kind === "rejected") {
    return {
      missing_fields: [],
      invalid_fields: [],
      dry_run_failure: null,
      unsupported_reason: buildAuthoringValidationIssue({
        field: failure.field,
        code: failure.code,
        message: failure.message,
        nextAction: failure.nextAction,
        blockingLayer: failure.blockingLayer,
        candidateValues: failure.candidateValues,
      }),
    };
  }

  if (failure.blockingLayer === "dry_run") {
    return {
      missing_fields: [],
      invalid_fields: [],
      dry_run_failure: buildAuthoringValidationIssue({
        field: failure.field,
        code: failure.code,
        message: failure.message,
        nextAction: failure.nextAction,
        blockingLayer: failure.blockingLayer,
        candidateValues: failure.candidateValues,
      }),
      unsupported_reason: null,
    };
  }

  if (failure.missingFields.length > 0) {
    return {
      missing_fields: failure.missingFields.map((field) =>
        buildAuthoringValidationIssue({
          field,
          code: failure.code,
          message: failure.message,
          nextAction: failure.nextAction,
          blockingLayer: failure.blockingLayer,
          candidateValues:
            field === failure.field ? failure.candidateValues : [],
        }),
      ),
      invalid_fields: [],
      dry_run_failure: null,
      unsupported_reason: null,
    };
  }

  return {
    missing_fields: [],
    invalid_fields: [
      buildAuthoringValidationIssue({
        field: failure.field,
        code: failure.code,
        message: failure.message,
        nextAction: failure.nextAction,
        blockingLayer: failure.blockingLayer,
        candidateValues: failure.candidateValues,
      }),
    ],
    dry_run_failure: null,
    unsupported_reason: null,
  };
}

function sanitizeIntentForAuthoringIr(
  intent: ChallengeIntentOutput,
): PartialChallengeIntentOutput {
  const sanitizedIntent = {} as Record<string, unknown>;
  for (const field of challengeIntentFieldNames) {
    const parsedField = challengeIntentFieldSchemas[field].safeParse(
      intent[field],
    );
    if (parsedField.success) {
      sanitizedIntent[field] = parsedField.data;
    }
  }
  return sanitizedIntent as PartialChallengeIntentOutput;
}

function buildAuthoringIrFromFailure(input: {
  failure: AuthoringStepFailure;
  intent: ChallengeIntentOutput;
  uploadedArtifacts: AuthoringArtifactOutput[];
  metricOverride?: string | null;
  submissionKindOverride?: string | null;
  evaluationArtifactIdOverride?: string | null;
  sampleSubmissionArtifactIdOverride?: string | null;
  evaluationIdColumnOverride?: string | null;
  evaluationValueColumnOverride?: string | null;
  submissionIdColumnOverride?: string | null;
  submissionValueColumnOverride?: string | null;
}) {
  const validation = buildValidationFromStepFailure(input.failure);
  const scoringIntentHints = buildScoringIntentHints({
    intent: input.intent,
    uploadedArtifacts: input.uploadedArtifacts,
    metric: input.metricOverride,
    submissionKind: input.submissionKindOverride,
    sampleSubmissionArtifactId: input.sampleSubmissionArtifactIdOverride,
  });
  const selectedEvaluationArtifactId =
    input.failure.kind === "rejected"
      ? null
      : resolveRetainedEvaluationArtifactId({
          uploadedArtifacts: input.uploadedArtifacts,
          selectedArtifactId:
            typeof input.evaluationArtifactIdOverride === "string"
              ? input.evaluationArtifactIdOverride
              : null,
        });
  const selectedSampleSubmissionArtifactId =
    input.failure.kind === "rejected"
      ? null
      : resolveRetainedArtifactId({
          uploadedArtifacts: input.uploadedArtifacts,
          selectedArtifactId:
            typeof input.sampleSubmissionArtifactIdOverride === "string"
              ? input.sampleSubmissionArtifactIdOverride
              : null,
        });
  const retainedMetric =
    typeof input.metricOverride === "string" ? input.metricOverride.trim() : "";
  const retainedSubmissionKind =
    normalizeSubmissionKind(input.submissionKindOverride) ??
    scoringIntentHints.suggestedSubmissionKind;
  const retainedTemplate = retainedMetric
    ? (resolveTemplateForMetric(retainedMetric, {
        authoringSupported: true,
        challengeSpecSupported: true,
      })?.id ?? null)
    : null;
  const retainedSubmissionKindSupported =
    retainedMetric && retainedSubmissionKind
      ? resolveAuthoringSubmissionKindCapability(
          retainedMetric,
          retainedSubmissionKind,
        ) !== null
      : false;

  return buildAuthoringIr({
    intent: sanitizeIntentForAuthoringIr(input.intent),
    uploadedArtifacts: input.uploadedArtifacts,
    origin: { provider: "direct" },
    ...(input.failure.kind === "rejected"
      ? {
          rejectionReasons: input.failure.reasonCodes,
        }
      : {
          submissionKind: retainedSubmissionKindSupported
            ? retainedSubmissionKind
            : null,
          template: retainedSubmissionKindSupported ? retainedTemplate : null,
          metric: retainedMetric || null,
          evaluationArtifactId: selectedEvaluationArtifactId,
          sampleSubmissionArtifactId: selectedSampleSubmissionArtifactId,
          evaluationContractKind: retainedSubmissionKindSupported
            ? retainedSubmissionKind
            : null,
          evaluationIdColumn: input.evaluationIdColumnOverride ?? null,
          evaluationValueColumn: input.evaluationValueColumnOverride ?? null,
          submissionIdColumn: input.submissionIdColumnOverride ?? null,
          submissionValueColumn: input.submissionValueColumnOverride ?? null,
          missingFields: input.failure.missingFields,
        }),
    compileError: {
      code: input.failure.code,
      message: input.failure.message,
    },
    assessmentOutcome:
      input.failure.kind === "rejected" ? "rejected" : "awaiting_input",
    assessmentReasonCodes: input.failure.reasonCodes,
    assessmentWarnings: input.failure.warnings,
    validationSnapshot: validation,
  });
}

function toAgoraError(failure: AuthoringStepFailure): AgoraError {
  return new AgoraError(failure.message, {
    code: failure.code,
    status: failure.kind === "platform_error" ? 503 : 422,
    details: {
      missingFields: failure.missingFields,
      reasonCodes: failure.reasonCodes,
      warnings: failure.warnings,
      candidateValues: failure.candidateValues,
    },
  });
}

async function compileAuthoringSessionCandidate(
  input: {
    intent: ChallengeIntentOutput;
    uploadedArtifacts: AuthoringArtifactOutput[];
    metricOverride?: string | null;
    submissionKindOverride?: string | null;
    evaluationArtifactIdOverride?: string | null;
    sampleSubmissionArtifactIdOverride?: string | null;
    evaluationIdColumnOverride?: string | null;
    evaluationValueColumnOverride?: string | null;
    submissionIdColumnOverride?: string | null;
    submissionValueColumnOverride?: string | null;
  },
  dependencies: {
    executeScoringPipelineImpl?: typeof executeScoringPipeline;
    getTextImpl?: typeof getText;
    resolvePinnedOfficialScorerImageImpl?: typeof resolvePinnedOfficialScorerImage;
  } = {},
): Promise<AuthoringStepResult<SessionCompilationCandidate>> {
  if (input.uploadedArtifacts.length === 0) {
    return stepFailure({
      kind: "awaiting_input",
      code: "AUTHORING_ARTIFACTS_MISSING",
      message:
        "Authoring compiler requires at least one uploaded file. Next step: attach your evaluation data and retry.",
      nextAction: "attach your evaluation data and retry.",
      blockingLayer: "input",
      field: "evaluation_artifact",
      missingFields: ["evaluation_artifact"],
      candidateValues: [],
      reasonCodes: ["missing_uploaded_artifacts"],
      warnings: [],
    });
  }

  const assessed = buildDeterministicProposal({
    intent: input.intent,
    uploadedArtifacts: input.uploadedArtifacts,
    metricOverride: input.metricOverride,
    submissionKindOverride: input.submissionKindOverride,
    evaluationArtifactIdOverride: input.evaluationArtifactIdOverride,
    sampleSubmissionArtifactIdOverride: input.sampleSubmissionArtifactIdOverride,
    evaluationIdColumnOverride: input.evaluationIdColumnOverride,
    evaluationValueColumnOverride: input.evaluationValueColumnOverride,
    submissionIdColumnOverride: input.submissionIdColumnOverride,
    submissionValueColumnOverride: input.submissionValueColumnOverride,
  });
  if (!assessed.ok) {
    return assessed;
  }

  const proposal = {
    ...assessed.value,
    metric: input.metricOverride?.trim() || assessed.value.metric,
    evaluationArtifactIndex:
      input.evaluationArtifactIdOverride != null
        ? (() => {
            const explicitIndex = findArtifactIndexById(
              input.uploadedArtifacts,
              input.evaluationArtifactIdOverride,
            );
            return explicitIndex !== null && explicitIndex >= 0
              ? explicitIndex
              : assessed.value.evaluationArtifactIndex;
          })()
        : assessed.value.evaluationArtifactIndex,
    evaluationIdColumn:
      input.evaluationIdColumnOverride?.trim() ||
      assessed.value.evaluationIdColumn,
    evaluationValueColumn:
      input.evaluationValueColumnOverride?.trim() ||
      assessed.value.evaluationValueColumn,
    submissionIdColumn:
      input.submissionIdColumnOverride?.trim() ||
      assessed.value.submissionIdColumn,
    submissionValueColumn:
      input.submissionValueColumnOverride?.trim() ||
      assessed.value.submissionValueColumn,
  };
  const evaluationArtifactIndex = proposal.evaluationArtifactIndex;
  if (evaluationArtifactIndex === null || evaluationArtifactIndex < 0) {
    return stepFailure({
      kind: "awaiting_input",
      code: "AUTHORING_EVALUATION_ARTIFACT_MISSING",
      message:
        "Agora could not find the selected evaluation artifact. Next step: upload the evaluation file or use one of the current artifact IDs and retry.",
      nextAction:
        "upload the evaluation file or use one of the current artifact IDs and retry.",
      blockingLayer: "input",
      field: "evaluation_artifact",
      missingFields: ["evaluation_artifact"],
      candidateValues: listArtifactCandidateValues(input.uploadedArtifacts),
      reasonCodes: ["evaluation_artifact_missing"],
      warnings: proposal.warnings,
    });
  }

  const scorerImage = resolvePinnedOfficialScorerImageResult(
    proposal.template,
    dependencies,
  );
  if (!scorerImage.ok) {
    return scorerImage;
  }

  const evaluationArtifact = input.uploadedArtifacts[evaluationArtifactIndex];
  const evaluationArtifactId =
    evaluationArtifact?.id?.trim() || `artifact-${evaluationArtifactIndex + 1}`;
  const sampleSubmissionArtifactId =
    proposal.sampleSubmissionArtifactIndex !== null
      ? input.uploadedArtifacts[proposal.sampleSubmissionArtifactIndex]?.id?.trim() ||
        `artifact-${proposal.sampleSubmissionArtifactIndex + 1}`
      : null;

  const resolved = resolveAuthoringArtifactsResult({
    uploadedArtifacts: input.uploadedArtifacts,
    evaluationArtifactId,
    sampleSubmissionArtifactId,
    evaluationIdColumn: proposal.evaluationIdColumn,
    evaluationValueColumn: proposal.evaluationValueColumn,
    submissionIdColumn: proposal.submissionIdColumn,
    submissionValueColumn: proposal.submissionValueColumn,
    submissionKind: proposal.submissionKind,
    metric: proposal.metric,
    comparator: proposal.comparator,
    template: proposal.template,
    scorerImage: scorerImage.value,
  });
  if (!resolved.ok) {
    return {
      ok: false,
      failure: {
        ...resolved.failure,
        candidateValues:
          resolved.failure.field === "evaluation_artifact" ||
          resolved.failure.field === "sample_submission_artifact"
            ? listArtifactCandidateValues(input.uploadedArtifacts)
            : resolved.failure.candidateValues,
        warnings: proposal.warnings,
      },
    };
  }

  const payoutThreshold = parsePayoutThreshold(
    proposal.metric,
    proposal.comparator,
    `${input.intent.description} ${input.intent.payout_condition}`,
  );
  if (payoutThreshold?.operator === "lte") {
    return stepFailure({
      kind: "awaiting_input",
      code: "AUTHORING_THRESHOLD_UNSUPPORTED",
      message:
        "Agora can score lower-is-better metrics like RMSE and MAE, but explicit lower-is-better payout thresholds are not modeled yet. Next step: remove the threshold and let submissions rank by score.",
      nextAction: "remove the threshold and let submissions rank by score.",
      blockingLayer: "input",
      field: "execution",
      missingFields: [],
      candidateValues: [],
      reasonCodes: ["threshold_operator_unsupported"],
      warnings: proposal.warnings,
    });
  }
  const minimumScore =
    payoutThreshold?.operator === "gte" ? payoutThreshold.value : undefined;
  const apiRuntime = readApiServerRuntimeConfig();
  if (
    apiRuntime.chainId === CHAIN_IDS.baseSepolia &&
    typeof input.intent.dispute_window_hours === "number" &&
    input.intent.dispute_window_hours !==
      CHALLENGE_LIMITS.defaultDisputeWindowHours
  ) {
    return stepFailure({
      kind: "awaiting_input",
      code: "AUTHORING_TESTNET_DISPUTE_WINDOW_LOCKED",
      message: `Hosted Base Sepolia currently requires dispute_window_hours=${CHALLENGE_LIMITS.defaultDisputeWindowHours} for fast iteration. Next step: omit dispute_window_hours or set it to ${CHALLENGE_LIMITS.defaultDisputeWindowHours} and retry.`,
      nextAction: `omit dispute_window_hours or set it to ${CHALLENGE_LIMITS.defaultDisputeWindowHours} and retry.`,
      blockingLayer: "input",
      field: "dispute_window_hours",
      missingFields: [],
      candidateValues: [String(CHALLENGE_LIMITS.defaultDisputeWindowHours)],
      reasonCodes: ["hosted_testnet_dispute_window_locked"],
      warnings: proposal.warnings,
    });
  }
  const submissionPrivacyMode = resolveDefaultSubmissionPrivacyMode({
    sealingConfigured: hasSubmissionSealPublicEnv(),
  });
  const challengeType = deriveCompiledChallengeType({
    template: proposal.template,
  });

  const challengeSpecCandidate = {
    schema_version: 5 as const,
    id: `challenge-${Date.now()}`,
    title: input.intent.title,
    description: input.intent.description,
    domain: input.intent.domain as TrustedChallengeSpecOutput["domain"],
    type: challengeType,
    execution: resolved.value.execution,
    artifacts: resolved.value.resolvedArtifacts,
    submission_contract: resolved.value.submissionContract,
    submission_privacy_mode: submissionPrivacyMode,
    reward: {
      total: input.intent.reward_total,
      distribution: input.intent.distribution,
    },
    deadline: input.intent.deadline,
    ...(typeof input.intent.dispute_window_hours === "number"
      ? { dispute_window_hours: input.intent.dispute_window_hours }
      : {}),
    tags: [
      ...(input.intent.tags ?? []),
      ...(input.intent.timezone ? [`tz:${input.intent.timezone}`] : []),
    ],
    ...(minimumScore !== undefined ? { minimum_score: minimumScore } : {}),
  };

  const parsedSpecResult = trustedChallengeSpecSchemaForChain(
    apiRuntime.chainId,
  ).safeParse(challengeSpecCandidate);
  if (!parsedSpecResult.success) {
    const issue = parsedSpecResult.error.issues[0];
    const fieldPath = issue?.path.filter(
      (segment): segment is string => typeof segment === "string",
    );
    const field = fieldPath?.[fieldPath.length - 1] ?? "execution";
    const candidateValues =
      field === "domain"
        ? [...CHALLENGE_DOMAINS]
        : field === "distribution"
          ? [...AUTHORING_DISTRIBUTION_VALUES]
          : [];
    return stepFailure({
      kind: "awaiting_input",
      code: "AUTHORING_SPEC_INVALID",
      message:
        issue?.message ??
        "Agora could not validate the compiled challenge spec.",
      nextAction:
        candidateValues.length > 0
          ? `Provide one of the supported ${field} values and retry.`
          : `Provide a valid ${field} and retry.`,
      blockingLayer: "input",
      field,
      missingFields: [],
      candidateValues,
      reasonCodes: ["spec_validation_failed"],
      warnings: proposal.warnings,
    });
  }
  const parsedSpec = parsedSpecResult.data;
  const canonicalSpec = await canonicalizeChallengeSpec(parsedSpec);
  const compilerRuntime = readAuthoringCompilerRuntimeConfig();
  const dryRun = await executeAuthoringDryRunResult(
    {
      challengeSpec: canonicalSpec,
      sampleSubmissionArtifactUri:
        proposal.sampleSubmissionArtifactIndex !== null
          ? input.uploadedArtifacts[proposal.sampleSubmissionArtifactIndex]?.uri
          : undefined,
      timeoutMs: compilerRuntime.dryRunTimeoutMs,
    },
    {
      executeScoringPipelineImpl: dependencies.executeScoringPipelineImpl,
      getTextImpl: dependencies.getTextImpl,
    },
  );
  if (!dryRun.ok) {
    return dryRun;
  }

  const confirmationContract = buildAuthoringChecklist({
    template: proposal.template,
    metric: proposal.metric,
    comparator: proposal.comparator,
    challengeSpec: canonicalSpec,
    submissionContract: resolved.value.submissionContract,
    dryRun: dryRun.value,
  });

  return stepOk({
    proposal: {
      ...proposal,
      evaluationArtifactIndex,
      sampleSubmissionArtifactIndex: proposal.sampleSubmissionArtifactIndex,
    },
    compilation: {
      challenge_type: challengeType,
      execution: canonicalSpec.execution,
      resolved_artifacts: canonicalSpec.artifacts,
      submission_contract: canonicalSpec.submission_contract,
      dry_run: dryRun.value,
      reason_codes: proposal.reasonCodes,
      warnings: proposal.warnings,
      confirmation_contract: confirmationContract,
      challenge_spec: canonicalSpec,
    },
  });
}

export async function compileAuthoringSession(
  input: {
    intent: ChallengeIntentOutput;
    uploadedArtifacts: AuthoringArtifactOutput[];
    metricOverride?: string | null;
    submissionKindOverride?: string | null;
    evaluationArtifactIdOverride?: string | null;
    sampleSubmissionArtifactIdOverride?: string | null;
    evaluationIdColumnOverride?: string | null;
    evaluationValueColumnOverride?: string | null;
    submissionIdColumnOverride?: string | null;
    submissionValueColumnOverride?: string | null;
  },
  dependencies: {
    executeScoringPipelineImpl?: typeof executeScoringPipeline;
    getTextImpl?: typeof getText;
    resolvePinnedOfficialScorerImageImpl?: typeof resolvePinnedOfficialScorerImage;
  } = {},
): Promise<CompilationResultOutput> {
  const result = await compileAuthoringSessionCandidate(input, dependencies);
  if (!result.ok) {
    throw toAgoraError(result.failure);
  }
  return result.value.compilation;
}

export async function compileAuthoringSessionOutcome(
  input: {
    intent: ChallengeIntentOutput;
    uploadedArtifacts: AuthoringArtifactOutput[];
    metricOverride?: string | null;
    submissionKindOverride?: string | null;
    evaluationArtifactIdOverride?: string | null;
    sampleSubmissionArtifactIdOverride?: string | null;
    evaluationIdColumnOverride?: string | null;
    evaluationValueColumnOverride?: string | null;
    submissionIdColumnOverride?: string | null;
    submissionValueColumnOverride?: string | null;
  },
  dependencies: {
    executeScoringPipelineImpl?: typeof executeScoringPipeline;
    getTextImpl?: typeof getText;
    resolvePinnedOfficialScorerImageImpl?: typeof resolvePinnedOfficialScorerImage;
  } = {},
): Promise<AuthoringSessionOutcome> {
  const result = await compileAuthoringSessionCandidate(input, dependencies);

  if (!result.ok) {
    const authoringIr = buildAuthoringIrFromFailure({
      failure: result.failure,
      intent: input.intent,
      uploadedArtifacts: input.uploadedArtifacts,
      metricOverride: input.metricOverride,
      submissionKindOverride: input.submissionKindOverride,
      evaluationArtifactIdOverride: input.evaluationArtifactIdOverride,
      sampleSubmissionArtifactIdOverride: input.sampleSubmissionArtifactIdOverride,
      evaluationIdColumnOverride: input.evaluationIdColumnOverride,
      evaluationValueColumnOverride: input.evaluationValueColumnOverride,
      submissionIdColumnOverride: input.submissionIdColumnOverride,
      submissionValueColumnOverride: input.submissionValueColumnOverride,
    });
    return {
      state: result.failure.kind === "rejected" ? "rejected" : "awaiting_input",
      authoringIr,
      validation: buildValidationFromStepFailure(result.failure),
      ...(result.failure.kind === "rejected"
        ? { failureMessage: result.failure.message }
        : {}),
    };
  }

  const evaluationArtifact =
    input.uploadedArtifacts[result.value.proposal.evaluationArtifactIndex];
  const evaluationArtifactId =
    evaluationArtifact?.id?.trim() ||
    `artifact-${result.value.proposal.evaluationArtifactIndex + 1}`;
  const sampleSubmissionArtifactId =
    result.value.proposal.sampleSubmissionArtifactIndex !== null
      ? input.uploadedArtifacts[
          result.value.proposal.sampleSubmissionArtifactIndex
        ]?.id?.trim() ||
        `artifact-${result.value.proposal.sampleSubmissionArtifactIndex + 1}`
      : null;

  const authoringIr = buildAuthoringIr({
    intent: input.intent,
    uploadedArtifacts: input.uploadedArtifacts,
    origin: { provider: "direct" },
    submissionKind: result.value.proposal.submissionKind,
    template: result.value.proposal.template,
    metric: result.value.proposal.metric,
    comparator: result.value.proposal.comparator,
    evaluationArtifactId,
    sampleSubmissionArtifactId,
    visibleArtifactIds: input.uploadedArtifacts
      .map((artifact, index) =>
        index === result.value.proposal.evaluationArtifactIndex ||
        index === result.value.proposal.sampleSubmissionArtifactIndex
          ? null
          : artifact.id?.trim() || `artifact-${index + 1}`,
      )
      .filter((value): value is string => value !== null),
    evaluationContractKind: result.value.proposal.submissionKind,
    evaluationIdColumn: result.value.proposal.evaluationIdColumn,
    evaluationValueColumn: result.value.proposal.evaluationValueColumn,
    submissionIdColumn: result.value.proposal.submissionIdColumn,
    submissionValueColumn: result.value.proposal.submissionValueColumn,
    assessmentOutcome: "ready",
    assessmentReasonCodes: result.value.proposal.reasonCodes,
    assessmentWarnings: result.value.proposal.warnings,
    validationSnapshot: emptyAuthoringValidation(),
  });
  return {
    state: "ready",
    compilation: result.value.compilation,
    authoringIr,
    validation: emptyAuthoringValidation(),
  };
}
