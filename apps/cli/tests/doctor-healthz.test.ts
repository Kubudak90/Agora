import assert from "node:assert/strict";
import test from "node:test";
import { listOfficialScorers, parseGhcrImageReference } from "@agora/common";
import {
  checkApiHealth,
  checkOfficialScorerRegistry,
  checkSubmissionPublicKey,
} from "../src/commands/doctor.js";

test("doctor checks the canonical /api/health route on a web origin", async () => {
  const calls: string[] = [];

  const detail = await checkApiHealth(
    "https://agora-market.vercel.app",
    async (input) => {
      const url = String(input);
      calls.push(url);
      return new Response(JSON.stringify({ ok: true }), { status: 200 });
    },
  );

  assert.equal(detail, "api/health ok");
  assert.deepEqual(calls, ["https://agora-market.vercel.app/api/health"]);
});

test("doctor checks the canonical /api/health route on a direct API origin", async () => {
  const calls: string[] = [];

  const detail = await checkApiHealth("https://api.example", async (input) => {
    const url = String(input);
    calls.push(url);
    return new Response(JSON.stringify({ ok: true }), { status: 200 });
  });

  assert.equal(detail, "api/health ok");
  assert.deepEqual(calls, ["https://api.example/api/health"]);
});

test("doctor validates the submission sealing public key endpoint", async () => {
  const detail = await checkSubmissionPublicKey(
    "https://api.example",
    async () =>
      new Response(
        JSON.stringify({
          data: {
            kid: "submission-seal",
            version: "sealed_submission_v2",
          },
        }),
        { status: 200, headers: { "content-type": "application/json" } },
      ),
  );

  assert.equal(detail, "kid=submission-seal, version=sealed_submission_v2");
});

test("doctor validates official scorer tags against pinned digests", async () => {
  const registryRows = Array.from(
    new Map(
      listOfficialScorers().map((entry) => [
        entry.scorerImageTag,
        {
          tag: entry.scorerImageTag,
          pinned: entry.scorerImage,
          parsed: parseGhcrImageReference(entry.scorerImageTag),
        },
      ]),
    ).values(),
  );

  const detail = await checkOfficialScorerRegistry(async (_input, init) => {
    const auth = init?.headers;
    assert.ok(auth);
    const request = String(_input);
    const registryRow = registryRows.find((row) => {
      if (!row.parsed?.imagePath || !row.parsed.tag) {
        return false;
      }
      return (
        request.includes(`repository:${row.parsed.imagePath}:pull`) ||
        request.includes(`/v2/${row.parsed.imagePath}/manifests/${row.parsed.tag}`)
      );
    });

    assert.ok(registryRow, `unexpected mocked doctor request: ${request}`);

    if (request.includes("https://ghcr.io/token?")) {
      return new Response(JSON.stringify({ token: "test-token" }), {
        status: 200,
        headers: {
          "content-type": "application/json",
        },
      });
    }

    return new Response("", {
      status: 200,
      headers: {
        "docker-content-digest": registryRow.pinned.replace(
          /^.+@/,
          "",
        ),
      },
    });
  });

  for (const row of registryRows) {
    assert.match(
      detail,
      new RegExp(`${row.tag.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")} -> ${row.pinned.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}`),
    );
  }
});
