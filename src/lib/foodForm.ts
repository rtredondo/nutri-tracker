import { ALL_NUTRIENTS, type Nutrient } from './nutrients';

// Kept in sync with FOOD_SOURCES in server/neonBackend.ts (duplicated on purpose for now).
export const FOOD_SOURCES = ['TACO', 'CoFID', 'LABEL', 'Claude', 'Gemini', 'Other'] as const;
export const BASIS_UNITS = ['g', 'ml'] as const;

export type NutrientInputs = Record<Nutrient, string>;

export interface NewFoodForm {
  name: string;
  category: string;
  basisQty: string;
  basisUnit: string;
  source: string;
  nutrients: NutrientInputs;
}

export interface NewFoodPayload {
  name: string;
  category: string;
  basis_qty: number;
  basis_unit: string;
  /** null = no source recorded (stored as SQL NULL, never ''). */
  source: string | null;
  kcal: number | null;
  protein_g: number | null;
  fat_g: number | null;
  sat_fat_g: number | null;
  carbs_g: number | null;
  sugars_g: number | null;
  fibre_g: number | null;
  salt_g: number | null;
}

export type FormErrors = Partial<Record<'name' | 'category' | 'basisQty' | 'basisUnit' | 'source' | Nutrient, string>>;

export function emptyNutrientInputs(): NutrientInputs {
  return Object.fromEntries(ALL_NUTRIENTS.map((k) => [k, ''])) as NutrientInputs;
}

const DECIMAL_RE = /^\d+(?:[.,]\d+)?$|^[.,]\d+$/;

/**
 * Parses a nutrient text input. Blank -> null (unknown). "0" -> 0 (genuine zero).
 * Anything that is not a plain non-negative decimal is an error, never silently null or 0.
 * Accepts a comma decimal separator ("1,5").
 */
export function parseOptionalNutrient(input: string): { value: number | null } | { error: string } {
  const t = input.trim();
  if (t === '') return { value: null };
  if (!DECIMAL_RE.test(t)) return { error: 'Enter a number (e.g. 0, 12 or 3.5), or leave blank' };
  const n = Number(t.replace(',', '.'));
  if (!Number.isFinite(n)) return { error: 'Enter a number, or leave blank' };
  return { value: n };
}

export function validateNewFood(
  form: NewFoodForm,
  categories: string[],
): { payload: NewFoodPayload; errors: null } | { payload: null; errors: FormErrors } {
  const errors: FormErrors = {};
  const name = form.name.trim();
  if (name === '') errors.name = 'Name is required';
  else if (name.length > 200) errors.name = 'Name is too long (max 200 characters)';

  if (form.category === '') errors.category = 'Choose a category';
  else if (!categories.includes(form.category)) errors.category = 'Unknown category';

  const basisText = form.basisQty.trim();
  let basisQty = NaN;
  if (basisText === '') errors.basisQty = 'Required';
  else if (!DECIMAL_RE.test(basisText) || !((basisQty = Number(basisText.replace(',', '.'))) > 0)) {
    errors.basisQty = 'Must be a number above 0';
  }

  if (!(BASIS_UNITS as readonly string[]).includes(form.basisUnit)) errors.basisUnit = 'Choose g or ml';
  // Optional: blank means "no source" (null). A non-blank value must be one of the fixed options.
  if (form.source !== '' && !(FOOD_SOURCES as readonly string[]).includes(form.source)) {
    errors.source = 'Choose a source from the list';
  }

  const nutrients = {} as Record<Nutrient, number | null>;
  for (const k of ALL_NUTRIENTS) {
    const parsed = parseOptionalNutrient(form.nutrients[k]);
    if ('error' in parsed) errors[k] = parsed.error;
    else nutrients[k] = parsed.value;
  }

  if (Object.keys(errors).length > 0) return { payload: null, errors };
  return {
    payload: {
      name,
      category: form.category,
      basis_qty: basisQty,
      basis_unit: form.basisUnit,
      source: form.source === '' ? null : form.source,
      ...nutrients,
    },
    errors: null,
  };
}

/** Distinct, sorted category names present in the loaded base data (they come from food_types). */
export function categoriesFromFoods(foods: { category: string | null | undefined }[]): string[] {
  const set = new Set<string>();
  for (const f of foods) if (typeof f.category === 'string' && f.category.trim() !== '') set.add(f.category);
  return [...set].sort((a, b) => a.localeCompare(b));
}
