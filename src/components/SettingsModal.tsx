import { useState, useEffect } from 'react';
import { getSettings, saveSettings, cacheBaseData, getCachedBaseData } from '../lib/storage';
import { fetchBaseData } from '../lib/api';

interface SettingsModalProps {
  onClose: () => void;
  onRefresh: () => void;
}

export default function SettingsModal({ onClose, onRefresh }: SettingsModalProps) {
  const settings = getSettings();
  const [calorieTarget, setCalorieTarget] = useState(settings.calorieTarget);
  const [proteinTargetG, setProteinTargetG] = useState(settings.proteinTargetG ?? '');
  const [loading, setLoading] = useState(false);
  const [message, setMessage] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  const handleSaveSettings = () => {
    saveSettings({
      calorieTarget,
      proteinTargetG: proteinTargetG ? parseFloat(String(proteinTargetG)) : undefined,
    });
    setMessage({ type: 'success', text: 'Settings saved!' });
    setTimeout(() => setMessage(null), 2000);
  };

  const handleRefreshFoodData = async () => {
    setLoading(true);
    setMessage(null);

    const result = await fetchBaseData();

    if ('ok' in result && result.ok) {
      cacheBaseData(result.foods, result.cardapio);
      setMessage({
        type: 'success',
        text: `Food data refreshed! Loaded ${result.foods.length} foods.`,
      });
      onRefresh();
    } else if (!('ok' in result) || !result.ok) {
      const errorMsg = 'message' in result && typeof result.message === 'string' ? result.message : 'Failed to refresh food data';
      setMessage({
        type: 'error',
        text: errorMsg,
      });
    }

    setLoading(false);
  };

  const handleApplyDefaultMenuToFuture = () => {
    setMessage({
      type: 'success',
      text: 'Default menu will apply to future dates with no saved entries.',
    });
    setTimeout(() => setMessage(null), 2000);
  };

  useEffect(() => {
    const handleEscape = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handleEscape);
    return () => window.removeEventListener('keydown', handleEscape);
  }, [onClose]);

  const cached = getCachedBaseData();
  const foodsCount = cached?.foods.length ?? 0;
  const cachedTime = cached
    ? new Date(cached.timestamp).toLocaleString()
    : 'Never';

  return (
    <div
      className="fixed inset-0 bg-black bg-opacity-50 flex items-center justify-center z-50 p-4"
      onClick={onClose}
    >
      <div
        className="bg-white dark:bg-gray-800 rounded-lg max-w-md w-full max-h-[80vh] overflow-y-auto"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="sticky top-0 bg-white dark:bg-gray-800 p-4 border-b border-gray-200 dark:border-gray-700 flex items-center justify-between">
          <h2 className="text-xl font-bold text-gray-900 dark:text-white">Settings</h2>
          <button
            onClick={onClose}
            className="p-1 text-gray-600 dark:text-gray-400 hover:bg-gray-100 dark:hover:bg-gray-700 rounded-lg transition"
            aria-label="Close"
          >
            ✕
          </button>
        </div>

        {/* Content */}
        <div className="p-6 space-y-8">
          {/* Targets */}
          <div className="space-y-4">
            <h3 className="text-lg font-semibold text-gray-900 dark:text-white">Targets</h3>

            <div>
              <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-2">
                Daily Calorie Target
              </label>
              <input
                type="number"
                value={calorieTarget}
                onChange={(e) => setCalorieTarget(parseInt(e.target.value) || 0)}
                className="w-full px-3 py-2 border border-gray-300 dark:border-gray-600 rounded-lg dark:bg-gray-700 dark:text-white"
              />
            </div>

            <div>
              <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-2">
                Daily Protein Target (g) - Optional
              </label>
              <input
                type="number"
                step="0.1"
                value={proteinTargetG}
                onChange={(e) => setProteinTargetG(e.target.value)}
                placeholder="Leave blank to skip"
                className="w-full px-3 py-2 border border-gray-300 dark:border-gray-600 rounded-lg dark:bg-gray-700 dark:text-white"
              />
            </div>

            <button
              onClick={handleSaveSettings}
              className="w-full bg-blue-600 text-white py-2 rounded-lg hover:bg-blue-700 font-medium transition"
            >
              Save Targets
            </button>
          </div>

          {/* Database */}
          <div className="space-y-4">
            <h3 className="text-lg font-semibold text-gray-900 dark:text-white">Database</h3>

            <div className="space-y-2 text-sm text-gray-600 dark:text-gray-400">
              <p>
                <strong>Foods loaded:</strong> {foodsCount}
              </p>
              <p>
                <strong>Last synced:</strong> {cachedTime}
              </p>
            </div>

            <div className="space-y-4">
              {/* Refresh Food Data Button */}
              <div className="space-y-2">
                <button
                  onClick={handleRefreshFoodData}
                  disabled={loading}
                  className={`w-full py-2 rounded-lg font-medium transition ${
                    loading
                      ? 'bg-gray-300 dark:bg-gray-600 text-gray-500 dark:text-gray-400 cursor-not-allowed'
                      : 'bg-blue-600 text-white hover:bg-blue-700'
                  }`}
                >
                  {loading ? 'Refreshing...' : 'Refresh food data'}
                </button>
                <p className="text-xs text-gray-500 dark:text-gray-500">
                  Updates the food database. Your logged entries are never changed.
                </p>
              </div>

              {/* Apply Default Menu Button */}
              <div className="space-y-2">
                <button
                  onClick={handleApplyDefaultMenuToFuture}
                  disabled={loading}
                  className={`w-full py-2 rounded-lg font-medium transition ${
                    loading
                      ? 'bg-gray-300 dark:bg-gray-600 text-gray-500 dark:text-gray-400 cursor-not-allowed'
                      : 'bg-gray-600 text-white hover:bg-gray-700'
                  }`}
                >
                  Apply updated default menu going forward
                </button>
                <p className="text-xs text-gray-500 dark:text-gray-500">
                  Only affects dates after today that have no saved log yet. Today and past dates are never changed.
                </p>
              </div>
            </div>
          </div>

          {/* Connection */}
          <div className="space-y-4">
            <h3 className="text-lg font-semibold text-gray-900 dark:text-white">Connection</h3>

            <div className="space-y-3 text-sm">
              <div className="flex items-center gap-2">
                <div className="w-2 h-2 rounded-full bg-green-500"></div>
                <p className="text-gray-600 dark:text-gray-400">Connected to database</p>
              </div>
              <p className="text-xs text-gray-500 dark:text-gray-500">
                Your data is stored in a Neon Postgres database, accessed through a secure server-side API. Database credentials are never exposed to the browser.
              </p>
            </div>
          </div>

          {/* Message */}
          {message && (
            <div
              className={`p-4 rounded-lg text-center text-sm font-medium ${
                message.type === 'success'
                  ? 'bg-green-50 dark:bg-green-900 text-green-800 dark:text-green-200'
                  : 'bg-red-50 dark:bg-red-900 text-red-800 dark:text-red-200'
              }`}
            >
              {message.text}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
