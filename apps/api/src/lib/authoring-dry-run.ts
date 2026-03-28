import {
  AgoraError,
  STRUCTURED_RECORD_RUBRIC_EXPECTED_KEYS_SUMMARY,
  type DryRunPreviewOutput,
  type TrustedChallengeSpecOutput,
  structuredRecordRubricSchema,
  resolveChallengeExecutionFromTrustedSpec,
} from "@agora/common";
import { getText } from "@agora/ipfs";
import { executeScoringPipeline } from "@agora/scorer";
import {
  type AuthoringStepResult,
  stepFailure,
  stepOk,
} from "./authoring-step.js";

type ExecuteScoringPipelineFn = typeof executeScoringPipeline;
type GetTextFn = typeof getText;

interface CsvRow {
  [key: string]: string;
}

function parseCsv(text: string): CsvRow[] {
  const trimmed = text.trim();
  if (trimmed.length === 0) {
    return [];
  }
  const lines = trimmed.split(/\r?\n/);
  const header = lines[0]?.split(",").map((value) => value.trim()) ?? [];
  if (header.length === 0) {
    return [];
  }
  return lines.slice(1).flatMap((line) => {
    if (!line.trim()) {
      return [];
    }
    const values = line.split(",").map((value) => value.trim());
    if (values.length !== header.length) {
      return [];
    }
    return [
      Object.fromEntries(
        header.map((column, index) => [column, values[index] ?? ""]),
      ),
    ];
  });
}

function serializeCsv(header: string[], rows: CsvRow[]) {
  return `${header.join(",")}\n${rows
    .map((row) => header.map((column) => row[column] ?? "").join(","))
    .join("\n")}\n`;
}

function summarizeDryRunScore(input: {
  metric: string;
  score: number;
  details: Record<string, unknown>;
}) {
  const normalizedScore = `normalized score ${input.score.toFixed(6)}`;
  const selectedMetricValue =
    typeof input.details.selected_metric_value === "number"
      ? input.details.selected_metric_value
      : typeof input.details[input.metric] === "number"
        ? input.details[input.metric]
        : undefined;

  if (typeof selectedMetricValue === "number") {
    return `${normalizedScore} (${input.metric} ${selectedMetricValue.toFixed(6)})`;
  }

  return normalizedScore;
}

function buildStructuredRecordRubricValidationMessage(input: {
  issues: Array<{
    code: string;
    message: string;
    path: Array<string | number>;
    keys?: string[];
  }>;
}) {
  const unexpectedKeysIssue = input.issues.find(
    (issue) => issue.code === "unrecognized_keys" && issue.keys?.length,
  );
  if (unexpectedKeysIssue?.keys?.length) {
    return `Agora could not derive a structured-record dry-run submission because the rubric includes unsupported keys: ${unexpectedKeysIssue.keys.join(", ")}. Expected rubric keys: ${STRUCTURED_RECORD_RUBRIC_EXPECTED_KEYS_SUMMARY}. Next step: fix the rubric keys and retry.`;
  }

  const primaryIssue = input.issues[0];
  const pathSummary =
    primaryIssue?.path && primaryIssue.path.length > 0
      ? `${primaryIssue.path.join(".")}: `
      : "";
  return `Agora could not derive a structured-record dry-run submission because the rubric is invalid. ${pathSummary}${primaryIssue?.message ?? "Expected rubric keys: " + STRUCTURED_RECORD_RUBRIC_EXPECTED_KEYS_SUMMARY + "."} Expected rubric keys: ${STRUCTURED_RECORD_RUBRIC_EXPECTED_KEYS_SUMMARY}. Next step: fix the rubric and retry.`;
}

