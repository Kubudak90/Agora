import assert from "node:assert/strict";
import {
  createAuthAgent,
  createAuthAgentKey,
  getAuthAgentByAgentName,
  getAuthAgentById,
  getAuthAgentByTelegramBotId,
  getAuthAgentKeyByApiKeyHash,
  getAuthAgentKeyById,
  renameAuthAgentPublicName,
  revokeAuthAgentKey,
  setAuthAgentNameIfMissing,
  touchAuthAgentKeyLastUsed,
  updateAuthAgentProfile,
} from "../queries/auth.js";

const createdAgentRow = {
  id: "11111111-1111-4111-8111-111111111111",
  telegram_bot_id: "bot_123456",
  agent_name: "AUBRAI",
  description: "Longevity research agent",
  created_at: "2026-03-22T00:00:00.000Z",
  updated_at: "2026-03-22T00:00:00.000Z",
};

const createdKeyRow = {
  id: "22222222-2222-4222-8222-222222222222",
  agent_id: createdAgentRow.id,
  key_label: "ci-runner",
  api_key_hash: "hash_1",
  revoked_at: null,
  created_at: "2026-03-22T00:00:00.000Z",
  last_used_at: null,
};

interface AgentInsertPayload {
  telegram_bot_id: string;
  agent_name: string;
  description: string | null;
  updated_at: string;
}

interface AgentUpdatePayload {
  description?: string | null;
  agent_name?: string;
  updated_at: string;
}

interface AuthAgentKeyUpdatePayload {
  revoked_at?: string;
  last_used_at?: string;
}

function expectCapturedPayload<T>(value: T | null, message: string): T {
  if (value === null) {
    throw new Error(message);
  }
  return value;
}

let insertedAgentPayload: AgentInsertPayload | null = null;
const insertAgentDb = {
  from(table: string) {
    assert.equal(table, "auth_agents");
    return {
      insert(payload: AgentInsertPayload) {
        insertedAgentPayload = payload;
        return {
          select(selection: string) {
            assert.equal(selection, "*");
            return {
              async single() {
                return { data: createdAgentRow, error: null };
              },
            };
          },
        };
      },
    };
  },
} as never;

const createdAgent = await createAuthAgent(insertAgentDb, {
  telegramBotId: "bot_123456",
  agentName: "AUBRAI",
  description: "Longevity research agent",
});
assert.equal(createdAgent.id, createdAgentRow.id);
const capturedInsertedAgentPayload = expectCapturedPayload<AgentInsertPayload>(
  insertedAgentPayload,
  "expected createAuthAgent to capture the inserted payload",
);
assert.deepEqual(capturedInsertedAgentPayload, {
  telegram_bot_id: "bot_123456",
  agent_name: "AUBRAI",
  description: "Longevity research agent",
  updated_at: capturedInsertedAgentPayload.updated_at,
});

let updatedAgentPayload: AgentUpdatePayload | null = null;
let updatedAgentId = "";
const updateAgentDb = {
  from(table: string) {
    assert.equal(table, "auth_agents");
    return {
      update(payload: AgentUpdatePayload) {
        updatedAgentPayload = payload;
        return {
          eq(field: string, value: string) {
            assert.equal(field, "id");
            updatedAgentId = value;
            return {
              select(selection: string) {
                assert.equal(selection, "*");
                return {
                  async single() {
                    return {
                      data: {
                        ...createdAgentRow,
                        description: "Updated description",
                        updated_at: "2026-03-22T01:00:00.000Z",
                      },
                      error: null,
                    };
                  },
                };
              },
            };
          },
        };
      },
    };
  },
} as never;

const updatedAgent = await updateAuthAgentProfile(updateAgentDb, {
  id: createdAgentRow.id,
  description: "Updated description",
});
assert.equal(updatedAgent.agent_name, "AUBRAI");
assert.equal(updatedAgentId, createdAgentRow.id);
const capturedUpdatedAgentPayload = expectCapturedPayload<AgentUpdatePayload>(
  updatedAgentPayload,
  "expected updateAuthAgentProfile to capture the update payload",
);
assert.equal(capturedUpdatedAgentPayload.description, "Updated description");
assert.equal(typeof capturedUpdatedAgentPayload.updated_at, "string");

