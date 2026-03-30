# Challenge Compilation and Validation

> Status: Draft
> Scope: Core validity model and execution contract for authoring.
> Public challenge-creation transport remains governed by `docs/specs/challenge-creation-api.md`.

---

## 0. Purpose

This document locks the foundational rule for what makes an Agora challenge
valid.

This is intentionally separate from the session API spec.

- The session API spec defines how callers create, patch, and publish
  sessions.
- This document defines what a session must converge to before it can become
  `ready`.

If this model is not explicit, the system drifts into:

- rigid hardcoded gates that reject business-valid challenges
- inconsistent routing between legacy preset selection, execution-template
  resolution, and expert fallbacks
- unclear reasoning about whether a challenge is invalid, incomplete, or just
  mapped to the wrong scorer capability

### 0.1 Assessment Path

Agora should never jump directly from rough intent to an on-chain publish.

The safe path is:

```text
structured session state + files
  -> deterministic assessment
  -> typed authoring IR
  -> deterministic compile + dry-run
  -> challenge spec candidate
  -> explicit publish confirmation
```

Machine-first create flow:

```text
create session -> patch structured fields -> ready -> publish
```

There is no separate public compile endpoint and no parallel authoring flow.

### 0.2 What The Internal IR Must Capture

The internal authoring IR is not the public API contract, but it is the durable
interpretation layer between session state and the compiled challenge spec.

It must answer:

- what problem the owning agent is trying to solve
- what solvers are expected to submit
- how winning is measured
- which artifacts are public versus hidden
- which submission kind the caller intends
- which metric and execution template resolve from that intent
- what information is still missing
- why Agora rejected the task if it cannot become a valid challenge

The public contract must not depend on callers or read helpers reverse-
engineering validation from internal compiler diagnostics.

### 0.3 Assessment Boundary

Create and patch must share one deterministic assessment boundary:

```text
transport parse
-> merge current structured state
-> assess authoring semantics
-> persist resulting session snapshot
-> return that same snapshot
```

That assessment step is authoritative for:

- `resolved`
- `validation`
- readiness
- compile eligibility
- whether the session stays `awaiting_input`, becomes `ready`, or becomes
  `rejected`

Caller-correctable semantic issues belong in the persisted session validation
result, not in top-level error envelopes and not only in compiler error text.

## 1. Core Principle

A challenge is valid only when it is:

1. objectively defined
2. deterministically scoreable
3. executable by Agora right now

There is no separate public notion of "valid in principle but not executable".

If Agora cannot execute the scorer contract now, the session is not valid and
cannot become `ready`.

## 2. Public Model

Agora should expose one public execution model, not multiple public authoring
"modes".

From the caller's perspective, every `ready` challenge resolves to one scoring
contract with:

- a scorer image
- one or more uploaded artifacts
- an explicit submission contract
- an explicit evaluation contract where relevant
- an explicit metric and comparator
- enough bindings and mappings for dry-run execution to pass

Internal routing stages may still exist while Agora resolves missing fields or
determines that a custom evaluator is required, but they are not distinct
public validity classes.

## 3. Ready Means Executable

`ready` means Agora has a fully resolved execution contract and a successful
dry-run.

That includes:

- all required artifacts bound
- all required hidden/public visibility decisions resolved
- all required column mappings resolved
- the scorer contract compiled successfully
- the dry-run executed successfully

Agora must not mark a session `ready` only because the problem appears
scoreable in theory.

## 3.1 Naming Contract

This spec also locks the canonical naming model for the authoring system.

### Public Terms

These are the terms callers and solver-facing surfaces should use:

- `authoring session`
- `execution template`
- `execution contract`
- `table scorer`
- `awaiting_input`
- `ready`
- `rejected`
- `published`

Public authoring should not expose family-era labels such as:

- `ranking`
- `docking`
- `tabular_regression`
- `tabular_classification`
- `managed`
- `semi_custom`
- `expert`

Those may exist as implementation history or future internal routing concepts,
but they are not part of the canonical public authoring vocabulary.

### Internal Layer Terms

The internal layer names are:

- `authoring assessor` = Layer 2
- `authoring compiler` = Layer 3

Layer responsibilities:

- the assessor interprets caller input, infers deterministic fields when
  possible, and identifies unresolved fields
- the compiler validates the resolved execution contract, binds artifacts,
  builds the challenge spec, and executes the dry-run

### Canonical Engine Terms

The active deterministic engine modules should use these names:

- `authoring-compiler`
- `authoring-ir`
- `authoring-dry-run`
- `authoring-artifact-resolution`
- `authoring-checklist`

If an explicit assist path is added later, it should be treated as a separate
assist surface, not part of the active deterministic engine.

### Deprecated Legacy Terms

The following terms are deprecated and should be removed from the active path:

- `managed authoring`
- `managed-authoring-*`
- `MANAGED_*` error codes where the error is part of the active session engine
- `managed compiler` when referring to Layer 2

If legacy names remain temporarily in archival docs or historical notes, they
should be treated as documentation debt, not canonical terminology.

## 4. Locked Decisions So Far

### 4.1 Validity Bar

