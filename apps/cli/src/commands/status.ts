import { cliChallengeStatusOutputSchema } from "@agora/common";
import { Command } from "commander";
import { getChallengeApi, getChallengeSolverStatusApi } from "../lib/api";
import {
  applyConfigToEnv,
  loadCliConfig,
  requireConfigValues,
} from "../lib/config-store";
import { printJson, printSuccess, printTable } from "../lib/output";
import { resolveOptionalSolverAddress } from "../lib/wallet";

function formatCountdown(deadline: string) {
  const deadlineMs = new Date(deadline).getTime();
  if (Number.isNaN(deadlineMs)) return "unknown";
  const diff = deadlineMs - Date.now();
  if (diff <= 0) return "passed";
  const minutes = Math.floor(diff / 60000);
  const days = Math.floor(minutes / 1440);
  const hours = Math.floor((minutes % 1440) / 60);
  const mins = minutes % 60;
  const parts = [];
  if (days > 0) parts.push(`${days}d`);
  if (hours > 0) parts.push(`${hours}h`);
  parts.push(`${mins}m`);
  return `in ${parts.join(" ")}`;
}

export function buildStatusCommand() {
  const cmd = new Command("status")
    .description("Show quick challenge status")
    .argument("<id>", "Challenge id")
    .option(
      "--address <address>",
      "Optional solver wallet address (defaults to the configured private key wallet when available)",
    )
    .option("--format <format>", "table or json", "table")
    .action(async (id: string, opts: { address?: string; format: string }) => {
      const config = loadCliConfig();
      applyConfigToEnv(config);
      requireConfigValues(config, ["api_url"]);

      const response = await getChallengeApi(id);
      const { challenge, leaderboard, submissions } = response.data;
      const solverAddress = resolveOptionalSolverAddress(opts.address);
      const solver = solverAddress
        ? (await getChallengeSolverStatusApi(challenge.id, solverAddress)).data
        : null;

      const topScore = leaderboard[0]?.score ?? null;
      const summary = {
        id: challenge.id,
        status: challenge.status,
        deadline: challenge.deadline,
        countdown: formatCountdown(challenge.deadline),
        submissions: challenge.submissions_count ?? submissions.length,
        topScore,
      };

      if (opts.format === "json") {
        printJson(
          cliChallengeStatusOutputSchema.parse({
            challenge,
            summary: {
              countdown: summary.countdown,
              submissions: summary.submissions,
              top_score: summary.topScore,
            },
            solver_status: solver,
          }),
        );
        return;
      }

      printSuccess(`Challenge ${challenge.id} status`);
      printTable([summary] as Record<string, unknown>[]);
      if (solver) {
        printSuccess(`Solver view for ${solver.solver_address}`);
        printTable([
          {
            solver: solver.solver_address,
            my_submissions: solver.submissions_used,
            remaining_submissions: solver.submissions_remaining ?? "unlimited",
            claimable: solver.claimable,
            can_claim: solver.can_claim,
          },
        ] as Record<string, unknown>[]);
      }
    });

  return cmd;
}