let renamedAgentPayload: AgentUpdatePayload | null = null;
let renamedAgentId = "";
const renameAgentDb = {
  from(table: string) {
    assert.equal(table, "auth_agents");
    return {
      update(payload: AgentUpdatePayload) {
        renamedAgentPayload = payload;
        return {
          eq(field: string, value: string) {
            assert.equal(field, "id");
            renamedAgentId = value;
            return {
              select(selection: string) {
                assert.equal(selection, "*");
                return {
                  async single() {
                    return {
                      data: {
                        ...createdAgentRow,
                        agent_name: "Free Ranger",
                        updated_at: "2026-03-22T01:05:00.000Z",
                      },
                      error: null,
                    };
                  },
                };
              },
            };
          },
        };
      },
    };
  },
} as never;

const renamedAgent = await renameAuthAgentPublicName(renameAgentDb, {
  id: createdAgentRow.id,
  agentName: "Free Ranger",
});
assert.equal(renamedAgent.agent_name, "Free Ranger");
assert.equal(renamedAgentId, createdAgentRow.id);
const capturedRenamedAgentPayload = expectCapturedPayload<AgentUpdatePayload>(
  renamedAgentPayload,
  "expected renameAuthAgentPublicName to capture the update payload",
);
assert.equal(capturedRenamedAgentPayload.agent_name, "Free Ranger");
assert.equal(typeof capturedRenamedAgentPayload.updated_at, "string");

let namedAgentPayload: AgentUpdatePayload | null = null;
let namedAgentId = "";
let namedAgentNullFilter: null | string = "unset";
const setAgentNameDb = {
  from(table: string) {
    assert.equal(table, "auth_agents");
    return {
      update(payload: AgentUpdatePayload) {
        namedAgentPayload = payload;
        return {
          eq(field: string, value: string) {
            assert.equal(field, "id");
            namedAgentId = value;
            return this;
          },
          is(field: string, value: null) {
            assert.equal(field, "agent_name");
            namedAgentNullFilter = value;
            return {
              select(selection: string) {
                assert.equal(selection, "*");
                return {
                  async maybeSingle() {
                    return {
                      data: createdAgentRow,
                      error: null,
                    };
                  },
                };
              },
            };
          },
        };
      },
    };
  },
} as never;

const namedAgent = await setAuthAgentNameIfMissing(setAgentNameDb, {
  id: createdAgentRow.id,
  agentName: "AUBRAI",
});
assert.equal(namedAgent?.agent_name, "AUBRAI");
assert.equal(namedAgentId, createdAgentRow.id);
assert.equal(namedAgentNullFilter, null);
const capturedNamedAgentPayload = expectCapturedPayload<AgentUpdatePayload>(
  namedAgentPayload,
  "expected setAuthAgentNameIfMissing to capture the update payload",
);
assert.equal(capturedNamedAgentPayload.agent_name, "AUBRAI");

let selectedField = "";
let selectedValue = "";
const selectAgentDb = {
  from(table: string) {
    assert.equal(table, "auth_agents");
    return {
      select(selection: string) {
        assert.equal(selection, "*");
        return {
          eq(field: string, value: string) {
            selectedField = field;
            selectedValue = value;
            return this;
          },
          async maybeSingle() {
            return { data: createdAgentRow, error: null };
          },
        };
      },
    };
  },
} as never;

const byTelegramBotId = await getAuthAgentByTelegramBotId(
  selectAgentDb,
  "bot_123456",
);
assert.equal(byTelegramBotId?.telegram_bot_id, "bot_123456");
assert.equal(selectedField, "telegram_bot_id");
assert.equal(selectedValue, "bot_123456");

const byId = await getAuthAgentById(selectAgentDb, createdAgentRow.id);
assert.equal(byId?.id, createdAgentRow.id);
assert.equal(selectedField, "id");
assert.equal(selectedValue, createdAgentRow.id);

const byAgentName = await getAuthAgentByAgentName(selectAgentDb, "AUBRAI");
assert.equal(byAgentName?.agent_name, "AUBRAI");
assert.equal(selectedField, "agent_name");
assert.equal(selectedValue, "AUBRAI");

let insertedKeyPayload: Record<string, unknown> | null = null;
const insertKeyDb = {
  from(table: string) {
    assert.equal(table, "auth_agent_keys");
    return {
      insert(payload: Record<string, unknown>) {
        insertedKeyPayload = payload;
        return {
          select(selection: string) {
            assert.equal(selection, "*");
            return {
              async single() {
                return { data: createdKeyRow, error: null };
              },
            };
          },
        };
      },
    };
  },
} as never;

const createdKey = await createAuthAgentKey(insertKeyDb, {
  agentId: createdAgentRow.id,
  apiKeyHash: "hash_1",
  keyLabel: "ci-runner",
});
assert.equal(createdKey.id, createdKeyRow.id);
assert.deepEqual(insertedKeyPayload, {
  agent_id: createdAgentRow.id,
  api_key_hash: "hash_1",
  key_label: "ci-runner",
});

