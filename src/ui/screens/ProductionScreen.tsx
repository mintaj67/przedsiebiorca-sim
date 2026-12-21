import { useState, useMemo, useEffect } from 'react';
import { useGameStore } from '../../store/gameStore';
import { useSettingsStore } from '../../store/settingsStore';
import { COMPANY_SIZE_CONFIG } from '../../engine/constants';
import {
  getProductionActivityId,
  getProductionIngredientOffers,
  getProductionRecipes,
  getProductionTools,
  getStoredIngredients,
  getIngredientStockTotal,
  getTotalProductionWorkers,
  getAvailableProductionWorkers,
  getProductionMarketFactors,
  estimateRecipeBatch,
  estimateStoredProducedItem,
  type StoredProducedItemEstimate,
} from '../../engine/productionHelper';
import {
  getActivityName,
  getCompanyActivities,
  getMatchingTradeActivitiesForProduction,
} from '../../engine/activityHelper';
import { getRevenueRange } from '../../engine/tradeHelper';
import { scaleByInflation } from '../../engine/economy';
import { formatMoney, formatMoneyRange } from '../../engine/currency';

interface ProductionScreenProps {
  onNavigateToSell?: () => void;
}

type ProductionTab = 'recipes' | 'supply' | 'warehouse' | 'tools';

interface StockSellDraft {
  item: StoredProducedItemEstimate;
  amount: number;
}

const TIER_BADGES: Record<'simple' | 'medium' | 'advanced', { label: string; className: string }> = {
  simple: {
    label: 'Prosta',
    className: 'bg-emerald-100 text-emerald-900 border-emerald-300',
  },
  medium: {
    label: 'Średnia',
    className: 'bg-amber-100 text-amber-900 border-amber-300',
  },
  advanced: {
    label: 'Zaawansowana',
    className: 'bg-purple-100 text-purple-900 border-purple-300',
  },
};