The validity bar stays high.

Agora should widen execution capability, not lower the definition of validity.

### 4.2 Official Images Only

Only official Agora scorer images are allowed for the standard authoring flow.

The target direction is a single official scorer registry with pinned images per
template. Callers never choose image refs directly; Agora resolves them from the
registry during compilation.

Current V1 registry direction:

- each official template owns its pinned image digest
- authoring resolves templates from `metric + submission_kind`, not from
  caller-supplied image refs
- new scoring surface should land as new registry entries, not ad hoc image maps

`gems-generated-scorer:v1` is the generated-scorer runner and should remain
outside the primary standard-authoring path unless it becomes a real registry
entry.

### 4.3 Explicit Mappings Always

The final execution contract must always carry any family-specific bindings the
selected scorer template needs.

For table-based challenges, that means explicit column mappings.

Examples:

- evaluation id column
- evaluation value column
- submission id column
- submission value column

For non-table families, the same rule still applies even when the binding is
not a column map. Agora may infer or normalize caller input, but the resolved
execution contract must still be explicit before `ready`.

The poster should use their own domain column names. Agora is responsible for
normalizing those names into the scorer contract.

### 4.4 Poster-Defined Artifact Visibility

The poster decides:

- which files are solver-visible
- which files are hidden evaluation data
- which files are optional supporting material

Agora should not force an unnecessarily rigid artifact taxonomy beyond what is
needed for deterministic execution.

Hard rule:

- at least one hidden evaluation artifact must exist for a publishable scored
  challenge

Without hidden evaluation data, Agora has nothing to compare solver submissions
against.

### 4.5 Recoverable vs Terminal Failures

Agora should use a simple rule:

- if the poster can fix it, stay in `awaiting_input`
- if the challenge cannot become executable under the current official scorer
  framework, return `rejected`

Examples that stay in `awaiting_input`:

- wrong column mapping
- wrong hidden/public artifact choice
- missing metric
- malformed evaluation file
- incomplete scorer configuration
- temporary platform/dependency failures such as official scorer registry
  resolution outages
- any other issue the poster can correct by submitting structured field patches or
  replacing files

Hard rules for recoverable execution issues:

- if a previously selected `evaluation_artifact_id` no longer exists after the
  current artifact set is merged, Agora must clear it and re-run normal
  artifact resolution
- if exactly one uploaded artifact remains after that reset, Agora should
  auto-bind it and continue
- if multiple candidate artifacts remain, Agora should stay in
  `awaiting_input` and return the valid artifact IDs as machine-readable
  candidates
- if Agora cannot currently resolve the official scorer dependency, the session
  stays in `awaiting_input`, but the blocker must be classified as a platform
  blocker rather than as missing poster input
- if a session is already `ready`, wallet-funded publish may be re-prepared
  safely, but `confirm-publish` must still validate the live `createChallenge`
  transaction against the active factory because deadline and contract-limit
  reverts are chain-state dependent rather than authoring-state dependent
- if that live wallet transaction or the later confirmation path fails,
  Agora should preserve decoded revert diagnostics such as the contract error
  name or revert reason when the underlying viem error exposes them, and return
  them in the canonical authoring error envelope's optional `error.details`
  payload rather than leaking them only through a generic API error shape

Examples that may become `rejected`:

- the winner must be chosen by subjective human judgment
- the task is not objectively scoreable
- the task cannot be expressed by the current official execution framework even
  after clarification

Operational test:

- can the poster fix it? -> `awaiting_input`
- can nobody fix it within the current official execution framework? ->
  `rejected`

### 4.6 Comparator Derivation

The final execution contract should store comparator semantics, but Agora should
derive them automatically from the chosen metric whenever the direction is
unambiguous.

Examples:

- `spearman` -> `maximize`
- `ndcg` -> `maximize`
- `r2` -> `maximize`
- `accuracy` -> `maximize`
- `f1` -> `maximize`
- `rmse` -> `minimize`
- `mae` -> `minimize`

Agora should ask only when the metric does not imply a clear direction.

Design rule:

- do not require extra caller input for anything Agora can derive deterministically itself
- do not require the scorer to re-derive comparator semantics at execution time

Comparator is therefore:

- not a poster-authored field
- derived by Agora during authoring
- written explicitly into the compiled execution contract for that specific
  challenge

This is challenge-local configuration, not a global permanent setting.

### 4.7 Public Selector And Template Resolution

Standard authoring should expose one public execution selector:

- `submission_kind`

Current standard-authoring values:

- `csv_table`
- `json_file`
- `opaque_file`

Rules:

- callers do not choose raw template ids
- callers do not choose scorer images
- Agora resolves the official template from the canonical compatibility tuple:
  `metric + submission_kind`
- the resolved `template` stays part of the compiled/public execution contract
  for transparency, but it is not a caller-authored field
- `challenge_type` remains product metadata and does not route execution
- in standard authoring, `challenge_type` is derived server-side from shared
  scorer-registry metadata attached to the resolved template
- when `submission_kind` is omitted, the request is still in the unresolved
  transport branch and the compiler must stay in `awaiting_input` rather than
  guessing a transport

