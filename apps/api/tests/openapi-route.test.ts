import assert from "node:assert/strict";
import test from "node:test";
import { createApp } from "../src/app.js";

test("openapi document is served from well-known path", async () => {
  const app = createApp();
  const response = await app.request(
    new Request("http://localhost/.well-known/openapi.json"),
  );

  assert.equal(response.status, 200);
  const body = (await response.json()) as {
    openapi: string;
    paths: Record<string, unknown>;
    components?: {
      schemas?: Record<string, unknown>;
    };
  };

  assert.equal(body.openapi, "3.1.0");
  assert.ok("/api/challenges" in body.paths);
  assert.ok(
    "post" in (body.paths["/api/challenges"] as Record<string, unknown>),
  );
  assert.ok("/api/agents/register" in body.paths);
  assert.ok("/api/agents/me" in body.paths);
  assert.ok("/api/agents/keys/{id}/revoke" in body.paths);
  assert.ok("/api/agents/me/notifications/webhook" in body.paths);
  assert.ok("/api/authoring/uploads" in body.paths);
  assert.ok("/api/authoring/capabilities" in body.paths);
  assert.ok("/api/authoring/artifact-schemas" in body.paths);
  assert.ok("/api/authoring/preflight" in body.paths);
  assert.ok("/api/authoring/sessions" in body.paths);
  assert.ok("/api/authoring/sessions/{id}" in body.paths);
  assert.ok("/api/verify" in body.paths);
  assert.ok("/api/notification-health" in body.paths);
  assert.ok(
    "patch" in (body.paths["/api/agents/me"] as Record<string, unknown>),
    "agent profile route should advertise PATCH /api/agents/me",
  );
  assert.ok(
    "patch" in
      (body.paths["/api/authoring/sessions/{id}"] as Record<string, unknown>),
  );
  assert.ok("/api/authoring/sessions/{id}/publish" in body.paths);
  assert.ok("/api/authoring/sessions/{id}/confirm-publish" in body.paths);
  assert.ok("/api/submissions/upload" in body.paths);
  assert.ok("/api/submissions/{id}/status" in body.paths);
  assert.ok("/api/submissions/by-intent/{intentId}/status" in body.paths);
  assert.ok("/api/submissions" in body.paths);
  assert.ok(!("/api/submissions/attach-metadata" in body.paths));

  const authoringListPath = body.paths["/api/authoring/sessions"] as {
    get?: {
      responses?: Record<string, unknown>;
    };
    post?: {
      responses?: Record<string, unknown>;
    };
  };
  const authoringListResponses = authoringListPath.get?.responses ?? {};
  const authoringCreateResponses = authoringListPath.post?.responses ?? {};
  assert.ok(
    "200" in authoringListResponses,
    "authoring list should advertise a success response",
  );
  assert.ok(
    "200" in authoringCreateResponses,
    "authoring create should advertise a success response",
  );
  const authoringSessionPath = body.paths["/api/authoring/sessions/{id}"] as {
    get?: {
      responses?: Record<string, unknown>;
    };
    patch?: {
      responses?: Record<string, unknown>;
    };
  };
  assert.ok(
    "200" in (authoringSessionPath.get?.responses ?? {}),
    "authoring session read should advertise a success response",
  );
  assert.ok(
    "200" in (authoringSessionPath.patch?.responses ?? {}),
    "authoring session patch should advertise a success response",
  );

  const uploadPath = body.paths["/api/submissions/upload"] as {
    post?: {
      requestBody?: {
        content?: Record<string, unknown>;
      };
    };
  };
  const uploadContent = uploadPath.post?.requestBody?.content ?? {};
  assert.ok(
    "application/octet-stream" in uploadContent,
    "submission upload should advertise raw octet-stream bodies",
  );
  assert.ok(
    "multipart/form-data" in uploadContent,
    "submission upload should advertise multipart form uploads",
  );
  assert.equal(
    "application/json" in uploadContent,
    false,
    "submission upload should not advertise JSON bodies",
  );

  const registerPath = body.paths["/api/submissions"] as {
    post?: {
      responses?: Record<string, unknown>;
    };
  };
  const registerResponses = registerPath.post?.responses ?? {};
  assert.ok(
    "200" in registerResponses,
    "submission registration should advertise the normal success response",
  );
  assert.ok(
    "202" in registerResponses,
    "submission registration should advertise the warning success response",
  );

  const authoringUploadPath = body.paths["/api/authoring/uploads"] as {
    post?: {
      responses?: Record<string, unknown>;
    };
  };
  assert.ok(
    "200" in (authoringUploadPath.post?.responses ?? {}),
    "authoring upload should advertise a wrapped success response",
  );

  const healthPath = body.paths["/api/health"] as {
    get?: {
      responses?: Record<string, unknown>;
    };
  };
  assert.ok(
    "503" in (healthPath.get?.responses ?? {}),
    "api health should advertise readiness failures",
  );

  const notificationHealthPath = body.paths["/api/notification-health"] as {
    get?: {
      responses?: Record<string, unknown>;
    };
  };
  assert.ok(
    "503" in (notificationHealthPath.get?.responses ?? {}),
    "notification health should advertise stalled delivery failures",
  );

  const verifyPath = body.paths["/api/verify"] as {
    post?: {
      deprecated?: boolean;
      responses?: Record<string, unknown>;
    };
  };
  assert.ok(
    "410" in (verifyPath.post?.responses ?? {}),
    "verify should advertise that persisted writes are disabled",
  );
  assert.equal(
    verifyPath.post?.deprecated,
    true,
    "verify should be marked deprecated in the OpenAPI document",
  );

  const authoringExecutionInput = body.components?.schemas
    ?.AuthoringSessionExecutionInput as {
    oneOf?: Array<{
      additionalProperties?: boolean;
      required?: string[];
      properties?: Record<string, { enum?: string[] }>;
    }>;
  };
  assert.equal(
    authoringExecutionInput.oneOf?.length,
    4,
    "execution input should expose unresolved plus three transport branches",
  );
  assert.equal(
    authoringExecutionInput.oneOf?.[0]?.additionalProperties,
    false,
    "execution branches should not allow undeclared fields",
  );
  assert.deepEqual(
    authoringExecutionInput.oneOf?.[1]?.properties?.submission_kind?.enum,
    ["csv_table"],
  );
  assert.deepEqual(
    authoringExecutionInput.oneOf?.[2]?.properties?.submission_kind?.enum,
    ["json_file"],
  );
  assert.deepEqual(
    authoringExecutionInput.oneOf?.[3]?.properties?.submission_kind?.enum,
    ["opaque_file"],
  );
  assert.deepEqual(authoringExecutionInput.oneOf?.[3]?.required, [
    "submission_kind",
  ]);

  const authoringCapabilitiesPath = body.paths[
    "/api/authoring/capabilities"
  ] as {
    get?: {
      responses?: Record<string, unknown>;
    };
  };
  assert.ok(
    "200" in (authoringCapabilitiesPath.get?.responses ?? {}),
    "authoring capabilities should advertise a success response",
  );

  const authoringMetricCapability = body.components?.schemas
    ?.AuthoringMetricCapability as {
    properties?: Record<string, unknown>;
  };
  assert.ok(
    "submission_options" in (authoringMetricCapability.properties ?? {}),
    "authoring metric capability schema should expose submission options",
  );

  const authoringSubmissionKindCapability = body.components?.schemas
    ?.AuthoringSubmissionKindCapability as {
    properties?: Record<string, unknown>;
  };
  assert.ok(
    "guidance" in (authoringSubmissionKindCapability.properties ?? {}),
    "authoring submission kind capabilities should expose registry guidance",
  );
  assert.ok(
    "forbidden_fields" in (authoringSubmissionKindCapability.properties ?? {}),
    "authoring submission kind capabilities should expose forbidden execution fields",
  );
  assert.ok(
    "artifact_contracts" in
      (authoringSubmissionKindCapability.properties ?? {}),
    "authoring submission kind capabilities should expose artifact contract references",
  );
  assert.ok(
    !("template_id" in (authoringSubmissionKindCapability.properties ?? {})),
    "authoring submission kind capabilities should not duplicate template ids",
  );
  assert.ok(
    "evaluator_archetype" in
      (authoringSubmissionKindCapability.properties ?? {}),
    "authoring submission kind capabilities should expose evaluator archetypes",
  );
  assert.ok(
    "template_id" in (authoringMetricCapability.properties ?? {}),
    "authoring metric capabilities should expose template ids",
  );
  const authoringCapabilitiesResponse = body.components?.schemas
    ?.AuthoringCapabilitiesResponse as {
    properties?: Record<string, unknown>;
  };
  assert.ok(
    authoringCapabilitiesResponse,
    "openapi should expose the authoring capabilities response schema",
  );
  const authoringArtifactSchemasResponse = body.components?.schemas
    ?.AuthoringArtifactSchemasResponse as {
    properties?: Record<string, unknown>;
  };
  assert.ok(
    authoringArtifactSchemasResponse,
    "openapi should expose the artifact schema directory response",
  );
  const authoringMutationResponse = body.components?.schemas
    ?.AuthoringSessionMutationResponse as {
    properties?: Record<string, unknown>;
  };
  assert.ok(
    authoringMutationResponse,
    "openapi should expose mutation response metadata for create, patch, and preflight",
  );
  const authoringOperationMeta = body.components?.schemas
    ?.AuthoringSessionOperationMeta as {
    properties?: Record<string, unknown>;
  };
  assert.ok(
    "state_before" in (authoringOperationMeta.properties ?? {}),
    "operation meta should distinguish mutation status from the session snapshot",
  );
  const authoringPreflightRequest = body.components?.schemas
    ?.AuthoringPreflightRequest as {
    properties?: Record<string, unknown>;
  };
  assert.ok(
    "session_id" in (authoringPreflightRequest.properties ?? {}),
    "preflight request should optionally target an existing session",
  );

  const authoringSubmissionKindGuidance = body.components?.schemas
    ?.AuthoringSubmissionKindGuidance as {
    properties?: Record<string, unknown>;
  };
  assert.ok(
    "sample_submission_required" in
      (authoringSubmissionKindGuidance.properties ?? {}),
    "authoring submission kind guidance should expose dry-run requirements",
  );
  assert.ok(
    "use_cases" in (authoringSubmissionKindGuidance.properties ?? {}),
    "authoring submission kind guidance should expose use cases",
  );
  assert.ok(
    "follow_up_topics" in (authoringSubmissionKindGuidance.properties ?? {}),
    "authoring submission kind guidance should expose follow-up topics",
  );
});
