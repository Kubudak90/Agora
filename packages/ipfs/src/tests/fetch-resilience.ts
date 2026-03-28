import assert from "node:assert/strict";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { resetConfigCache } from "@agora/common";

const tempDir = await fs.mkdtemp(path.join(os.tmpdir(), "agora-ipfs-fetch-"));

const originalEnv = { ...process.env };
const originalFetch = globalThis.fetch;

process.env.AGORA_IPFS_FETCH_TIMEOUT_MS = "20";
process.env.AGORA_IPFS_FETCH_MAX_ATTEMPTS = "2";
process.env.AGORA_IPFS_FETCH_RETRY_BASE_MS = "0";

const { getText } = await import("../fetch");

try {
  {
    let calls = 0;
    globalThis.fetch = (async () => {
      calls += 1;
      if (calls === 1) {
        return new Response("temporary", { status: 503 });
      }
      return new Response("ok", { status: 200 });
    }) as typeof fetch;

    const text = await getText("https://example.invalid/retry");
    assert.equal(text, "ok");
    assert.equal(calls, 2, "should retry once on 503");
  }

  {
    let calls = 0;
    globalThis.fetch = (async () => {
      calls += 1;
      return new Response("missing", { status: 404 });
    }) as typeof fetch;

    await assert.rejects(
      getText("https://example.invalid/not-found"),
      /404/,
    );
    assert.equal(calls, 1, "should not retry non-retryable 4xx status");
  }

  {
    let calls = 0;
    globalThis.fetch = ((_: string, init?: RequestInit) =>
      new Promise<Response>((_, reject) => {
        calls += 1;
        const signal = init?.signal;
        if (signal) {
          signal.addEventListener("abort", () => {
            const error = new Error("aborted");
            (error as Error & { name: string }).name = "AbortError";
            reject(error);
          });
        }
      })) as typeof fetch;

    await assert.rejects(
      getText("https://example.invalid/timeout"),
      /IPFS fetch timeout/,
    );
    assert.equal(calls, 2, "timeout should retry up to max attempts");
  }

  {
    process.env.AGORA_IPFS_LOCAL_DIR = path.join(tempDir, "local-store");
    resetConfigCache();
    const cid = "ipfs://local-smoke";
    const objectDir = path.join(
      process.env.AGORA_IPFS_LOCAL_DIR,
      "objects",
      "local-smoke",
    );
    await fs.mkdir(objectDir, { recursive: true });
    await fs.writeFile(path.join(objectDir, "content.bin"), "local-ok", "utf8");
    globalThis.fetch = (async () => {
      throw new Error("local IPFS mode should not call fetch");
    }) as typeof fetch;

    const text = await getText(cid);
    assert.equal(text, "local-ok");
  }
} finally {
  process.env = originalEnv;
  globalThis.fetch = originalFetch;
  resetConfigCache();
  await fs.rm(tempDir, { recursive: true, force: true });
}

console.log("fetch resilience tests passed");
