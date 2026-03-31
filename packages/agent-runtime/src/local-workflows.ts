import fs from "node:fs/promises";
import path from "node:path";
import {
  AmbiguousWriteResultError,
  type SolverSigner,
  assertClaimChallengePayoutAffordable,
  assertSubmitChallengeResultAffordable,
  claimPayoutWithSigner,
  getChallengeClaimableByAddress,
  getOnChainSubmission,
  getPublicClient,
  parseSubmittedReceipt,
  sendWriteWithRetry,
  submitChallengeResultWithSigner,
} from "@agora/chain";
import {
  AGORA_ERROR_CODES,
  AgoraError,
  type ResolvedChallengeExecution,
  SUBMISSION_HELPER_WORKFLOW_VERSION,
  SUBMISSION_LIMITS,
  type SubmissionContractOutput,
  type SubmissionPrivacyMode,
  type SubmissionResultFormat,
  challengeSpecSchema,
  getRequiredSubmissionResultFormat,
  importSubmissionSealPublicKey,
  loadConfig,
  parseChallengeSpecDocument,
  readApiClientRuntimeConfig,
  resolveChallengeExecutionFromPlanCache,
  resolveChallengeRuntimeConfigFromPlanCache,
  resolvePinnedChallengeExecutionFromSpec,
  resolveSubmissionOpenPrivateKeys,
  sealSubmission,
  serializeSealedSubmissionEnvelope,
  validateSubmissionUploadAgainstContract,
} from "@agora/common";
import type { ProofBundle as ProofBundlePayload } from "@agora/common";
import {
  createSupabaseClient,
  getChallengeById,
  getProofBundleBySubmissionId,
  getSubmissionById,
} from "@agora/db";
import { getJSON, getText } from "@agora/ipfs";
import {
  type ExecuteScoringPipelineInput,
  type ScoringSpecRuntimeConfig,
  type VerifyScoringReplayInput,
  executeScoringPipeline,
  resolveLocalScoringRuntimeConfig,
  resolveSubmissionSource,
  verifyScoringReplay,
  wadToScore,
} from "@agora/scorer";
import { keccak256, toBytes } from "viem";
import {
  cleanupSubmissionArtifactWithApi,
  createSubmissionIntentWithApi,
  getChallengeFromApi,
  getChallengeSolverStatusFromApi,
  getSubmissionPublicKeyFromApi,
  registerSubmissionWithApi,
  uploadSubmissionArtifactToApi,
} from "./api-client.js";
import {
  assertSignerAddressStable,
  resolveSignerAddress,
  waitForSuccessfulWrite,
} from "./solver-signer.js";

export { SUBMISSION_HELPER_WORKFLOW_VERSION } from "@agora/common";

const SUBMISSION_DEADLINE_SAFETY_WINDOW_MS = 45_000;
let scorerRunning = false;

async function withScorerLock<T>(fn: () => Promise<T>): Promise<T> {
  if (scorerRunning) {
    throw new AgoraError("A scoring container is already running.", {
      code: AGORA_ERROR_CODES.cliCommandFailed,
      nextAction:
        "Wait for it to finish before starting another score-local or verify run.",
    });
  }
  scorerRunning = true;
  try {
    return await fn();
  } finally {
    scorerRunning = false;
  }
}

function cliWorkflowError(message: string, nextAction?: string) {
  return new AgoraError(message, {
    code: AGORA_ERROR_CODES.cliCommandFailed,
    nextAction,
  });
}

export function buildScoreLocalPipelineInput(input: {
  executionPlan: ResolvedChallengeExecution & { evaluationBundleCid: string };
  scoringSpecConfig: ScoringSpecRuntimeConfig;
  filePath: string;
}): ExecuteScoringPipelineInput {
  return {
    image: input.executionPlan.image,
    evaluationBundle: { cid: input.executionPlan.evaluationBundleCid },
    mount: input.executionPlan.mount,
    submission: { localPath: input.filePath },
    submissionContract: input.scoringSpecConfig.submissionContract,
    evaluationContract: input.scoringSpecConfig.evaluationContract,
    metric: input.executionPlan.metric,
    policies: input.scoringSpecConfig.policies,
    env: input.scoringSpecConfig.env,
  };
}

