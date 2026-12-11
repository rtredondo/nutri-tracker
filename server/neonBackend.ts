/**
 * Neon Postgres implementation of the /api/sheet contract.
 *
 * Deliberately lives OUTSIDE api/ so Vercel never deploys it as its own route.
 * api/sheet.ts is the only entry point; it calls these functions when
 * DATA_BACKEND=neon.
 *
 * Invariant: null = unknown/unmeasured, 0 = genuinely zero. Never convert one into the other.
 */
import { neon, Client } from '@neondatabase/serverless';

const USER_NAME = 'RR';
const INSERT_BATCH_SIZE = 200;
const NUTRIENTS = ['kcal', 'protein_g', 'fat_g', 'sat_fat_g', 'carbs_g', 'sugars_g', 'fibre_g', 'salt_g'] as const;
type NutrientKey = (typeof NUTRIENTS)[number];
type NutrientValues = Record<NutrientKey, number | null>;

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

export interface BackendResult {
  status: number;
  body: Record<string, unknown>;
}

function getDatabaseUrl(): string {
  const url = process.env.DATABASE_URL;
  if (!url) throw new Error('Server configuration error: DATABASE_URL not set');
  return url;
}

/** Driver value (NUMERIC arrives as string) -> number, SQL NULL -> null. Never NaN, never 0 for null. */
function toNum(value: unknown, field: string): number | null {
  if (value === null || value === undefined) return null;
  const n = typeof value === 'number' ? value : Number(value);
  if (typeof value === 'string' && value.trim() === '') {
    throw new Error(`Unexpected empty numeric value in column ${field}`);
  }
  if (!Number.isFinite(n)) throw new Error(`Non-finite numeric value in column ${field}: ${String(value)}`);
  return n;
}

function nutrientsFromRow(row: Record<string, unknown>): NutrientValues {
  const out = {} as NutrientValues;
  for (const k of NUTRIENTS) out[k] = toNum(row[k], k);
  return out;
}

function mealLabel(sortOrder: unknown, name: unknown): string {
  return `${String(sortOrder)}. ${String(name)}`;
}

function stripMealPrefix(meal: string): string {
  return meal.replace(/^\s*\d+\.\s*/, '').trim();
}

// ---------------------------------------------------------------------------
// Reads (neon() HTTP query function)
// ---------------------------------------------------------------------------

type Sql = ReturnType<typeof neon<false, false>>;

async function getUserIdHttp(sql: Sql): Promise<number> {
  const rows = (await sql.query('SELECT id FROM users WHERE name = $1 ORDER BY id LIMIT 1', [USER_NAME])) as Record<
    string,
    unknown
  >[];
  if (rows.length === 0) throw new Error(`User '${USER_NAME}' not found in users table`);
  return Number(rows[0].id);
}

