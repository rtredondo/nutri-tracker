import { useEffect, useRef, useState, type FormEvent } from 'react';
import type { Food, Nutrient } from '../lib/nutrients';
import { addFood } from '../lib/api';
import {
  BASIS_UNITS,
  FOOD_SOURCES,
  emptyNutrientInputs,
  validateNewFood,
  type FormErrors,
  type NewFoodForm,
} from '../lib/foodForm';
import { XIcon } from './icons';

interface AddFoodModalProps {
  categories: string[];
  onClose: () => void;
  onCreated: (food: Food) => void;
}

const NUTRIENT_LABELS: Record<Nutrient, { label: string; unit: string }> = {
  kcal: { label: 'Calories', unit: 'kcal' },
  protein_g: { label: 'Protein', unit: 'g' },
  fat_g: { label: 'Fat', unit: 'g' },
  sat_fat_g: { label: 'Saturated fat', unit: 'g' },
  carbs_g: { label: 'Carbs', unit: 'g' },
  sugars_g: { label: 'Sugars', unit: 'g' },
  fibre_g: { label: 'Fibre', unit: 'g' },
  salt_g: { label: 'Salt', unit: 'g' },
};

// Label-friendly order (fat next to saturated fat, carbs next to sugars). Order only; every nutrient is present.
const NUTRIENT_ORDER: Nutrient[] = ['kcal', 'protein_g', 'fat_g', 'sat_fat_g', 'carbs_g', 'sugars_g', 'fibre_g', 'salt_g'];

// text-base (16px) on every control keeps iOS Safari from zooming on focus.
const inputBase =
  'w-full h-11 px-3 text-base rounded-lg border bg-white dark:bg-gray-700 text-gray-900 dark:text-white placeholder:text-gray-400 dark:placeholder:text-gray-500 focus:outline-none focus:ring-2 focus:ring-blue-500';
const inputOk = 'border-gray-300 dark:border-gray-600';
const inputBad = 'border-red-500 dark:border-red-400';
const labelCls = 'block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1';

function FieldError({ id, msg }: { id: string; msg?: string }) {
  if (!msg) return null;
  return (
    <p id={id} className="mt-1 text-sm text-red-600 dark:text-red-400">
      {msg}
    </p>
  );
}