type SubmitChallengeApiRecord = {
  id?: string;
  contract_address?: string;
  deadline?: string;
  status?: string;
  submission_privacy_mode?: SubmissionPrivacyMode;
  submission_contract?: SubmissionContractOutput | null;
};

function isAddressRef(value: string): value is `0x${string}` {
  return /^0x[a-fA-F0-9]{40}$/.test(value);
}

function toChallengeTargetPayload(input: {
  challengeId: string | null;
  challengeAddress: `0x${string}`;
}) {
  if (input.challengeId) {
    return { challengeId: input.challengeId };
  }
  return { challengeAddress: input.challengeAddress };
}

async function assertSubmitDeadlineSafetyWindow(deadline: string | undefined) {
  if (!deadline) {
    return;
  }

  const deadlineMs = Date.parse(deadline);
  if (!Number.isFinite(deadlineMs)) {
    return;
  }

  const latestBlock = await getPublicClient().getBlock({ blockTag: "latest" });
  const chainNowMs = Number(latestBlock.timestamp) * 1000;
  if (deadlineMs > chainNowMs + SUBMISSION_DEADLINE_SAFETY_WINDOW_MS) {
    return;
  }

  throw new AgoraError(
    "Challenge deadline is too close to safely confirm a submission.",
    {
      code: AGORA_ERROR_CODES.challengeDeadlineTooClose,
      nextAction: "Submit earlier or choose another challenge.",
    },
  );
}

async function cleanupFailedSubmissionArtifact(input: {
  apiUrl?: string;
  submissionCid: string;
  intentId?: string;
}) {
  try {
    await cleanupSubmissionArtifactWithApi(
      {
        resultCid: input.submissionCid,
        intentId: input.intentId,
      },
      input.apiUrl,
    );
  } catch {
    // Best effort cleanup only; the primary failure should still surface.
  }
}

async function assertSolverHasSubmissionCapacity(input: {
  challengeRef: string;
  solverAddress: `0x${string}`;
  apiUrl?: string;
}) {
  const solverStatus = await getChallengeSolverStatusFromApi(
    input.challengeRef,
    input.solverAddress,
    input.apiUrl,
  );
  if (!solverStatus.data.has_reached_submission_limit) {
    return;
  }

  const limit = solverStatus.data.max_submissions_per_solver ?? 0;
  throw new AgoraError(
    `Solver submission limit reached (${solverStatus.data.submissions_used}/${limit}).`,
    {
      code: AGORA_ERROR_CODES.submissionLimitReached,
      nextAction: "Wait for scoring or use a different solver wallet.",
      details: {
        limit,
        submissionsUsed: solverStatus.data.submissions_used,
      },
    },
  );
}

export type SubmissionRegistrationStatus = "confirmed" | "confirmation_pending";

export interface SubmitSolutionDryRunResult {
  challengeId: string | null;
  challengeAddress: `0x${string}`;
  submissionCid: string;
  dryRun: true;
}

export interface PrepareSubmissionResult {
  workflowVersion: typeof SUBMISSION_HELPER_WORKFLOW_VERSION;
  challengeId: string | null;
  challengeAddress: `0x${string}`;
  solverAddress: `0x${string}`;
  resultCid: string;
  resultHash: `0x${string}`;
  resultFormat: SubmissionResultFormat;
  intentId: string;
  expiresAt: string;
}

export interface SubmitSolutionResult {
  challengeId: string | null;
  challengeAddress: `0x${string}`;
  txHash: `0x${string}`;
  submissionCid: string;
  submissionId: string | null;
  onChainSubmissionId: number;
  submission: { id: string } | null;
  registrationStatus: SubmissionRegistrationStatus;
  warning: string | null;
}

interface SubmissionUploadPlan {
  bytes: Uint8Array;
  fileName: string;
  contentType: string;
  resultFormat: SubmissionResultFormat;
}

