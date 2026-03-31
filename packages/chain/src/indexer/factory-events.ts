import type { AgoraConfig } from "@agora/common";
import { buildFactoryCursorKey } from "@agora/common";
import {
  clearIndexerEventFailure,
  getChallengeByTxHash,
  isEventIndexed,
  markEventIndexed,
  upsertIndexerEventFailure,
} from "@agora/db";
import { indexerLogger } from "../observability.js";
import {
  type IndexerPollingConfig,
  RetryableIndexerEventError,
  clearRetryableEvent,
  getRetryableEventDelayMs,
  isRetryableError,
  onRetryableEvent,
  retryKey,
} from "./polling.js";
import type { DbClient, ParsedLog, PublicClient } from "./shared.js";

async function recordFactoryEventFailure(input: {
  db: DbClient;
  cursorKey: string;
  log: ParsedLog;
  txHash: string;
  logIndex: number;
  error: unknown;
}) {
  await upsertIndexerEventFailure(input.db, {
    scope: "factory",
    cursor_key: input.cursorKey,
    tx_hash: input.txHash,
    log_index: input.logIndex,
    event_name: input.log.eventName ?? "unknown",
    block_number: Number(input.log.blockNumber ?? 0),
    last_error:
      input.error instanceof Error ? input.error.message : String(input.error),
  });
}

export async function processFactoryLog(input: {
  db: DbClient;
  publicClient: PublicClient;
  config: AgoraConfig;
  pollingConfig?: IndexerPollingConfig;
  log: ParsedLog;
  fromBlock: bigint;
}) {
  const { db, pollingConfig, log, fromBlock, config } = input;
  if (!log.eventName || !log.transactionHash) return;

  const txHash = log.transactionHash;
  const logIndex = Number(log.logIndex ?? 0);
  const eventKey = retryKey(txHash, logIndex);
  const cursorKey = buildFactoryCursorKey(
    config.AGORA_CHAIN_ID,
    config.AGORA_FACTORY_ADDRESS,
  );
  const already = await isEventIndexed(db, txHash, logIndex);
  if (already) return;

  const retryDelayMs = getRetryableEventDelayMs(eventKey);
  if (retryDelayMs && retryDelayMs > 0) {
    return;
  }

  try {
    if (log.eventName === "ChallengeCreated") {
      const existingChallenge = await getChallengeByTxHash(db, txHash);
      if (!existingChallenge) {
        throw new RetryableIndexerEventError(
          "ChallengeCreated requires trusted registration data before Agora can persist the private execution plan. Next step: wait for the canonical publish flow to register the challenge, then let the indexer retry.",
        );
      }
    }

    await markEventIndexed(
      db,
      txHash,
      logIndex,
      log.eventName,
      Number(log.blockNumber ?? 0),
      log.blockHash ?? null,
    );
    clearRetryableEvent(eventKey);
    await clearIndexerEventFailure(db, txHash, logIndex);
  } catch (error) {
    await recordFactoryEventFailure({
      db,
      cursorKey,
      log,
      txHash,
      logIndex,
      error,
    });

    if (isRetryableError(error)) {
      const retry = onRetryableEvent(
        eventKey,
        log.blockNumber ?? fromBlock,
        pollingConfig,
      );
      if (!retry.shouldRetryNow) {
        return;
      }
      if (retry.exhausted) {
        indexerLogger.error(
          {
            event: "indexer.factory_event.retry_exhausted",
            eventName: log.eventName,
            txHash,
            logIndex,
            attempts: retry.attempts,
          },
          "Retryable factory event exhausted max attempts",
        );
        throw new Error(
          `Retryable factory event exhausted max attempts for ${log.eventName} (${txHash}:${logIndex}). Last error: ${
            error instanceof Error ? error.message : String(error)
          }`,
        );
      }
      indexerLogger.warn(
        {
          event: "indexer.factory_event.retry_scheduled",
          eventName: log.eventName,
          txHash,
          logIndex,
          attempts: retry.attempts,
          retryInMs: retry.waitMs,
          error: error instanceof Error ? error.message : String(error),
        },
        "Retryable factory event processing error; scheduling retry",
      );
      return;
    }

    indexerLogger.error(
      {
        event: "indexer.factory_event.stuck",
        eventName: log.eventName,
        txHash,
        logIndex,
        error: error instanceof Error ? error.message : String(error),
      },
      "Failed to process factory event; keeping the global cursor behind the event for replay",
    );
    throw error;
  }
}
