import assert from "node:assert/strict";
import test from "node:test";
import { normalizeExternalArtifactsForDraft } from "../src/lib/authoring-artifacts.js";
import { createDirectAuthoringSessionArtifact } from "../src/lib/authoring-session-artifacts.js";

test("external authoring artifacts infer a filename extension from MIME type", async () => {
  let pinnedFileName = "";
  const artifacts = await normalizeExternalArtifactsForDraft({
    artifacts: [
      {
        source_url: "https://example.com/download?id=123",
      },
    ],
    fetchImpl: async () =>
      new Response("hello world", {
        status: 200,
        headers: {
          "content-type": "text/plain",
        },
      }),
    pinFileImpl: async (_path, fileName) => {
      pinnedFileName = fileName;
      return "ipfs://bafyartifact";
    },
  });

  assert.equal(artifacts[0]?.file_name, "download.txt");
  assert.equal(artifacts[0]?.mime_type, "text/plain");
  assert.equal(pinnedFileName, "download.txt");
});

test("direct authoring uploads infer a filename extension from MIME type", async () => {
  let pinnedFileName = "";
  const artifact = await createDirectAuthoringSessionArtifact({
    bytes: new TextEncoder().encode("print('hello')\n"),
    fileName: "submission",
    mimeType: "text/x-python",
    pinFileImpl: async (_path, fileName) => {
      pinnedFileName = fileName;
      return "ipfs://bafyupload";
    },
  });

  assert.equal(artifact.file_name, "submission.py");
  assert.equal(artifact.mime_type, "text/x-python");
  assert.equal(pinnedFileName, "submission.py");
});