interface PreparedSubmissionInternalResult {
  challengeId: string | null;
  challengeAddress: `0x${string}`;
  solverAddress: `0x${string}`;
  resultCid: string;
  resultFormat: SubmissionResultFormat;
  submissionIntent: Awaited<ReturnType<typeof createSubmissionIntentWithApi>>;
}

async function resolveChallengeTargetFromApi(input: {
  challengeId: string;
  apiUrl?: string;
}) {
  const response = await getChallengeFromApi(input.challengeId, input.apiUrl);
  const challenge = response.data.challenge as SubmitChallengeApiRecord;
  if (!challenge.contract_address) {
    throw new AgoraError(
      "Challenge detail response is missing contract_address.",
      {
        code: AGORA_ERROR_CODES.apiRequestFailed,
        nextAction:
          "Retry against the canonical Agora API or inspect challenge registration.",
      },
    );
  }

  return {
    challengeId: typeof challenge.id === "string" ? challenge.id : null,
    challengeAddress: challenge.contract_address as `0x${string}`,
    deadline: challenge.deadline,
    status: challenge.status,
    submissionPrivacyMode: challenge.submission_privacy_mode ?? "sealed",
    submissionContract: challenge.submission_contract ?? null,
  };
}

async function resolveSubmitTarget(input: {
  challengeId: string;
  apiUrl?: string;
}) {
  const challenge = await resolveChallengeTargetFromApi(input);
  if (challenge.status && challenge.status !== "open") {
    throw new AgoraError("Challenge is no longer accepting submissions.", {
      code: AGORA_ERROR_CODES.challengeNotOpen,
      nextAction: "Choose an open challenge or wait for scoring to complete.",
    });
  }

  if (challenge.deadline) {
    const deadlineMs = Date.parse(challenge.deadline);
    if (Number.isFinite(deadlineMs) && deadlineMs <= Date.now()) {
      throw new AgoraError("Challenge deadline has passed.", {
        code: AGORA_ERROR_CODES.challengeDeadlinePassed,
        nextAction: "Choose another challenge or wait for the next one.",
      });
    }
  }
  return challenge;
}

async function buildSubmissionUploadPlan(input: {
  challengeId: string | null;
  challengeAddress: `0x${string}`;
  submissionPrivacyMode: SubmissionPrivacyMode;
  sourcePath: string;
  sourceBytes: Uint8Array;
  solverAddress: string;
  apiUrl?: string;
}): Promise<SubmissionUploadPlan> {
  const resultFormat = getRequiredSubmissionResultFormat(
    input.submissionPrivacyMode,
  );

  if (input.submissionPrivacyMode === "public") {
    return {
      bytes: input.sourceBytes,
      fileName: path.basename(input.sourcePath),
      contentType: "application/octet-stream",
      resultFormat,
    };
  }

  const publicKeyPayload = await getSubmissionPublicKeyFromApi(input.apiUrl);
  const publicKey = await importSubmissionSealPublicKey(
    publicKeyPayload.data.publicKeyPem,
  );
  const challengeSealRef = input.challengeId ?? input.challengeAddress;
  const sealedEnvelope = await sealSubmission({
    challengeId: challengeSealRef,
    solverAddress: input.solverAddress,
    fileName: path.basename(input.sourcePath),
    mimeType: "application/octet-stream",
    bytes: input.sourceBytes,
    keyId: publicKeyPayload.data.kid,
    publicKey,
  });

  return {
    bytes: new TextEncoder().encode(
      serializeSealedSubmissionEnvelope(sealedEnvelope),
    ),
    fileName: `sealed-submission-${challengeSealRef}.json`,
    contentType: "application/json",
    resultFormat,
  };
}

function assertLocalSubmissionMatchesContract(input: {
  sourceBytes: Uint8Array;
  sourcePath: string;
  submissionContract?: SubmissionContractOutput | null;
}) {
  const validation = validateSubmissionUploadAgainstContract({
    bytes: input.sourceBytes,
    fileName: path.basename(input.sourcePath),
    submissionContract: input.submissionContract,
  });
  if (validation.valid) {
    return;
  }

  throw new AgoraError(
    validation.message ??
      "Submission does not match the challenge submission contract. Next step: rebuild the file to match challenge.submission_contract and retry.",
    {
      code: AGORA_ERROR_CODES.cliCommandFailed,
      details: {
        submissionContractKind: input.submissionContract?.kind ?? null,
        sourcePath: input.sourcePath,
      },
    },
  );
}