function buildStructuredRecordSampleSubmissionResult(
  bundleText: string,
): AuthoringStepResult<{ content: string }> {
  let rubricDocument: unknown;
  try {
    rubricDocument = JSON.parse(bundleText);
  } catch {
    return stepFailure({
      kind: "awaiting_input",
      code: "AUTHORING_DRY_RUN_EVALUATION_FORMAT_UNSUPPORTED",
      message:
        "Agora could not derive a structured-record dry-run submission because the evaluation artifact is not valid JSON. Next step: upload a valid JSON rubric and retry.",
      nextAction: "upload a valid JSON rubric and retry.",
      blockingLayer: "dry_run",
      field: "execution",
      missingFields: [],
      candidateValues: [],
      reasonCodes: ["dry_run_evaluation_format_unsupported"],
      warnings: [],
    });
  }

  if (
    !rubricDocument ||
    typeof rubricDocument !== "object" ||
    Array.isArray(rubricDocument)
  ) {
    return stepFailure({
      kind: "awaiting_input",
      code: "AUTHORING_DRY_RUN_EVALUATION_FORMAT_UNSUPPORTED",
      message:
        "Agora could not derive a structured-record dry-run submission because the evaluation artifact is not a JSON object. Next step: upload a JSON rubric object and retry.",
      nextAction: "upload a JSON rubric object and retry.",
      blockingLayer: "dry_run",
      field: "execution",
      missingFields: [],
      candidateValues: [],
      reasonCodes: ["dry_run_evaluation_format_unsupported"],
      warnings: [],
    });
  }

  const parsedRubric = structuredRecordRubricSchema.safeParse(rubricDocument);
  if (!parsedRubric.success) {
    return stepFailure({
      kind: "awaiting_input",
      code: "AUTHORING_DRY_RUN_EVALUATION_FORMAT_UNSUPPORTED",
      message: buildStructuredRecordRubricValidationMessage({
        issues: parsedRubric.error.issues.map((issue) => ({
          code: issue.code,
          message: issue.message,
          path: issue.path,
          keys: "keys" in issue && Array.isArray(issue.keys) ? issue.keys : undefined,
        })),
      }),
      nextAction: "fix the rubric and retry.",
      blockingLayer: "dry_run",
      field: "execution",
      missingFields: [],
      candidateValues: [],
      reasonCodes: ["dry_run_evaluation_format_unsupported"],
      warnings: [],
    });
  }

  const rubric = parsedRubric.data;
  const submission: Record<string, unknown> = {};
  for (const field of rubric.required_fields) {
    submission[field] = `sample_${field}`;
  }
  for (const field of rubric.non_empty_array_fields) {
    submission[field] = [`sample_${field}`];
  }
  for (const [field, allowedValues] of Object.entries(
    rubric.allowed_string_values,
  )) {
    submission[field] = allowedValues[0];
  }

  return stepOk({
    content: JSON.stringify(submission),
  });
}