The official scorer catalog must enforce one authoring-time invariant:

- each standard-authoring `metric + submission_kind` tuple resolves to exactly
  one official template

If the tuple is ambiguous or unsupported, the session must not become `ready`.

### 4.8 Phase 1 Standard-Authoring Scope

The first implementation slice of the unified model is intentionally narrow.

Phase 1 scope:

- `csv_table` submission/evaluation contracts
- `json_file` submission/evaluation contracts
- `opaque_file` submission/evaluation contracts for poster-supplied sample files
- official Agora scorer image resolved from the catalog
- deterministic metric-based execution
- family-specific dry-run that proves the exact compiled contract can execute

Rationale:

- this proves the unified contract without speculative abstractions
- `json_file` is the smallest real non-table transport that exercises the contract
  union end to end
- `opaque_file` has no generic synthetic dry-run story, so standard authoring
  must require a poster-supplied sample submission artifact instead of
  pretending Agora can synthesize one

Still deferred:

- bundle/code judging beyond the currently supported official scorer capabilities
- any family that requires poster-supplied runtime code without a deterministic
  official scorer template

### 4.9 One Hidden Evaluation Artifact In V1

V1 requires exactly one hidden evaluation artifact in the final execution
contract.

Rationale:

- the scorer container should take one hidden ground-truth artifact
- one hidden input keeps execution deterministic and easy to reason about
- multi-hidden-artifact scoring is a future scorer capability, not a V1
  authoring concern

Visible supporting artifacts may still exist, but they do not count as hidden
evaluation inputs.

### 4.10 Registry-Backed Official Scoring Contract

The public execution model should stop depending on user-facing concepts such as
`ranking`, `docking`, or `tabular_regression`.

Those may remain internal migration or compatibility concepts, but the target
public execution model is:

- one registry-backed official scorer contract surface
- one hidden evaluation artifact
- one submission contract
- one metric
- explicit family-specific bindings

The authoring contract should adapt to poster-defined column names without
forcing agents to choose runtime mechanics directly.

Current direction:

- registry-backed official templates derive their scorer image and limits
  internally

### 4.11 Visible Artifacts Are Solver Context, Not Scorer Inputs

Visible artifacts are for solver context only.

Examples:

- candidate sets
- target structures
- descriptions
- public datasets
- submission guides

The scorer should not read visible artifacts in V1.

The scorer should only read:

- one hidden evaluation artifact
- the solver submission artifact
- metric semantics
- explicit family-specific bindings

Design rule:

- visible artifacts help solvers work
- hidden evaluation artifact plus submission are the scorer inputs

### 4.12 One Hidden Evaluation Contract Rule

The hidden evaluation artifact follows the same flexibility rule as the solver
submission artifact.

Phase 1 requires:

- exactly one hidden evaluation artifact
- one explicit evaluation contract
- one explicit submission contract
- compatibility between those contracts and the resolved template

For `csv_table`, V1 still requires:

- one explicit `evaluation_id_column`
- one explicit primary `evaluation_value_column`
- any other required evaluation columns listed explicitly when needed

Agora must not force fake generic names like `id` and `label` on posters.

The poster should be able to declare domain-native names such as:

- `peptide_id`
- `reference_rank`
- `reference_score`

For `json_file`, the evaluation contract is the JSON artifact itself plus the
resolved family semantics. There are no table columns to collect.

### 4.13 Metric Support Comes From The Official Scorer, Not A Hardcoded Public Whitelist

Agora should not define challenge validity by a small hardcoded public metric
list.

The rule is:

- if the poster defines an objective deterministic metric
- and the chosen official scorer template version can execute it
- and the dry-run passes

then the challenge is valid.

If the scorer cannot execute the requested metric yet, the session stays in
`awaiting_input` unless the challenge is fundamentally non-scoreable. The poster
may:

- choose a different metric, or
- wait until Agora adds support for that metric later

Dry-run is the real validation gate, not a rigid legacy preset enum list.

V1 still needs one internal source of truth for scorer capabilities. That
source of truth should be the chosen official scorer template version, not the
old family-era registry.

The public API should expose a registry-backed capability view at
`GET /api/authoring/capabilities` so agents can discover supported
metrics, their resolved scorer capability, supported submission transports,
required execution fields, and scorer guidance before authoring.

That capability surface should remain descriptive, not prescriptive. It should
help agents understand the current official scorer capabilities without introducing a
second routing model.

Required capability payload shape:

- `metric`
- `label`
- `objective`
- `template_id`
- `template_label`
- `submission_options`
- for each submission option:
  - `evaluator_archetype`
  - `submission_kind`
  - `required_fields`
  - `forbidden_fields`
  - `artifact_contracts`
  - `guidance`

Required guidance fields:

- `summary`
- `evaluation_artifact_description`
- `submission_description`
- `dry_run_description`
- `sample_submission_required`
- `use_cases`
- `follow_up_topics`

Required artifact-contract fields:

- `artifact_role`
- `required`
- `schema_id`
- `description`

The public API should also expose the canonical schema registry those
`schema_id` values refer to so agents can fetch artifact contracts and examples
without relying on prose.

