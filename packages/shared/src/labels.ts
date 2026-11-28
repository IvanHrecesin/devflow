import { z } from 'zod';

export const LABEL_COLOR_PATTERN = /^#[0-9a-f]{6}$/;

export const labelInputSchema = z.object({
  name: z.string().trim().min(1, 'Name is required.').max(40, 'Use at most 40 characters.'),
  color: z
    .string()
    .trim()
    .toLowerCase()
    .regex(LABEL_COLOR_PATTERN, 'Use a hex colour like #6366f1.'),
});
export type LabelInput = z.input<typeof labelInputSchema>;

export const updateLabelInputSchema = labelInputSchema
  .partial()
  .refine((v) => v.name !== undefined || v.color !== undefined, 'Nothing to update.');
export type UpdateLabelInput = z.input<typeof updateLabelInputSchema>;

export interface LabelRef {
  id: string;
  name: string;
  color: string;
}

export interface LabelItem extends LabelRef {
  taskCount: number;
}

export interface LabelResponse {
  label: LabelItem;
}
