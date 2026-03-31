import type { AgoraDbClient } from "../index";

export async function getIndexerCursor(
  db: AgoraDbClient,
  cursorKey: string,
): Promise<bigint | null> {
  const { data, error } = await db
    .from("indexer_cursors")
    .select("block_number")
    .eq("cursor_key", cursorKey)
    .maybeSingle();

  if (error && error.code !== "PGRST116") {
    throw new Error(`Failed to read indexer cursor: ${error.message}`);
  }
  if (!data?.block_number) return null;
  return BigInt(String(data.block_number));
}

export async function setIndexerCursor(
  db: AgoraDbClient,
  cursorKey: string,
  blockNumber: bigint,
) {
  const { error } = await db.from("indexer_cursors").upsert(
    {
      cursor_key: cursorKey,
      block_number: blockNumber.toString(),
      updated_at: new Date().toISOString(),
    },
    { onConflict: "cursor_key" },
  );

  if (error) {
    throw new Error(`Failed to persist indexer cursor: ${error.message}`);
  }
}

export async function listIndexerCursorsByPrefix(
  db: AgoraDbClient,
  cursorKeyPrefix: string,
) {
  const { data, error } = await db
    .from("indexer_cursors")
    .select("cursor_key, block_number, updated_at")
    .like("cursor_key", `${cursorKeyPrefix}%`)
    .order("cursor_key", { ascending: true });

  if (error) {
    throw new Error(`Failed to list indexer cursors: ${error.message}`);
  }

  return (data ?? []).map((row) => ({
    cursor_key: String(row.cursor_key),
    block_number: BigInt(String(row.block_number)),
    updated_at: row.updated_at ? String(row.updated_at) : null,
  }));
}
