import { z } from "zod";

function uniqueStrings(values: string[]) {
  return Array.from(new Set(values));
}

const trimmedStringSchema = z.string().trim().min(1);

const structuredRecordFieldListSchema = z
  .array(trimmedStringSchema)
  .transform((values) => uniqueStrings(values.map((value) => value.trim())));

const structuredRecordAllowedStringValuesSchema = z
  .record(trimmedStringSchema, structuredRecordFieldListSchema)
  .transform((value) =>
    Object.fromEntries(
      Object.entries(value).map(([field, options]) => [
        field.trim(),
        uniqueStrings(options.map((option) => option.trim())),
      ]),
    ),
  );

export const STRUCTURED_RECORD_RUBRIC_EXPECTED_KEYS = [
  "required_fields",
  "required_sections",
  "non_empty_array_fields",
  "allowed_string_values",
] as const;

export const STRUCTURED_RECORD_RUBRIC_EXPECTED_KEYS_SUMMARY =
  "required_fields, required_sections, non_empty_array_fields, allowed_string_values";

export const structuredRecordRubricSchema = z
  .object({
    required_fields: structuredRecordFieldListSchema.optional(),
    required_sections: structuredRecordFieldListSchema.optional(),
    non_empty_array_fields: structuredRecordFieldListSchema.optional(),
    allowed_string_values:
      structuredRecordAllowedStringValuesSchema.optional(),
  })
  .strict()
  .superRefine((value, ctx) => {
    const normalizedRequiredFields =
      value.required_fields && value.required_fields.length > 0
        ? value.required_fields
        : (value.required_sections ?? []);
    const totalChecks =
      normalizedRequiredFields.length +
      (value.non_empty_array_fields?.length ?? 0) +
      Object.keys(value.allowed_string_values ?? {}).length;

    if (totalChecks === 0) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message:
          "Structured record rubric must declare at least one deterministic validation rule using required_fields, required_sections, non_empty_array_fields, or allowed_string_values.",
      });
    }
  })
  .transform((value) => ({
    required_fields:
      value.required_fields && value.required_fields.length > 0
        ? value.required_fields
        : (value.required_sections ?? []),
    non_empty_array_fields: value.non_empty_array_fields ?? [],
    allowed_string_values: value.allowed_string_values ?? {},
  }));

export type StructuredRecordRubricOutput = z.output<
  typeof structuredRecordRubricSchema
>;

export function parseStructuredRecordRubric(
  value: unknown,
): StructuredRecordRubricOutput {
  return structuredRecordRubricSchema.parse(value);
}
