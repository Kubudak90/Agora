import assert from "node:assert/strict";
import {
  authoringCapabilitiesSchema,
  authoringArtifactSchemasResponseSchema,
  authoringArtifactResponseSchema,
  authoringSessionErrorEnvelopeSchema,
  authoringSessionMutationResponseSchema,
  authoringSessionResponseSchema,
  authoringSessionSchema,
  authoringPreflightRequestSchema,
  createAuthoringSessionRequestSchema,
  patchAuthoringSessionRequestSchema,
  walletPublishPreparationResponseSchema,
  walletPublishPreparationSchema,
} from "../index.js";

const createRequest = createAuthoringSessionRequestSchema.parse({
  intent: {
    title: "KRAS docking challenge",
  },
  execution: {
    metric: "spearman",
    submission_kind: "csv_table",
  },
  provenance: {
    source: "beach",
    external_id: "thread-abc",
  },
});
assert.equal(createRequest.execution?.metric, "spearman");
assert.equal(createRequest.execution?.submission_kind, "csv_table");

const unresolvedExecutionRequest = createAuthoringSessionRequestSchema.parse({
  execution: {
    metric: "spearman",
  },
});
assert.equal(unresolvedExecutionRequest.execution?.metric, "spearman");
assert.equal(unresolvedExecutionRequest.execution?.submission_kind, undefined);

const patchRequest = patchAuthoringSessionRequestSchema.parse({
  execution: {
    metric: "exact_match",
    submission_kind: "json_file",
    evaluation_artifact_id: "art-123",
  },
});
assert.equal(patchRequest.execution?.evaluation_artifact_id, "art-123");
assert.equal(patchRequest.execution?.submission_kind, "json_file");

const opaqueRequest = patchAuthoringSessionRequestSchema.parse({
  execution: {
    metric: "exact_match",
    submission_kind: "opaque_file",
    evaluation_artifact_id: "art-123",
    sample_submission_artifact_id: "art-456",
  },
});
if (opaqueRequest.execution?.submission_kind !== "opaque_file") {
  throw new Error("expected opaque_file execution branch");
}
assert.equal(opaqueRequest.execution.sample_submission_artifact_id, "art-456");
assert.equal(opaqueRequest.execution.submission_kind, "opaque_file");

const mixedModePatch = patchAuthoringSessionRequestSchema.safeParse({
  execution: {
    metric: "exact_match",
    submission_kind: "json_file",
    evaluation_artifact_id: "art-123",
    evaluation_id_column: "sample_id",
  },
});
assert.equal(
  mixedModePatch.success,
  false,
  "json_file execution input should reject csv-only column fields at the boundary",
);

const capabilities = authoringCapabilitiesSchema.parse({
  metrics: [
    {
      metric: "ndcg",
      label: "NDCG",
      objective: "maximize",
      template_id: "official_ranking_metric_v1",
      template_label: "Official Ranking Metric V1",
      submission_options: [
        {
          evaluator_archetype: {
            id: "structured_table_score",
            label: "Structured Table Score",
            description:
              "Score a structured table submission against deterministic rules or hidden structured evaluation data.",
          },
          submission_kind: "csv_table",
          required_fields: [
            "metric",
            "submission_kind",
            "evaluation_artifact_id",
            "evaluation_id_column",
            "evaluation_value_column",
            "submission_id_column",
            "submission_value_column",
          ],
          forbidden_fields: ["sample_submission_artifact_id"],
          artifact_contracts: [
            {
              artifact_role: "evaluation_artifact",
              required: true,
              schema_id: "tabular_evaluation_csv_v1",
              description:
                "Upload the hidden benchmark CSV table that contains the evaluation rows and hidden relevance values.",
            },
          ],
          guidance: {
            summary:
              "Score a solver CSV ranking against a hidden benchmark ranking with a deterministic ranking metric.",
            evaluation_artifact_description:
              "Upload the hidden benchmark CSV table that contains each item id and its hidden relevance or reference ranking signal.",
            submission_description:
              "Solvers submit a CSV table with one row per known item id and a numeric ranking score column.",
            dry_run_description:
              "Agora dry-runs the scorer with a synthetic CSV submission derived from the hidden benchmark ranking table.",
            sample_submission_required: false,
            use_cases: [
              "Ranking benchmarks where solvers prioritize molecules, genes, papers, or search results against hidden relevance labels.",
            ],
            follow_up_topics: [
              "Which column uniquely identifies each ranked item?",
            ],
          },
        },
      ],
    },
  ],
});
assert.equal(capabilities.metrics[0]?.template_id, "official_ranking_metric_v1");
assert.equal(
  capabilities.metrics[0]?.submission_options[0]?.artifact_contracts[0]
    ?.schema_id,
  "tabular_evaluation_csv_v1",
);