### 4.14 Agent Interprets; Compiler Does Not Guess

The agent is the interpreter for fuzzy human intent.

The API is the protocol surface.

The compiler is a deterministic transformer from structured input plus registry
state to either:

- a compiled execution plan, or
- an explicit list of missing or invalid fields

Hard rules:

- the compiler must not infer or guess the intended scorer capability from free
  text
- the compiler must not silently default an omitted `submission_kind`
- the API must not contain scorer-selection intelligence beyond schema
  validation, session state, and delegation to the compiler
- the official scorer registry remains the only source of scorer capability truth
- capability discovery and artifact-schema lookup exist to help agents interpret,
  not to help the server guess intent

Allowed behavior:

- surface registry-backed candidate values in validation issues
- surface follow-up topics from the resolved capability when the caller has
  already chosen that capability
- keep incomplete but structurally valid authoring in `awaiting_input`

This is still one model:

- poster intent
- agent-side interpretation using capabilities and artifact schemas
- `metric + submission_kind -> template` once the transport branch is explicit
- `submission_kind` validated as a supported transport under that template
- deterministic compile
- dry-run
- publish

### 4.15 Canonical Scorer Container Contract

Every official scorer template should execute against one explicit contract:

- one hidden evaluation artifact
- one solver submission artifact
- one config object describing how to score them
- one score output

`csv_table` conceptually looks like:

```text
/input/ground_truth.csv
/input/submission.csv
/input/config.json
  {
    "metric": "...",
    "comparator": "...",
    "evaluation_id_column": "...",
    "evaluation_value_column": "...",
    "submission_id_column": "...",
    "submission_value_column": "..."
  }

/output/score.json
  { "score": 0.92 }
```

`json_file` conceptually looks like:

```text
/input/ground_truth.json
/input/submission.json
/input/config.json
  {
    "metric": "exact_match",
    "comparator": "maximize"
  }

/output/score.json
  { "score": 1.0 }
```

The scorer does not need to know whether the challenge was previously called
`ranking`, `docking`, `tabular_regression`, or "JSON evaluation."

It only needs:

- the two input artifacts
- the resolved metric/comparator
- the resolved family-specific bindings

Design rule:

- do not add a caller-visible scoring-mode enum between poster intent and the
  scorer registry
- if agents need better explanations, add descriptive metadata to the official
  scorer registry and expose it through capabilities
- keep routing and human guidance separate
- internal scorer-intent hinting must also read the same registry metadata,
  rather than inventing a second scoring ontology

### 4.16 Legacy Runtime Family Labels Are Replaced In The New Path

The redesigned public authoring path should fully replace old user-facing family
labels such as:

- `ranking`
- `docking`
- `tabular_regression`
- `tabular_classification`
- `reproducibility`

These are internal historical concepts, not the target public execution model.

The new path should converge on:

- one official scorer registry
- one execution contract surface per official template
- one dry-run validation rule

There is no data-preservation or backward-compatibility requirement forcing the
new path to preserve those labels as public concepts.

The same applies to the public challenge-spec cutover:

- no dual `schema_version: 4` / `schema_version: 5` support on the active path
- no compatibility adapter that reconstructs private artifact URIs from public
  specs
- no transitional mode where Agora keeps pinning public specs that expose
  private artifact URIs

## 5. Canonical V1 Model

The clean target is one canonical execution model from authoring through worker
runtime.

That means:

- one official scorer catalog as the only source of truth for official runtime
  capability
- one challenge-level execution object as the only source of truth for what the
  scorer runs
- one submission contract as the only source of truth for what solvers upload
- one DB execution plan cache derived from the challenge-level execution object
- zero mirrored copies of template, metric, comparator, or scorer image across
  nested objects

Hard-cut rule:

- the active public pinned challenge spec is `schema_version: 5`
- the active trusted scoring runtime path uses trusted execution state, not the
  public pinned spec, for private evaluation artifact resolution
- implementation should delete old public-spec assumptions rather than
  supporting both models

### 5.1 Standard V1 Scope

Standard authoring in V1 means:

- one registry-backed official scorer template selected from
  `metric + submission_kind`
- one hidden evaluation artifact
- one solver submission contract
- one metric
- one derived comparator
- explicit family-specific bindings

Phase 1 standard-authoring families:

- `csv_table`
- `json_file`

Current standard-authoring examples:

- template id: resolved from the official scorer registry
- caller-facing selector: `submission_kind`
- scorer image: exact pinned digest from the same registry
- `official_table_metric_v1` remains the canonical table example
- `official_exact_match_v1` is the first non-table standard-authoring target
- `official_ranking_metric_v1` is the first expanded official ranking capability and
  currently owns `ndcg` for CSV ranking submissions

Other scorer containers may still exist in the repository as experiments or
future work, but they are not part of the active official authoring/runtime
model unless they have an entry in the official scorer catalog.

### 5.2 One Official Scorer Catalog

The split between:

- image whitelist
- execution-template registry
- semi-custom template-to-image maps

should be removed.

Agora should keep one catalog of official scorer templates. If a runtime is not
in that catalog, it is not part of the official scoring contract.

