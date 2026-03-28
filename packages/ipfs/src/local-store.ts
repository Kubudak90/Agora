import { createHash } from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";
import { loadIpfsConfig } from "@agora/common";

const LOCAL_OBJECTS_DIR = "objects";
const LOCAL_CONTENT_FILE = "content.bin";

function readLocalStoreRoot() {
  const configured = loadIpfsConfig().AGORA_IPFS_LOCAL_DIR?.trim();
  return configured ? path.resolve(configured) : null;
}

function normalizeCid(cidOrUrl: string) {
  return cidOrUrl.replace(/^ipfs:\/\//, "");
}

function buildObjectPaths(root: string, cid: string) {
  const objectDir = path.join(root, LOCAL_OBJECTS_DIR, cid);
  return {
    objectDir,
    contentPath: path.join(objectDir, LOCAL_CONTENT_FILE),
  };
}

export function hasLocalIpfsStore() {
  return readLocalStoreRoot() !== null;
}

export async function pinBytesToLocalStore(bytes: Uint8Array): Promise<string> {
  const root = readLocalStoreRoot();
  if (!root) {
    throw new Error(
      "AGORA_IPFS_LOCAL_DIR is required for local IPFS pinning. Next step: set the local IPFS store path and retry.",
    );
  }

  const cid = `local-${createHash("sha256").update(bytes).digest("hex")}`;
  const { objectDir, contentPath } = buildObjectPaths(root, cid);
  await fs.mkdir(objectDir, { recursive: true });
  await fs.writeFile(contentPath, bytes);
  return `ipfs://${cid}`;
}

export async function readBytesFromLocalStore(
  cidOrUrl: string,
): Promise<Uint8Array | null> {
  const root = readLocalStoreRoot();
  if (!root) {
    return null;
  }

  const { contentPath } = buildObjectPaths(root, normalizeCid(cidOrUrl));
  try {
    return await fs.readFile(contentPath);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") {
      return null;
    }
    throw error;
  }
}

export async function unpinLocalCid(cidOrUrl: string): Promise<boolean> {
  const root = readLocalStoreRoot();
  if (!root) {
    return false;
  }

  const { objectDir } = buildObjectPaths(root, normalizeCid(cidOrUrl));
  try {
    await fs.rm(objectDir, { recursive: true, force: false });
    return true;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") {
      return false;
    }
    throw error;
  }
}