async function buildSubmissionSourceResult(input: {
  challengeSpec: TrustedChallengeSpecOutput;
  sampleSubmissionArtifactUri?: string;
  getTextImpl: GetTextFn;
}): Promise<AuthoringStepResult<{ content?: string; cid?: string }>> {
  const execution = resolveChallengeExecutionFromTrustedSpec(
    input.challengeSpec,
  );
  const submissionContract = input.challengeSpec.submission_contract;
  if (submissionContract.kind === "opaque_file") {
    if (!input.sampleSubmissionArtifactUri?.trim()) {
      return stepFailure({
        kind: "awaiting_input",
        code: "AUTHORING_DRY_RUN_SAMPLE_SUBMISSION_REQUIRED",
        message:
          "Opaque-file dry-run needs a sample submission artifact. Next step: attach the sample submission file and retry.",
        nextAction: "attach the sample submission file and retry.",
        blockingLayer: "dry_run",
        field: "sample_submission_artifact",
        missingFields: ["sample_submission_artifact"],
        candidateValues: [],
        reasonCodes: ["dry_run_sample_submission_required"],
        warnings: [],
      });
    }

    return stepOk({
      cid: input.sampleSubmissionArtifactUri,
    });
  }

  const evaluationUri = execution.execution.evaluation_artifact_uri;
  if (!evaluationUri) {
    return stepFailure({
      kind: "awaiting_input",
      code: "AUTHORING_DRY_RUN_MISSING_EVALUATION_BUNDLE",
      message:
        "This challenge needs a hidden evaluation table before dry-run execution. Next step: attach the missing evaluation artifact and retry.",
      nextAction: "attach the missing evaluation artifact and retry.",
      blockingLayer: "dry_run",
      field: "execution",
      missingFields: [],
      candidateValues: [],
      reasonCodes: ["dry_run_missing_evaluation_bundle"],
      warnings: [],
    });
  }

  const bundleText = await input.getTextImpl(evaluationUri);
  if (submissionContract.kind === "json_file") {
    if (bundleText.trim().length === 0) {
      return stepFailure({
        kind: "awaiting_input",
        code: "AUTHORING_DRY_RUN_EMPTY_EVALUATION_BUNDLE",
        message:
          "Agora could not build a dry-run submission because the evaluation bundle is empty. Next step: upload a non-empty evaluation file and retry.",
        nextAction: "upload a non-empty evaluation file and retry.",
        blockingLayer: "dry_run",
        field: "execution",
        missingFields: [],
        candidateValues: [],
        reasonCodes: ["dry_run_empty_evaluation_bundle"],
        warnings: [],
      });
    }

    if (execution.metric === "validation_score") {
      return buildStructuredRecordSampleSubmissionResult(bundleText);
    }

    try {
      JSON.parse(bundleText);
    } catch {
      return stepFailure({
        kind: "awaiting_input",
        code: "AUTHORING_DRY_RUN_EVALUATION_FORMAT_UNSUPPORTED",
        message:
          "Agora could not derive a dry-run submission because the evaluation artifact is not valid JSON. Next step: upload a valid JSON evaluation file and retry.",
        nextAction: "upload a valid JSON evaluation file and retry.",
        blockingLayer: "dry_run",
        field: "execution",
        missingFields: [],
        candidateValues: [],
        reasonCodes: ["dry_run_evaluation_format_unsupported"],
        warnings: [],
      });
    }

    return stepOk({
      content: bundleText,
    });
  }

  if (submissionContract.kind !== "csv_table") {
    return stepFailure({
      kind: "awaiting_input",
      code: "AUTHORING_DRY_RUN_UNSUPPORTED_CONTRACT",
      message:
        "This submission contract is not supported by standard dry-run yet. Next step: choose a supported submission format and retry.",
      nextAction: "choose a supported submission format and retry.",
      blockingLayer: "dry_run",
      field: "execution",
      missingFields: [],
      candidateValues: [],
      reasonCodes: ["dry_run_unsupported_contract"],
      warnings: [],
    });
  }

  const rows = parseCsv(bundleText);
  if (rows.length === 0) {
    return stepFailure({
      kind: "awaiting_input",
      code: "AUTHORING_DRY_RUN_EMPTY_EVALUATION_BUNDLE",
      message:
        "Agora could not build a dry-run submission because the evaluation bundle is empty. Next step: upload a non-empty evaluation file and retry.",
      nextAction: "upload a non-empty evaluation file and retry.",
      blockingLayer: "dry_run",
      field: "execution",
      missingFields: [],
      candidateValues: [],
      reasonCodes: ["dry_run_empty_evaluation_bundle"],
      warnings: [],
    });
  }

  const submissionColumns = submissionContract.columns;
  const submissionIdColumn = submissionColumns.id;
  const submissionValueColumn = submissionColumns.value;
  if (execution.execution.evaluation_contract.kind !== "csv_table") {
    return stepFailure({
      kind: "awaiting_input",
      code: "AUTHORING_DRY_RUN_UNSUPPORTED_CONTRACT",
      message:
        "The evaluation contract is not compatible with table dry-run. Next step: choose a supported execution family and retry.",
      nextAction: "choose a supported execution family and retry.",
      blockingLayer: "dry_run",
      field: "execution",
      missingFields: [],
      candidateValues: [],
      reasonCodes: ["dry_run_unsupported_contract"],
      warnings: [],
    });
  }
  const evaluationColumns = execution.execution.evaluation_contract.columns;
  if (!submissionIdColumn || !submissionValueColumn) {
    return stepFailure({
      kind: "awaiting_input",
      code: "AUTHORING_DRY_RUN_UNSUPPORTED_CONTRACT",
      message:
        "The submission contract is missing required ID/value columns. Next step: define the solver submission columns and retry.",
      nextAction: "define the solver submission columns and retry.",
      blockingLayer: "dry_run",
      field: "execution",
      missingFields: [],
      candidateValues: [],
      reasonCodes: ["dry_run_unsupported_contract"],
      warnings: [],
    });
  }

  const submissionRows: CsvRow[] = [];
  for (const row of rows) {
    const evaluationId = row[evaluationColumns.id];
    const evaluationValue = row[evaluationColumns.value];
    if (
      typeof evaluationId !== "string" ||
      evaluationId.length === 0 ||
      typeof evaluationValue !== "string" ||
      evaluationValue.length === 0
    ) {
      return stepFailure({
        kind: "awaiting_input",
        code: "AUTHORING_DRY_RUN_EVALUATION_FORMAT_UNSUPPORTED",
        message: `Agora could not derive dry-run predictions from the evaluation table. Next step: upload an evaluation file with ${evaluationColumns.id} and ${evaluationColumns.value} columns and retry.`,
        nextAction: `upload an evaluation file with ${evaluationColumns.id} and ${evaluationColumns.value} columns and retry.`,
        blockingLayer: "dry_run",
        field: "execution",
        missingFields: [],
        candidateValues: [],
        reasonCodes: ["dry_run_evaluation_format_unsupported"],
        warnings: [],
      });
    }
    submissionRows.push({
      [submissionIdColumn]: evaluationId,
      [submissionValueColumn]: evaluationValue,
    });
  }

  return stepOk({
    content: serializeCsv(submissionColumns.required, submissionRows),
  });
}

