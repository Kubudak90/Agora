import fs from "node:fs/promises";
import path from "node:path";

const repoRoot = path.resolve(import.meta.dirname, "..");

const checks = [
  {
    file: "scripts/hosted-smoke.sh",
    required: [
      {
        pattern: /scripts\/build-hosted-smoke-challenge\.ts/,
        message:
          "hosted-smoke.sh must generate the canonical trusted spec through the shared builder script.",
      },
    ],
    forbidden: [
      {
        pattern: /schema_version:\s*5/,
        message:
          "hosted-smoke.sh must not inline a trusted challenge spec. Use the shared builder instead.",
      },
      {
        pattern: /cat\s+>\s*"\$TMP_DIR\/challenge\.yaml"/,
        message:
          "hosted-smoke.sh must not construct challenge.yaml inline. Use the shared builder instead.",
      },
    ],
  },
  {
    file: "apps/api/src/lifecycle-smoke.ts",
    forbidden: [
      {
        pattern: /schema_version:\s*5/,
        message:
          "lifecycle-smoke.ts must not inline trusted challenge specs. Use @agora/common builders instead.",
      },
      {
        pattern: /function buildTrusted[A-Z]/,
        message:
          "lifecycle-smoke.ts must not define runner-local trusted spec builders. Use @agora/common builders instead.",
      },
    ],
  },
];

const failures = [];

for (const check of checks) {
  const absolutePath = path.join(repoRoot, check.file);
  const content = await fs.readFile(absolutePath, "utf8");

  for (const rule of check.required ?? []) {
    if (!rule.pattern.test(content)) {
      failures.push(`${check.file}: ${rule.message}`);
    }
  }

  for (const rule of check.forbidden ?? []) {
    if (rule.pattern.test(content)) {
      failures.push(`${check.file}: ${rule.message}`);
    }
  }
}

if (failures.length > 0) {
  console.error(
    [
      "Runner contract boundary check failed.",
      ...failures.map((failure) => `- ${failure}`),
      "Next step: move spec construction into the canonical builder/producer for that lane and retry.",
    ].join("\n"),
  );
  process.exit(1);
}
