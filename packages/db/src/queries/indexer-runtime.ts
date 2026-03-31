import type { AgoraDbClient } from "../index";
import { executeExactCount } from "../query-helpers.js";

export interface IndexerEventFailureWrite {
  scope: "factory" | "challenge";
  cursor_key: string;
  tx_hash: string;
  log_index: number;
  challenge_id?: string | null;
  event_name: string;
  block_number: number;
  last_error: string;
}

export interface IndexerRuntimeLeaseRow {
  lease_key: string;
  holder_id: string;
  expires_at: string;
  acquired_at: string;
  updated_at: string;
}

function normalizeLeaseClaimValue(data: unknown): boolean {
  if (typeof data === "boolean") {
    return data;
  }
  if (Array.isArray(data)) {
    return data.some((item) => normalizeLeaseClaimValue(item));
  }
  if (data && typeof data === "object") {
    return Object.values(data).some((value) => normalizeLeaseClaimValue(value));
  }
  return false;
}

export async function claimIndexerRuntimeLease(
  db: AgoraDbClient,
  input: {
    leaseKey: string;
    holderId: string;
    expiresAtIso: string;
  },
) {
  const { data, error } = await db.rpc("claim_indexer_runtime_lease", {
    p_lease_key: input.leaseKey,
    p_holder_id: input.holderId,
    p_expires_at: input.expiresAtIso,
  });

  if (error) {
    throw new Error(
      `Failed to claim indexer runtime lease: ${error.message}. Next step: reset the Supabase schema, apply packages/db/supabase/migrations/001_baseline.sql, reload the PostgREST schema cache, and retry.`,
    );
  }

  return normalizeLeaseClaimValue(data);
}

export async function getIndexerRuntimeLease(
  db: AgoraDbClient,
  leaseKey: string,
) {
  const { data, error } = await db
    .from("indexer_runtime_state")
    .select("*")
    .eq("lease_key", leaseKey)
    .maybeSingle();

  if (error && error.code !== "PGRST116") {
    throw new Error(`Failed to read indexer runtime lease: ${error.message}`);
  }

  return (data as IndexerRuntimeLeaseRow | null) ?? null;
}

export async function upsertIndexerEventFailure(
  db: AgoraDbClient,
  payload: IndexerEventFailureWrite,
) {
  const nowIso = new Date().toISOString();
  const normalizedPayload = {
    ...payload,
    challenge_id: payload.challenge_id ?? null,
    last_error: payload.last_error,
    first_seen_at: nowIso,
    last_seen_at: nowIso,
    attempts: 1,
  };

  const { data: inserted, error: insertError } = await db
    .from("indexer_event_failures")
    .insert(normalizedPayload)
    .select("*")
    .single();

  if (!insertError) {
    return inserted;
  }

  if (insertError.code !== "23505") {
    throw new Error(
      `Failed to insert indexer event failure: ${insertError.message}`,
    );
  }

  const { data: current, error: currentError } = await db
    .from("indexer_event_failures")
    .select("*")
    .eq("tx_hash", payload.tx_hash)
    .eq("log_index", payload.log_index)
    .maybeSingle();

  if (currentError && currentError.code !== "PGRST116") {
    throw new Error(
      `Failed to read indexer event failure: ${currentError.message}`,
    );
  }

  const updatePayload = {
    scope: payload.scope,
    cursor_key: payload.cursor_key,
    challenge_id: payload.challenge_id ?? null,
    event_name: payload.event_name,
    block_number: payload.block_number,
    last_error: payload.last_error,
    last_seen_at: nowIso,
    attempts: Number(current?.attempts ?? 0) + 1,
  };

  const { data: updated, error: updateError } = await db
    .from("indexer_event_failures")
    .update(updatePayload)
    .eq("tx_hash", payload.tx_hash)
    .eq("log_index", payload.log_index)
    .select("*")
    .single();

  if (updateError) {
    throw new Error(
      `Failed to update indexer event failure: ${updateError.message}`,
    );
  }

  return updated;
}

export async function clearIndexerEventFailure(
  db: AgoraDbClient,
  txHash: string,
  logIndex: number,
) {
  const { error } = await db
    .from("indexer_event_failures")
    .delete()
    .eq("tx_hash", txHash)
    .eq("log_index", logIndex);

  if (error) {
    throw new Error(`Failed to clear indexer event failure: ${error.message}`);
  }
}

export async function countIndexerEventFailures(
  db: AgoraDbClient,
  input?: {
    olderThanIso?: string;
  },
) {
  let query = db
    .from("indexer_event_failures")
    .select("tx_hash", { count: "exact" });

  if (input?.olderThanIso) {
    query = query.lte("last_seen_at", input.olderThanIso);
  }

  return executeExactCount(query.limit(1), "Failed to count indexer failures");
}