const transportDomainPatch = patchAuthoringSessionRequestSchema.parse({
  intent: {
    domain: "biology",
  },
});
assert.equal(transportDomainPatch.intent?.domain, "biology");

const session = authoringSessionSchema.parse({
  id: "session-123",
  state: "awaiting_input",
  publish_wallet_address: null,
  resolved: {
    intent: {
      title: "Docking challenge against KRAS",
    },
    execution: {
      metric: "spearman",
      objective: "maximize",
      evaluation_artifact_id: "art-123",
    },
  },
  validation: {
    missing_fields: [
      {
        field: "metric",
        code: "AUTHORING_INPUT_REQUIRED",
        message: "Agora still needs the scoring metric.",
        next_action: "Provide the metric and retry.",
        blocking_layer: "input",
        candidate_values: [],
      },
    ],
    invalid_fields: [],
    dry_run_failure: null,
    unsupported_reason: null,
  },
  readiness: {
    spec: {
      status: "pending",
      code: "spec_pending_input",
      message:
        "Agora still needs enough structured input to build the canonical challenge spec.",
    },
    artifact_binding: {
      status: "pending",
      code: "artifact_binding_pending",
      message:
        "Agora still needs a valid evaluation artifact binding and column mappings.",
    },
    scorer: {
      status: "pending",
      code: "scorer_pending_metric",
      message:
        "Agora still needs a supported metric before it can resolve the official scorer.",
    },
    dry_run: {
      status: "pending",
      code: "dry_run_pending",
      message: "Dry-run validation has not passed yet for this session.",
    },
    publishable: false,
  },
  checklist: null,
  compilation: null,
  artifacts: [
    {
      artifact_id: "art-123",
      uri: "ipfs://QmXyz",
      file_name: "ligands.csv",
      role: null,
      source_url: "https://example.com/ligands.csv",
    },
  ],
  provenance: {
    source: "beach",
    external_id: "thread-abc",
  },
  challenge_id: null,
  contract_address: null,
  spec_cid: null,
  tx_hash: null,
  created_at: "2026-03-22T00:00:00+00:00",
  updated_at: "2026-03-22T00:00:00+00:00",
  expires_at: "2026-03-23T00:00:00+00:00",
});
assert.equal(session.publish_wallet_address, null);

const sessionResponse = authoringSessionResponseSchema.parse({
  data: session,
});
assert.equal(sessionResponse.data.id, "session-123");

const mutationResponse = authoringSessionMutationResponseSchema.parse({
  data: session,
  meta: {
    operation: {
      kind: "create",
      applied: true,
      persisted: true,
      state_before: null,
      state_after: "awaiting_input",
    },
  },
});
assert.equal(mutationResponse.meta.operation.kind, "create");
assert.equal(mutationResponse.meta.operation.persisted, true);

const errorEnvelope = authoringSessionErrorEnvelopeSchema.parse({
  error: {
    code: "TX_REVERTED",
    message:
      "Authoring challenge creation cannot be submitted because preflight simulation reverted. InvalidSubmissionLimits.",
    next_action:
      "Confirm the compiled reward, deadline, dispute window, minimum score, and submission limits fit the active factory constraints, then retry publish from the bound wallet.",
    details: {
      phase: "simulate",
      operation: "createChallenge",
      revertErrorName: "InvalidSubmissionLimits",
    },
  },
});
assert.equal(errorEnvelope.error.code, "TX_REVERTED");
assert.equal(
  errorEnvelope.error.details?.revertErrorName,
  "InvalidSubmissionLimits",
);

