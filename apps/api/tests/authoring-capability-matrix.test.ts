import assert from "node:assert/strict";
import test from "node:test";
import { listAuthoringMetricCapabilities } from "@agora/common";
import { createAuthoringSessionRoutes } from "../src/routes/authoring-sessions.js";
import { buildAuthoringIr } from "../src/lib/authoring-ir.js";
import type { ApiEnv } from "../src/types.js";

function withPrincipal(principal: { type: "agent"; agent_id: string }) {
  return async (
    c: Parameters<
      NonNullable<
        Parameters<
          typeof createAuthoringSessionRoutes
        >[0]["requireAuthoringAgentMiddleware"]
      >
    >[0],
    next: () => Promise<void>,
  ) => {
    c.set("authoringPrincipal", principal);
    c.set("agentId", principal.agent_id);
    await next();
  };
}

function allowQuota() {
  return () =>
    (async (_c: unknown, next: () => Promise<void>) => {
      await next();
    }) as never;
}

function createValidationIssue(input: {
  field: string;
  code: string;
  message: string;
  nextAction: string;
}) {
  return {
    field: input.field,
    code: input.code,
    message: input.message,
    next_action: input.nextAction,
    blocking_layer: "input" as const,
    candidate_values: [],
  };
}

function buildExecutionPayload(input: {
  metric: string;
  submissionKind: "csv_table" | "json_file" | "opaque_file";
  requiredFields: string[];
}) {
  const execution: Record<string, string> = {
    metric: input.metric,
    submission_kind: input.submissionKind,
  };

  for (const field of input.requiredFields) {
    switch (field) {
      case "evaluation_artifact_id":
        execution.evaluation_artifact_id = "artifact-evaluation";
        break;
      case "sample_submission_artifact_id":
        execution.sample_submission_artifact_id = "artifact-sample";
        break;
      case "evaluation_id_column":
        execution.evaluation_id_column = "item_id";
        break;
      case "evaluation_value_column":
        execution.evaluation_value_column = "target_value";
        break;
      case "submission_id_column":
        execution.submission_id_column = "item_id";
        break;
      case "submission_value_column":
        execution.submission_value_column = "predicted_value";
        break;
      default:
        break;
    }
  }

  return execution;
}

function createIntent() {
  return {
    title: "Capability Matrix",
    description: "Validate one registry-declared capability pair.",
    payout_condition: "Highest score wins.",
    reward_total: "10",
    distribution: "winner_take_all" as const,
    deadline: "2026-12-31T00:00:00.000Z",
    dispute_window_hours: 0,
    domain: "other" as const,
    tags: [],
    timezone: "UTC",
  };
}

test("authoring preflight accepts every registry-declared capability pair at the boundary", async () => {
  const router = createAuthoringSessionRoutes({
    requireAuthoringAgentMiddleware: withPrincipal({
      type: "agent",
      agent_id: "agent-abc",
    }),
    requireWriteQuotaImpl: allowQuota(),
    createSupabaseClient: () => ({}) as never,
    normalizeAuthoringSessionFileInputs: async () => [],
    compileAuthoringSessionOutcome: async (input) => ({
      state: "awaiting_input",
      compilation: undefined,
      validation: {
        missing_fields: [
          createValidationIssue({
            field: "description",
            code: "AUTHORING_INPUT_REQUIRED",
            message:
              "Agora still needs a challenge description before it can continue.",
            nextAction: "Provide the description and retry.",
          }),
        ],
        invalid_fields: [],
        dry_run_failure: null,
        unsupported_reason: null,
      },
      authoringIr: buildAuthoringIr({
        intent: input.intent,
        uploadedArtifacts: input.uploadedArtifacts,
        sourceTitle: "Capability Matrix",
        origin: {
          provider: "direct",
          ingested_at: "2026-03-29T00:00:00.000Z",
        },
        metric: input.metricOverride ?? null,
        submissionKind: input.submissionKindOverride ?? null,
        evaluationArtifactId: input.evaluationArtifactIdOverride ?? null,
        sampleSubmissionArtifactId: input.sampleSubmissionArtifactIdOverride ?? null,
        evaluationIdColumn: input.evaluationIdColumnOverride ?? null,
        evaluationValueColumn: input.evaluationValueColumnOverride ?? null,
        submissionIdColumn: input.submissionIdColumnOverride ?? null,
        submissionValueColumn: input.submissionValueColumnOverride ?? null,
        assessmentOutcome: "awaiting_input",
        missingFields: ["description"],
      }),
    }),
  });

  for (const metricCapability of listAuthoringMetricCapabilities()) {
    for (const submissionOption of metricCapability.submissionOptions) {
      const response = await router.request("http://localhost/preflight", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          intent: createIntent(),
          execution: buildExecutionPayload({
            metric: metricCapability.metric,
            submissionKind: submissionOption.submissionKind,
            requiredFields: submissionOption.requiredExecutionFields,
          }),
        }),
      });

      assert.equal(
        response.status,
        200,
        `${metricCapability.metric}/${submissionOption.submissionKind} should be accepted by preflight`,
      );
      const payload = (await response.json()) as {
        data: {
          state: string;
          resolved: {
            execution: {
              metric?: string;
              submission_kind?: string;
            };
          };
        };
        meta: {
          operation: {
            kind: string;
            applied: boolean;
            persisted: boolean;
          };
        };
      };

      assert.equal(payload.meta.operation.kind, "preflight");
      assert.equal(payload.meta.operation.applied, false);
      assert.equal(payload.meta.operation.persisted, false);
      assert.equal(
        payload.data.resolved.execution.metric,
        metricCapability.metric,
      );
      assert.equal(
        payload.data.resolved.execution.submission_kind,
        submissionOption.submissionKind,
      );
      assert.equal(payload.data.state, "awaiting_input");
    }
  }
});
