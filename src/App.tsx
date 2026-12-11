import { useState, useEffect, useCallback } from 'react';
import { fetchBaseData } from './lib/api';
import { cacheBaseData, getCachedBaseData } from './lib/storage';
import type { Food, LogEntry } from './lib/nutrients';
import TodayView from './components/TodayView';
import SettingsModal from './components/SettingsModal';
import AddFoodModal from './components/AddFoodModal';
import { FlameIcon, PlusIcon, AdjustmentsIcon } from './components/icons';
import { categoriesFromFoods } from './lib/foodForm';

interface AppState {
  foods: Food[] | null;
  cardapio: LogEntry[] | null;
  loading: boolean;
  error: string | null;
  cacheStale: boolean;
}

export default function App() {
  const [appState, setAppState] = useState<AppState>({
    foods: null,
    cardapio: null,
    loading: true,
    error: null,
    cacheStale: false,
  });
  const [showSettings, setShowSettings] = useState(false);
  const [showAddFood, setShowAddFood] = useState(false);
  const [toast, setToast] = useState<string | null>(null);

  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), 3000);
    return () => clearTimeout(t);
  }, [toast]);

  // A newly created catalog food goes straight into the in-memory list and the cache, so the
  // per-meal picker can select it immediately, with no refetch and no page reload.
  const handleFoodCreated = useCallback((food: Food) => {
    setShowAddFood(false);
    setAppState((prev) => {
      if (!prev.foods || !prev.cardapio) return prev;
      const foods = [...prev.foods.filter((f) => f.food_id !== food.food_id), food];
      cacheBaseData(foods, prev.cardapio);
      return { ...prev, foods };
    });
    setToast(`Added "${food.food_name}" to your foods`);
  }, []);

  const loadBaseData = useCallback(async () => {
    const cached = getCachedBaseData();
    const hasCache = !!cached;

    // Show cached data immediately if available, with loading state
    if (hasCache) {
      setAppState({
        foods: cached!.foods,
        cardapio: cached!.cardapio,
        loading: true,
        error: null,
        cacheStale: false,
      });
    } else {
      // No cache: show full-screen spinner
      setAppState((prev) => ({ ...prev, loading: true, error: null }));
    }

    // Always fetch from API in parallel
    const result = await fetchBaseData();

    if ('ok' in result && result.ok) {
      // Update with fresh data
      cacheBaseData(result.foods, result.cardapio);
      setAppState({
        foods: result.foods,
        cardapio: result.cardapio,
        loading: false,
        error: null,
        cacheStale: false,
      });
    } else if (!('ok' in result) || !result.ok) {
      const errorMsg = ('message' in result && typeof result.message === 'string' ? result.message : undefined) || 'Unknown error';
      // Fetch failed: keep showing cached data if available
      if (hasCache) {
        const cacheAge = Date.now() - cached!.timestamp;
        const ageHours = Math.round(cacheAge / (1000 * 60 * 60) * 10) / 10;
        const ageStr =
          cacheAge < 60000
            ? 'just now'
            : cacheAge < 3600000
              ? `${Math.round(cacheAge / 60000)} minutes ago`
              : `${ageHours} hours ago`;
        setAppState({
          foods: cached!.foods,
          cardapio: cached!.cardapio,
          loading: false,
          error: `Offline — showing data from ${ageStr}`,
          cacheStale: true,
        });
      } else {
        // No cache and API failed: show error
        setAppState({
          foods: null,
          cardapio: null,
          loading: false,
          error: errorMsg,
          cacheStale: false,
        });
      }
    }
  }, []);

  useEffect(() => {
    loadBaseData();
  }, [loadBaseData]);

  const handleRefresh = useCallback(() => {
    loadBaseData();
  }, [loadBaseData]);

  if (appState.loading && !appState.foods) {
    return (
      <div className="flex items-center justify-center min-h-[100dvh] bg-white dark:bg-gray-900">
        <div className="text-center">
          <div className="animate-spin rounded-full h-12 w-12 border-b-2 border-gray-900 dark:border-white mx-auto mb-4"></div>
          <p className="text-gray-600 dark:text-gray-400">Loading food database...</p>
        </div>
      </div>
    );
  }

  if (appState.error && !appState.foods) {
    return (
      <div className="flex items-center justify-center min-h-[100dvh] bg-white dark:bg-gray-900">
        <div className="text-center max-w-md">
          <h2 className="text-2xl font-bold text-red-600 dark:text-red-400 mb-4">Error</h2>
          <p className="text-gray-600 dark:text-gray-400 mb-4">{appState.error}</p>
          <button
            onClick={handleRefresh}
            className="bg-blue-600 text-white px-4 py-2 rounded-lg hover:bg-blue-700"
          >
            Retry
          </button>
        </div>
      </div>
    );
  }

  if (!appState.foods || !appState.cardapio) {
    return (
      <div className="flex items-center justify-center min-h-[100dvh] bg-white dark:bg-gray-900">
        <div className="text-center">
          <p className="text-gray-600 dark:text-gray-400">No data available</p>
        </div>
      </div>
    );
  }

  return (
    <div className="flex flex-col min-h-[100dvh] bg-white dark:bg-gray-900">
      {/* Header */}
      <header className="bg-white/95 dark:bg-gray-900/95 border-b border-gray-200 dark:border-gray-800 pt-[env(safe-area-inset-top)]">
        <div className="max-w-4xl mx-auto px-4 py-2 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <span
              className="flex h-9 w-9 flex-shrink-0 items-center justify-center rounded-[10px] bg-gradient-to-br from-orange-400 to-red-500 text-white shadow-sm ring-1 ring-inset ring-black/5"
              aria-hidden="true"
            >
              <FlameIcon className="h-5 w-5" strokeWidth={2.25} />
            </span>
            <h1 className="text-xl font-extrabold tracking-tight text-gray-900 dark:text-white">Doug</h1>
            {appState.loading && appState.foods && (
              <div
                className="w-4 h-4 border-2 border-gray-300 dark:border-gray-600 border-t-blue-500 dark:border-t-blue-400 rounded-full animate-spin"
                aria-label="Refreshing food data"
                role="status"
              ></div>
            )}
          </div>
          <div className="flex items-center gap-1.5 flex-shrink-0">
            <button
              type="button"
              onClick={() => setShowAddFood(true)}
              className="inline-flex items-center gap-1.5 h-11 pl-3.5 pr-4 rounded-full bg-gray-900 text-white dark:bg-white dark:text-gray-900 text-[15px] font-semibold shadow-sm hover:bg-gray-800 dark:hover:bg-gray-100 active:scale-[0.97] transition"
              aria-label="Create a new food in your catalog"
              title="Create a new food in your catalog"
            >
              <PlusIcon className="h-[18px] w-[18px]" strokeWidth={2.5} />
              Food
            </button>
            <button
              type="button"
              onClick={() => setShowSettings(true)}
              className="inline-flex items-center justify-center h-11 w-11 rounded-full text-gray-500 dark:text-gray-400 hover:bg-gray-100 dark:hover:bg-gray-800 hover:text-gray-900 dark:hover:text-white transition"
              aria-label="Settings"
              title="Settings"
            >
              <AdjustmentsIcon className="h-[22px] w-[22px]" strokeWidth={1.75} />
            </button>
          </div>
        </div>
        {appState.cacheStale && appState.error && (
          <div className="max-w-4xl mx-auto px-4 pb-2">
            <div className="text-xs text-gray-600 dark:text-gray-400 bg-gray-100 dark:bg-gray-800 px-3 py-1 rounded">
              {appState.error}
            </div>
          </div>
        )}
      </header>

      {/* Main Content */}
      <main className="flex-1 max-w-4xl mx-auto w-full px-4 pt-2 pb-8">
        {appState.foods && appState.cardapio && (
          <TodayView foods={appState.foods} cardapio={appState.cardapio} />
        )}
      </main>

      {/* Add-food-to-catalog Modal */}
      {showAddFood && (
        <AddFoodModal
          categories={categoriesFromFoods(appState.foods)}
          onClose={() => setShowAddFood(false)}
          onCreated={handleFoodCreated}
        />
      )}

      {/* Success toast */}
      {toast && (
        <div
          role="status"
          aria-live="polite"
          className="fixed left-1/2 -translate-x-1/2 top-[calc(env(safe-area-inset-top)+0.75rem)] z-[60] max-w-[calc(100vw-2rem)] px-4 py-2.5 rounded-full bg-gray-900 text-white dark:bg-white dark:text-gray-900 text-sm font-medium shadow-lg"
        >
          {toast}
        </div>
      )}

      {/* Settings Modal */}
      {showSettings && (
        <SettingsModal onClose={() => setShowSettings(false)} onRefresh={handleRefresh} />
      )}
    </div>
  );
}