export async function neonGetBase(): Promise<BackendResult> {
  const sql = neon(getDatabaseUrl());
  const userId = await getUserIdHttp(sql);

  const [foodRows, menuRows] = (await Promise.all([
    sql.query(
      `SELECT f.id::text AS food_id, f.name AS food_name, ft.name AS category, f.source,
              f.basis_qty, f.basis_unit,
              f.kcal, f.protein_g, f.fat_g, f.sat_fat_g, f.carbs_g, f.sugars_g, f.fibre_g, f.salt_g
         FROM foods f
         LEFT JOIN food_types ft ON ft.id = f.food_type_id
        ORDER BY f.id`,
    ),
    sql.query(
      `SELECT m.sort_order AS meal_sort_order, m.name AS meal_name,
              f.id::text AS food_id, f.name AS food_name, d.quantity, f.basis_qty, f.basis_unit,
              f.kcal, f.protein_g, f.fat_g, f.sat_fat_g, f.carbs_g, f.sugars_g, f.fibre_g, f.salt_g
         FROM default_menu_items d
         JOIN meals m ON m.id = d.meal_id
         JOIN foods f ON f.id = d.food_id
        WHERE d.user_id = $1
        ORDER BY m.sort_order, d.id`,
      [userId],
    ),
  ])) as Record<string, unknown>[][];

  const foods = foodRows.map((r) => ({
    food_id: String(r.food_id),
    food_name: r.food_name ?? null,
    category: r.category ?? null,
    source: r.source ?? null,
    basis_qty: toNum(r.basis_qty, 'basis_qty'),
    basis_unit: r.basis_unit ?? null,
    ...nutrientsFromRow(r),
    // The foods table has no notes column; the sheet returned notes (string|null).
    notes: null,
  }));

  // The sheet's cardapio carries nutrients for the menu quantity: food value * qty / basis_qty.
  // default_menu_items has no nutrient columns, so compute the same thing here. Null stays null.
  const cardapio = menuRows.map((r) => {
    const qty = toNum(r.quantity, 'quantity');
    const basisRaw = toNum(r.basis_qty, 'basis_qty');
    const basis = basisRaw === null || basisRaw === 0 ? 100 : basisRaw; // same fallback as coerceBasisQty
    const base = nutrientsFromRow(r);
    const scaled = {} as NutrientValues;
    for (const k of NUTRIENTS) {
      const v = base[k];
      scaled[k] = v === null || qty === null ? null : (v * qty) / basis;
    }
    return {
      meal: mealLabel(r.meal_sort_order, r.meal_name),
      food_id: String(r.food_id),
      food_name: r.food_name ?? null,
      qty,
      unit: r.basis_unit ?? null,
      ...scaled,
    };
  });

  return { status: 200, body: { ok: true, foods, cardapio } };
}

export async function neonGetLogs(from: string | undefined, to: string | undefined): Promise<BackendResult> {
  // Sheet behaviour: missing bound = unbounded; malformed bound = no entries.
  if ((from !== undefined && !DATE_RE.test(from)) || (to !== undefined && !DATE_RE.test(to))) {
    return { status: 200, body: { ok: true, entries: [] } };
  }

  const sql = neon(getDatabaseUrl());
  const userId = await getUserIdHttp(sql);

  const rows = (await sql.query(
    `SELECT l.log_date::text AS date,
            m.sort_order AS meal_sort_order, m.name AS meal_name,
            l.food_id::text AS food_id, l.food_name, l.quantity, l.unit,
            l.kcal, l.protein_g, l.fat_g, l.sat_fat_g, l.carbs_g, l.sugars_g, l.fibre_g, l.salt_g,
            (EXTRACT(EPOCH FROM l.created_at) * 1000)::bigint::text AS created_ms
       FROM log_entries l
       JOIN meals m ON m.id = l.meal_id
      WHERE l.user_id = $1
        AND ($2::date IS NULL OR l.log_date >= $2::date)
        AND ($3::date IS NULL OR l.log_date <= $3::date)
      ORDER BY l.log_date, l.id`,
    [userId, from ?? null, to ?? null],
  )) as Record<string, unknown>[];

  const entries = rows.map((r) => {
    const ms = r.created_ms === null || r.created_ms === undefined ? null : Number(r.created_ms);
    return {
      date: String(r.date),
      meal: mealLabel(r.meal_sort_order, r.meal_name),
      food_id: r.food_id === null || r.food_id === undefined ? null : String(r.food_id),
      food_name: r.food_name ?? null,
      qty: toNum(r.quantity, 'quantity'),
      unit: r.unit ?? null,
      ...nutrientsFromRow(r),
      saved_at: ms !== null && Number.isFinite(ms) ? new Date(ms).toISOString() : null,
    };
  });

  return { status: 200, body: { ok: true, entries } };
}

// ---------------------------------------------------------------------------
// Save a day (Client session, single transaction)
// ---------------------------------------------------------------------------

interface PreparedRow {
  mealId: number;
  foodId: number | null;
  foodName: string | null;
  qty: number;
  unit: string | null;
  nutrients: NutrientValues;
}

function parseFoodId(raw: unknown): number | null {
  if (typeof raw === 'number' && Number.isSafeInteger(raw) && raw > 0) return raw;
  if (typeof raw === 'string' && /^\s*\d+\s*$/.test(raw)) {
    const n = Number(raw.trim());
    if (Number.isSafeInteger(n) && n > 0 && n <= 2147483647) return n;
  }
  return null;
}