async function prepareSubmissionInternal(input: {
  challengeId: string;
  filePath: string;
  signer: SolverSigner;
  apiUrl?: string;
  requireIntent: boolean;
  requireChainAffordability: boolean;
  enforceDeadlineWithChainClock: boolean;
}) {
  const apiUrl = input.apiUrl ?? readApiClientRuntimeConfig().apiUrl;
  const {
    challengeId,
    challengeAddress,
    deadline,
    submissionPrivacyMode,
    submissionContract,
  } = await resolveSubmitTarget({
    challengeId: input.challengeId,
    apiUrl,
  });
  const sourcePath = path.resolve(input.filePath);
  const sourceBytes = await fs.readFile(sourcePath);
  if (sourceBytes.byteLength > SUBMISSION_LIMITS.maxUploadBytes) {
    throw new AgoraError(
      `Submission file exceeds the ${SUBMISSION_LIMITS.maxUploadBytes / 1024 / 1024}MB limit.`,
      {
        code: AGORA_ERROR_CODES.submissionTooLarge,
        nextAction: "Shrink the file and retry.",
        details: {
          maxUploadBytes: SUBMISSION_LIMITS.maxUploadBytes,
          receivedBytes: sourceBytes.byteLength,
        },
      },
    );
  }
  assertLocalSubmissionMatchesContract({
    sourceBytes: new Uint8Array(sourceBytes),
    sourcePath,
    submissionContract,
  });

  const solverAddress = await resolveSignerAddress(input.signer);
  const uploadPlan = await buildSubmissionUploadPlan({
    challengeId,
    challengeAddress,
    submissionPrivacyMode,
    sourcePath,
    sourceBytes: new Uint8Array(sourceBytes),
    solverAddress,
    apiUrl,
  });

  if (input.requireIntent) {
    if (input.enforceDeadlineWithChainClock) {
      await assertSubmitDeadlineSafetyWindow(deadline);
    }
    await assertSolverHasSubmissionCapacity({
      challengeRef: challengeId ?? challengeAddress,
      solverAddress: solverAddress as `0x${string}`,
      apiUrl,
    });
    if (input.requireChainAffordability) {
      await assertSubmitChallengeResultAffordable({
        accountAddress: solverAddress as `0x${string}`,
        challengeAddress,
      });
    }
  }

  const challengeTarget = toChallengeTargetPayload({
    challengeId,
    challengeAddress,
  });
  const { resultCid } = await uploadSubmissionArtifactToApi(
    {
      bytes: uploadPlan.bytes,
      fileName: uploadPlan.fileName,
      contentType: uploadPlan.contentType,
      resultFormat: uploadPlan.resultFormat,
    },
    apiUrl,
  );

  if (!input.requireIntent) {
    return {
      challengeId,
      challengeAddress,
      submissionCid: resultCid,
      dryRun: true as const,
    };
  }

  let submissionIntent: Awaited<
    ReturnType<typeof createSubmissionIntentWithApi>
  >;
  try {
    submissionIntent = await createSubmissionIntentWithApi(
      {
        ...challengeTarget,
        solverAddress: solverAddress as `0x${string}`,
        resultCid,
        resultFormat: uploadPlan.resultFormat,
      },
      apiUrl,
    );
  } catch (error) {
    await cleanupFailedSubmissionArtifact({
      apiUrl,
      submissionCid: resultCid,
    });
    throw error;
  }

  return {
    challengeId,
    challengeAddress,
    solverAddress: solverAddress as `0x${string}`,
    resultCid,
    resultFormat: uploadPlan.resultFormat,
    submissionIntent,
  } satisfies PreparedSubmissionInternalResult;
}

