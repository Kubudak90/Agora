import {
  AgoraError,
  type AuthoringArtifactOutput,
  type OfficialScorerComparatorOutput,
  type OfficialScorerTemplateIdOutput,
  createChallengeExecution,
  createCsvTableEvaluationContract,
  createCsvTableSubmissionContract,
  createJsonFileEvaluationContract,
  createJsonFileSubmissionContract,
  createOpaqueFileEvaluationContract,
  createOpaqueFileSubmissionContract,
} from "@agora/common";
import {
  type AuthoringStepResult,
  stepFailure,
  stepOk,
} from "./authoring-step.js";
import { inferArtifactFileExtension } from "./authoring-artifacts.js";

export interface ResolvedAuthoringArtifacts {
  resolvedArtifacts: Array<
    AuthoringArtifactOutput & {
      role: string;
      visibility: "public" | "private";
    }
  >;
  submissionContract:
    | ReturnType<typeof createCsvTableSubmissionContract>
    | ReturnType<typeof createJsonFileSubmissionContract>
    | ReturnType<typeof createOpaqueFileSubmissionContract>;
  execution: ReturnType<typeof createChallengeExecution>;
}

function artifactId(artifact: AuthoringArtifactOutput, index: number) {
  return artifact.id?.trim() || `artifact-${index + 1}`;
}

function resolveEvaluationArtifactIndex(input: {
  uploadedArtifacts: AuthoringArtifactOutput[];
  evaluationArtifactId?: string | null;
}) {
  if (!input.evaluationArtifactId) {
    return input.uploadedArtifacts.length === 1 ? 0 : null;
  }

  return (
    input.uploadedArtifacts.findIndex(
      (artifact, index) =>
        artifactId(artifact, index) === input.evaluationArtifactId,
    ) ?? -1
  );
}

function resolveArtifactIndexById(input: {
  uploadedArtifacts: AuthoringArtifactOutput[];
  artifactId?: string | null;
}) {
  if (!input.artifactId) {
    return null;
  }

  return (
    input.uploadedArtifacts.findIndex(
      (artifact, index) => artifactId(artifact, index) === input.artifactId,
    ) ?? -1
  );
}

function validateOpaqueTemplateArtifactTypes(input: {
  template: OfficialScorerTemplateIdOutput;
  evaluationArtifactExtension?: string;
  sampleSubmissionArtifactExtension?: string;
}): AuthoringStepResult<void> {
  if (input.template !== "official_code_execution_v1") {
    return stepOk(undefined);
  }

  if (input.evaluationArtifactExtension !== ".zip") {
    return stepFailure({
      kind: "awaiting_input",
      code: "AUTHORING_EXECUTION_HARNESS_INVALID",
      message:
        "The official Python execution scorer needs a hidden harness bundle with a .zip extension. Next step: upload a .zip harness bundle and retry.",
      nextAction: "upload a .zip harness bundle and retry.",
      blockingLayer: "input",
      field: "evaluation_artifact",
      missingFields: [],
      candidateValues: [".zip"],
      reasonCodes: ["execution_harness_extension_invalid"],
      warnings: [],
    });
  }

  if (input.sampleSubmissionArtifactExtension !== ".py") {
    return stepFailure({
      kind: "awaiting_input",
      code: "AUTHORING_SAMPLE_SUBMISSION_ARTIFACT_INVALID",
      message:
        "The official Python execution scorer needs a sample Python submission with a .py extension. Next step: upload a .py sample submission and retry.",
      nextAction: "upload a .py sample submission and retry.",
      blockingLayer: "input",
      field: "sample_submission_artifact",
      missingFields: [],
      candidateValues: [".py"],
      reasonCodes: ["sample_submission_extension_invalid"],
      warnings: [],
    });
  }

  return stepOk(undefined);
}