Target ownership:

- one file owns template id, image, supported metrics, mount, limits, and
  policy capability
- the same catalog entry also owns descriptive scorer guidance for authoring and
  solver-facing explanations
- release verification, authoring validation, worker preflight, and digest
  resolution all read from that same file
- no separate "bouncer list" is allowed

Target contract rule:

- the catalog entry shape itself must be validated in shared code
- adding a new official scorer should mean adding one validated registry entry,
  not wiring another map in another package

Versioning rule:

- if the mounted scorer contract changes materially, such as renaming
  `ground_truth.*` to `evaluation.*`, publish a new template version instead of
  mutating the old entry in place

### 5.3 Public vs Trusted Challenge Definition Surfaces

Agora must distinguish between two different challenge-definition surfaces:

- the **public pinned challenge spec**, which is solver-facing and safe to pin
  to public IPFS gateways
- the **trusted execution plan**, which is private/internal and may contain the
  real hidden evaluation artifact URI needed for scoring

`sealed_submission_v2` remains unchanged. This section is about challenge
definition privacy for private evaluation artifacts, not solver-answer sealing.

The target active public schema is:

```ts
type SubmissionKindV1 = "csv_table" | "json_file" | "opaque_file";

type CsvTableContractV1 = {
  kind: "csv_table";
  columns: {
    required: string[];
    id: string;
    value: string;
    allow_extra: boolean;
  };
};

type JsonFileContractV1 = {
  kind: "json_file";
  mime_type: "application/json";
  file_name?: string;
};

type OpaqueFileContractV1 = {
  kind: "opaque_file";
  extension?: string;
  mime_type?: string;
  file_name?: string;
};

type EvaluationContractV1 =
  | CsvTableContractV1
  | JsonFileContractV1
  | OpaqueFileContractV1;
type SubmissionContractV1 =
  | CsvTableContractV1
  | JsonFileContractV1
  | OpaqueFileContractV1;

type PublicChallengeArtifactV5 =
  | {
      artifact_id: string;
      role: string;
      visibility: "public";
      uri: string;
      file_name?: string;
      mime_type?: string;
      description?: string;
    }
  | {
      artifact_id: string;
      role: string;
      visibility: "private";
      file_name?: string;
      mime_type?: string;
      description?: string;
    };

type PublicChallengeSpecV5 = {
  schema_version: 5;
  id: string;
  title: string;
  domain: ChallengeDomain;
  type: ChallengeType;
  description: string;
  execution: {
    version: "v1";
    template: OfficialScorerTemplateId;
    scorer_image: string; // pinned digest
    metric: string;
    comparator: "maximize" | "minimize";
    evaluation_artifact_id: string;
    evaluation_contract: EvaluationContractV1;
    policies: {
      coverage_policy: "ignore" | "reject" | "penalize";
      duplicate_id_policy: "ignore" | "reject";
      invalid_value_policy: "ignore" | "reject";
    };
  };
  artifacts: PublicChallengeArtifactV5[];
  submission_contract: SubmissionContractV1;
  reward: ChallengeReward;
  deadline: string;
  minimum_score?: number;
  dispute_window_hours?: number;
  max_submissions_total?: number;
  max_submissions_per_solver?: number;
  tags?: string[];
  lab_tba?: string;
  source?: ChallengeSource;
};
```

Rules:

- the public pinned challenge spec is the only challenge spec that is pinned to
  public IPFS and referenced on-chain
- `execution` is the only execution source of truth in the public spec
- `submission_contract` is the only solver-submission source of truth in the
  public spec
- `submission_contract.kind` is the canonical persisted form of the caller's
  chosen `submission_kind`; do not store `submission_kind` separately in the
  compiled spec
- `artifacts` is the only artifact-visibility source of truth in the public
  spec
- every public-spec artifact must have a stable `artifact_id`
- `execution.evaluation_artifact_id` must reference exactly one artifact whose
  `visibility` is `private`
- `execution.template` must be the unique official catalog resolution for the
  tuple `execution.metric + submission_contract.kind`
- `execution.evaluation_contract.kind` and `submission_contract.kind` must be
  compatible with `execution.template`
- public artifacts must include a dereferenceable `uri`
- private artifacts in the public spec must not include `uri`
- public API payloads, public spec payloads, and public gateway links must
  never expose dereferenceable URIs for private artifacts
- the public spec remains sufficient for solver-facing transparency about the
  scorer, metric, objective, submission contract, and visible artifacts
- the public spec is not sufficient by itself to execute private-evaluation
  scoring
- private-evaluation challenges must publish through Agora's authoring-session
  flow so Agora can persist the trusted execution plan before or at publish

Implementation consequences:

- `packages/common/src/schemas/challenge-spec.ts` should parse the active public
  pinned spec as `schema_version: 5` only
- `apps/api/src/routes/pin-spec.ts` should pin sanitized public specs only
- authoring publish flows should always derive both:
  - the sanitized public pinned spec
  - the trusted private execution plan
- no CLI, API, agent-runtime, scorer, or indexer path should fetch the public
  pinned spec and expect `evaluation_artifact_uri` to exist there