export async function prepareSubmission(input: {
  challengeId: string;
  filePath: string;
  signer: SolverSigner;
  apiUrl?: string;
}): Promise<PrepareSubmissionResult> {
  const prepared = (await prepareSubmissionInternal({
    challengeId: input.challengeId,
    filePath: input.filePath,
    signer: input.signer,
    apiUrl: input.apiUrl,
    requireIntent: true,
    requireChainAffordability: false,
    enforceDeadlineWithChainClock: false,
  })) as PreparedSubmissionInternalResult;

  return {
    workflowVersion: SUBMISSION_HELPER_WORKFLOW_VERSION,
    challengeId: prepared.challengeId,
    challengeAddress: prepared.challengeAddress,
    solverAddress: prepared.solverAddress,
    resultCid: prepared.resultCid,
    resultHash: prepared.submissionIntent.resultHash as `0x${string}`,
    resultFormat: prepared.resultFormat,
    intentId: prepared.submissionIntent.intentId,
    expiresAt: prepared.submissionIntent.expiresAt,
  };
}

export async function submitSolution(input: {
  challengeId: string;
  filePath: string;
  signer: SolverSigner;
  apiUrl?: string;
  dryRun?: boolean;
}): Promise<SubmitSolutionDryRunResult | SubmitSolutionResult> {
  if (input.dryRun) {
    return (await prepareSubmissionInternal({
      challengeId: input.challengeId,
      filePath: input.filePath,
      signer: input.signer,
      apiUrl: input.apiUrl,
      requireIntent: false,
      requireChainAffordability: false,
      enforceDeadlineWithChainClock: false,
    })) as SubmitSolutionDryRunResult;
  }

  const prepared = (await prepareSubmissionInternal({
    challengeId: input.challengeId,
    filePath: input.filePath,
    signer: input.signer,
    apiUrl: input.apiUrl,
    requireIntent: true,
    requireChainAffordability: true,
    enforceDeadlineWithChainClock: true,
  })) as PreparedSubmissionInternalResult;
  const apiUrl = input.apiUrl ?? readApiClientRuntimeConfig().apiUrl;
  const challengeId = prepared.challengeId;
  const challengeAddress = prepared.challengeAddress;
  const solverAddress = prepared.solverAddress;
  const resultCid = prepared.resultCid;
  const resultFormat = prepared.resultFormat;
  const submissionIntent = prepared.submissionIntent;
  const challengeTarget = toChallengeTargetPayload({
    challengeId,
    challengeAddress,
  });

  let txHash: `0x${string}`;
  try {
    await assertSignerAddressStable({
      signer: input.signer,
      expectedAddress: solverAddress,
      operation: "submit",
    });
    txHash = await sendWriteWithRetry({
      accountAddress: solverAddress,
      label: "Submission transaction",
      write: () =>
        submitChallengeResultWithSigner(
          challengeAddress,
          submissionIntent.resultHash as `0x${string}`,
          input.signer,
        ).then((result) => result.hash),
    });
  } catch (error) {
    if (!(error instanceof AmbiguousWriteResultError)) {
      await cleanupFailedSubmissionArtifact({
        apiUrl,
        submissionCid: resultCid,
        intentId: submissionIntent.intentId,
      });
    }
    throw error;
  }

  const receipt = await waitForSuccessfulWrite({
    signer: input.signer,
    hash: txHash,
    label: "Submission transaction",
    nextAction:
      "Confirm the challenge is still open, the deadline has not passed, and the solver has remaining submission slots.",
  }).catch(async (error) => {
    await cleanupFailedSubmissionArtifact({
      apiUrl,
      submissionCid: resultCid,
      intentId: submissionIntent.intentId,
    });
    throw error;
  });
  const { submissionId: onChainSubmissionId } = parseSubmittedReceipt(
    receipt,
    challengeAddress,
  );
  let registrationWarning: string | null = null;
  let registeredSubmission: { id: string } | null = null;

  try {
    const registration = await registerSubmissionWithApi(
      {
        ...challengeTarget,
        intentId: submissionIntent.intentId,
        resultCid,
        resultFormat,
        txHash,
      },
      apiUrl,
    );
    registrationWarning = registration.warning?.message ?? null;
    registeredSubmission = registration.submission;
  } catch (error) {
    registrationWarning =
      error instanceof Error
        ? error.message
        : "Submission API confirmation may take a minute.";
  }

  return {
    challengeId,
    challengeAddress,
    txHash,
    submissionCid: resultCid,
    submissionId: registeredSubmission?.id ?? null,
    onChainSubmissionId: Number(onChainSubmissionId),
    submission: registeredSubmission,
    registrationStatus: registeredSubmission
      ? "confirmed"
      : "confirmation_pending",
    warning: registrationWarning,
  };
}