function parseQty(raw: unknown, index: number): number {
  let n: number;
  if (typeof raw === 'number') n = raw;
  else if (typeof raw === 'string' && raw.trim() !== '') n = Number(raw);
  else throw new Error(`Entry ${index}: quantity is missing or not a number (${JSON.stringify(raw)})`);
  if (!Number.isFinite(n)) throw new Error(`Entry ${index}: quantity is not finite (${JSON.stringify(raw)})`);
  return n;
}

function parseNutrient(raw: unknown, key: string, index: number): number | null {
  if (raw === null || raw === undefined) return null;
  if (typeof raw === 'string' && raw.trim() === '') return null; // same as coerceNutrient on the frontend
  const n = typeof raw === 'number' ? raw : typeof raw === 'string' ? Number(raw) : NaN;
  if (!Number.isFinite(n)) throw new Error(`Entry ${index}: ${key} is not a finite number (${JSON.stringify(raw)})`);
  return n;
}

function optString(raw: unknown): string | null {
  return raw === null || raw === undefined ? null : String(raw);
}

export async function neonSaveDay(payload: Record<string, unknown>): Promise<BackendResult> {
  const date = payload.date;
  const entries = payload.entries;
  if (typeof date !== 'string' || !DATE_RE.test(date)) {
    return { status: 400, body: { ok: false, error: `Invalid date: ${JSON.stringify(date)}` } };
  }
  if (!Array.isArray(entries)) {
    return { status: 400, body: { ok: false, error: 'entries must be an array' } };
  }

  const client = new Client({ connectionString: getDatabaseUrl() });
  try {
    await client.connect();
    await client.query('BEGIN');
    try {
      const userRes = await client.query('SELECT id FROM users WHERE name = $1 ORDER BY id LIMIT 1', [USER_NAME]);
      if (userRes.rows.length === 0) throw new Error(`User '${USER_NAME}' not found in users table`);
      const userId = Number(userRes.rows[0].id);

      // Serialise concurrent saves of the same user+day. Two-key form: (user id, days since 2000-01-01).
      // Also validates the date (an impossible date like 2026-02-30 fails the cast -> rollback).
      await client.query("SELECT pg_advisory_xact_lock($1::int, ($2::date - DATE '2000-01-01'))", [userId, date]);

      const mealRes = await client.query('SELECT id, name FROM meals');
      const mealIdByName = new Map<string, number>();
      for (const m of mealRes.rows) mealIdByName.set(String(m.name), Number(m.id));

      // Validate and normalise every entry BEFORE touching existing rows.
      const candidateFoodIds = new Set<number>();
      const prepared: PreparedRow[] = entries.map((raw: unknown, i: number) => {
        if (!raw || typeof raw !== 'object') throw new Error(`Entry ${i}: not an object`);
        const e = raw as Record<string, unknown>;
        if (typeof e.meal !== 'string') throw new Error(`Entry ${i}: meal missing`);
        const mealName = stripMealPrefix(e.meal);
        const mealId = mealIdByName.get(mealName);
        if (mealId === undefined) throw new Error(`Entry ${i}: unknown meal ${JSON.stringify(e.meal)}`);
        const foodId = parseFoodId(e.food_id);
        if (foodId !== null) candidateFoodIds.add(foodId);
        const nutrients = {} as NutrientValues;
        for (const k of NUTRIENTS) nutrients[k] = parseNutrient(e[k], k, i);
        return {
          mealId,
          foodId,
          foodName: optString(e.food_name),
          qty: parseQty(e.qty, i),
          unit: optString(e.unit),
          nutrients,
        };
      });

      // A parseable id that no longer exists in foods is stored as NULL (name, qty, unit and
      // nutrients are still kept), so a deleted food can never make a whole day unsaveable.
      if (candidateFoodIds.size > 0) {
        const existing = await client.query('SELECT id FROM foods WHERE id = ANY($1::int[])', [[...candidateFoodIds]]);
        const existingIds = new Set(existing.rows.map((r: Record<string, unknown>) => Number(r.id)));
        for (const p of prepared) if (p.foodId !== null && !existingIds.has(p.foodId)) p.foodId = null;
      }

      await client.query('DELETE FROM log_entries WHERE user_id = $1 AND log_date = $2::date', [userId, date]);

      let inserted = 0;
      for (let start = 0; start < prepared.length; start += INSERT_BATCH_SIZE) {
        const batch = prepared.slice(start, start + INSERT_BATCH_SIZE);
        const values: string[] = [];
        const params: unknown[] = [];
        for (const p of batch) {
          const base = params.length;
          const ph = Array.from({ length: 15 }, (_, j) => `$${base + j + 1}`);
          ph[1] += '::date';
          values.push(`(${ph.join(', ')}, NOW())`);
          params.push(
            userId,
            date,
            p.mealId,
            p.foodId,
            p.foodName,
            p.qty,
            p.unit,
            ...NUTRIENTS.map((k) => p.nutrients[k]),
          );
        }
        const res = await client.query(
          `INSERT INTO log_entries (
             user_id, log_date, meal_id, food_id, food_name, quantity, unit,
             kcal, protein_g, fat_g, sat_fat_g, carbs_g, sugars_g, fibre_g, salt_g, created_at
           ) VALUES ${values.join(', ')}`,
          params,
        );
        inserted += res.rowCount ?? 0;
      }

      if (inserted !== prepared.length) {
        throw new Error(`Inserted ${inserted} rows but expected ${prepared.length}`);
      }

      await client.query('COMMIT');
      return { status: 200, body: { ok: true, date, rows: inserted } };
    } catch (err) {
      try {
        await client.query('ROLLBACK');
      } catch (rollbackErr) {
        console.error('[neon saveDay] ROLLBACK failed:', rollbackErr);
      }
      throw err;
    }
  } finally {
    await client.end();
  }
}

