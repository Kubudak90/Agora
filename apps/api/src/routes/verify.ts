import { Hono } from "hono";
import { jsonError } from "../lib/api-error.js";
import type { ApiEnv } from "../types.js";

export function createVerifyRouter() {
  const router = new Hono<ApiEnv>();

  router.post("/", async (c) =>
    jsonError(c, {
      status: 410,
      code: "VERIFICATION_WRITE_DISABLED",
      message:
        "Persisted verification records are disabled. Next step: run `agora verify-public` locally, or use `agora verify` inside a trusted operator environment.",
      nextAction:
        "Use the read-only verification commands instead of posting a verification record.",
    }),
  );

  return router;
}

export default createVerifyRouter();