export function resolveAuthoringArtifactsResult(input: {
  uploadedArtifacts: AuthoringArtifactOutput[];
  evaluationArtifactId: string;
  sampleSubmissionArtifactId?: string | null;
  submissionKind: "csv_table" | "json_file" | "opaque_file";
  evaluationIdColumn?: string | null;
  evaluationValueColumn?: string | null;
  submissionIdColumn?: string | null;
  submissionValueColumn?: string | null;
  metric: string;
  comparator: OfficialScorerComparatorOutput;
  template: OfficialScorerTemplateIdOutput;
  scorerImage: string;
}): AuthoringStepResult<ResolvedAuthoringArtifacts> {
  const evaluationArtifactIndex = resolveEvaluationArtifactIndex({
    uploadedArtifacts: input.uploadedArtifacts,
    evaluationArtifactId: input.evaluationArtifactId,
  });
  if (
    evaluationArtifactIndex === null ||
    evaluationArtifactIndex < 0 ||
    evaluationArtifactIndex >= input.uploadedArtifacts.length
  ) {
    return stepFailure({
      kind: "awaiting_input",
      code: "AUTHORING_EVALUATION_ARTIFACT_MISSING",
      message:
        "Agora could not identify the hidden evaluation table from the uploaded files. Next step: select the evaluation file and retry.",
      nextAction: "select the evaluation file and retry.",
      blockingLayer: "input",
      field: "evaluation_artifact",
      missingFields: ["evaluation_artifact"],
      candidateValues: [],
      reasonCodes: ["evaluation_artifact_missing"],
      warnings: [],
    });
  }

  const evaluationArtifact = input.uploadedArtifacts[evaluationArtifactIndex];
  if (!evaluationArtifact) {
    return stepFailure({
      kind: "awaiting_input",
      code: "AUTHORING_EVALUATION_ARTIFACT_MISSING",
      message:
        "Agora could not load the selected evaluation file. Next step: choose a valid uploaded file and retry.",
      nextAction: "choose a valid uploaded file and retry.",
      blockingLayer: "input",
      field: "evaluation_artifact",
      missingFields: ["evaluation_artifact"],
      candidateValues: [],
      reasonCodes: ["evaluation_artifact_missing"],
      warnings: [],
    });
  }
  if (input.submissionKind === "csv_table") {
    const detectedColumns = evaluationArtifact.detected_columns ?? [];
    if (
      !input.evaluationIdColumn ||
      !input.evaluationValueColumn ||
      !detectedColumns.includes(input.evaluationIdColumn) ||
      !detectedColumns.includes(input.evaluationValueColumn)
    ) {
      return stepFailure({
        kind: "awaiting_input",
        code: "AUTHORING_EVALUATION_COLUMNS_INVALID",
        message:
          "The selected evaluation file does not contain the chosen ID/value columns. Next step: pick columns that exist in the uploaded file and retry.",
        nextAction: "pick columns that exist in the uploaded file and retry.",
        blockingLayer: "input",
        field: "execution",
        missingFields: [],
        candidateValues: [],
        reasonCodes: ["evaluation_columns_invalid"],
        warnings: [],
      });
    }
  }

  const sampleSubmissionArtifactIndex =
    input.submissionKind === "opaque_file"
      ? resolveArtifactIndexById({
          uploadedArtifacts: input.uploadedArtifacts,
          artifactId: input.sampleSubmissionArtifactId,
        })
      : null;
  if (input.submissionKind === "opaque_file") {
    if (
      sampleSubmissionArtifactIndex === null ||
      sampleSubmissionArtifactIndex < 0 ||
      sampleSubmissionArtifactIndex >= input.uploadedArtifacts.length
    ) {
      return stepFailure({
        kind: "awaiting_input",
        code: "AUTHORING_SAMPLE_SUBMISSION_ARTIFACT_MISSING",
        message:
          "Agora needs a sample solver submission file for opaque-file dry-run. Next step: select the sample submission artifact and retry.",
        nextAction: "select the sample submission artifact and retry.",
        blockingLayer: "input",
        field: "sample_submission_artifact",
        missingFields: ["sample_submission_artifact"],
        candidateValues: [],
        reasonCodes: ["sample_submission_artifact_missing"],
        warnings: [],
      });
    }
    if (sampleSubmissionArtifactIndex === evaluationArtifactIndex) {
      return stepFailure({
        kind: "awaiting_input",
        code: "AUTHORING_SAMPLE_SUBMISSION_ARTIFACT_INVALID",
        message:
          "The sample submission artifact must be different from the hidden evaluation artifact. Next step: choose a separate sample submission file and retry.",
        nextAction:
          "choose a separate sample submission file and retry.",
        blockingLayer: "input",
        field: "sample_submission_artifact",
        missingFields: [],
        candidateValues: [],
        reasonCodes: ["sample_submission_artifact_invalid"],
        warnings: [],
      });
    }
  }

  const evaluationArtifactExtension =
    input.submissionKind === "opaque_file"
      ? inferArtifactFileExtension({
          fileName: evaluationArtifact.file_name,
          mimeType: evaluationArtifact.mime_type,
        })
      : undefined;
  const sampleSubmissionArtifact =
    input.submissionKind === "opaque_file"
      ? input.uploadedArtifacts[sampleSubmissionArtifactIndex ?? -1]
      : null;
  const sampleSubmissionArtifactExtension =
    input.submissionKind === "opaque_file"
      ? inferArtifactFileExtension({
          fileName: sampleSubmissionArtifact?.file_name,
          mimeType: sampleSubmissionArtifact?.mime_type,
        })
      : undefined;
  if (input.submissionKind === "opaque_file" && !evaluationArtifactExtension) {
    return stepFailure({
      kind: "awaiting_input",
      code: "AUTHORING_EVALUATION_ARTIFACT_TYPE_UNCLEAR",
      message:
        "Agora could not determine the hidden evaluation file type for opaque-file scoring. Next step: rename or re-upload the evaluation artifact with a concrete extension, or use a source that declares its MIME type and retry.",
      nextAction:
        "rename or re-upload the evaluation artifact with a concrete extension, or use a source that declares its MIME type and retry.",
      blockingLayer: "input",
      field: "evaluation_artifact",
      missingFields: [],
      candidateValues: [],
      reasonCodes: ["evaluation_artifact_type_unclear"],
      warnings: [],
    });
  }
  if (
    input.submissionKind === "opaque_file" &&
    !sampleSubmissionArtifactExtension
  ) {
    return stepFailure({
      kind: "awaiting_input",
      code: "AUTHORING_SAMPLE_SUBMISSION_ARTIFACT_TYPE_UNCLEAR",
      message:
        "Agora could not determine the sample submission file type for opaque-file scoring. Next step: rename or re-upload the sample artifact with a concrete extension, or use a source that declares its MIME type and retry.",
      nextAction:
        "rename or re-upload the sample artifact with a concrete extension, or use a source that declares its MIME type and retry.",
      blockingLayer: "input",
      field: "sample_submission_artifact",
      missingFields: [],
      candidateValues: [],
      reasonCodes: ["sample_submission_artifact_type_unclear"],
      warnings: [],
    });
  }
  if (input.submissionKind === "opaque_file") {
    const artifactTypeValidation = validateOpaqueTemplateArtifactTypes({
      template: input.template,
      evaluationArtifactExtension,
      sampleSubmissionArtifactExtension,
    });
    if (!artifactTypeValidation.ok) {
      return artifactTypeValidation;
    }
  }

  const resolvedArtifacts = input.uploadedArtifacts.map((artifact, index) => ({
    artifact_id: artifactId(artifact, index),
    ...artifact,
    role:
      index === evaluationArtifactIndex
        ? "hidden_evaluation"
        : "supporting_context",
    visibility:
      index === evaluationArtifactIndex
        ? ("private" as const)
        : ("public" as const),
  }))
  .filter(
    (_artifact, index) =>
      input.submissionKind !== "opaque_file" ||
      index !== sampleSubmissionArtifactIndex,
  );

  const submissionContract =
    input.submissionKind === "csv_table"
      ? createCsvTableSubmissionContract({
          requiredColumns: [
            input.submissionIdColumn ?? "",
            input.submissionValueColumn ?? "",
          ].filter(Boolean),
          idColumn: input.submissionIdColumn ?? undefined,
          valueColumn: input.submissionValueColumn ?? undefined,
          allowExtraColumns: true,
        })
      : input.submissionKind === "json_file"
        ? createJsonFileSubmissionContract()
        : (() => {
            return createOpaqueFileSubmissionContract({
              extension: sampleSubmissionArtifactExtension,
              mime: sampleSubmissionArtifact?.mime_type ?? undefined,
            });
          })();

  const execution = createChallengeExecution({
    template: input.template,
    scorerImage: input.scorerImage,
    metric: input.metric,
    comparator: input.comparator,
    evaluationArtifactUri: evaluationArtifact.uri,
    evaluationContract:
      input.submissionKind === "csv_table"
        ? createCsvTableEvaluationContract({
            requiredColumns: [
              input.evaluationIdColumn ?? "",
              input.evaluationValueColumn ?? "",
            ].filter(Boolean),
            idColumn: input.evaluationIdColumn ?? "",
            valueColumn: input.evaluationValueColumn ?? "",
            allowExtraColumns: true,
          })
        : input.submissionKind === "json_file"
          ? createJsonFileEvaluationContract()
          : createOpaqueFileEvaluationContract({
              extension: evaluationArtifactExtension,
              mime: evaluationArtifact.mime_type ?? undefined,
            }),
    policies: {
      coverage_policy: "reject",
      duplicate_id_policy: "reject",
      invalid_value_policy: "reject",
    },
  });

  return stepOk({
    resolvedArtifacts,
    submissionContract,
    execution,
  });
}

export function resolveAuthoringArtifacts(input: {
  uploadedArtifacts: AuthoringArtifactOutput[];
  evaluationArtifactId: string;
  sampleSubmissionArtifactId?: string | null;
  submissionKind: "csv_table" | "json_file" | "opaque_file";
  evaluationIdColumn?: string | null;
  evaluationValueColumn?: string | null;
  submissionIdColumn?: string | null;
  submissionValueColumn?: string | null;
  metric: string;
  comparator: OfficialScorerComparatorOutput;
  template: OfficialScorerTemplateIdOutput;
  scorerImage: string;
}): ResolvedAuthoringArtifacts {
  const result = resolveAuthoringArtifactsResult(input);
  if (result.ok) {
    return result.value;
  }
  throw new AgoraError(result.failure.message, {
    code: result.failure.code,
    status: 422,
  });
}