export function ProductionScreen({ onNavigateToSell }: ProductionScreenProps) {
  const {
    state,
    buyProductionTool,
    buyProductionIngredient,
    runRecipeBatch,
    sellProducedStock,
    rentWarehouse,
    undoLastAction,
  } = useGameStore();

  const debugMode = useSettingsStore(s => s.debugMode);

  const [activeTab, setActiveTab] = useState<ProductionTab>('recipes');
  const [selectedRecipeId, setSelectedRecipeId] = useState<string | null>(null);
  const [selectedToolId, setSelectedToolId] = useState<string>('tool_basic');
  const [selectedOptionals, setSelectedOptionals] = useState<string[]>([]);
  const [workersCount, setWorkersCount] = useState<number>(1);
  const [sellPercentMode, setSellPercentMode] = useState<'all' | 'half' | 'store' | 'custom'>('all');
  const [customSellAmount, setCustomSellAmount] = useState<number>(0);
  const [stockSellDraft, setStockSellDraft] = useState<StockSellDraft | null>(null);

  useEffect(() => {
    setStockSellDraft(null);
  }, [state?.turn]);

  if (!state) return null;

  const prodActivityName = getActivityName(getProductionActivityId(state));
  const companyActivities = getCompanyActivities(state.company);
  const matchingTradeItems = getMatchingTradeActivitiesForProduction(companyActivities);
  const canSelfSell = matchingTradeItems.length > 0 && Boolean(onNavigateToSell);

  const totalWorkers = getTotalProductionWorkers(state);
  const availableWorkers = getAvailableProductionWorkers(state);

  const currentStock = Object.values(state.company.resources || {}).reduce((a, b) => a + b, 0);
  const capacity =
    state.company.warehouseCapacity ||
    COMPANY_SIZE_CONFIG[state.company.size]?.warehouseCapacity ||
    50;
  const freeWarehouseSpace = Math.max(0, capacity - currentStock);
  const isWarehouseFull = freeWarehouseSpace === 0;
  const warehouseRentCost = scaleByInflation(10000, state);

  const marketFactors = useMemo(() => getProductionMarketFactors(state), [state]);
  const marketOffers = useMemo(() => getProductionIngredientOffers(state), [state]);
  const recipes = useMemo(() => getProductionRecipes(state), [state]);
  const tools = useMemo(() => getProductionTools(state), [state]);
  const storedIngredients = useMemo(() => getStoredIngredients(state), [state]);

  const mainOffers = marketOffers.filter(o => o.role === 'main');
  const optionalOffers = marketOffers.filter(o => o.role === 'optional');

  const selectedRecipe = selectedRecipeId
    ? recipes.find(r => r.id === selectedRecipeId) ?? null
    : null;

  const activeTool =
    tools.find(t => t.id === selectedToolId && t.owned) ??
    tools.find(t => t.owned) ??
    tools[0] ??
    null;

  const safeWorkers =
    availableWorkers > 0 ? Math.min(Math.max(1, workersCount), availableWorkers) : 1;

  const allowedOptionalIds = selectedRecipe?.optionalIngredientIds ?? [];
  const activeOptionals = selectedOptionals.filter(id => allowedOptionalIds.includes(id));

  const estimate =
    selectedRecipe && activeTool
      ? estimateRecipeBatch(state, selectedRecipe.id, activeTool.id, safeWorkers, activeOptionals)
      : null;

  const sellNowAmount = useMemo(() => {
    if (!estimate) return 0;
    if (sellPercentMode === 'all') return estimate.outputUnits;
    if (sellPercentMode === 'store') return 0;
    if (sellPercentMode === 'half') return Math.floor(estimate.outputUnits / 2);
    return Math.max(0, Math.min(estimate.outputUnits, Math.floor(customSellAmount)));
  }, [estimate, sellPercentMode, customSellAmount]);

  const toStoreAmount = estimate ? estimate.outputUnits - sellNowAmount : 0;
  const netWarehouseAfter = estimate
    ? currentStock - estimate.totalConsumedStock + toStoreAmount
    : currentStock;
  const canFitInWarehouse = netWarehouseAfter <= capacity;

  const accuracy = state.company.reputation.dokladnoscPrzewidywan ?? 50;
  const seniorAnalysts = state.company.scouts?.seniorAnalyst ?? 0;
  const sellNowRange = estimate
    ? getRevenueRange(Math.round(estimate.estimatedUnitPrice * sellNowAmount), accuracy, seniorAnalysts)
    : null;

  const emp = state.company.employees;
  const hiredWorkers = emp.bezUmowy + emp.zlecenie + emp.uop;
  const hasUopBonus = hiredWorkers > 0 && emp.uop / hiredWorkers >= 0.5;

  const storedProducedItems = Object.entries(state.company.resources || {})
    .filter(([resId, amt]) => resId.startsWith('prod_') && (amt as number) > 0)
    .map(([resId]) => estimateStoredProducedItem(state, resId));

  const totalProducedStock = storedProducedItems.reduce((sum, i) => sum + i.stock, 0);
  const totalIngredientsStock = storedIngredients.reduce((sum, i) => sum + i.stock, 0);
  const pendingProdSales = (state.pendingSales ?? []).filter(s => s.resId.startsWith('prod_'));
  const undoCount = state.undoStack?.length ?? 0;

  const toggleOptional = (optId: string) => {
    setSelectedOptionals(prev =>
      prev.includes(optId) ? prev.filter(id => id !== optId) : [...prev, optId]
    );
  };

  // =========================================================================
  // MODAL: ZBYT HURTOWY Z MAGAZYNU (STYL SELLSCREEN)
  // =========================================================================
  const renderStockSellModal = () => {
    if (!stockSellDraft) return null;

    const { item, amount } = stockSellDraft;
    const totalRange = getRevenueRange(
      Math.round(item.estimatedUnitPrice * amount),
      accuracy,
      seniorAnalysts
    );
    const presets = Array.from(
      new Set([1, 10, Math.max(1, Math.floor(item.stock / 2)), item.stock].filter(n => n >= 1 && n <= item.stock))
    ).sort((a, b) => a - b);

    return (
      <div className="fixed inset-0 z-50 bg-black/60 flex items-center justify-center p-4 overflow-y-auto">
        <div className="bg-white rounded-xl shadow-xl border border-stone-300 max-w-lg w-full p-5 my-8 space-y-4 text-xs">
          <div className="flex justify-between items-start gap-3 border-b border-stone-200 pb-3">
            <div>
              <h2 className="text-lg font-bold text-stone-900">
                🚛 Zbyt hurtowy: {item.label}
              </h2>
              <p className="text-xs text-stone-600">
                Jakość <strong>{item.quality}/10</strong> · Rozliczenie pojawi się w podsumowaniu kolejnego kwartału.
              </p>
            </div>
            <button
              type="button"
              onClick={() => setStockSellDraft(null)}
              className="px-2.5 py-1 rounded border border-stone-300 hover:bg-stone-100 font-bold"
            >
              ✕
            </button>
          </div>

          <div>
            <label className="block text-[10px] uppercase font-bold text-stone-500 mb-1">
              Liczba sztuk (maks. {item.stock})
            </label>
            <input
              type="number"
              min={1}
              max={item.stock}
              value={amount}
              onChange={e =>
                setStockSellDraft(d =>
                  d
                    ? { ...d, amount: Math.max(1, Math.min(d.item.stock, Number(e.target.value) || 1)) }
                    : null
                )
              }
              className="w-full border rounded-lg p-2 font-mono font-bold text-sm"
            />
            {presets.length > 1 && (
              <div className="flex gap-1 mt-1.5">
                {presets.map(n => (
                  <button
                    key={n}
                    type="button"
                    onClick={() => setStockSellDraft(d => (d ? { ...d, amount: n } : null))}
                    className={`flex-1 py-1 rounded border text-[10px] font-semibold ${
                      amount === n
                        ? 'bg-stone-900 text-white border-stone-900'
                        : 'bg-stone-50 text-stone-700 border-stone-300 hover:bg-stone-100'
                    }`}
                  >
                    {n === item.stock ? `Całość (${n})` : `${n}x`}
                  </button>
                ))}
              </div>
            )}
          </div>

          <div className="rounded-lg border border-emerald-300 bg-emerald-50 p-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <div>
              <div className="text-[10px] uppercase font-bold text-emerald-900">
                Orientacyjny przychód
              </div>
              <div className="font-mono font-bold text-base text-emerald-950">
                {formatMoneyRange(totalRange.min, totalRange.max, state)}
              </div>
              <div className="text-[11px] text-emerald-800">
                Za 1 szt.:{' '}
                <strong className="font-mono">
                  {formatMoneyRange(item.unitMinPrice, item.unitMaxPrice, state)}
                </strong>
              </div>
            </div>

            <div className="flex gap-2 shrink-0">
              <button
                type="button"
                onClick={() => setStockSellDraft(null)}
                className="px-3 py-2 rounded-lg border border-stone-300 bg-white text-stone-800 font-semibold hover:bg-stone-100"
              >
                Anuluj
              </button>
              <button
                type="button"
                onClick={() => {
                  sellProducedStock(item.resId, amount);
                  setStockSellDraft(null);
                }}
                className="px-4 py-2 rounded-lg bg-green-700 hover:bg-green-800 text-white font-bold"
              >
                🚛 Potwierdź zbyt
              </button>
            </div>
          </div>
        </div>
      </div>
    );
  };

  // =========================================================================
  // KARTA OFERTY SKŁADNIKA (STYL BUYSCREEN)
  // =========================================================================
  const renderOfferCard = (offer: (typeof marketOffers)[number]) => {
    const boughtThisTurn = state.productionOfferPurchasedThisTurn?.[offer.offerKey] ?? 0;
    const remainingOffer =
      offer.availableStock !== null ? Math.max(0, offer.availableStock - boughtThisTurn) : null;
    const isSoldOut = remainingOffer !== null && remainingOffer <= 0;
    const ownedTotal = getIngredientStockTotal(state, offer.ingredientId);
    const maxByCash = Math.floor(state.company.finances.stanKonta / offer.unitCost);
    const maxBuyable = Math.max(
      0,
      Math.min(
        maxByCash,
        freeWarehouseSpace,
        remainingOffer !== null ? remainingOffer : Number.MAX_SAFE_INTEGER
      )
    );

    const cost1 = offer.unitCost;
    const cost5 = offer.unitCost * 5;
    const cost10 = offer.unitCost * 10;

    return (
      <div
        key={offer.offerKey}
        className={`rounded-xl border p-4 flex flex-col justify-between shadow-sm text-xs ${
          isSoldOut || !offer.meetsRequirements
            ? 'bg-stone-100 border-stone-200 opacity-65'
            : offer.isCompetitor
              ? 'bg-amber-50/40 border-amber-300'
              : offer.role === 'optional'
                ? 'bg-indigo-50/30 border-indigo-200'
                : 'bg-white border-stone-200'
        }`}
      >
        <div>
          <div className="flex flex-wrap items-start justify-between gap-1.5 mb-1.5">
            <span className="font-bold text-stone-900 text-base">{offer.name}</span>
            <div className="flex flex-wrap gap-1 shrink-0">
              {offer.isCompetitor && (
                <span className="text-[10px] font-bold px-1.5 py-0.5 rounded border bg-amber-100 text-amber-800 border-amber-300 uppercase">
                  Konkurencja
                </span>
              )}
              {offer.role === 'optional' && (
                <span className="text-[10px] font-bold px-1.5 py-0.5 rounded border bg-indigo-100 text-indigo-900 border-indigo-300 uppercase">
                  Dodatek
                </span>
              )}
            </div>
          </div>

          <p className="text-xs text-stone-600 mb-3 min-h-[32px]">{offer.desc}</p>

          {/* 3-kolumnowy pasek parametrów jak w BuyScreen */}
          <div className="grid grid-cols-3 gap-2 bg-stone-50 border border-stone-200 rounded-lg p-2.5 mb-3 text-center">
            <div>
              <div className="text-[10px] text-stone-500 uppercase">Jakość</div>
              <div className="font-mono font-bold text-sm text-blue-800">{offer.quality}/10</div>
            </div>
            <div>
              <div className="text-[10px] text-stone-500 uppercase">Magazyn</div>
              <div className="font-mono font-bold text-sm text-stone-900">{ownedTotal} szt.</div>
            </div>
            <div>
              <div className="text-[10px] text-stone-500 uppercase">Cena / szt.</div>
              <div className="font-mono font-bold text-sm text-stone-900">
                {formatMoney(offer.unitCost, state)}
              </div>
            </div>
          </div>

          {remainingOffer !== null && (
            <div className="text-xs font-semibold text-red-800 mb-3">
              {isSoldOut
                ? 'Wyprzedano u tego dostawcy w tej turze.'
                : `Ograniczony zapas: ${remainingOffer} / ${offer.availableStock} szt.`}
            </div>
          )}

          {!offer.meetsRequirements && (
            <div className="text-xs text-red-700 font-semibold bg-red-50 border border-red-200 rounded-lg p-2 mb-3">
              Wymaga: {offer.missingReasons.join(', ')}
            </div>
          )}
        </div>

        {!isSoldOut && offer.meetsRequirements && (
          <div className="space-y-1.5">
            <button
              type="button"
              onClick={() => buyProductionIngredient(offer.offerKey, 1)}
              disabled={maxBuyable < 1}
              className="w-full flex justify-between items-center bg-white hover:bg-stone-100 border border-stone-300 px-3 py-2 rounded-lg transition disabled:opacity-40"
            >
              <span className="font-bold">Kup 1 szt.</span>
              <span className="font-mono font-semibold">{formatMoney(cost1, state)}</span>
            </button>

            <button
              type="button"
              onClick={() => buyProductionIngredient(offer.offerKey, 5)}
              disabled={maxBuyable < 5}
              className="w-full flex justify-between items-center bg-blue-50 hover:bg-blue-100 border border-blue-200 text-blue-950 px-3 py-2 rounded-lg transition disabled:opacity-40"
            >
              <span className="font-bold">Kup 5 szt.</span>
              <span className="font-mono font-bold">{formatMoney(cost5, state)}</span>
            </button>

            <button
              type="button"
              onClick={() => buyProductionIngredient(offer.offerKey, 10)}
              disabled={maxBuyable < 10}
              className="w-full flex justify-between items-center bg-blue-700 hover:bg-blue-800 text-white px-3 py-2 rounded-lg font-semibold transition disabled:opacity-40"
            >
              <span className="font-bold">Kup 10 szt.</span>
              <span className="font-mono font-bold">{formatMoney(cost10, state)}</span>
            </button>
          </div>
        )}
      </div>
    );
  };

  // =========================================================================
  // PASEK KPI (WSPÓLNY DLA WIDOKU GŁÓWNEGO I SZCZEGÓŁÓW RECEPTURY)
  // =========================================================================
  const renderKpiStrip = () => (
    <div className="flex flex-wrap items-center gap-2.5 shrink-0">
      {undoCount > 0 && (
        <button
          type="button"
          onClick={() => undoLastAction()}
          className="px-3 py-2 bg-amber-100 hover:bg-amber-200 border border-amber-400 text-amber-950 rounded-lg text-xs font-bold shadow-sm transition"
        >
          ↩ Cofnij
        </button>
      )}

      <div className="bg-white border border-stone-200 rounded-lg px-3.5 py-2 shadow-sm text-right">
        <div className="text-[10px] text-stone-500 uppercase font-semibold">Wolna załoga</div>
        <div className={`text-sm font-bold font-mono ${availableWorkers === 0 ? 'text-red-600' : 'text-stone-900'}`}>
          {availableWorkers} / {totalWorkers} os.
        </div>
      </div>

      <div className="bg-white border border-stone-200 rounded-lg px-3.5 py-2 shadow-sm text-right">
        <div className="text-[10px] text-stone-500 uppercase font-semibold">Magazyn</div>
        <div className={`text-sm font-bold font-mono ${isWarehouseFull ? 'text-red-600' : 'text-stone-900'}`}>
          {currentStock} / {capacity} szt.
        </div>
      </div>

      <button
        type="button"
        onClick={rentWarehouse}
        disabled={state.company.finances.stanKonta < warehouseRentCost}
        className="bg-stone-900 hover:bg-stone-800 text-white px-3.5 py-2 rounded-lg text-xs font-semibold transition disabled:opacity-40"
      >
        +50 miejsc ({formatMoney(warehouseRentCost, state)})
      </button>
    </div>
  );

  // =========================================================================
  // WIDOK SZCZEGÓŁOWY: KONFIGURACJA WYBRANEJ RECEPTURY (JAK DETAIL W SELL/BUY)
  // =========================================================================
  if (activeTab === 'recipes' && selectedRecipe) {
    const tierBadge = TIER_BADGES[selectedRecipe.tier];

    return (
      <div className="p-4 md:p-6">
        {renderStockSellModal()}

        <div className="flex flex-col lg:flex-row justify-between items-start lg:items-center gap-3 mb-5">
          <button
            type="button"
            onClick={() => setSelectedRecipeId(null)}
            className="text-xs sm:text-sm font-semibold text-stone-700 hover:text-stone-900 bg-white border border-stone-300 px-3.5 py-2 rounded-lg shadow-sm transition"
          >
            ← Powrót do listy receptur ({recipes.length})
          </button>

          {renderKpiStrip()}
        </div>

        {/* Nagłówek receptury */}
        <div className="bg-white rounded-xl shadow-sm border border-stone-200 p-4 mb-5">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <div className="flex flex-wrap items-center gap-2 mb-1">
                <h1 className="text-xl font-bold text-stone-900">{selectedRecipe.name}</h1>
                <span className={`text-[10px] font-bold px-2 py-0.5 rounded border uppercase ${tierBadge.className}`}>
                  {tierBadge.label}
                </span>
                <span
                  className={`text-[10px] font-bold px-2 py-0.5 rounded border ${
                    hasUopBonus
                      ? 'bg-emerald-100 text-emerald-900 border-emerald-300'
                      : 'bg-stone-100 text-stone-600 border-stone-200'
                  }`}
                >
                  {hasUopBonus ? '★ Premia UoP +1 jakość' : 'Min. 50% UoP = +1 jakość'}
                </span>
              </div>
              <p className="text-xs text-stone-600">{selectedRecipe.desc}</p>
            </div>

            <div className="grid grid-cols-3 gap-2 bg-stone-50 border border-stone-200 rounded-lg p-2.5 text-center shrink-0 min-w-[240px]">
              <div>
                <div className="text-[10px] text-stone-500 uppercase">Z magazynu</div>
                <div className={`font-mono font-bold text-sm ${selectedRecipe.maxCraftableByStock > 0 ? 'text-emerald-700' : 'text-red-700'}`}>
                  {selectedRecipe.maxCraftableByStock} szt.
                </div>
              </div>
              <div>
                <div className="text-[10px] text-stone-500 uppercase">Jakość</div>
                <div className="font-mono font-bold text-sm text-blue-800">
                  {estimate ? `${estimate.quality}/10` : '—'}
                </div>
              </div>
              <div>
                <div className="text-[10px] text-stone-500 uppercase">Popyt</div>
                <div className="font-mono font-bold text-sm text-stone-900">
                  {marketFactors.demandScore}%
                </div>
              </div>
            </div>
          </div>

          {/* Wymagane składniki receptury */}
          <div className="mt-3 pt-3 border-t border-stone-100 grid grid-cols-1 sm:grid-cols-3 gap-2 text-xs">
            {selectedRecipe.ingredientDetails.map(d => {
              const ok = d.ownedStock >= d.requiredPerUnit;
              return (
                <div
                  key={d.ingredientId}
                  className={`rounded-lg border px-3 py-2 flex items-center justify-between gap-2 ${
                    ok ? 'bg-emerald-50/50 border-emerald-200' : 'bg-red-50/50 border-red-200'
                  }`}
                >
                  <span className="font-semibold text-stone-800 truncate">{d.name}</span>
                  <span className={`font-mono font-bold shrink-0 ${ok ? 'text-emerald-800' : 'text-red-700'}`}>
                    {d.ownedStock} / {d.requiredPerUnit} szt.
                  </span>
                </div>
              );
            })}
          </div>
        </div>

        {selectedRecipe.maxCraftableByStock === 0 && (
          <div className="bg-amber-50 border border-amber-200 text-amber-950 rounded-lg p-3.5 mb-5 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs sm:text-sm">
            <span>⚠ Brakuje wymaganych składników w magazynie, aby uruchomić tę recepturę.</span>
            <button
              type="button"
              onClick={() => {
                setSelectedRecipeId(null);
                setActiveTab('supply');
              }}
              className="px-3 py-1.5 bg-stone-900 hover:bg-stone-800 text-white rounded-lg text-xs font-bold shrink-0"
            >
              🧱 Przejdź do Zaopatrzenia →
            </button>
          </div>
        )}

        <div className="grid grid-cols-1 lg:grid-cols-3 gap-4 mb-5">
          {/* KOLUMNA 1: MASZYNA I PRACOWNICY */}
          <div className="bg-white rounded-xl border border-stone-200 shadow-sm p-4 space-y-4 text-xs">
            <div>
              <h3 className="font-bold text-sm text-stone-900 mb-2">🔧 Wybór maszyny</h3>
              <div className="space-y-1.5">
                {tools.filter(t => t.owned).map(tool => {
                  const isSel = activeTool?.id === tool.id;
                  return (
                    <button
                      key={tool.id}
                      type="button"
                      onClick={() => setSelectedToolId(tool.id)}
                      className={`w-full text-left p-2.5 rounded-lg border transition flex items-center justify-between gap-2 ${
                        isSel
                          ? 'border-stone-900 bg-stone-900 text-white'
                          : 'border-stone-200 bg-stone-50 hover:bg-stone-100 text-stone-900'
                      }`}
                    >
                      <span className="font-bold truncate">{tool.name}</span>
                      <span className="font-mono text-[11px] shrink-0">
                        {tool.unitsPerWorker}/os. · +{tool.qualityBonus}Q
                      </span>
                    </button>
                  );
                })}
              </div>
              <button
                type="button"
                onClick={() => {
                  setSelectedRecipeId(null);
                  setActiveTab('tools');
                }}
                className="mt-2 text-[11px] font-semibold text-blue-700 hover:underline"
              >
                Kup lepsze maszyny →
              </button>
            </div>

            <div className="pt-3 border-t border-stone-200">
              <div className="flex items-center justify-between mb-2">
                <h3 className="font-bold text-sm text-stone-900">👥 Załoga</h3>
                <span className="font-mono font-bold text-stone-800">
                  {availableWorkers > 0 ? `${safeWorkers} / ${availableWorkers} os.` : '0 os.'}
                </span>
              </div>
              <div className="grid grid-cols-4 gap-1 mb-2">
                <button
                  type="button"
                  disabled={availableWorkers <= 0 || safeWorkers <= 1}
                  onClick={() => setWorkersCount(w => Math.max(1, w - 1))}
                  className="py-1.5 rounded border border-stone-300 bg-white font-bold hover:bg-stone-100 disabled:opacity-40"
                >
                  -1
                </button>
                <button
                  type="button"
                  disabled={availableWorkers <= 0 || safeWorkers >= availableWorkers}
                  onClick={() => setWorkersCount(w => Math.min(availableWorkers, w + 1))}
                  className="py-1.5 rounded border border-stone-300 bg-white font-bold hover:bg-stone-100 disabled:opacity-40"
                >
                  +1
                </button>
                <button
                  type="button"
                  disabled={availableWorkers <= 0}
                  onClick={() => setWorkersCount(Math.max(1, Math.floor(availableWorkers / 2)))}
                  className="py-1.5 rounded border border-stone-300 bg-white font-semibold hover:bg-stone-100 disabled:opacity-40"
                >
                  50%
                </button>
                <button
                  type="button"
                  disabled={availableWorkers <= 0}
                  onClick={() => setWorkersCount(availableWorkers)}
                  className="py-1.5 rounded border border-stone-900 bg-stone-900 text-white font-semibold hover:bg-stone-800 disabled:opacity-40"
                >
                  Max
                </button>
              </div>
              {availableWorkers > 1 && (
                <input
                  type="range"
                  min={1}
                  max={availableWorkers}
                  value={safeWorkers}
                  onChange={e => setWorkersCount(Number(e.target.value))}
                  className="w-full accent-stone-900 cursor-pointer"
                />
              )}
            </div>
          </div>

          {/* KOLUMNA 2: DODATKI OPCJONALNE */}
          <div className="bg-white rounded-xl border border-stone-200 shadow-sm p-4 text-xs">
            <h3 className="font-bold text-sm text-stone-900 mb-1">✨ Dodatki opcjonalne</h3>
            <p className="text-[11px] text-stone-500 mb-3">
              Zużywane z magazynu (1 szt. / szt. wsadu).
            </p>
            <div className="space-y-2">
              {allowedOptionalIds.map(optId => {
                const def = optionalOffers.find(o => o.ingredientId === optId);
                const owned = getIngredientStockTotal(state, optId);
                const isChecked = activeOptionals.includes(optId);
                return (
                  <button
                    key={optId}
                    type="button"
                    disabled={owned <= 0}
                    onClick={() => toggleOptional(optId)}
                    className={`w-full text-left p-2.5 rounded-lg border transition ${
                      isChecked
                        ? 'border-stone-900 bg-indigo-50/70'
                        : owned > 0
                          ? 'border-stone-200 bg-stone-50 hover:bg-stone-100'
                          : 'border-stone-200 bg-stone-50 opacity-50 cursor-not-allowed'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-bold text-stone-900">
                        {isChecked ? '☑ ' : '☐ '}
                        {def?.name ?? optId}
                      </span>
                      <span className="font-mono font-bold text-stone-700 shrink-0">{owned} szt.</span>
                    </div>
                    <div className="text-[11px] text-stone-600 mt-0.5">{def?.desc}</div>
                  </button>
                );
              })}
            </div>
          </div>

          {/* KOLUMNA 3: PODSUMOWANIE I ZATWIERDZENIE */}
          <div className="bg-white rounded-xl border border-stone-200 shadow-sm p-4 flex flex-col justify-between gap-4 text-xs">
            {estimate && (
              <>
                <div className="space-y-3">
                  <h3 className="font-bold text-sm text-stone-900">📊 Podsumowanie partii</h3>

                  <div className="grid grid-cols-2 gap-2 bg-stone-50 border border-stone-200 rounded-lg p-2.5 text-center">
                    <div>
                      <div className="text-[10px] text-stone-500 uppercase">Wielkość partii</div>
                      <div className="font-mono font-bold text-base text-stone-900">
                        {estimate.outputUnits} szt.
                      </div>
                    </div>
                    <div>
                      <div className="text-[10px] text-stone-500 uppercase">Cena / 1 szt.</div>
                      <div className="font-mono font-bold text-sm text-green-800">
                        {formatMoneyRange(estimate.unitMinPrice, estimate.unitMaxPrice, state)}
                      </div>
                    </div>
                  </div>

                  <div>
                    <div className="text-[10px] text-stone-500 uppercase font-semibold mb-1">
                      Przeznaczenie partii:
                    </div>
                    <div className="grid grid-cols-2 gap-1">
                      {(
                        [
                          ['all', 'Zbyj całość'],
                          ['half', 'Po połowie'],
                          ['store', 'Do magazynu'],
                          ['custom', 'Własna ilość'],
                        ] as const
                      ).map(([mode, label]) => (
                        <button
                          key={mode}
                          type="button"
                          onClick={() => {
                            setSellPercentMode(mode);
                            if (mode === 'custom') {
                              setCustomSellAmount(Math.floor(estimate.outputUnits / 2));
                            }
                          }}
                          className={`py-1.5 rounded border text-[11px] font-semibold transition ${
                            sellPercentMode === mode
                              ? 'bg-stone-900 text-white border-stone-900'
                              : 'bg-white text-stone-700 border-stone-300 hover:bg-stone-100'
                          }`}
                        >
                          {label}
                        </button>
                      ))}
                    </div>

                    {sellPercentMode === 'custom' && estimate.outputUnits > 0 && (
                      <div className="flex items-center gap-2 mt-2">
                        <input
                          type="range"
                          min={0}
                          max={estimate.outputUnits}
                          value={sellNowAmount}
                          onChange={e => setCustomSellAmount(Number(e.target.value))}
                          className="flex-1 accent-stone-900"
                        />
                        <span className="font-mono font-bold min-w-[54px] text-right">
                          {sellNowAmount}/{estimate.outputUnits}
                        </span>
                      </div>
                    )}
                  </div>

                  <div className="rounded-lg border border-emerald-200 bg-emerald-50/70 p-2.5 space-y-1">
                    <div className="flex justify-between">
                      <span className="text-stone-600">Zbyt natychmiastowy:</span>
                      <strong>{sellNowAmount} szt.</strong>
                    </div>
                    {sellNowAmount > 0 && sellNowRange && (
                      <div className="flex justify-between">
                        <span className="text-stone-600">Szac. wpływ (nast. tura):</span>
                        <span className="font-mono font-bold text-emerald-800">
                          {formatMoneyRange(sellNowRange.min, sellNowRange.max, state)}
                        </span>
                      </div>
                    )}
                    <div className="flex justify-between">
                      <span className="text-stone-600">Magazyn po partii:</span>
                      <span className={`font-mono font-bold ${canFitInWarehouse ? 'text-stone-800' : 'text-red-700'}`}>
                        {netWarehouseAfter} / {capacity} szt.
                      </span>
                    </div>
                  </div>
                </div>

                <button
                  type="button"
                  disabled={
                    availableWorkers <= 0 ||
                    estimate.outputUnits <= 0 ||
                    !canFitInWarehouse ||
                    !selectedRecipe.meetsRequirements ||
                    !activeTool?.owned
                  }
                  onClick={() => {
                    if (!activeTool) return;
                    runRecipeBatch(
                      selectedRecipe.id,
                      activeTool.id,
                      safeWorkers,
                      activeOptionals,
                      sellNowAmount
                    );
                  }}
                  className="w-full py-2.5 px-4 bg-green-700 hover:bg-green-800 text-white rounded-lg font-bold text-sm transition disabled:opacity-40 disabled:cursor-not-allowed"
                >
                  {availableWorkers <= 0
                    ? 'Brak wolnej załogi'
                    : estimate.outputUnits <= 0
                      ? 'Brak składników w magazynie'
                      : !canFitInWarehouse
                        ? 'Brak miejsca w magazynie'
                        : `⚙️ Produkuj ${estimate.outputUnits} szt.`}
                </button>
              </>
            )}
          </div>
        </div>
      </div>
    );
  }

  // =========================================================================
  // WIDOK GŁÓWNY Z ZAKŁADKAMI (STYL BUYSCREEN / SELLSCREEN)
  // =========================================================================
  return (
    <div className="p-4 md:p-6">
      {renderStockSellModal()}

      {/* NAGŁÓWEK I KPI */}
      <div className="flex flex-col lg:flex-row justify-between items-start lg:items-center mb-5 gap-3">
        <div>
          <h1 className="text-2xl font-bold">🏭 Produkcja — {prodActivityName}</h1>
          <p className="text-sm text-stone-600">
            Kupuj składniki do magazynu, wybieraj receptury i kieruj gotowe partie do zbytu lub magazynu.
          </p>
        </div>

        {renderKpiStrip()}
      </div>

      {/* PASEK DEBUG (WYŁĄCZNIE W TRYBIE DEBUG) */}
      {debugMode && (
        <div className="bg-amber-50 border border-amber-300 text-amber-950 rounded-lg p-3.5 mb-5 text-xs">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="font-bold uppercase">
              🛠 DEBUG · Popyt: {marketFactors.demandLabel} ({marketFactors.demandScore}%) · Mnożnik: ×{marketFactors.combinedMultiplier.toFixed(2)} · Indeks cen: {marketFactors.priceIndex.toFixed(2)}
            </span>
            <span className="font-mono">Inflacja: {marketFactors.inflationRate.toFixed(1)}% r/r</span>
          </div>
        </div>
      )}

      {/* PASEK ZAKŁADEK */}
      <div className="flex flex-wrap items-center justify-between gap-2 mb-5">
        <div className="flex flex-wrap gap-2">
          {(
            [
              ['recipes', `⚙️ Receptury (${recipes.length})`],
              ['supply', `🧱 Zaopatrzenie (${marketOffers.length})`],
              ['warehouse', `📦 Magazyn (${totalProducedStock} wyr. / ${totalIngredientsStock} skł.)`],
              ['tools', `🔧 Maszyny (${tools.filter(t => t.owned).length}/${tools.length})`],
            ] as const
          ).map(([tabId, label]) => (
            <button
              key={tabId}
              type="button"
              onClick={() => {
                setActiveTab(tabId);
                setSelectedRecipeId(null);
              }}
              className={`px-3.5 py-2 rounded-lg text-xs font-bold border transition ${
                activeTab === tabId
                  ? 'bg-stone-900 text-white border-stone-900 shadow-sm'
                  : 'bg-white text-stone-700 border-stone-300 hover:bg-stone-50'
              }`}
            >
              {label}
            </button>
          ))}
        </div>

        {canSelfSell && onNavigateToSell && (
          <button
            type="button"
            onClick={onNavigateToSell}
            className="px-3.5 py-2 bg-green-700 hover:bg-green-800 text-white rounded-lg text-xs font-bold shadow-sm transition shrink-0"
          >
            💰 Sprzedawaj samodzielnie →
          </button>
        )}
      </div>

      {/* ZAKŁADKA 1: RECEPTURY */}
      {activeTab === 'recipes' && (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {recipes.map(recipe => {
            const tierBadge = TIER_BADGES[recipe.tier];
            const preview = activeTool
              ? estimateRecipeBatch(state, recipe.id, activeTool.id, 1, [])
              : null;

            return (
              <button
                key={recipe.id}
                type="button"
                disabled={!recipe.meetsRequirements}
                onClick={() => setSelectedRecipeId(recipe.id)}
                className={`text-left bg-white rounded-xl shadow-sm border p-4 flex flex-col justify-between transition ${
                  !recipe.meetsRequirements
                    ? 'border-stone-200 bg-stone-50 opacity-60 cursor-not-allowed'
                    : recipe.maxCraftableByStock > 0
                      ? 'border-stone-200 hover:border-stone-400 hover:shadow-md hover:-translate-y-0.5'
                      : 'border-amber-200 hover:border-amber-400 hover:shadow-md hover:-translate-y-0.5'
                }`}
              >
                <div>
                  <div className="flex flex-wrap items-start justify-between gap-2 mb-1.5">
                    <h3 className="font-bold text-base text-stone-900">{recipe.name}</h3>
                    <span className={`text-[10px] font-bold px-1.5 py-0.5 rounded border uppercase shrink-0 ${tierBadge.className}`}>
                      {tierBadge.label}
                    </span>
                  </div>

                  <p className="text-xs text-stone-600 mb-3 min-h-[32px]">{recipe.desc}</p>

                  {/* 3-kolumnowy pasek parametrów jak w SellScreen */}
                  <div className="grid grid-cols-3 gap-2 bg-stone-50 border border-stone-200 rounded-lg p-2.5 mb-3 text-center">
                    <div>
                      <div className="text-[10px] text-stone-500 uppercase">Składniki</div>
                      <div className="font-mono font-bold text-sm text-stone-900">
                        {recipe.ingredients.length}
                      </div>
                    </div>
                    <div>
                      <div className="text-[10px] text-stone-500 uppercase">Z magazynu</div>
                      <div className={`font-mono font-bold text-sm ${recipe.maxCraftableByStock > 0 ? 'text-emerald-700' : 'text-red-700'}`}>
                        {recipe.maxCraftableByStock} szt.
                      </div>
                    </div>
                    <div>
                      <div className="text-[10px] text-stone-500 uppercase">Szac. / szt.</div>
                      <div className="font-mono font-bold text-xs text-green-800 leading-5">
                        {preview ? formatMoney(preview.estimatedUnitPrice, state) : '—'}
                      </div>
                    </div>
                  </div>

                  <div className="space-y-1 text-xs mb-3">
                    {recipe.ingredientDetails.map(d => {
                      const ok = d.ownedStock >= d.requiredPerUnit;
                      return (
                        <div key={d.ingredientId} className="flex justify-between gap-2">
                          <span className="text-stone-600 truncate">{d.name}</span>
                          <span className={`font-mono font-bold shrink-0 ${ok ? 'text-emerald-700' : 'text-red-700'}`}>
                            {d.ownedStock}/{d.requiredPerUnit}
                          </span>
                        </div>
                      );
                    })}
                  </div>

                  {!recipe.meetsRequirements && (
                    <div className="text-xs text-red-700 font-semibold mb-2">
                      Wymaga: {recipe.missingReasons.join(', ')}
                    </div>
                  )}
                </div>

                <div className="flex items-center justify-between pt-3 border-t border-stone-100 text-xs">
                  <span className={recipe.maxCraftableByStock > 0 ? 'text-emerald-700 font-semibold' : 'text-amber-700 font-semibold'}>
                    {recipe.maxCraftableByStock > 0 ? '✓ Gotowe do produkcji' : '⚠ Brak składników'}
                  </span>
                  <span className="font-bold text-stone-900">Konfiguruj →</span>
                </div>
              </button>
            );
          })}
        </div>
      )}

      {/* ZAKŁADKA 2: ZAOPATRZENIE (RYNEK SKŁADNIKÓW) */}
      {activeTab === 'supply' && (
        <div className="space-y-6">
          <div>
            <h2 className="text-sm font-bold uppercase tracking-wide text-stone-600 mb-3">
              Składniki główne (oferty w tym kwartale)
            </h2>
            <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
              {mainOffers.map(renderOfferCard)}
            </div>
          </div>

          {optionalOffers.length > 0 && (
            <div>
              <h2 className="text-sm font-bold uppercase tracking-wide text-stone-600 mb-3">
                Dodatki opcjonalne
              </h2>
              <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
                {optionalOffers.map(renderOfferCard)}
              </div>
            </div>
          )}
        </div>
      )}

      {/* ZAKŁADKA 3: MAGAZYN I ZBYT */}
      {activeTab === 'warehouse' && (
        <div className="space-y-6">
          {pendingProdSales.length > 0 && (
            <div className="bg-amber-50 border border-amber-200 rounded-lg p-4">
              <h2 className="text-sm font-bold text-amber-900 mb-2">
                🚚 Zamówienia wysłane do zbytu (rozliczenie w podsumowaniu kwartału)
              </h2>
              <div className="space-y-1.5">
                {pendingProdSales.map(sale => {
                  const fallback = getRevenueRange(sale.estimatedRevenue, accuracy, seniorAnalysts);
                  const minRev = sale.minRevenue ?? fallback.min;
                  const maxRev = sale.maxRevenue ?? fallback.max;
                  return (
                    <div
                      key={sale.id}
                      className="text-xs sm:text-sm bg-white p-2.5 rounded shadow-sm border border-amber-100 flex flex-col sm:flex-row justify-between items-start sm:items-center gap-1"
                    >
                      <span>
                        Zbyt <strong>{sale.amount} szt.</strong>{' '}
                        {sale.productName ? `„${sale.productName}” ` : ''}(Jakość {sale.quality}/10)
                      </span>
                      <span className="font-mono font-bold text-amber-800">
                        Orientacyjnie: {formatMoneyRange(minRev, maxRev, state)}
                      </span>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {/* WYROBY GOTOWE */}
          <div>
            <h2 className="text-sm font-bold uppercase tracking-wide text-stone-600 mb-3">
              Wyroby gotowe ({totalProducedStock} szt.)
            </h2>
            {storedProducedItems.length === 0 ? (
              <div className="text-sm text-stone-500 italic bg-white p-8 rounded-xl text-center border border-dashed border-stone-300">
                Brak wyprodukowanych wyrobów w magazynie.
              </div>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                {storedProducedItems.map(item => (
                  <button
                    key={item.resId}
                    type="button"
                    onClick={() => setStockSellDraft({ item, amount: item.stock })}
                    className="text-left bg-white rounded-xl shadow-sm border border-stone-200 hover:border-stone-400 p-4 flex flex-col justify-between transition hover:shadow-md hover:-translate-y-0.5"
                  >
                    <div>
                      <h3 className="font-bold text-base text-stone-900 mb-2">🏭 {item.label}</h3>
                      <div className="grid grid-cols-3 gap-2 bg-stone-50 border border-stone-200 rounded-lg p-2.5 mb-3 text-center">
                        <div>
                          <div className="text-[10px] text-stone-500 uppercase">Jakość</div>
                          <div className="font-mono font-bold text-sm text-blue-800">{item.quality}/10</div>
                        </div>
                        <div>
                          <div className="text-[10px] text-stone-500 uppercase">Magazyn</div>
                          <div className="font-mono font-bold text-sm text-stone-900">{item.stock} szt.</div>
                        </div>
                        <div>
                          <div className="text-[10px] text-stone-500 uppercase">Cena / szt.</div>
                          <div className="font-mono font-bold text-xs text-green-800 leading-5">
                            {formatMoney(item.estimatedUnitPrice, state)}
                          </div>
                        </div>
                      </div>
                    </div>
                    <div className="flex items-center justify-between pt-3 border-t border-stone-100 text-xs">
                      <span className="text-stone-500">Zbyt hurtowy</span>
                      <span className="font-bold text-stone-900">Zbyj partię →</span>
                    </div>
                  </button>
                ))}
              </div>
            )}
          </div>

          {/* SKŁADNIKI NA STANIE */}
          <div>
            <h2 className="text-sm font-bold uppercase tracking-wide text-stone-600 mb-3">
              Składniki i dodatki na stanie ({totalIngredientsStock} szt.)
            </h2>
            {storedIngredients.length === 0 ? (
              <div className="text-sm text-stone-500 italic bg-white p-6 rounded-xl text-center border border-dashed border-stone-300">
                Brak składników w magazynie. Kup je w zakładce <b>Zaopatrzenie</b>.
              </div>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
                {storedIngredients.map(item => (
                  <div
                    key={item.resId}
                    className="bg-white rounded-xl border border-stone-200 shadow-sm p-3.5 flex items-center justify-between gap-3 text-xs"
                  >
                    <div className="min-w-0">
                      <div className="font-bold text-sm text-stone-900 truncate">{item.name}</div>
                      <div className="text-[11px] text-stone-500 mt-0.5">
                        {item.role === 'optional' ? 'Dodatek' : 'Składnik'} · Jakość{' '}
                        <strong className="font-mono text-blue-800">{item.quality}/10</strong>
                      </div>
                    </div>
                    <div className="font-mono font-bold text-base text-stone-900 shrink-0">
                      {item.stock} szt.
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* ZAKŁADKA 4: MASZYNY I NARZĘDZIA */}
      {activeTab === 'tools' && (
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-4">
          {tools.map(tool => {
            const isSelected = tool.owned && activeTool?.id === tool.id;
            const canBuy =
              !tool.owned &&
              tool.meetsRequirements &&
              state.company.finances.stanKonta >= tool.effectiveCost;

            return (
              <div
                key={tool.id}
                className={`rounded-xl border p-4 flex flex-col justify-between shadow-sm text-xs ${
                  isSelected
                    ? 'bg-amber-50/40 border-stone-900'
                    : tool.owned
                      ? 'bg-white border-stone-200'
                      : 'bg-stone-50 border-dashed border-stone-300'
                }`}
              >
                <div>
                  <div className="flex items-start justify-between gap-2 mb-1.5">
                    <h3 className="font-bold text-base text-stone-900">{tool.name}</h3>
                    {tool.owned && (
                      <span
                        className={`text-[10px] px-1.5 py-0.5 rounded font-bold shrink-0 ${
                          isSelected ? 'bg-stone-900 text-white' : 'bg-emerald-100 text-emerald-900'
                        }`}
                      >
                        {isSelected ? 'AKTYWNA' : 'POSIADANA'}
                      </span>
                    )}
                  </div>
                  <p className="text-xs text-stone-600 mb-3 min-h-[36px]">{tool.desc}</p>

                  <div className="grid grid-cols-2 gap-2 bg-stone-50 border border-stone-200 rounded-lg p-2.5 mb-3 text-center">
                    <div>
                      <div className="text-[10px] text-stone-500 uppercase">Wydajność</div>
                      <div className="font-mono font-bold text-sm text-stone-900">
                        {tool.unitsPerWorker} szt./os.
                      </div>
                    </div>
                    <div>
                      <div className="text-[10px] text-stone-500 uppercase">Jakość</div>
                      <div className="font-mono font-bold text-sm text-blue-800">
                        +{tool.qualityBonus}
                      </div>
                    </div>
                  </div>
                </div>

                {tool.owned ? (
                  <button
                    type="button"
                    onClick={() => setSelectedToolId(tool.id)}
                    className={`w-full py-2 rounded-lg text-xs font-bold transition ${
                      isSelected
                        ? 'bg-stone-900 text-white'
                        : 'bg-stone-100 hover:bg-stone-200 text-stone-800 border border-stone-300'
                    }`}
                  >
                    {isSelected ? '✓ Domyślnie wybrana' : 'Ustaw jako aktywną'}
                  </button>
                ) : (
                  <div>
                    {!tool.meetsRequirements && (
                      <div className="text-[11px] text-red-700 font-semibold mb-2">
                        Wymaga: {tool.missingReasons.join(', ')}
                      </div>
                    )}
                    <button
                      type="button"
                      disabled={!canBuy}
                      onClick={() => {
                        buyProductionTool(tool.id);
                        setSelectedToolId(tool.id);
                      }}
                      className="w-full py-2 rounded-lg text-xs font-bold bg-blue-700 hover:bg-blue-800 text-white transition disabled:opacity-40 disabled:cursor-not-allowed"
                    >
                      Kup ({formatMoney(tool.effectiveCost, state)})
                    </button>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}