export default function AddFoodModal({ categories, onClose, onCreated }: AddFoodModalProps) {
  const [form, setForm] = useState<NewFoodForm>({
    name: '',
    category: '',
    basisQty: '100',
    basisUnit: 'g',
    source: '',
    nutrients: emptyNutrientInputs(),
  });
  const [errors, setErrors] = useState<FormErrors>({});
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const nameRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const handleEscape = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !submitting) onClose();
    };
    window.addEventListener('keydown', handleEscape);
    return () => window.removeEventListener('keydown', handleEscape);
  }, [onClose, submitting]);

  const set = <K extends keyof NewFoodForm>(key: K, value: NewFoodForm[K]) => {
    setForm((f) => ({ ...f, [key]: value }));
    setErrors((e) => ({ ...e, [key]: undefined }));
    setSubmitError(null);
  };

  const setNutrient = (key: Nutrient, value: string) => {
    setForm((f) => ({ ...f, nutrients: { ...f.nutrients, [key]: value } }));
    setErrors((e) => ({ ...e, [key]: undefined }));
    setSubmitError(null);
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (submitting) return;
    const result = validateNewFood(form, categories);
    if (result.errors) {
      setErrors(result.errors);
      setSubmitError('Please fix the highlighted fields.');
      return;
    }
    setErrors({});
    setSubmitError(null);
    setSubmitting(true);
    const res = await addFood(result.payload);
    setSubmitting(false);
    if (res.ok) {
      onCreated(res.food);
      return;
    }
    if (res.duplicate) {
      setErrors({ name: `"${res.duplicate.food_name}" is already in your foods` });
      setSubmitError(
        `A food named "${res.duplicate.food_name}" already exists, so nothing was added. Use the existing one, or give this food a more specific name (e.g. brand or preparation).`,
      );
      nameRef.current?.focus();
      return;
    }
    setSubmitError(res.message || 'Could not add food. Nothing was saved.');
  };

  const basisLabel = `${form.basisQty.trim() || '…'} ${form.basisUnit}`;

  return (
    <div
      className="fixed inset-0 bg-black/50 flex items-start justify-center z-50 p-4 overflow-y-auto"
      onClick={() => !submitting && onClose()}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="add-food-title"
        className="bg-white dark:bg-gray-800 rounded-xl max-w-md w-full max-h-[85dvh] flex flex-col my-4 shadow-xl"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-start justify-between gap-3 px-4 pt-4 pb-3 border-b border-gray-200 dark:border-gray-700">
          <div className="min-w-0">
            <h2 id="add-food-title" className="text-lg font-bold text-gray-900 dark:text-white">
              New food
            </h2>
            <p className="text-sm text-gray-500 dark:text-gray-400">
              Adds a food to your catalog so you can log it in any meal.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={submitting}
            className="-mr-2 -mt-1 h-11 w-11 flex-shrink-0 inline-flex items-center justify-center rounded-full text-gray-500 dark:text-gray-400 hover:bg-gray-100 dark:hover:bg-gray-700 transition disabled:opacity-50"
            aria-label="Close"
          >
            <XIcon className="h-5 w-5" />
          </button>
        </div>

        <form onSubmit={handleSubmit} noValidate className="flex flex-col flex-1 min-h-0">
          {/* Scrollable body */}
          <div className="flex-1 overflow-y-auto min-h-0 px-4 py-4 space-y-4">
            <div>
              <label htmlFor="nf-name" className={labelCls}>
                Name
              </label>
              <input
                id="nf-name"
                ref={nameRef}
                type="text"
                autoComplete="off"
                autoCapitalize="sentences"
                value={form.name}
                onChange={(e) => set('name', e.target.value)}
                aria-invalid={!!errors.name}
                aria-describedby={errors.name ? 'nf-name-err' : undefined}
                className={`${inputBase} ${errors.name ? inputBad : inputOk}`}
              />
              <FieldError id="nf-name-err" msg={errors.name} />
            </div>

            <div>
              <label htmlFor="nf-category" className={labelCls}>
                Category
              </label>
              <select
                id="nf-category"
                value={form.category}
                onChange={(e) => set('category', e.target.value)}
                aria-invalid={!!errors.category}
                aria-describedby={errors.category ? 'nf-category-err' : undefined}
                className={`${inputBase} ${errors.category ? inputBad : inputOk}`}
              >
                <option value="">Choose…</option>
                {categories.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
              <FieldError id="nf-category-err" msg={errors.category} />
            </div>

            <div className="grid grid-cols-[1fr_6rem] gap-3">
              <div>
                <label htmlFor="nf-basis-qty" className={labelCls}>
                  Values per
                </label>
                <input
                  id="nf-basis-qty"
                  type="text"
                  inputMode="decimal"
                  autoComplete="off"
                  value={form.basisQty}
                  onChange={(e) => set('basisQty', e.target.value)}
                  aria-invalid={!!errors.basisQty}
                  aria-describedby={errors.basisQty ? 'nf-basis-qty-err' : undefined}
                  className={`${inputBase} ${errors.basisQty ? inputBad : inputOk}`}
                />
                <FieldError id="nf-basis-qty-err" msg={errors.basisQty} />
              </div>
              <div>
                <label htmlFor="nf-basis-unit" className={labelCls}>
                  Unit
                </label>
                <select
                  id="nf-basis-unit"
                  value={form.basisUnit}
                  onChange={(e) => set('basisUnit', e.target.value)}
                  aria-invalid={!!errors.basisUnit}
                  className={`${inputBase} ${errors.basisUnit ? inputBad : inputOk}`}
                >
                  {BASIS_UNITS.map((u) => (
                    <option key={u} value={u}>
                      {u}
                    </option>
                  ))}
                </select>
                <FieldError id="nf-basis-unit-err" msg={errors.basisUnit} />
              </div>
            </div>

            <div>
              <label htmlFor="nf-source" className={labelCls}>
                Source <span className="font-normal text-gray-400 dark:text-gray-500">(optional)</span>
              </label>
              <select
                id="nf-source"
                value={form.source}
                onChange={(e) => set('source', e.target.value)}
                aria-invalid={!!errors.source}
                aria-describedby={errors.source ? 'nf-source-err' : undefined}
                className={`${inputBase} ${errors.source ? inputBad : inputOk}`}
              >
                <option value="">— none —</option>
                {FOOD_SOURCES.map((s) => (
                  <option key={s} value={s}>
                    {s}
                  </option>
                ))}
              </select>
              <FieldError id="nf-source-err" msg={errors.source} />
            </div>

            <fieldset className="pt-2">
              <legend className="text-sm font-semibold text-gray-900 dark:text-white">
                Nutrients per {basisLabel}
              </legend>
              <p className="mt-0.5 mb-3 text-sm text-gray-500 dark:text-gray-400">
                All optional. Leave a field <strong className="font-medium">blank if unknown</strong>; enter{' '}
                <strong className="font-medium">0</strong> only if the food truly has none.
              </p>
              <div className="grid grid-cols-2 gap-x-3 gap-y-3">
                {NUTRIENT_ORDER.map((k) => {
                  const { label, unit } = NUTRIENT_LABELS[k];
                  const errId = `nf-${k}-err`;
                  return (
                    <div key={k}>
                      <label htmlFor={`nf-${k}`} className={labelCls}>
                        {label} <span className="font-normal text-gray-400 dark:text-gray-500">({unit})</span>
                      </label>
                      <input
                        id={`nf-${k}`}
                        type="text"
                        inputMode="decimal"
                        autoComplete="off"
                        placeholder="Unknown"
                        value={form.nutrients[k]}
                        onChange={(e) => setNutrient(k, e.target.value)}
                        aria-invalid={!!errors[k]}
                        aria-describedby={errors[k] ? errId : undefined}
                        className={`${inputBase} ${errors[k] ? inputBad : inputOk}`}
                      />
                      <FieldError id={errId} msg={errors[k]} />
                    </div>
                  );
                })}
              </div>
            </fieldset>
          </div>

          {/* Footer */}
          <div className="border-t border-gray-200 dark:border-gray-700 px-4 py-3 space-y-3">
            {submitError && (
              <div
                role="alert"
                className="rounded-lg bg-red-50 dark:bg-red-900/40 border border-red-200 dark:border-red-800 px-3 py-2 text-sm text-red-800 dark:text-red-200"
              >
                {submitError}
              </div>
            )}
            <div className="flex gap-3">
              <button
                type="button"
                onClick={onClose}
                disabled={submitting}
                className="flex-1 h-11 rounded-lg border border-gray-300 dark:border-gray-600 text-gray-700 dark:text-gray-200 font-medium hover:bg-gray-50 dark:hover:bg-gray-700 transition disabled:opacity-50"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={submitting}
                className="flex-1 h-11 rounded-lg bg-blue-600 text-white font-semibold hover:bg-blue-700 transition disabled:opacity-60 disabled:cursor-wait"
              >
                {submitting ? 'Adding…' : 'Add to catalog'}
              </button>
            </div>
          </div>
        </form>
      </div>
    </div>
  );
}