### 5.4 Trusted Execution Plan Cache Shape

The worker cache should stop mirroring the old spec shape.

The target DB field is:

- `execution_plan_json`

Target shape:

```ts
type ExecutionPlanCacheV1 = {
  version: "v1";
  template: OfficialScorerTemplateId;
  scorer_image: string; // pinned digest
  metric: string;
  comparator: "maximize" | "minimize";
  mount: {
    evaluation_bundle_name: string;
    submission_file_name: string;
  };
  limits: {
    memory: string;
    cpus: string;
    pids: number;
    timeout_ms: number;
  };
  evaluation_artifact_uri: string; // trusted private URI
  evaluation_contract: EvaluationContractV1;
  submission_contract: SubmissionContractV1;
  policies: {
    coverage_policy: "ignore" | "reject" | "penalize";
    duplicate_id_policy: "ignore" | "reject";
    invalid_value_policy: "ignore" | "reject";
  };
};
```

Rules:

- this is the single worker-facing cached runtime plan
- this plan is trusted/private and is not solver-facing
- there is no separate `evaluation_template` or `execution_template` DB column
- this cache is derived from private authoring/session state plus the official
  scorer catalog
- this cache may contain the real private evaluation artifact URI
- this cache must never be serialized into the public pinned challenge spec or
  any other public challenge surface
- for private-evaluation challenges, this trusted plan is the runtime source of
  truth; the public pinned spec alone is intentionally insufficient
- the worker should not need to re-read IPFS challenge specs on the hot path

### 5.5 What Must Not Be Stored Twice

These values are canonical once and only once:

- `template` -> stored in public-spec `execution` and copied into
  `execution_plan_json`
- `scorer_image` -> stored in public-spec `execution` and copied into
  `execution_plan_json`
- `metric` -> stored in public-spec `execution` and copied into
  `execution_plan_json`
- `comparator` -> stored in public-spec `execution` and copied into
  `execution_plan_json`
- `evaluation_artifact_id` -> stored in public-spec `execution`
- `evaluation_artifact_uri` -> stored only in trusted/private execution state
  such as `execution_plan_json` and private authoring-session publish state;
  never in the public spec
- submission-kind choice -> stored as `submission_contract.kind`, not as a
  second top-level execution field
- submission table columns -> stored in `submission_contract`, not inside
  `execution`
- visible artifact membership -> stored in `artifacts`, not inside `execution`

If a field is derivable from the official scorer catalog or from another
canonical object, do not store it twice inside the same layer.

### 5.6 Exact-Digest Rule

Standard authoring must resolve to an exact pinned official scorer digest before
publish.

Rules:

- same-repository matching is not sufficient for the canonical official path
- tagged image references are a temporary authoring convenience only
- canonical public challenge specs and trusted execution plans must persist the
  exact digest
- worker execution must refuse host-local builds that do not resolve to a
  registry-backed digest

### 5.6.1 Official Scorer Release Platforms

Official scorer release artifacts must be published as multi-arch OCI images.

Required platforms:

- `linux/amd64`
- `linux/arm64`

This is a release invariant, not a best-effort convenience.

Rationale:

- production executors commonly run on `linux/amd64`
- local developer and operator machines commonly run on `arm64`, especially
  Apple Silicon laptops
- local score verification and lifecycle E2E should not depend on x86
  emulation for the standard official scorer path

Rules:

- official scorer tags such as `:v1` must resolve to a manifest list that
  includes both required platforms
- CI scorer verification must fail if either platform is missing
- official scorer Dockerfiles must not hard-pin `linux/amd64` unless a scorer
  has a documented architecture-specific dependency that Agora has explicitly
  accepted

### 5.7 V1 Family Semantics

The V1 scorer contract is fixed and deterministic per supported family.

`csv_table` semantics:

- join solver submission rows to hidden evaluation rows using the resolved id
  columns
- compare one primary submission value column against one primary evaluation
  value column
- compute one metric
- interpret the result using one comparator

`json_file` semantics:

- stage one hidden evaluation JSON file
- stage one solver submission JSON file
- execute the template-defined deterministic comparison for the chosen metric
- interpret the result using one comparator

Current official JSON capabilities include:

- `exact_match` with a hidden reference JSON artifact
- `validation_score` with a hidden JSON rubric or validation contract

For the current structured-record validation capability, the hidden rubric contract is
intentionally narrow. The supported keys are:

- `required_fields` or legacy alias `required_sections`
- `non_empty_array_fields`
- `allowed_string_values`

Dry-run remains capability-specific inside `json_file`:

- exact-match JSON capabilities may use an exact-copy synthetic submission derived from
  the hidden reference artifact
- structured-record validation capabilities must derive a deterministic sample JSON
  submission from the hidden rubric rather than echoing the rubric itself

Current official opaque-file capabilities include:

- `exact_match` with a hidden private reference artifact and a poster-supplied
  sample submission artifact
- `pass_rate` with a hidden execution harness bundle and a poster-supplied
  sample Python submission artifact

For the first execution scorer slice, Agora should stay narrow:

