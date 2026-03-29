import { z } from "zod";

export const authoringArtifactRoleSchema = z.enum([
  "evaluation_artifact",
  "sample_submission_artifact",
]);

export type AuthoringArtifactRoleOutput = z.output<
  typeof authoringArtifactRoleSchema
>;

export const authoringArtifactContractReferenceSchema = z
  .object({
    artifact_role: authoringArtifactRoleSchema,
    required: z.boolean(),
    schema_id: z.string().trim().min(1),
    description: z.string().trim().min(1),
  })
  .strict();

export type AuthoringArtifactContractReferenceOutput = z.output<
  typeof authoringArtifactContractReferenceSchema
>;

export const authoringArtifactSchemaFormatSchema = z.enum([
  "file_constraints",
  "json_schema",
  "archive_layout",
]);

export type AuthoringArtifactSchemaFormatOutput = z.output<
  typeof authoringArtifactSchemaFormatSchema
>;

export const authoringArtifactFileConstraintsSchema = z
  .object({
    extension: z.string().trim().min(1).nullable(),
    mime: z.string().trim().min(1).nullable(),
  })
  .strict();

export const authoringArtifactArchiveLayoutSchema = z
  .object({
    manifest_file: z.string().trim().min(1).nullable(),
    required_paths: z.array(z.string().trim().min(1)).min(1),
    path_rules: z.array(z.string().trim().min(1)).min(1),
  })
  .strict();

export const authoringArtifactSchemaExampleSchema = z
  .object({
    name: z.string().trim().min(1),
    description: z.string().trim().min(1),
    value: z.unknown(),
  })
  .strict();

const jsonSchemaDocumentSchema = z.union([z.boolean(), z.record(z.unknown())]);

export const authoringArtifactSchemaDefinitionSchema = z
  .object({
    schema_id: z.string().trim().min(1),
    title: z.string().trim().min(1),
    description: z.string().trim().min(1),
    format: authoringArtifactSchemaFormatSchema,
    json_schema: jsonSchemaDocumentSchema.optional(),
    archive_layout: authoringArtifactArchiveLayoutSchema.optional(),
    file_constraints: authoringArtifactFileConstraintsSchema.optional(),
    examples: z.array(authoringArtifactSchemaExampleSchema).min(1),
  })
  .strict()
  .superRefine((value, ctx) => {
    if (value.format === "json_schema" && value.json_schema === undefined) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message:
          "JSON-schema artifact definitions must include json_schema.",
        path: ["json_schema"],
      });
    }
    if (
      value.format === "archive_layout" &&
      value.archive_layout === undefined
    ) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message:
          "Archive-layout artifact definitions must include archive_layout.",
        path: ["archive_layout"],
      });
    }
    if (
      value.format === "file_constraints" &&
      value.file_constraints === undefined
    ) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message:
          "File-constraint artifact definitions must include file_constraints.",
        path: ["file_constraints"],
      });
    }
  });

export type AuthoringArtifactSchemaDefinitionOutput = z.output<
  typeof authoringArtifactSchemaDefinitionSchema
>;

function defineAuthoringArtifactSchema(
  definition: AuthoringArtifactSchemaDefinitionOutput,
) {
  return authoringArtifactSchemaDefinitionSchema.parse(definition);
}