// ---------------------------------------------------------------------------
// Add a brand-new food to the catalog (Client session, short transaction)
// ---------------------------------------------------------------------------

// Kept in sync with FOOD_SOURCES in src/lib/foodForm.ts (duplicated on purpose for now).
export const FOOD_SOURCES = ['TACO', 'CoFID', 'LABEL', 'Claude', 'Gemini', 'Other'] as const;
export const BASIS_UNITS = ['g', 'ml'] as const;

/** Same rule as coerceBasisQty on the frontend: missing / non-finite / <= 0 -> 100. */
function coerceBasisQtyInput(raw: unknown): number {
  let n: number;
  if (typeof raw === 'number') n = raw;
  else if (typeof raw === 'string' && raw.trim() !== '') n = Number(raw.trim().replace(',', '.'));
  else return 100;
  return Number.isFinite(n) && n > 0 ? n : 100;
}

/** Blank / absent -> null (unknown). A typed 0 stays 0. Anything else must be a finite number >= 0. */
function parseNewFoodNutrient(raw: unknown, key: string): number | null {
  if (raw === null || raw === undefined) return null;
  if (typeof raw === 'string' && raw.trim() === '') return null;
  const n = typeof raw === 'number' ? raw : typeof raw === 'string' ? Number(raw.trim().replace(',', '.')) : NaN;
  if (!Number.isFinite(n)) throw new ValidationError(`${key} must be a number or left blank`);
  if (n < 0) throw new ValidationError(`${key} cannot be negative`);
  return n;
}

class ValidationError extends Error {}

