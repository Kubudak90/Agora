import fs from "node:fs/promises";
import path from "node:path";
import {
  buildHostedSmokeTrustedChallengeSpec,
  validateTrustedChallengeSpec,
} from "@agora/common";
import { pinFile } from "@agora/ipfs";
import yaml from "yaml";

type Args = {
  id: string;
  title: string;
  deadlineIso: string;
  disputeWindowHours: number;
  groundTruthPath: string;
  trainingDataPath: string;
  outputYamlPath: string;
  outputJsonPath: string;
  outputValidationPath: string;
};

function parseArgs(argv: string[]): Args {
  const entries = new Map<string, string>();
  for (let index = 0; index < argv.length; index += 2) {
    const key = argv[index];
    const value = argv[index + 1];
    if (!key?.startsWith("--") || !value) {
      throw new Error(
        "Invalid arguments. Next step: pass --key value pairs and retry.",
      );
    }
    entries.set(key.slice(2), value);
  }

  const id = entries.get("id");
  const title = entries.get("title");
  const deadlineIso = entries.get("deadline");
  const disputeWindowHours = entries.get("dispute-window-hours");
  const groundTruthPath = entries.get("ground-truth");
  const trainingDataPath = entries.get("training-data");
  const outputYamlPath = entries.get("output-yaml");
  const outputJsonPath = entries.get("output-json");
  const outputValidationPath = entries.get("output-validation");

  if (
    !id ||
    !title ||
    !deadlineIso ||
    !disputeWindowHours ||
    !groundTruthPath ||
    !trainingDataPath ||
    !outputYamlPath ||
    !outputJsonPath ||
    !outputValidationPath
  ) {
    throw new Error(
      "Missing required arguments. Next step: provide id, title, deadline, dispute window, input paths, and output paths.",
    );
  }

  const parsedDisputeWindowHours = Number(disputeWindowHours);
  if (
    !Number.isFinite(parsedDisputeWindowHours) ||
    !Number.isInteger(parsedDisputeWindowHours) ||
    parsedDisputeWindowHours < 0
  ) {
    throw new Error(
      "dispute-window-hours must be a non-negative integer. Next step: fix the argument and retry.",
    );
  }

  return {
    id,
    title,
    deadlineIso,
    disputeWindowHours: parsedDisputeWindowHours,
    groundTruthPath: path.resolve(groundTruthPath),
    trainingDataPath: path.resolve(trainingDataPath),
    outputYamlPath: path.resolve(outputYamlPath),
    outputJsonPath: path.resolve(outputJsonPath),
    outputValidationPath: path.resolve(outputValidationPath),
  };
}

async function main() {
  const args = parseArgs(process.argv.slice(2));

  const [hiddenReferenceUri, trainingDataUri] = await Promise.all([
    pinFile(args.groundTruthPath, path.basename(args.groundTruthPath)),
    pinFile(args.trainingDataPath, path.basename(args.trainingDataPath)),
  ]);

  const spec = buildHostedSmokeTrustedChallengeSpec({
    id: args.id,
    title: args.title,
    deadlineIso: args.deadlineIso,
    disputeWindowHours: args.disputeWindowHours,
    trainingDataUri,
    hiddenReferenceUri,
  });

  const validation = validateTrustedChallengeSpec(spec, 84532);
  const validationDocument = validation.success
    ? {
        ok: true,
        issues: [],
        training_data_uri: trainingDataUri,
        hidden_reference_uri: hiddenReferenceUri,
      }
    : {
        ok: false,
        issues: validation.error.issues,
        training_data_uri: trainingDataUri,
        hidden_reference_uri: hiddenReferenceUri,
      };

  await Promise.all([
    fs.mkdir(path.dirname(args.outputYamlPath), { recursive: true }),
    fs.mkdir(path.dirname(args.outputJsonPath), { recursive: true }),
    fs.mkdir(path.dirname(args.outputValidationPath), { recursive: true }),
  ]);

  await Promise.all([
    fs.writeFile(args.outputYamlPath, yaml.stringify(spec), "utf8"),
    fs.writeFile(
      args.outputJsonPath,
      `${JSON.stringify(spec, null, 2)}\n`,
      "utf8",
    ),
    fs.writeFile(
      args.outputValidationPath,
      `${JSON.stringify(validationDocument, null, 2)}\n`,
      "utf8",
    ),
  ]);

  if (!validation.success) {
    throw new Error(
      "Hosted smoke trusted spec validation failed. Next step: inspect the validation artifact and generated spec, then retry.",
    );
  }
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : String(error));
  process.exit(1);
});