export async function executeAuthoringDryRunResult(
  input: {
    challengeSpec: TrustedChallengeSpecOutput;
    sampleSubmissionArtifactUri?: string;
    timeoutMs: number;
  },
  dependencies: {
    executeScoringPipelineImpl?: ExecuteScoringPipelineFn;
    getTextImpl?: GetTextFn;
  } = {},
): Promise<AuthoringStepResult<DryRunPreviewOutput>> {
  const executeScoringPipelineImpl =
    dependencies.executeScoringPipelineImpl ?? executeScoringPipeline;
  const getTextImpl = dependencies.getTextImpl ?? getText;
  const execution = resolveChallengeExecutionFromTrustedSpec(
    input.challengeSpec,
  );
  const submission = await buildSubmissionSourceResult({
    challengeSpec: input.challengeSpec,
    sampleSubmissionArtifactUri: input.sampleSubmissionArtifactUri,
    getTextImpl,
  });
  if (!submission.ok) {
    return submission;
  }

  const run = await executeScoringPipelineImpl({
    image: execution.image,
    evaluationBundle: execution.evaluationBundleCid
      ? { cid: execution.evaluationBundleCid }
      : undefined,
    mount: execution.mount,
    submission: submission.value,
    submissionContract: input.challengeSpec.submission_contract,
    evaluationContract: input.challengeSpec.execution.evaluation_contract,
    metric: execution.metric,
    policies: input.challengeSpec.execution.policies,
    timeoutMs: Math.min(input.timeoutMs, execution.limits.timeoutMs),
    limits: {
      memory: execution.limits.memory,
      cpus: execution.limits.cpus,
      pids: execution.limits.pids,
    },
  });

  try {
    if (!run.result.ok) {
      return stepFailure({
        kind: "awaiting_input",
        code: "AUTHORING_DRY_RUN_REJECTED",
        message: `Authoring dry-run failed: ${run.result.error ?? "the scorer rejected the sample submission"}. Next step: fix the uploaded files and retry.`,
        nextAction: "fix the uploaded files and retry.",
        blockingLayer: "dry_run",
        field: "execution",
        missingFields: [],
        candidateValues: [],
        reasonCodes: ["dry_run_rejected"],
        warnings: [],
      });
    }

    const sampleScore = summarizeDryRunScore({
      metric: execution.metric,
      score: run.result.score,
      details: run.result.details,
    });

    return stepOk({
      status: "validated",
      summary:
        input.challengeSpec.submission_contract.kind === "csv_table"
          ? `Agora executed the official scorer against a sample submission derived from the hidden evaluation table and got ${sampleScore}.`
          : input.challengeSpec.submission_contract.kind === "json_file"
            ? execution.metric === "validation_score"
              ? `Agora executed the official scorer against a structured JSON sample submission derived from the hidden validation rubric and got ${sampleScore}.`
              : `Agora executed the official scorer against an exact-copy sample submission derived from the hidden evaluation artifact and got ${sampleScore}.`
            : `Agora executed the official scorer against the poster-supplied sample submission artifact and got ${sampleScore}.`,
      sample_score: sampleScore,
    });
  } finally {
    await run.cleanup();
  }
}

export async function executeAuthoringDryRun(
  input: {
    challengeSpec: TrustedChallengeSpecOutput;
    sampleSubmissionArtifactUri?: string;
    timeoutMs: number;
  },
  dependencies: {
    executeScoringPipelineImpl?: ExecuteScoringPipelineFn;
    getTextImpl?: GetTextFn;
  } = {},
): Promise<DryRunPreviewOutput> {
  const result = await executeAuthoringDryRunResult(input, dependencies);
  if (result.ok) {
    return result.value;
  }
  throw new AgoraError(result.failure.message, {
    code: result.failure.code,
    status: result.failure.blockingLayer === "dry_run" ? 422 : 500,
  });
}