- one official template: `official_code_execution_v1`
- one metric: `pass_rate`
- one solver artifact shape: single-file Python submitted as `opaque_file`
- one hidden evaluation artifact shape: an opaque harness bundle, typically
  `.zip`
- one dry-run strategy: execute the poster-supplied sample submission against
  the hidden harness bundle and require success before publish

Do not add a new public `python_script` submission kind for this slice. The
language/runtime contract belongs to the scorer template and harness manifest,
not to the transport enum.

The poster chooses only:

- which artifact is the hidden evaluation artifact
- what the submission kind is
- any family-specific bindings the selected kind requires
- which metric to use

Everything else comes from the official scorer catalog and the resolved
execution object.

## 6. Reject vs Awaiting Input

Recoverable execution mismatches stay in `awaiting_input`.

Terminal `rejected` is reserved for problems that cannot become executable under
the current official scorer framework.

This is a hard rule, not a suggestion.

### 6.1 V1 Routing Boundary

In V1, Agora should keep asking while the challenge can still be reduced to one
supported deterministic execution family.

Phase 1 supported families:

- one solver submission table + one hidden evaluation table + one deterministic
  metric + one concrete scoring comparison
- one solver submission JSON file + one hidden evaluation JSON file + one
  deterministic metric + one concrete scoring comparison

Stay in `awaiting_input` when the poster still needs to provide or fix:

- metric choice
- submission kind
- family-specific bindings such as column mapping
- hidden/public artifact decisions
- evaluation file format
- other scorer configuration details
- temporary official scorer dependency outages

Move to `rejected` only when the challenge fundamentally cannot be reduced to
deterministic scoring under the current official framework.

Examples:

- subjective human judging
- "most creative" or "best written" evaluation
- workflows that require executing arbitrary solver code in V1

## 7. Concrete Refactor Plan

This redesign should be implemented as a real replacement, not as a
compatibility wrapper that preserves the split-registry model underneath.

### 7.1 File-Level Plan

#### `packages/common/src/official-scorer-catalog.ts`

Keep this as the only execution-capability registry and add one authoring
resolver API:

- resolve template from `metric + submission_kind`
- validate that the tuple resolves to exactly one authoring-supported template
- expose template-supported submission kinds and mounts from the same source

The catalog remains the single source of truth for:

- template id
- pinned image
- metric comparator
- submission-kind support
- mount names
- limits

#### `packages/common/src/schemas/submission-contract.ts`

Extend the canonical submission-contract union to cover the Phase 1 families:

- `csv_table`
- `json_file`
- `opaque_file`

Do not add speculative structure beyond what the active templates need.

For `opaque_file`, the contract should carry only the file metadata Agora needs
to validate uploads and derive mount filenames from the compiled contract.

#### `packages/common/src/schemas/scorer-runtime.ts`
#### `packages/common/src/schemas/execution-contract.ts`

Replace the CSV-only evaluation contract with a canonical evaluation-contract
union that matches the standard-authoring families:

- `csv_table`
- `json_file`

The execution contract should validate compatibility across:

- `template`
- `metric`
- `evaluation_contract.kind`
- `submission_contract.kind`

#### `packages/common/src/schemas/challenge-spec.ts`

Replace `requireCsvTableSubmissionContract()` with one compatibility validator
for the resolved execution bundle.

Responsibilities:

- validate the public `execution` object
- validate `submission_contract`
- validate template compatibility against the catalog
- ensure the official scorer catalog does not advertise submission kinds that
  the canonical `submission_contract` schema and active helper/runtime do not
  support
- validate that `execution.evaluation_artifact_id` points at one private
  artifact in the public spec
- route mount resolution through the same submission-kind value that came from
  `submission_contract.kind`

Do not keep per-file hardcoded CSV assumptions once the compatibility validator
exists.

#### `packages/common/src/types/challenge.ts`

Keep challenge type and domain values here as product metadata only.

Allowed responsibilities:

- challenge type/domain enums
- shared helpers that derive product metadata from a compiled execution plan

Disallowed responsibilities:

- scorer template resolution
- submission-kind routing
- execution behavior branching
- authoring defaults that duplicate the official scorer registry

`challenge_type` remains product metadata, not a runtime selector.

#### `packages/common/src/schemas/authoring-session-api.ts`

Add the one new public execution selector:

- `submission_kind`

Rules:

- callers still must not send `template`
- callers still must not send `scorer_image`
- `csv_table` fields remain family-specific
- `json_file` must not require table columns
- `opaque_file` must supply `sample_submission_artifact_id`
- omitted `submission_kind` leaves the request in the unresolved execution
  branch; Agora must not silently fall back to `csv_table`

#### `apps/api/src/lib/authoring-compiler.ts`

Refactor the compiler around one family-aware proposal builder.

Rules:

- resolve template from `metric + submission_kind`
- derive comparator from metric
- bind the hidden evaluation artifact
- for `opaque_file`, bind a private `sample_submission_artifact_id` used only
  during authoring dry-run
- build `evaluation_contract`
- build `submission_contract`
- build `execution`
- dry-run using that exact object
- derive `challenge_type` from shared scorer-registry metadata instead of
  hardcoding `type: "prediction"` as an execution surrogate