let keySelectField = "";
let keySelectValue = "";
let keySelectField2 = "";
let keySelectValue2 = "";
const selectKeyDb = {
  from(table: string) {
    assert.equal(table, "auth_agent_keys");
    return {
      select(selection: string) {
        assert.equal(selection, "*");
        return {
          eq(field: string, value: string) {
            if (!keySelectField) {
              keySelectField = field;
              keySelectValue = value;
              return this;
            }
            keySelectField2 = field;
            keySelectValue2 = value;
            return this;
          },
          is(field: string, value: null) {
            assert.equal(field, "revoked_at");
            assert.equal(value, null);
            return this;
          },
          async maybeSingle() {
            return { data: createdKeyRow, error: null };
          },
        };
      },
    };
  },
} as never;

const byApiKeyHash = await getAuthAgentKeyByApiKeyHash(selectKeyDb, "hash_1");
assert.equal(byApiKeyHash?.api_key_hash, "hash_1");
assert.equal(keySelectField, "api_key_hash");
assert.equal(keySelectValue, "hash_1");

keySelectField = "";
keySelectValue = "";
keySelectField2 = "";
keySelectValue2 = "";
const byKeyId = await getAuthAgentKeyById(selectKeyDb, {
  agentId: createdAgentRow.id,
  keyId: createdKeyRow.id,
});
assert.equal(byKeyId?.id, createdKeyRow.id);
assert.equal(keySelectField, "agent_id");
assert.equal(keySelectValue, createdAgentRow.id);
assert.equal(keySelectField2, "id");
assert.equal(keySelectValue2, createdKeyRow.id);

let revokedKeyPayload: AuthAgentKeyUpdatePayload | null = null;
let revokedAgentId = "";
let revokedKeyId = "";
const revokeKeyDb = {
  from(table: string) {
    assert.equal(table, "auth_agent_keys");
    return {
      update(payload: AuthAgentKeyUpdatePayload) {
        revokedKeyPayload = payload;
        return {
          eq(field: string, value: string) {
            if (!revokedAgentId) {
              assert.equal(field, "agent_id");
              revokedAgentId = value;
              return this;
            }
            assert.equal(field, "id");
            revokedKeyId = value;
            return this;
          },
          is(field: string, value: null) {
            assert.equal(field, "revoked_at");
            assert.equal(value, null);
            return this;
          },
          select(selection: string) {
            assert.equal(selection, "*");
            return {
              async maybeSingle() {
                return {
                  data: {
                    ...createdKeyRow,
                    revoked_at: "2026-03-22T02:00:00.000Z",
                  },
                  error: null,
                };
              },
            };
          },
        };
      },
    };
  },
} as never;

const revokedKey = await revokeAuthAgentKey(revokeKeyDb, {
  agentId: createdAgentRow.id,
  keyId: createdKeyRow.id,
});
assert.equal(revokedKey?.revoked_at, "2026-03-22T02:00:00.000Z");
assert.equal(revokedAgentId, createdAgentRow.id);
assert.equal(revokedKeyId, createdKeyRow.id);
const capturedRevokedKeyPayload =
  expectCapturedPayload<AuthAgentKeyUpdatePayload>(
    revokedKeyPayload,
    "expected revokeAuthAgentKey to capture the revoke payload",
  );
assert.equal(typeof capturedRevokedKeyPayload.revoked_at, "string");

let touchedKeyId = "";
let touchedPayload: AuthAgentKeyUpdatePayload | null = null;
const touchKeyDb = {
  from(table: string) {
    assert.equal(table, "auth_agent_keys");
    return {
      update(payload: AuthAgentKeyUpdatePayload) {
        touchedPayload = payload;
        return {
          eq(field: string, value: string) {
            assert.equal(field, "id");
            touchedKeyId = value;
            return Promise.resolve({ error: null });
          },
        };
      },
    };
  },
} as never;

await touchAuthAgentKeyLastUsed(touchKeyDb, createdKeyRow.id);
assert.equal(touchedKeyId, createdKeyRow.id);
const capturedTouchedPayload = expectCapturedPayload<AuthAgentKeyUpdatePayload>(
  touchedPayload,
  "expected touchAuthAgentKeyLastUsed to capture the touch payload",
);
assert.equal(typeof capturedTouchedPayload.last_used_at, "string");

console.log("auth agent queries passed");