export async function claimChallengePayout(input: {
  challengeId: string;
  signer: SolverSigner;
  apiUrl?: string;
}) {
  const target = isAddressRef(input.challengeId)
    ? {
        challengeId: null,
        challengeAddress: input.challengeId,
      }
    : await resolveChallengeTargetFromApi({
        challengeId: input.challengeId,
        apiUrl: input.apiUrl,
      });
  const caller = await resolveSignerAddress(input.signer);

  const claimable = await getChallengeClaimableByAddress(
    target.challengeAddress,
    caller,
  );
  if (claimable === 0n) {
    throw new AgoraError("No payout is currently claimable for this wallet.", {
      code: AGORA_ERROR_CODES.noClaimablePayout,
      nextAction:
        "Confirm the challenge is finalized or cancelled and that this wallet has queued funds to claim.",
      details: {
        challengeAddress: target.challengeAddress,
        caller,
      },
    });
  }
  await assertClaimChallengePayoutAffordable({
    accountAddress: caller,
    challengeAddress: target.challengeAddress,
  });

  await assertSignerAddressStable({
    signer: input.signer,
    expectedAddress: caller,
    operation: "claim",
  });
  const txHash = await sendWriteWithRetry({
    accountAddress: caller,
    label: "Claim transaction",
    write: () =>
      claimPayoutWithSigner(target.challengeAddress, input.signer).then(
        (result) => result.hash,
      ),
  });

  await waitForSuccessfulWrite({
    signer: input.signer,
    hash: txHash,
    label: "Claim transaction",
    nextAction:
      "Confirm the challenge is finalized and that the caller is eligible to claim.",
  });

  return {
    txHash,
    challengeId: target.challengeId,
    challengeAddress: target.challengeAddress,
    claimedAmount: claimable,
    status: "claimed",
  };
}

export async function scoreLocal(input: {
  challengeId: string;
  filePath: string;
  apiUrl?: string;
}) {
  return withScorerLock(async () => {
    const apiUrl = input.apiUrl ?? readApiClientRuntimeConfig().apiUrl;
    const resolved = apiUrl
      ? await resolveLocalScoringConfigFromApi({
          challengeId: input.challengeId,
          apiUrl,
        })
      : await resolveLocalScoringConfigFromDb(input.challengeId);
    const { executionPlan, scoringSpecConfig } = resolved;

    const run = await executeScoringPipeline(
      buildScoreLocalPipelineInput({
        executionPlan,
        scoringSpecConfig,
        filePath: input.filePath,
      }),
    );

    try {
      if (!run.result.ok) {
        throw cliWorkflowError(
          run.result.error ?? "Scorer rejected the submission as invalid.",
          "Inspect the scorer error and resubmit a valid file.",
        );
      }
      return {
        score: run.result.score,
        details: run.result.details,
        containerImageDigest: run.result.containerImageDigest,
        inputFiles: run.inputPaths,
      };
    } finally {
      await run.cleanup();
    }
  });
}