const serviceUnavailableEnvelope = authoringSessionErrorEnvelopeSchema.parse({
  error: {
    code: "service_unavailable",
    message:
      "Authoring publish could not bind the publish wallet because the runtime is not aligned with the active schema.",
    next_action:
      "Reset the Supabase schema, apply packages/db/supabase/migrations/001_baseline.sql, reload the PostgREST schema cache, then restart the affected services.",
  },
});
assert.equal(serviceUnavailableEnvelope.error.code, "service_unavailable");

const artifactResponse = authoringArtifactResponseSchema.parse({
  data: {
    artifact_id: "art-123",
    uri: "ipfs://QmXyz",
    file_name: "ligands.csv",
    role: null,
    source_url: "https://example.com/ligands.csv",
  },
});
assert.equal(artifactResponse.data.artifact_id, "art-123");

const artifactSchemasResponse = authoringArtifactSchemasResponseSchema.parse({
  data: {
    schemas: [
      {
        schema_id: "structured_record_rubric_v1",
        title: "Structured Record Rubric V1",
        description:
          "Hidden JSON rubric for structured-record validation challenges.",
        format: "json_schema",
        json_schema: {
          type: "object",
          properties: {
            required_fields: {
              type: "array",
            },
          },
        },
        file_constraints: {
          extension: ".json",
          mime: "application/json",
        },
        examples: [
          {
            name: "incident-rubric.json",
            description: "Require one or more structured fields.",
            value: {
              required_fields: ["incident_id"],
            },
          },
        ],
      },
    ],
  },
});
assert.equal(
  artifactSchemasResponse.data.schemas[0]?.schema_id,
  "structured_record_rubric_v1",
);

const preflightRequest = authoringPreflightRequestSchema.parse({
  intent: {
    title: "JSON exact match benchmark",
  },
  execution: {
    metric: "exact_match",
    submission_kind: "json_file",
    evaluation_artifact_id: "art-123",
  },
});
assert.equal(preflightRequest.execution?.submission_kind, "json_file");

const invalidWalletPreparation = walletPublishPreparationSchema.safeParse({
  spec_cid: "ipfs://bafybeiexample",
  publish_wallet_address: "0x0000000000000000000000000000000000000003",
  chain_id: 8453,
  factory_address: "0x0000000000000000000000000000000000000001",
  usdc_address: "0x0000000000000000000000000000000000000002",
  reward_units: "1000000",
  current_allowance_units: "0",
  needs_approval: true,
  deadline_seconds: 1_900_000_000,
  dispute_window_hours: -1,
  minimum_score_wad: "0",
  distribution_type: 0,
  lab_tba: "0x0000000000000000000000000000000000000000",
  max_submissions_total: 100,
  max_submissions_per_solver: 3,
  approve_tx: null,
  create_challenge_tx: {
    to: "0x0000000000000000000000000000000000000001",
    data: "0x1234",
    value: "0",
  },
});
assert.equal(
  invalidWalletPreparation.success,
  false,
  "wallet publish preparation should reject invalid approval state and negative dispute windows",
);

const walletPreparation = walletPublishPreparationResponseSchema.parse({
  data: {
    spec_cid: "ipfs://bafybeiexample",
    publish_wallet_address: "0x0000000000000000000000000000000000000003",
    chain_id: 8453,
    factory_address: "0x0000000000000000000000000000000000000001",
    usdc_address: "0x0000000000000000000000000000000000000002",
    reward_units: "1000000",
    current_allowance_units: "0",
    needs_approval: true,
    deadline_seconds: 1_900_000_000,
    dispute_window_hours: 168,
    minimum_score_wad: "0",
    distribution_type: 0,
    lab_tba: "0x0000000000000000000000000000000000000000",
    max_submissions_total: 100,
    max_submissions_per_solver: 3,
    approve_tx: {
      to: "0x0000000000000000000000000000000000000002",
      data: "0x1234",
      value: "0",
    },
    create_challenge_tx: {
      to: "0x0000000000000000000000000000000000000001",
      data: "0x5678",
      value: "0",
    },
  },
});
assert.equal(walletPreparation.data.reward_units, "1000000");
assert.equal(walletPreparation.data.needs_approval, true);

console.log("authoring session API schemas passed");
