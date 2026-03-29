import {
  type AuthoringArtifactOutput,
  type AuthoringSubmissionCapability,
  type OfficialScorerSubmissionKind,
  listAuthoringSubmissionCapabilities,
  listAuthoringSubmissionKindsForMetric,
} from "@agora/common";

interface ScoringIntentCapabilityMatch extends AuthoringSubmissionCapability {
  score: number;
}

export interface ScoringIntentHints {
  suggestedMetric: string | null;
  suggestedSubmissionKind: OfficialScorerSubmissionKind | null;
  suggestedCapability: ScoringIntentCapabilityMatch | null;
  followUpTopics: string[];
}

function normalizeText(value?: string | null) {
  return value?.trim().toLowerCase() ?? "";
}

function collectIntentText(input: {
  title?: string | null;
  description?: string | null;
  payoutCondition?: string | null;
  solverInstructions?: string | null;
  tags?: string[] | null;
}) {
  return [
    input.title,
    input.description,
    input.payoutCondition,
    input.solverInstructions,
    ...(input.tags ?? []),
  ]
    .map(normalizeText)
    .filter((value) => value.length > 0)
    .join(" ");
}

function extractArtifactExtension(fileName?: string | null) {
  const normalized = fileName?.trim().toLowerCase();
  if (!normalized) {
    return null;
  }
  const lastDot = normalized.lastIndexOf(".");
  if (lastDot <= 0 || lastDot === normalized.length - 1) {
    return null;
  }
  return normalized.slice(lastDot);
}

function scoreCapabilityMatch(input: {
  capability: AuthoringSubmissionCapability;
  intentText: string;
  artifacts: AuthoringArtifactOutput[];
  hasSampleSubmissionArtifact: boolean;
}) {
  const hints = input.capability.discoveryHints;
  let score = 0;

  if (hints) {
    for (const keyword of hints.intentKeywords) {
      if (input.intentText.includes(keyword.toLowerCase())) {
        score += 3;
      }
    }

    for (const artifact of input.artifacts) {
      const extension = extractArtifactExtension(artifact.file_name);
      const mimeType = normalizeText(artifact.mime_type);
      const detectedColumns = (artifact.detected_columns ?? []).map((column) =>
        column.trim().toLowerCase(),
      );

      if (extension && hints.artifactExtensions?.includes(extension)) {
        score += 2;
      }
      if (
        mimeType &&
        hints.mimePrefixes?.some((prefix) => mimeType.startsWith(prefix))
      ) {
        score += 2;
      }
      if (
        hints.detectedColumnKeywords?.some((keyword) =>
          detectedColumns.some((column) => column.includes(keyword)),
        )
      ) {
        score += 1;
      }
    }
  }

  if (
    input.capability.submissionKind === "opaque_file" &&
    input.hasSampleSubmissionArtifact
  ) {
    score += 5;
  }

  return score;
}

function sortCapabilityMatches(matches: ScoringIntentCapabilityMatch[]) {
  return [...matches].sort((left, right) => right.score - left.score);
}

function resolveStrongestCapability(matches: ScoringIntentCapabilityMatch[]) {
  const [best, nextBest] = sortCapabilityMatches(matches);
  if (!best) {
    return null;
  }

  if (!nextBest) {
    return best.score > 0 ? best : null;
  }

  return best.score >= 4 && best.score >= nextBest.score + 2 ? best : null;
}

function prioritizeSuggestedMetric(
  suggestedMetric: string | null,
  metrics: string[],
) {
  if (!suggestedMetric) {
    return metrics;
  }

  return [suggestedMetric, ...metrics.filter((metric) => metric !== suggestedMetric)];
}

export function buildScoringIntentHints(input: {
  intent?: {
    title?: string | null;
    description?: string | null;
    payout_condition?: string | null;
    solver_instructions?: string | null;
    tags?: string[] | null;
  } | null;
  uploadedArtifacts: AuthoringArtifactOutput[];
  metric?: string | null;
  submissionKind?: string | null;
  sampleSubmissionArtifactId?: string | null;
}): ScoringIntentHints {
  const intentText = collectIntentText({
    title: input.intent?.title,
    description: input.intent?.description,
    payoutCondition: input.intent?.payout_condition,
    solverInstructions: input.intent?.solver_instructions,
    tags: input.intent?.tags ?? null,
  });
  const hasSampleSubmissionArtifact =
    typeof input.sampleSubmissionArtifactId === "string" &&
    input.sampleSubmissionArtifactId.trim().length > 0;
  const candidateCapabilities = listAuthoringSubmissionCapabilities().filter(
    (capability) => (input.metric ? capability.metric === input.metric : true),
  );
  const scoredCapabilities = candidateCapabilities.map((capability) => ({
    ...capability,
    score: scoreCapabilityMatch({
      capability,
      intentText,
      artifacts: input.uploadedArtifacts,
      hasSampleSubmissionArtifact,
    }),
  }));

  const suggestedCapability = resolveStrongestCapability(scoredCapabilities);
  const followUpTopics =
    suggestedCapability?.guidance.followUpTopics.slice(0, 3) ?? [];
  const submissionKindsForMetric = input.metric
    ? listAuthoringSubmissionKindsForMetric(input.metric)
    : [];
  const suggestedSubmissionKind =
    input.submissionKind?.trim()
      ? null
      : input.metric && submissionKindsForMetric.length === 1
        ? (submissionKindsForMetric[0] ?? null)
        : input.metric && suggestedCapability?.metric === input.metric
          ? suggestedCapability.submissionKind
          : null;

  return {
    suggestedMetric: input.metric ? null : suggestedCapability?.metric ?? null,
    suggestedSubmissionKind,
    suggestedCapability,
    followUpTopics,
  };
}

export function prioritizeMetricCandidateValues(input: {
  suggestedMetric: string | null;
  candidateValues: string[];
}) {
  return prioritizeSuggestedMetric(input.suggestedMetric, input.candidateValues);
}