#### `apps/api/src/lib/authoring-dry-run.ts`

Make dry-run explicitly family-specific:

- `csv_table`: keep the current synthetic submission path
- `json_file`: add a deterministic synthetic submission generator for the
  active JSON family
  - exact-match JSON may use an exact-copy sample submission
  - structured-record validation must derive a valid sample record from the
    hidden rubric
- `opaque_file`: require a poster-supplied sample submission artifact and use
  that exact file for dry-run instead of synthesis

`ready` still requires a successful dry-run. Unsupported dry-run families must
not be marked `ready`.

`sample_submission_artifact_id` is authoring-only state:

- it may appear in the private session/IR
- it must not appear in the published challenge spec
- it must never be exposed to solvers

For `opaque_file`, Agora must be able to derive a concrete extension for both:

- the hidden evaluation artifact
- the sample submission artifact

Derivation order:

- explicit filename extension
- recognized MIME-type fallback

If neither yields a concrete extension, the session must remain
`awaiting_input`; Agora must not compile an opaque contract with ambiguous file
types.

#### `apps/api/src/lib/authoring-checklist.ts`
#### `apps/api/src/lib/authoring-session-payloads.ts`

Read from the canonical execution object and official scorer catalog only.

Expose:

- execution metric
- comparator
- exact pinned scorer image
- evaluation contract
- submission contract
- resource limits derived from the official scorer catalog

Do not expose or depend on duplicate nested execution fields.

For `opaque_file`, mount filenames must be derived centrally from the compiled
contracts rather than hardcoded in the pipeline. If the compiled submission
contract expects `.py`, the scorer must receive `submission.py`, not
`submission.bin`.

#### `packages/db` + worker/runtime

Persist and read only:

- `execution_plan_json`

Do not add new per-family execution identity columns. The worker, scorer
pipeline, Docker runner, and executor should continue consuming the resolved
plan rather than re-deciding challenge families.

#### Tests and OpenAPI

Add and update coverage for:

- `metric + submission_kind -> template` uniqueness
- `json_file` request/compile/spec validation
- `opaque_file` request/compile/spec validation with a sample submission artifact
- execution/evaluation/submission contract compatibility
- family-specific dry-run behavior
- unresolved execution-branch behavior when `submission_kind` is omitted
- OpenAPI docs that describe the public `submission_kind` selector and contract
  unions
- contract-derived mount filenames for file-based families

### 7.2 Cutover Sequence

Use this order:

1. land the spec updates first
2. add `submission_kind` and the template-resolution helper in
   `@agora/common`
3. introduce the evaluation/submission contract unions in shared schemas
4. replace the hardcoded CSV compatibility checks in `challenge-spec`
5. rewire the authoring compiler to resolve from `metric + submission_kind`
6. land `json_file` dry-run and end-to-end tests
7. derive `challenge_type` from scorer-registry metadata instead of hardcoding
   one template-specific default
8. add sanitized ingress telemetry for parse failures, including unknown keys and
   the primary validation path
9. update OpenAPI, payload builders, and checklist rendering
10. add `sample_submission_artifact_id` and `opaque_file` family validation
11. derive opaque mount filenames from the compiled contract extension instead
   of static `.bin` names
12. land `opaque_file` dry-run against the poster-supplied sample submission
   and expose the capability only after tests pass

## 8. No-Drift Rules

These rules should block future drift.

### 8.1 One Official Runtime Source Of Truth

Official scorer capability must live in exactly one module.

Do not add:

- a second official image whitelist
- a second template registry
- a metric-to-template table outside the official scorer catalog

### 8.2 One Execution Source Of Truth Per Layer

Per layer:

- challenge spec -> `execution`
- DB cache -> `execution_plan_json`
- runtime workspace -> `agora-runtime.json`

Do not create a nested mirror object inside the same layer.

### 8.3 Challenge Type Does Not Route Execution

`challenge_type` is for product UX, defaults, analytics, and browsing.

It must not:

- decide scorer image
- decide worker mount
- decide runtime limits
- decide comparator

### 8.4 Transparency Beats Derivation At The Edge

Public compilation and published challenge specs should expose:

- template
- metric
- comparator
- exact pinned scorer image
- evaluation contract
- submission contract

The system may derive these internally, but once resolved they should be
visible to posters, solvers, and verifiers.

### 8.5 Repository Artifacts Are Not Official Runtime Config

A scorer container existing under `containers/` does not make it an official
runtime.

Only the official scorer catalog defines official runtime support.

## 9. Supporting Docs That Must Stay Aligned

These docs should describe the same model:

- `docs/specs/challenge-compilation-and-validation.md`
- `docs/specs/challenge-creation-api.md`
- `docs/protocol.md`
- `docs/data-and-indexing.md`
- `docs/architecture.md`
- `docs/contributing/scoring-engines.md`

If one of these documents still describes:

- split image/template registries
- duplicated execution identity fields
- challenge-type-based scorer routing
- `evaluation_plan_json` as the canonical worker cache

that document is stale and must be updated before code changes land.