async function resolveLocalScoringConfigFromDb(challengeId: string) {
  const db = createSupabaseClient(false);
  const challenge = await getChallengeById(db, challengeId);
  const executionPlan = resolveChallengeExecutionFromPlanCache(challenge);
  const cachedRuntimeConfig =
    resolveChallengeRuntimeConfigFromPlanCache(challenge);
  if (!executionPlan.evaluationBundleCid) {
    throw cliWorkflowError(
      "Challenge missing evaluation bundle CID. Next step: inspect the challenge spec and evaluation bundle configuration.",
    );
  }
  const evaluationBundleCid = executionPlan.evaluationBundleCid;
  const scoringSpecConfig = await resolveLocalScoringRuntimeConfig({
    submissionContract: cachedRuntimeConfig.submissionContract,
    evaluationContract: cachedRuntimeConfig.evaluationContract,
    policies: cachedRuntimeConfig.policies,
    specCid: (challenge as { spec_cid?: string | null }).spec_cid ?? null,
  });
  return {
    executionPlan: {
      ...executionPlan,
      evaluationBundleCid,
    },
    scoringSpecConfig,
  };
}

async function resolveLocalScoringConfigFromApi(input: {
  challengeId: string;
  apiUrl: string;
}): Promise<never> {
  const response = await getChallengeFromApi(input.challengeId, input.apiUrl);
  const challenge = response.data.challenge;
  const specCid =
    challenge.spec_cid ?? response.data.artifacts.spec_cid ?? null;
  if (!specCid) {
    throw cliWorkflowError(
      "Challenge detail is missing spec_cid. Next step: retry against the canonical Agora API or choose a current-schema challenge.",
    );
  }

  const spec = challengeSpecSchema.parse(
    parseChallengeSpecDocument(await getText(specCid)),
  );
  resolvePinnedChallengeExecutionFromSpec(spec);
  throw cliWorkflowError(
    "Local scoring from the public API is unavailable for private-evaluation challenges because the public pinned spec no longer exposes the hidden evaluation bundle. Next step: run score-local inside a trusted Agora environment with DB access, or use public verification after scoring begins.",
  );
}