export async function neonAddFood(payload: Record<string, unknown>): Promise<BackendResult> {
  const name = typeof payload.name === 'string' ? payload.name.trim() : '';
  const category = typeof payload.category === 'string' ? payload.category.trim() : '';
  const basisUnit = payload.basis_unit;
  // Optional: absent / null / blank -> SQL NULL (never ''). Otherwise must be a known option.
  const rawSource = payload.source;
  const source = typeof rawSource === 'string' && rawSource.trim() !== '' ? rawSource.trim() : null;

  let nutrients: NutrientValues;
  try {
    if (name === '') throw new ValidationError('Name is required');
    if (name.length > 200) throw new ValidationError('Name is too long (max 200 characters)');
    if (category === '') throw new ValidationError('Category is required');
    if (typeof basisUnit !== 'string' || !(BASIS_UNITS as readonly string[]).includes(basisUnit)) {
      throw new ValidationError(`basis_unit must be one of: ${BASIS_UNITS.join(', ')}`);
    }
    if (rawSource !== null && rawSource !== undefined && typeof rawSource !== 'string') {
      throw new ValidationError('source must be a string or null');
    }
    if (source !== null && !(FOOD_SOURCES as readonly string[]).includes(source)) {
      throw new ValidationError(`source must be one of: ${FOOD_SOURCES.join(', ')}, or blank`);
    }
    nutrients = {} as NutrientValues;
    for (const k of NUTRIENTS) nutrients[k] = parseNewFoodNutrient(payload[k], k);
  } catch (err) {
    if (err instanceof ValidationError) return { status: 400, body: { ok: false, error: err.message } };
    throw err;
  }
  const basisQty = coerceBasisQtyInput(payload.basis_qty);

  const client = new Client({ connectionString: getDatabaseUrl() });
  try {
    await client.connect();
    await client.query('BEGIN');
    try {
      // Serialise concurrent addFood calls so the duplicate-name check below cannot race.
      await client.query("SELECT pg_advisory_xact_lock(hashtext('nutri-tracker:addFood'))");

      const typeRes = await client.query('SELECT id, name FROM food_types WHERE name = $1 ORDER BY id LIMIT 1', [
        category,
      ]);
      if (typeRes.rows.length === 0) {
        await client.query('ROLLBACK');
        return { status: 400, body: { ok: false, error: `Unknown category: ${JSON.stringify(category)}` } };
      }
      const foodTypeId = Number(typeRes.rows[0].id);
      const categoryName = String(typeRes.rows[0].name);

      // Duplicate guard: same name, ignoring case and surrounding whitespace. Never create a second one.
      const dupRes = await client.query(
        'SELECT id::text AS food_id, name FROM foods WHERE lower(btrim(name)) = lower($1) ORDER BY id LIMIT 1',
        [name],
      );
      if (dupRes.rows.length > 0) {
        await client.query('ROLLBACK');
        const existingName = String(dupRes.rows[0].name);
        return {
          status: 409,
          body: {
            ok: false,
            duplicate: true,
            existing: { food_id: String(dupRes.rows[0].food_id), food_name: existingName },
            error: `A food named "${existingName}" already exists`,
          },
        };
      }

      // legacy_food_id is left NULL: this food was never in the sheet.
      const insRes = await client.query(
        `INSERT INTO foods (
           name, food_type_id, basis_qty, basis_unit, source,
           kcal, protein_g, fat_g, sat_fat_g, carbs_g, sugars_g, fibre_g, salt_g
         ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13)
         RETURNING id::text AS food_id, name AS food_name, source, basis_qty, basis_unit,
                   kcal, protein_g, fat_g, sat_fat_g, carbs_g, sugars_g, fibre_g, salt_g`,
        [name, foodTypeId, basisQty, basisUnit, source, ...NUTRIENTS.map((k) => nutrients[k])],
      );
      if (insRes.rows.length !== 1) throw new Error(`Insert returned ${insRes.rows.length} rows, expected 1`);

      await client.query('COMMIT');

      const r = insRes.rows[0] as Record<string, unknown>;
      const food = {
        food_id: String(r.food_id),
        food_name: r.food_name ?? null,
        category: categoryName,
        source: r.source ?? null,
        basis_qty: toNum(r.basis_qty, 'basis_qty'),
        basis_unit: r.basis_unit ?? null,
        ...nutrientsFromRow(r),
        notes: null,
      };
      return { status: 200, body: { ok: true, food } };
    } catch (err) {
      try {
        await client.query('ROLLBACK');
      } catch (rollbackErr) {
        console.error('[neon addFood] ROLLBACK failed:', rollbackErr);
      }
      throw err;
    }
  } finally {
    await client.end();
  }
}