export const AUTHORING_ARTIFACT_SCHEMAS = {
  tabular_evaluation_csv_v1: defineAuthoringArtifactSchema({
    schema_id: "tabular_evaluation_csv_v1",
    title: "Tabular Evaluation CSV V1",
    description:
      "Hidden evaluation CSV file for table and ranking scorers. Column bindings are chosen through execution fields, not fixed by this artifact contract.",
    format: "file_constraints",
    file_constraints: {
      extension: ".csv",
      mime: "text/csv",
    },
    examples: [
      {
        name: "held_out_labels.csv",
        description:
          "One row per evaluation item with caller-selected id and value columns.",
        value:
          "sample_id,hidden_label\nsample-001,0.42\nsample-002,0.81\n",
      },
    ],
  }),
  reference_json_artifact_v1: defineAuthoringArtifactSchema({
    schema_id: "reference_json_artifact_v1",
    title: "Reference JSON Artifact V1",
    description:
      "Hidden JSON reference artifact for exact-match JSON scoring. Any valid JSON object or array is allowed unless a scorer-specific schema says otherwise.",
    format: "json_schema",
    json_schema: true,
    file_constraints: {
      extension: ".json",
      mime: "application/json",
    },
    examples: [
      {
        name: "reference.json",
        description:
          "A canonical structured output artifact used as the hidden exact-match reference.",
        value: {
          score: 0.98,
          label: "active",
          evidence: ["binding", "replicate-2"],
        },
      },
    ],
  }),
  opaque_reference_artifact_v1: defineAuthoringArtifactSchema({
    schema_id: "opaque_reference_artifact_v1",
    title: "Opaque Reference Artifact V1",
    description:
      "Hidden opaque evaluation artifact for file-based scorers. The concrete extension and MIME type are carried by the uploaded artifact itself and later copied into the compiled evaluation contract when needed.",
    format: "file_constraints",
    file_constraints: {
      extension: null,
      mime: null,
    },
    examples: [
      {
        name: "reference.py",
        description:
          "Any deterministic hidden file, such as .txt, .py, .zip, or a domain-specific binary artifact.",
        value: {
          file_name: "reference.py",
          extension: ".py",
          mime: "text/x-python",
        },
      },
    ],
  }),
  opaque_sample_submission_v1: defineAuthoringArtifactSchema({
    schema_id: "opaque_sample_submission_v1",
    title: "Opaque Sample Submission V1",
    description:
      "Poster-supplied sample solver artifact used only for authoring dry-run on opaque-file scorers.",
    format: "file_constraints",
    file_constraints: {
      extension: null,
      mime: null,
    },
    examples: [
      {
        name: "sample-submission.txt",
        description:
          "A representative solver artifact proving the scorer, mount names, and file type work before publish.",
        value: {
          file_name: "sample-submission.txt",
          extension: ".txt",
          mime: "text/plain",
        },
      },
    ],
  }),
  structured_record_rubric_v1: defineAuthoringArtifactSchema({
    schema_id: "structured_record_rubric_v1",
    title: "Structured Record Rubric V1",
    description:
      "Hidden JSON rubric for structured-record validation. The scorer supports required fields, non-empty array fields, and allowed string values.",
    format: "json_schema",
    file_constraints: {
      extension: ".json",
      mime: "application/json",
    },
    json_schema: {
      type: "object",
      additionalProperties: false,
      properties: {
        required_fields: {
          type: "array",
          items: { type: "string", minLength: 1 },
        },
        required_sections: {
          type: "array",
          items: { type: "string", minLength: 1 },
        },
        non_empty_array_fields: {
          type: "array",
          items: { type: "string", minLength: 1 },
        },
        allowed_string_values: {
          type: "object",
          additionalProperties: {
            type: "array",
            items: { type: "string", minLength: 1 },
          },
        },
      },
      anyOf: [
        { required: ["required_fields"] },
        { required: ["required_sections"] },
        { required: ["non_empty_array_fields"] },
        { required: ["allowed_string_values"] },
      ],
    },
    examples: [
      {
        name: "incident-rubric.json",
        description:
          "A rubric that requires core fields, non-empty arrays, and constrained enum-like string values.",
        value: {
          required_fields: ["incident_id", "severity", "summary"],
          non_empty_array_fields: ["timeline", "actions_taken"],
          allowed_string_values: {
            severity: ["low", "medium", "high"],
          },
        },
      },
    ],
  }),
  python_execution_harness_v1: defineAuthoringArtifactSchema({
    schema_id: "python_execution_harness_v1",
    title: "Python Execution Harness V1",
    description:
      "Hidden zip bundle for the official Python execution scorer. The archive root must contain agora-harness.json plus every referenced test file.",
    format: "archive_layout",
    archive_layout: {
      manifest_file: "agora-harness.json",
      required_paths: ["agora-harness.json"],
      path_rules: [
        "All archive paths must be relative and stay within the archive root.",
        "agora-harness.json tests[*].stdin_path and expected_stdout_path must point to bundled files.",
      ],
    },
    file_constraints: {
      extension: ".zip",
      mime: "application/zip",
    },
    examples: [
      {
        name: "agora-harness.json",
        description:
          "Manifest stored at the bundle root describing language, timeout, whitespace handling, and deterministic stdin/stdout test cases.",
        value: {
          version: "v1",
          language: "python",
          timeout_ms: 2000,
          strip_trailing_whitespace: true,
          tests: [
            {
              name: "echo-alpha",
              stdin_path: "tests/input_01.txt",
              expected_stdout_path: "tests/output_01.txt",
            },
          ],
        },
      },
    ],
  }),
  python_sample_submission_v1: defineAuthoringArtifactSchema({
    schema_id: "python_sample_submission_v1",
    title: "Python Sample Submission V1",
    description:
      "Poster-supplied sample Python solver script used only for authoring dry-run on the official code execution scorer.",
    format: "file_constraints",
    file_constraints: {
      extension: ".py",
      mime: "text/x-python",
    },
    examples: [
      {
        name: "sample_solution.py",
        description:
          "A minimal single-file Python script that satisfies the harness and proves the scorer can execute deterministically.",
        value: "import sys\n\nprint(sys.stdin.read().strip())\n",
      },
    ],
  }),
} as const satisfies Record<string, AuthoringArtifactSchemaDefinitionOutput>;

type RegistrySchemaId = keyof typeof AUTHORING_ARTIFACT_SCHEMAS;

export function listAuthoringArtifactSchemas(): AuthoringArtifactSchemaDefinitionOutput[] {
  return Object.values(AUTHORING_ARTIFACT_SCHEMAS);
}

export function resolveAuthoringArtifactSchema(
  schemaId: string,
): AuthoringArtifactSchemaDefinitionOutput | null {
  return AUTHORING_ARTIFACT_SCHEMAS[schemaId as RegistrySchemaId] ?? null;
}
