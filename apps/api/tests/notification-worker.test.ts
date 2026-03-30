import assert from "node:assert/strict";
import test from "node:test";
import type {
  AgentNotificationEndpointRow,
  AgentNotificationOutboxRow,
} from "@agora/db";
import { deliverNotification } from "../src/worker/notifications.js";

const activeEndpoint: AgentNotificationEndpointRow = {
  id: "11111111-1111-4111-8111-111111111111",
  agent_id: "22222222-2222-4222-8222-222222222222",
  webhook_url: "https://agent.example.com/webhook",
  signing_secret_ciphertext: "encv1:bad:secret:payload",
  signing_secret_key_version: "v1",
  status: "active",
  last_delivery_at: null,
  last_error: null,
  created_at: "2026-03-27T00:00:00.000Z",
  updated_at: "2026-03-27T00:00:00.000Z",
  disabled_at: null,
};

const queuedNotification: AgentNotificationOutboxRow = {
  id: "33333333-3333-4333-8333-333333333333",
  agent_id: activeEndpoint.agent_id,
  endpoint_id: activeEndpoint.id,
  challenge_id: "44444444-4444-4444-8444-444444444444",
  solver_address: "0x0000000000000000000000000000000000000001",
  event_type: "payout.claimable",
  dedupe_key:
    "payout.claimable:44444444-4444-4444-8444-444444444444:22222222-2222-4222-8222-222222222222:0x0000000000000000000000000000000000000001",
  payload_json: { id: "payload-1" },
  status: "delivering",
  attempts: 1,
  max_attempts: 5,
  next_attempt_at: "2026-03-27T00:00:00.000Z",
  locked_at: "2026-03-27T00:00:00.000Z",
  locked_by: "worker-1",
  delivered_at: null,
  last_error: null,
  created_at: "2026-03-27T00:00:00.000Z",
  updated_at: "2026-03-27T00:00:00.000Z",
};

test("deliverNotification marks signing-secret preparation failures as failed rows", async () => {
  let markedFailure: {
    notificationId: string;
    endpointId: string;
    errorMessage: string;
    attempts: number;
    maxAttempts: number;
    delayMs?: number;
    permanent?: boolean;
  } | null = null;
  let postCalled = false;

  await deliverNotification(
    {} as never,
    queuedNotification,
    "worker-1",
    { hasLostLease: () => false },
    {
      getEndpoint: async () => activeEndpoint,
      readRuntimeConfig: () => ({ masterKey: "bad-key" }),
      decryptSigningSecret: () => {
        throw new Error("Unsupported state or unable to authenticate data");
      },
      markFailed: async (_db, input) => {
        markedFailure = input;
      },
      markDelivered: async () => {
        throw new Error("delivery should not succeed");
      },
      postNotification: async () => {
        postCalled = true;
        return new Response(null, { status: 200 });
      },
      log: () => undefined,
    },
  );

  assert.equal(postCalled, false);
  assert.ok(markedFailure);
  assert.equal(markedFailure?.notificationId, queuedNotification.id);
  assert.equal(markedFailure?.endpointId, activeEndpoint.id);
  assert.equal(markedFailure?.permanent, true);
  assert.match(
    markedFailure?.errorMessage ?? "",
    /AGORA_AGENT_NOTIFICATION_MASTER_KEY/,
  );
  assert.match(
    markedFailure?.errorMessage ?? "",
    /Unsupported state or unable to authenticate data/,
  );
});

test("deliverNotification still marks successful webhook deliveries as delivered", async () => {
  let delivered: {
    notificationId: string;
    endpointId: string;
  } | null = null;

  await deliverNotification(
    {} as never,
    queuedNotification,
    "worker-1",
    { hasLostLease: () => false },
    {
      getEndpoint: async () => activeEndpoint,
      readRuntimeConfig: () => ({ masterKey: "good-key" }),
      decryptSigningSecret: () => "whsec_test",
      markFailed: async () => {
        throw new Error("successful delivery should not be marked failed");
      },
      markDelivered: async (_db, input) => {
        delivered = input;
      },
      postNotification: async () => new Response(null, { status: 204 }),
      log: () => undefined,
    },
  );

  assert.deepEqual(delivered, {
    notificationId: queuedNotification.id,
    endpointId: activeEndpoint.id,
  });
});
