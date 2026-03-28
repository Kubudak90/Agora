import assert from "node:assert/strict";
import test from "node:test";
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
  const detail = await checkOfficialScorerRegistry(async (_input, init) => {
    const auth = init?.headers;
    assert.ok(auth);
    const request = String(_input);
    const digest = request.includes("gems-tabular-scorer")
      ? "sha256:77bc19d75cb8185832f6506076215c63a33ea75c309906446333e66bf43a8bd3"
      : request.includes("gems-ranking-scorer")
        ? "sha256:6240d469c10c5325449e4aec584499f93397115ae1369682c5b7001a1d091582"
        : "sha256:f49cce6367ad6fe8f02ea9f65430507f13331248f50e2f87b8f3a50b0c5765a9";
    return new Response("", {
      status: 200,
      headers: {
        "docker-content-digest": digest,
      },
    });
  });

  assert.match(
    detail,
    /gems-tabular-scorer:sha-b8e40bc102b7a462d923287e984e342d015cd0e0 -> ghcr\.io\/andymolecule\/gems-tabular-scorer@sha256:77bc19d75cb8185832f6506076215c63a33ea75c309906446333e66bf43a8bd3/,
  );
  assert.match(
    detail,
    /gems-ranking-scorer:sha-b8e40bc102b7a462d923287e984e342d015cd0e0 -> ghcr\.io\/andymolecule\/gems-ranking-scorer@sha256:6240d469c10c5325449e4aec584499f93397115ae1369682c5b7001a1d091582/,
  );
  assert.match(
    detail,
    /gems-match-scorer:sha-b8e40bc102b7a462d923287e984e342d015cd0e0 -> ghcr\.io\/andymolecule\/gems-match-scorer@sha256:f49cce6367ad6fe8f02ea9f65430507f13331248f50e2f87b8f3a50b0c5765a9/,
  );
});