export async function verifySubmission(input: {
  challengeId: string;
  submissionId: string;
  tolerance?: number;
}) {
  return withScorerLock(async () => {
    const runtimeConfig = loadConfig();
    const privateKeyPemsByKid = resolveSubmissionOpenPrivateKeys(runtimeConfig);
    if (Object.keys(privateKeyPemsByKid).length === 0) {
      throw cliWorkflowError(
        "Internal verification requires submission opening keys in a trusted operator environment.",
        "Set AGORA_SUBMISSION_OPEN_PRIVATE_KEYS_JSON or AGORA_SUBMISSION_OPEN_PRIVATE_KEY_PEM for the active seal key, then retry `agora verify`, or use `agora verify-public` instead.",
      );
    }
    const db = createSupabaseClient(true);
    const challenge = await getChallengeById(db, input.challengeId);
    const submission = await getSubmissionById(db, input.submissionId);
    if (submission.challenge_id !== challenge.id) {
      throw cliWorkflowError(
        "Submission does not belong to the provided challenge. Next step: confirm the challenge and submission IDs.",
      );
    }
    if (!submission.submission_cid) {
      throw cliWorkflowError(
        "Submission is missing submission CID metadata. Next step: inspect the submission row and resubmit if needed.",
      );
    }
    if (submission.on_chain_sub_id == null) {
      throw cliWorkflowError(
        "Submission is missing an on-chain submission id. Next step: wait for indexing or inspect the transaction receipt.",
      );
    }

    const proof = await getProofBundleBySubmissionId(db, input.submissionId);
    if (!proof) {
      throw cliWorkflowError(
        "No proof bundle found for this submission. Next step: wait for the scorer to publish the proof bundle and retry.",
      );
    }
    if (!submission.proof_bundle_hash) {
      throw cliWorkflowError(
        "Submission has no recorded proof bundle hash. Next step: inspect the indexed submission metadata before retrying verification.",
      );
    }

    const expectedHash = keccak256(toBytes(proof.cid.replace("ipfs://", "")));
    if (
      expectedHash.toLowerCase() !== submission.proof_bundle_hash.toLowerCase()
    ) {
      throw cliWorkflowError(
        "Proof CID hash does not match the stored proof_bundle_hash. Next step: inspect the proof bundle row and on-chain data before retrying.",
      );
    }

    const proofPayload = await getJSON<ProofBundlePayload>(proof.cid);
    if (
      proofPayload.containerImageDigest &&
      proofPayload.containerImageDigest !== proof.container_image_hash
    ) {
      throw cliWorkflowError(
        "Proof bundle container digest does not match the stored record. Next step: inspect the proof bundle payload and DB row.",
      );
    }
    if (proofPayload.inputHash && proofPayload.inputHash !== proof.input_hash) {
      throw cliWorkflowError(
        "Proof bundle input hash does not match the stored record. Next step: inspect the proof bundle payload and DB row.",
      );
    }
    if (
      proofPayload.outputHash &&
      proofPayload.outputHash !== proof.output_hash
    ) {
      throw cliWorkflowError(
        "Proof bundle output hash does not match the stored record. Next step: inspect the proof bundle payload and DB row.",
      );
    }

    const executionPlan = resolveChallengeExecutionFromPlanCache(challenge);
    const cachedRuntimeConfig =
      resolveChallengeRuntimeConfigFromPlanCache(challenge);
    if (!executionPlan.evaluationBundleCid) {
      throw cliWorkflowError(
        "Challenge missing evaluation bundle CID. Next step: inspect the challenge spec and evaluation bundle configuration.",
      );
    }

    const onChain = await getOnChainSubmission(
      challenge.contract_address as `0x${string}`,
      BigInt(submission.on_chain_sub_id),
    );
    if (!onChain.scored) {
      throw cliWorkflowError(
        "On-chain submission has not been scored yet. Next step: wait for scoring to complete and retry.",
      );
    }

    const scoringSpecConfig = await resolveLocalScoringRuntimeConfig({
      submissionContract: cachedRuntimeConfig.submissionContract,
      evaluationContract: cachedRuntimeConfig.evaluationContract,
      policies: cachedRuntimeConfig.policies,
      specCid: (challenge as { spec_cid?: string | null }).spec_cid ?? null,
    });
    const verificationInput: VerifyScoringReplayInput = {
      challengeId: challenge.id,
      submissionId: submission.id,
      challengeSpecCid:
        (challenge as { spec_cid?: string | null }).spec_cid ?? null,
      evaluationBundleCid: executionPlan.evaluationBundleCid,
      image: proofPayload.containerImageDigest ?? proof.container_image_hash,
      evaluationBundle: { cid: executionPlan.evaluationBundleCid },
      mount: executionPlan.mount,
      submission: await resolveSubmissionSource({
        submissionCid: submission.submission_cid,
        challengeId: challenge.id,
        solverAddress: submission.solver_address,
        privateKeyPemsByKid,
      }),
      submissionContract: scoringSpecConfig.submissionContract,
      evaluationContract: scoringSpecConfig.evaluationContract,
      metric: executionPlan.metric,
      policies: scoringSpecConfig.policies,
      env: scoringSpecConfig.env,
      expected: {
        score: wadToScore(onChain.score),
        tolerance: input.tolerance,
        inputHash: proofPayload.inputHash ?? proof.input_hash,
        outputHash: proofPayload.outputHash ?? proof.output_hash,
        containerImageDigest:
          proofPayload.containerImageDigest ?? proof.container_image_hash,
      },
    };

    try {
      const verification = await verifyScoringReplay(verificationInput);
      const onChainScore = wadToScore(onChain.score);
      const dbScore = submission.score ? wadToScore(submission.score) : null;

      return {
        challengeId: challenge.id,
        submissionId: submission.id,
        localScore: verification.localScore,
        onChainScore,
        dbScore,
        delta: verification.delta,
        tolerance: verification.tolerance,
        match: verification.match,
        scoreMatch: verification.scoreMatch,
        inputHashMatch: verification.inputHashMatch,
        outputHashMatch: verification.outputHashMatch,
        containerImageDigestMatch: verification.containerImageDigestMatch,
        proof: verification.proof,
      };
    } catch (error) {
      throw cliWorkflowError(
        error instanceof Error
          ? error.message
          : "Verification scorer rejected the submission.",
        "Inspect the proof bundle, scorer image, and local Docker setup, then retry.",
      );
    }
  });
}
