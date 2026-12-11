import { useState, useEffect, useRef } from 'react';
import type { Food, LogEntry } from '../lib/nutrients';
import { sumNutrients, coerceBasisQty, computeNutrient } from '../lib/nutrients';
import { fetchLogs, saveDay } from '../lib/api';
import { getCachedDayEdits, cacheDayEdits, clearDayEdits, getSettings, getMealCollapseState, saveMealCollapseState } from '../lib/storage';
import { getToday, addDays } from '../lib/dates';
import FoodRow from './FoodRow';
import FoodPicker from './FoodPicker';

interface TodayViewProps {
  foods: Food[];
  cardapio: LogEntry[];
}

const MEAL_ORDER = ['1. Breakfast', '2. Almoço', '3. Lanche Tarde', '4. Jantar', '5. Colação'];

export default function TodayView({ foods, cardapio }: TodayViewProps) {
  const [date, setDate] = useState(getToday());
  const [entries, setEntries] = useState<LogEntry[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [hasUnsaved, setHasUnsaved] = useState(false);
  const [showFoodPicker, setShowFoodPicker] = useState<string | null>(null);
  const [collapsedMeals, setCollapsedMeals] = useState<Record<string, boolean>>(() =>
    getMealCollapseState(getToday())
  );
  const [saveLoading, setSaveLoading] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [saveSucessMessage, setSaveSuccessMessage] = useState(false);
  const [showSummaryInfoPopover, setShowSummaryInfoPopover] = useState(false);
  const saveSuccessTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const summaryPopoverRef = useRef<HTMLDivElement>(null);
  const settings = getSettings();

  useEffect(() => {
    const loadDay = async () => {
      setError(null);
      setCollapsedMeals(getMealCollapseState(date));

      // Check cache first
      const cached = getCachedDayEdits(date);
      if (cached) {
        setEntries(cached);
        setHasUnsaved(true);
        return;
      }

      // Fetch from API
      const result = await fetchLogs(date, date);

      if ('ok' in result && result.ok && result.entries.length > 0) {
        setEntries(result.entries);
      } else {
        // Use default cardapio. Note: cardapio is intentionally not a dependency.
        // When the food database refreshes, it must never affect entries for any date.
        setEntries(cardapio.filter((e) => e.meal)); // Ensure valid entries
      }

    };

    loadDay();
  }, [date]);

  // Save current day when navigating to another date
  const prevDateRef = useRef(date);
  useEffect(() => {
    if (prevDateRef.current !== date && hasUnsaved) {
      saveDay(prevDateRef.current, entries).then((result) => {
        if ('ok' in result && result.ok) {
          clearDayEdits(prevDateRef.current);
        }
      });
    }
    prevDateRef.current = date;
  }, [date, hasUnsaved, entries]);

  const handleQuantityChange = (index: number, newQty: number) => {
    const updated = [...entries];
    updated[index] = { ...updated[index], qty: newQty };

    // Recompute nutrients
    const food = foods.find((f) => f.food_id === updated[index].food_id);
    if (food) {
      for (const nutrient of ['kcal', 'protein_g', 'fat_g', 'sat_fat_g', 'carbs_g', 'sugars_g', 'fibre_g', 'salt_g'] as const) {
        const value = food[nutrient];
        updated[index][nutrient] = value === null ? null : (value * newQty) / food.basis_qty;
      }
    }

    setEntries(updated);
    cacheDayEdits(date, updated);
    setHasUnsaved(true);
    setSaveError(null);
  };

  const handleRemoveEntry = (index: number) => {
    const updated = entries.filter((_, i) => i !== index);
    setEntries(updated);
    cacheDayEdits(date, updated);
    setHasUnsaved(true);
    setSaveError(null);
  };

  const createLogEntry = (food: Food, meal: string, qty?: number): LogEntry => {
    const finalQty = qty ?? coerceBasisQty(food);
    return {
      meal,
      food_id: food.food_id,
      food_name: food.food_name,
      qty: finalQty,
      unit: food.basis_unit,
      kcal: computeNutrient(food, 'kcal', finalQty),
      protein_g: computeNutrient(food, 'protein_g', finalQty),
      fat_g: computeNutrient(food, 'fat_g', finalQty),
      sat_fat_g: computeNutrient(food, 'sat_fat_g', finalQty),
      carbs_g: computeNutrient(food, 'carbs_g', finalQty),
      sugars_g: computeNutrient(food, 'sugars_g', finalQty),
      fibre_g: computeNutrient(food, 'fibre_g', finalQty),
      salt_g: computeNutrient(food, 'salt_g', finalQty),
    };
  };

  const handleAddFood = (selectedFood: Food, meal: string) => {
    const newEntry = createLogEntry(selectedFood, meal);
    const updated = [...entries, newEntry];
    setEntries(updated);
    cacheDayEdits(date, updated);
    setHasUnsaved(true);
    setShowFoodPicker(null);
    setSaveError(null);
  };

  const handleAddMultipleFoods = (selectedFoods: Food[], meal: string, quantities?: Map<string, number>) => {
    const newEntries = selectedFoods.map((food) => {
      const qty = quantities?.get(food.food_id);
      return createLogEntry(food, meal, qty);
    });
    const updated = [...entries, ...newEntries];
    setEntries(updated);
    cacheDayEdits(date, updated);
    setHasUnsaved(true);
    setShowFoodPicker(null);
    setSaveError(null);
  };

  const handleSwapFood = (index: number, newFood: Food) => {
    const updated = [...entries];
    updated[index] = {
      ...updated[index],
      food_id: newFood.food_id,
      food_name: newFood.food_name,
      unit: newFood.basis_unit,
      kcal: newFood.kcal,
      protein_g: newFood.protein_g,
      fat_g: newFood.fat_g,
      sat_fat_g: newFood.sat_fat_g,
      carbs_g: newFood.carbs_g,
      sugars_g: newFood.sugars_g,
      fibre_g: newFood.fibre_g,
      salt_g: newFood.salt_g,
    };

    // Recompute nutrients with new food but keep quantity
    const qty = updated[index].qty;
    for (const nutrient of ['kcal', 'protein_g', 'fat_g', 'sat_fat_g', 'carbs_g', 'sugars_g', 'fibre_g', 'salt_g'] as const) {
      const value = newFood[nutrient];
      updated[index][nutrient] = value === null ? null : (value * qty) / newFood.basis_qty;
    }

    setEntries(updated);
    cacheDayEdits(date, updated);
    setHasUnsaved(true);
    setSaveError(null);
  };

  const handleSave = async () => {
    setSaveLoading(true);
    setSaveError(null);

    const result = await saveDay(date, entries);

    if ('ok' in result && result.ok) {
      setHasUnsaved(false);
      clearDayEdits(date);
      setSaveLoading(false);
      setSaveSuccessMessage(true);
      if (saveSuccessTimerRef.current) clearTimeout(saveSuccessTimerRef.current);
      saveSuccessTimerRef.current = setTimeout(() => {
        setSaveSuccessMessage(false);
      }, 2000);
    } else {
      const errorMsg = 'message' in result && typeof result.message === 'string' ? result.message : 'Save failed';
      setSaveError(errorMsg);
      setSaveLoading(false);
    }
  };

  const handleResetToDefault = () => {
    if (confirm('Reset to default menu? This will discard unsaved changes.')) {
      const defaultEntries = cardapio.filter((e) => e.meal);
      setEntries(defaultEntries);
      clearDayEdits(date);
      setHasUnsaved(true);
    }
  };

  // Warn before unload if there are unsaved changes
  useEffect(() => {
    const handleBeforeUnload = (e: BeforeUnloadEvent) => {
      if (hasUnsaved) {
        e.preventDefault();
        e.returnValue = '';
      }
    };

    window.addEventListener('beforeunload', handleBeforeUnload);
    return () => window.removeEventListener('beforeunload', handleBeforeUnload);
  }, [hasUnsaved]);

  // Handle outside clicks for summary info popover
  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (summaryPopoverRef.current && !summaryPopoverRef.current.contains(e.target as Node)) {
        setShowSummaryInfoPopover(false);
      }
    };

    if (showSummaryInfoPopover) {
      document.addEventListener('mousedown', handleClickOutside);
      return () => document.removeEventListener('mousedown', handleClickOutside);
    }
  }, [showSummaryInfoPopover]);

  const handleToggleMeal = (meal: string) => {
    const updated = { ...collapsedMeals, [meal]: !collapsedMeals[meal] };
    setCollapsedMeals(updated);
    saveMealCollapseState(date, updated);
  };

  const handleCollapseAll = () => {
    const allCollapsed: Record<string, boolean> = {};
    MEAL_ORDER.forEach((meal) => {
      allCollapsed[meal] = true;
    });
    setCollapsedMeals(allCollapsed);
    saveMealCollapseState(date, allCollapsed);
  };

  const handleExpandAll = () => {
    setCollapsedMeals({});
    saveMealCollapseState(date, {});
  };

  const groupedByMeal = MEAL_ORDER.map((meal) => ({
    meal,
    items: entries.filter((e) => e.meal === meal),
  }));

  const totalKcal = sumNutrients(entries, 'kcal');
  const totalProtein = sumNutrients(entries, 'protein_g');
  const totalFat = sumNutrients(entries, 'fat_g');
  const totalCarbs = sumNutrients(entries, 'carbs_g');
  const totalSatFat = sumNutrients(entries, 'sat_fat_g');
  const totalFibre = sumNutrients(entries, 'fibre_g');
  const totalSugars = sumNutrients(entries, 'sugars_g');
  const totalSalt = sumNutrients(entries, 'salt_g');

  return (
    <div className="flex flex-col bg-white dark:bg-gray-900">
      <div className="flex-1 space-y-8 px-4 pt-3 pb-56 max-w-4xl mx-auto w-full">
      {/* Date Navigation */}
      <div className="flex items-stretch justify-center gap-4">
        <button
          onClick={() => setDate(addDays(date, -1))}
          aria-label="Previous day"
          title="Previous day"
          className="w-11 min-h-10 flex items-center justify-center border border-blue-300 dark:border-blue-600 rounded-lg text-blue-600 dark:text-blue-400 hover:bg-blue-50 dark:hover:bg-blue-950 transition font-medium"
        >
          ←
        </button>
        <input
          type="date"
          value={date}
          onChange={(e) => setDate(e.target.value)}
          className="px-4 py-2 border border-gray-300 dark:border-gray-600 rounded-lg dark:bg-gray-800 dark:text-white"
        />
        <button
          onClick={() => setDate(addDays(date, 1))}
          aria-label="Next day"
          title="Next day"
          className="w-11 min-h-10 flex items-center justify-center border border-blue-300 dark:border-blue-600 rounded-lg text-blue-600 dark:text-blue-400 hover:bg-blue-50 dark:hover:bg-blue-950 transition font-medium"
        >
          →
        </button>
      </div>

      {error && (
        <div className="bg-red-50 dark:bg-red-900 border border-red-200 dark:border-red-700 text-red-800 dark:text-red-200 px-4 py-3 rounded-lg">
          {error}
        </div>
      )}

      {/* Collapse/Expand Controls */}
      <div className="flex gap-2">
        <button
          onClick={handleCollapseAll}
          className="text-sm text-gray-600 dark:text-gray-400 hover:text-gray-900 dark:hover:text-white font-medium"
        >
          Collapse all
        </button>
        <button
          onClick={handleExpandAll}
          className="text-sm text-gray-600 dark:text-gray-400 hover:text-gray-900 dark:hover:text-white font-medium"
        >
          Expand all
        </button>
      </div>

      {/* Meals */}
      <div className="space-y-6">
        {groupedByMeal.map(({ meal, items }) => {
          const isCollapsed = collapsedMeals[meal];
          const mealKcal = sumNutrients(items, 'kcal');
          const mealProtein = sumNutrients(items, 'protein_g');
          const mealFat = sumNutrients(items, 'fat_g');
          const mealCarbs = sumNutrients(items, 'carbs_g');

          return (
            <div key={meal} className="border border-gray-200 dark:border-gray-700 rounded-lg overflow-hidden">
              {/* Collapsible Header */}
              <button
                onClick={() => handleToggleMeal(meal)}
                className="w-full bg-gray-50 dark:bg-gray-800 px-3 sm:px-4 py-2 sm:py-3 hover:bg-gray-100 dark:hover:bg-gray-700 transition text-left"
              >
                <div className="flex items-center justify-between gap-2 sm:gap-4">
                  {/* Left: Chevron, Meal name, Item count */}
                  <div className="flex items-center gap-1.5 sm:gap-2 md:gap-3 min-w-0 flex-1">
                    <span
                      className="flex-shrink-0 transition-transform text-xs sm:text-sm"
                      style={{
                        transform: isCollapsed ? 'rotate(-90deg)' : 'rotate(0deg)',
                      }}
                    >
                      ▼
                    </span>
                    <span className="font-semibold text-xs sm:text-sm md:text-base text-gray-900 dark:text-white truncate">
                      {meal}
                    </span>
                    <span className="text-xs text-gray-500 dark:text-gray-400 flex-shrink-0">
                      {items.length}
                    </span>
                  </div>

                  {/* Right: Per-meal totals (visible at all widths, compact on mobile) */}
                  <div className="flex items-center gap-1 sm:gap-2 md:gap-3 flex-shrink-0 text-gray-600 dark:text-gray-400 whitespace-nowrap text-xs sm:text-sm">
                    <div>
                      {mealKcal.total === null ? '—' : `${mealKcal.total.toFixed(0)} kcal`}
                    </div>
                    <div>
                      P {mealProtein.total === null ? '—' : mealProtein.total.toFixed(0)}
                    </div>
                    <div>
                      F {mealFat.total === null ? '—' : mealFat.total.toFixed(0)}
                    </div>
                    <div>
                      C {mealCarbs.total === null ? '—' : mealCarbs.total.toFixed(0)}
                    </div>
                  </div>
                </div>
              </button>

              {/* Collapsed Content */}
              {!isCollapsed && (
                <>
                  <div className="divide-y divide-gray-200 dark:divide-gray-700">
                    {items.map((entry) => {
                      const origIdx = entries.indexOf(entry);
                      const food = foods.find((f) => f.food_id === entry.food_id);
                      if (!food) return null;
                      return (
                        <FoodRow
                          key={origIdx}
                          entry={entry}
                          food={food}
                          onQuantityChange={(newQty) => handleQuantityChange(origIdx, newQty)}
                          onRemove={() => handleRemoveEntry(origIdx)}
                          onSwap={(newFood) => handleSwapFood(origIdx, newFood)}
                          allFoods={foods}
                        />
                      );
                    })}
                  </div>
                  <div className="bg-gray-50 dark:bg-gray-800 px-4 py-2 border-t border-gray-200 dark:border-gray-700">
                    <button
                      onClick={() => setShowFoodPicker(meal)}
                      className="text-sm text-blue-600 dark:text-blue-400 hover:underline font-medium"
                    >
                      + Add food
                    </button>
                  </div>
                </>
              )}
            </div>
          );
        })}
      </div>

      </div>

      {/* Fixed Summary Footer - Compact */}
      <div className="fixed bottom-0 left-0 right-0 z-40 bg-white dark:bg-gray-900 shadow-lg pb-[env(safe-area-inset-bottom)]" style={{ transform: 'translateZ(0)' }}>
        {/* Progress bar at top */}
        <div className="h-1 bg-gray-200 dark:bg-gray-700 overflow-hidden">
          <div
            className="h-full bg-blue-600 transition-all"
            style={{
              width: `${Math.min(
                100,
                ((totalKcal.total ?? 0) / settings.calorieTarget) * 100
              )}%`,
            }}
          ></div>
        </div>

        <div className="max-w-4xl mx-auto px-4 py-2 md:py-3">
          {/* Nutrient metrics row - 5 equal-width cells with info icon */}
          <div className="flex items-start justify-between gap-2 mb-3">
            {/* 5-cell grid */}
            <div className="grid grid-cols-5 gap-2 flex-1">
              {/* kcal cell */}
              <div className="text-center">
                <div className="text-xs text-gray-500 dark:text-gray-500">kcal</div>
                <div className="text-sm md:text-base font-bold text-gray-900 dark:text-white">
                  {totalKcal.total === null ? '—' : totalKcal.total.toFixed(0)}
                </div>
                {totalKcal.total !== null && settings.calorieTarget > 0 && (
                  <div className="text-xs text-gray-500 dark:text-gray-500">
                    {`${((totalKcal.total / settings.calorieTarget) * 100).toFixed(0)}%`}
                  </div>
                )}
              </div>

              {/* Protein cell */}
              <div className="text-center">
                <div className="text-xs text-gray-500 dark:text-gray-500">P</div>
                <div className="text-sm md:text-base font-bold text-gray-900 dark:text-white">
                  {totalProtein.total === null ? '—' : totalProtein.total.toFixed(0)}
                </div>
              </div>

              {/* Fat cell */}
              <div className="text-center">
                <div className="text-xs text-gray-500 dark:text-gray-500">F</div>
                <div className="text-sm md:text-base font-bold text-gray-900 dark:text-white">
                  {totalFat.total === null ? '—' : totalFat.total.toFixed(0)}
                </div>
              </div>

              {/* Carbs cell */}
              <div className="text-center">
                <div className="text-xs text-gray-500 dark:text-gray-500">C</div>
                <div className="text-sm md:text-base font-bold text-gray-900 dark:text-white">
                  {totalCarbs.total === null ? '—' : totalCarbs.total.toFixed(0)}
                </div>
              </div>

              {/* Sat. Fat cell */}
              <div className="text-center">
                <div className="text-xs text-gray-500 dark:text-gray-500">SF</div>
                <div className="text-sm md:text-base font-bold text-gray-900 dark:text-white">
                  {totalSatFat.total === null ? '—' : totalSatFat.total.toFixed(1)}
                </div>
              </div>
            </div>

            {/* Info icon for all 8 nutrients popover */}
            <div className="relative flex-shrink-0">
              <button
                onClick={() => setShowSummaryInfoPopover(!showSummaryInfoPopover)}
                className="w-6 h-6 flex items-center justify-center rounded-full text-xs font-bold text-gray-500 dark:text-gray-400 hover:bg-gray-200 dark:hover:bg-gray-700 transition"
                aria-label="View all nutrients"
                title="View all nutrients"
              >
                ⓘ
              </button>
              {/* Full nutrients popover */}
              {showSummaryInfoPopover && (
                <div
                  ref={summaryPopoverRef}
                  className="absolute right-0 bottom-full mb-1 bg-white dark:bg-gray-800 border border-gray-200 dark:border-gray-700 rounded shadow-lg z-50 min-w-max max-h-96"
                >
                  <div className="px-3 py-2 text-xs space-y-1">
                    <div className="text-gray-900 dark:text-white font-semibold pb-1 border-b border-gray-200 dark:border-gray-700">
                      Day totals
                    </div>
                    <div className="text-gray-700 dark:text-gray-300">
                      <div>Calories: {totalKcal.total === null ? '—' : totalKcal.total.toFixed(0)}</div>
                      <div>Protein: {totalProtein.total === null ? '—' : `${totalProtein.total.toFixed(0)}g`}</div>
                      <div>Fat: {totalFat.total === null ? '—' : `${totalFat.total.toFixed(0)}g`}</div>
                      <div>Saturated fat: {totalSatFat.total === null ? '—' : `${totalSatFat.total.toFixed(1)}g`}</div>
                      <div>Carbs: {totalCarbs.total === null ? '—' : `${totalCarbs.total.toFixed(0)}g`}</div>
                      <div>Sugars: {totalSugars.total === null ? '—' : `${totalSugars.total.toFixed(1)}g`}</div>
                      <div>Fibre: {totalFibre.total === null ? '—' : `${totalFibre.total.toFixed(1)}g`}</div>
                      <div>Salt: {totalSalt.total === null ? '—' : `${totalSalt.total.toFixed(1)}g`}</div>
                    </div>
                  </div>
                </div>
              )}
            </div>
          </div>

          {/* Action buttons row - Save (prominent) on LEFT, Date and Reset on RIGHT */}
          <div className="flex items-center justify-between gap-3">
            {/* Left: Save button - PRIMARY, PROMINENT */}
            <button
              onClick={handleSave}
              disabled={!hasUnsaved || saveLoading}
              className={`px-4 md:px-6 py-2 md:py-2.5 rounded font-bold whitespace-nowrap transition flex items-center justify-center gap-2 flex-shrink-0 text-sm md:text-base min-h-10 md:min-h-11 ${
                saveError
                  ? 'bg-red-600 text-white hover:bg-red-700 shadow-sm'
                  : saveSucessMessage
                    ? 'bg-green-600 text-white shadow-sm'
                    : hasUnsaved && !saveLoading
                      ? 'bg-blue-600 text-white hover:bg-blue-700 shadow-md'
                      : 'bg-gray-300 dark:bg-gray-600 text-gray-500 dark:text-gray-400 cursor-not-allowed'
              }`}
            >
              {saveLoading && (
                <svg className="animate-spin h-4 w-4 md:h-5 md:w-5" xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24">
                  <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4"></circle>
                  <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z"></path>
                </svg>
              )}
              <span>
                {saveLoading ? 'Saving…' : saveSucessMessage ? '✓ Saved' : saveError ? 'Save failed' : (hasUnsaved ? 'Save' : 'Saved')}
              </span>
            </button>

            {/* Right: Date and Reset button */}
            <div className="flex items-center gap-2 md:gap-3">
              {/* Date label */}
              <div className="text-xs md:text-sm text-gray-500 dark:text-gray-500 whitespace-nowrap">
                {new Date(date).toLocaleDateString('en-GB', { day: '2-digit', month: 'short' })}
              </div>

              {/* Reset button - SECONDARY, SMALL */}
              <button
                onClick={handleResetToDefault}
                className="px-3 md:px-4 py-1 md:py-1.5 border border-gray-300 dark:border-gray-600 rounded text-gray-700 dark:text-gray-300 hover:bg-gray-50 dark:hover:bg-gray-800 whitespace-nowrap transition flex-shrink-0 text-xs md:text-sm"
              >
                Reset
              </button>
            </div>
          </div>

          {/* Status message if error */}
          {saveError && !saveLoading && (
            <div className="text-red-600 dark:text-red-400 font-medium text-xs mt-1">
              Tap to retry
            </div>
          )}
        </div>
      </div>

      {/* Food Picker Modal */}
      {showFoodPicker && (
        <FoodPicker
          foods={foods}
          onSelect={(food) => handleAddFood(food, showFoodPicker)}
          onSelectMultipleWithQuantities={(foods, quantities) => handleAddMultipleFoods(foods, showFoodPicker, quantities)}
          onClose={() => setShowFoodPicker(null)}
        />
      )}
    </div>
  );
}
