import {
  createSupabaseClient,
  getAuthAgentByAgentName,
  getAuthAgentById,
  getAuthAgentByTelegramBotId,
  renameAuthAgentPublicName,
} from "../../packages/db/src/index.ts";

function readFlag(name) {
  const prefix = `--${name}=`;
  return process.argv
    .find((arg) => arg.startsWith(prefix))
    ?.slice(prefix.length);
}

const agentId = readFlag("agent-id");
const telegramBotId = readFlag("telegram-bot-id");
const agentName = readFlag("agent-name");

if (!agentName) {
  throw new Error(
    "agent-name is required. Next step: pass --agent-name=<stable public name> and retry.",
  );
}

if (!agentId && !telegramBotId) {
  throw new Error(
    "agent-id or telegram-bot-id is required. Next step: pass one of --agent-id=<uuid> or --telegram-bot-id=<bot_id> and retry.",
  );
}

const db = createSupabaseClient(true);
const agent = agentId
  ? await getAuthAgentById(db, agentId)
  : await getAuthAgentByTelegramBotId(db, telegramBotId);

if (!agent) {
  throw new Error(
    "Agent identity was not found. Next step: verify the agent-id or telegram-bot-id and retry.",
  );
}

const existingByName = await getAuthAgentByAgentName(db, agentName);
if (existingByName && existingByName.id !== agent.id) {
  throw new Error(
    "agent-name is already owned by another agent. Next step: choose a different public name and retry.",
  );
}

const updated = await renameAuthAgentPublicName(db, {
  id: agent.id,
  agentName,
});

console.log(
  JSON.stringify(
    {
      agentId: updated.id,
      telegramBotId: updated.telegram_bot_id,
      previousAgentName: agent.agent_name,
      agentName: updated.agent_name,
    },
    null,
    2,
  ),
);
