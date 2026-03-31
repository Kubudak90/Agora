import assert from "node:assert/strict";
import test from "node:test";
import { createVerifyRouter } from "../src/routes/verify.js";

test("verify route is disabled and points callers to read-only verification", async () => {
  const router = createVerifyRouter();

  const response = await router.request(
    new Request("http://localhost/", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        submissionId: "11111111-1111-1111-1111-111111111111",
        computedScore: 100,
        matchesOriginal: true,
      }),
    }),
  );

  assert.equal(response.status, 410);
  assert.deepEqual(await response.json(), {
    error: {
      message:
        "Persisted verification records are disabled. Next step: run `agora verify-public` locally, or use `agora verify` inside a trusted operator environment.",
      code: "VERIFICATION_WRITE_DISABLED",
      retriable: false,
      next_action:
        "Use the read-only verification commands instead of posting a verification record.",
    },
  });
});
