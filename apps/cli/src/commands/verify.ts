import { verifySubmission } from "@agora/agent-runtime";
import { Command } from "commander";
import {
  applyConfigToEnv,
  loadCliConfig,
  requireConfigValues,
} from "../lib/config-store";
import { printJson, printSuccess, printWarning } from "../lib/output";

export function buildVerifyCommand() {
  const cmd = new Command("verify")
    .description(
      "Re-run scorer inside a trusted operator environment and compare local score with stored on-chain score",
    )
    .argument("<challengeId>", "Challenge id")
    .requiredOption("--sub <submissionId>", "Submission UUID")
    .option("--format <format>", "table or json", "table")
    .action(
      async (challengeId: string, opts: { sub: string; format: string }) => {
        const config = loadCliConfig();
        applyConfigToEnv(config);
        requireConfigValues(config, [
          "supabase_url",
          "supabase_service_key",
          "rpc_url",
        ]);

        const output = await verifySubmission({
          challengeId,
          submissionId: opts.sub,
        });

        if (opts.format === "json") {
          printJson(output);
          return;
        }

        if (output.match) {
          printSuccess(
            "MATCH: verification score is within tolerance (<= 0.001)",
          );
        } else {
          printWarning(
            "MISMATCH: verification score differs by more than 0.001",
          );
        }
        printJson(output);
      },
    );

  return cmd;
}
