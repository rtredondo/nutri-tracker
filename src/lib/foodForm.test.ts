import { describe, it, expect } from 'vitest';
import { parseOptionalNutrient, validateNewFood, emptyNutrientInputs, categoriesFromFoods } from './foodForm';

const baseForm = () => ({
  name: '  Banana  ',
  category: 'Fruit',
  basisQty: '100',
  basisUnit: 'g',
  source: 'TACO',
  nutrients: emptyNutrientInputs(),
});

describe('parseOptionalNutrient', () => {
  it('blank means unknown (null), never 0', () => {
    expect(parseOptionalNutrient('')).toEqual({ value: null });
    expect(parseOptionalNutrient('   ')).toEqual({ value: null });
  });
  it('typed 0 means genuine zero, never null', () => {
    expect(parseOptionalNutrient('0')).toEqual({ value: 0 });
    expect(parseOptionalNutrient('0.0')).toEqual({ value: 0 });
  });
  it('accepts dot and comma decimals', () => {
    expect(parseOptionalNutrient('3.5')).toEqual({ value: 3.5 });
    expect(parseOptionalNutrient('1,25')).toEqual({ value: 1.25 });
  });
  it('rejects junk and negatives instead of coercing', () => {
    expect('error' in parseOptionalNutrient('abc')).toBe(true);
    expect('error' in parseOptionalNutrient('-1')).toBe(true);
    expect('error' in parseOptionalNutrient('1e3')).toBe(true);
  });
});

describe('validateNewFood', () => {
  it('builds a payload with null for blanks and 0 for zeros', () => {
    const form = baseForm();
    form.nutrients.kcal = '89';
    form.nutrients.fat_g = '0';
    const res = validateNewFood(form, ['Fruit']);
    expect(res.errors).toBeNull();
    expect(res.payload).toMatchObject({ name: 'Banana', basis_qty: 100, kcal: 89, fat_g: 0, protein_g: null, salt_g: null });
  });
  it('reports every missing required field', () => {
    const res = validateNewFood(
      { name: ' ', category: '', basisQty: '', basisUnit: '', source: '', nutrients: emptyNutrientInputs() },
      ['Fruit'],
    );
    // source is optional, so a blank source is not an error
    expect(Object.keys(res.errors ?? {}).sort()).toEqual(['basisQty', 'basisUnit', 'category', 'name']);
  });
  it('blank source means no source (null), never an empty string', () => {
    const res = validateNewFood({ ...baseForm(), source: '' }, ['Fruit']);
    expect(res.errors).toBeNull();
    expect(res.payload?.source).toBeNull();
  });
  it('keeps a chosen source, including the new options', () => {
    for (const s of ['TACO', 'CoFID', 'LABEL', 'Claude', 'Gemini', 'Other']) {
      expect(validateNewFood({ ...baseForm(), source: s }, ['Fruit']).payload?.source).toBe(s);
    }
  });
  it('rejects a source outside the fixed list', () => {
    expect(validateNewFood({ ...baseForm(), source: 'Wikipedia' }, ['Fruit']).errors?.source).toBeDefined();
  });
  it('rejects zero basis and unknown category', () => {
    const form = { ...baseForm(), basisQty: '0', category: 'Nope' };
    const res = validateNewFood(form, ['Fruit']);
    expect(res.errors?.basisQty).toBeDefined();
    expect(res.errors?.category).toBeDefined();
  });
});

describe('categoriesFromFoods', () => {
  it('dedupes, drops empty, sorts', () => {
    expect(categoriesFromFoods([{ category: 'Fruit' }, { category: 'Dairy' }, { category: 'Fruit' }, { category: null }])).toEqual([
      'Dairy',
      'Fruit',
    ]);
  });
});
