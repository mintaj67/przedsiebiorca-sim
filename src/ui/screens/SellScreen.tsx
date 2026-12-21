import { useState, useMemo, useEffect } from 'react';
import { useGameStore } from '../../store/gameStore';
import {
  generateTradeBuyers,
  getRevenueRange,
  getTradeThroughputLimit,
  getRemainingTradeSellLimit,
  getMaxBuyersPerTurn,
  getMaxPriceInquiriesPerTurn,
  getRemainingPriceInquiries,
  getBuyerPriceInquiryKey,
  estimateStoredTradeItem,
  calculateBuyerOfferUnitPrice,
  getSeasonInfo,
} from '../../engine/tradeHelper';
import { evaluateNegotiationFairness } from '../../engine/negotiations';
import { estimateStoredProducedItem } from '../../engine/productionHelper';
import {
  getCompanyActivities,
  canSelfSellProducedGoods,
} from '../../engine/activityHelper';
import { calculateInstallmentPrice } from '../../engine/actions';
import { scaleByInflation } from '../../engine/economy';
import { formatMoney, formatMoneyRange } from '../../engine/currency';
import type {
  InstallmentOption,
  PendingSale,
  TradeBuyer,
  TradeSpecialCategory,
  EmployeeSwapMode,
  SellFraudMethod,
} from '../../engine/types';

const INSTALLMENT_OPTIONS: InstallmentOption[] = [1, 2, 6, 12, 24];
const INSTALLMENT_SHARES = [0, 0.25, 0.5, 0.75, 1];

const SPECIAL_BADGES: Record<TradeSpecialCategory, { label: string; className: string }> = {
  hit_sezonu: {
    label: '🔥 HIT SEZONU',
    className: 'bg-orange-100 text-orange-900 border-orange-300',
  },
  deficytowy: {
    label: '⚠️ DEFICYTOWY',
    className: 'bg-red-100 text-red-900 border-red-300',
  },
  bialy_kruk: {
    label: '💎 BIAŁY KRUK',
    className: 'bg-purple-100 text-purple-900 border-purple-300',
  },
};

interface DirectSaleDraft {
  buyer: TradeBuyer;
  resId: string;
  productName: string;
  specialCategory: TradeSpecialCategory | null;
  maxAmount: number;
  unitPrice: number;
  isPriceRevealed: boolean;
  amount: number;
  installments: InstallmentOption;
}

interface FraudDraft {
  buyer: TradeBuyer;
  resId: string;
  productName: string;
  warehouseStock: number;
  maxAmount: number;
  unitPrice: number;
  amount: number;
  method: SellFraudMethod;
}

interface ActiveNegotiationDraft {
  buyer: TradeBuyer;
  resId: string;
  productName: string;
  specialCategory: TradeSpecialCategory | null;
  maxAmount: number;
  baselineUnitPrice: number;
  amount: number;
  unitPrice: number;
  installmentShare: number;
  installments: InstallmentOption;
  barter: boolean;
  employeeSwap: EmployeeSwapMode;
  equityPercent: number;
  officeItemId: string | null;
}

export function SellScreen() {
  const {
    state,
    askBuyerPrice,
    sellGoods,
    startSellFraud,
    startNegotiation,
    startAuction,
    resolveComplaint,
  } = useGameStore();

  const [selectedResId, setSelectedResId] = useState<string | null>(null);
  const [directDraft, setDirectDraft] = useState<DirectSaleDraft | null>(null);
  const [fraudDraft, setFraudDraft] = useState<FraudDraft | null>(null);
  const [negDraft, setNegDraft] = useState<ActiveNegotiationDraft | null>(null);
  const [auctionQty, setAuctionQty] = useState<number>(1);
  const [auctionReserve, setAuctionReserve] = useState<number>(0);

  useEffect(() => {
    setSelectedResId(null);
    setDirectDraft(null);
    setFraudDraft(null);
    setNegDraft(null);
  }, [state?.turn]);

  const buyers = useMemo(() => {
    if (!state) return [];
    return generateTradeBuyers(state);
  }, [
    state?.seed,
    state?.turn,
    state?.quarter,
    state?.company.reputation,
    state?.company.activity,
    state?.company.activities,
    state?.company.scouts,
    state?.macroStats?.development,
    state?.competitors,
  ]);

  if (!state) return null;

  const accuracy = state.company.reputation.dokladnoscPrzewidywan ?? 50;
  const seniorAnalysts = state.company.scouts?.seniorAnalyst ?? 0;
  const companyActivities = getCompanyActivities(state.company);
  const canSelfSellProduction = canSelfSellProducedGoods(companyActivities);

  const sellLimit = getTradeThroughputLimit(state);
  const soldThisTurn = state.tradeSoldThisTurn ?? 0;
  const remainingSell = getRemainingTradeSellLimit(state);
  const maxBuyers = getMaxBuyersPerTurn(state);
  const maxInquiries = getMaxPriceInquiriesPerTurn(state);
  const remainingInquiries = getRemainingPriceInquiries(state);
  const season = getSeasonInfo(state.quarter);
  const complaintRefundCost = scaleByInflation(5000, state);

  const totalWorkers =
    state.company.employees.bezUmowy +
    state.company.employees.zlecenie +
    state.company.employees.uop;

const allNonRawEntries = Object.entries(state.company.resources || {}).filter(
    ([resId, amount]) =>
      !resId.startsWith('raw_') &&
      !resId.startsWith('ing__') &&
      (amount as number) > 0
  );

  const blockedProducedCount = canSelfSellProduction
    ? 0
    : allNonRawEntries
        .filter(([resId]) => resId.startsWith('prod_'))
        .reduce((sum, [, amt]) => sum + (amt as number), 0);

  const stockEntries = allNonRawEntries.filter(([resId]) => {
    if (resId.startsWith('prod_')) return canSelfSellProduction;
    return true;
  });

  const totalSellableUnits = stockEntries.reduce((sum, [, amt]) => sum + (amt as number), 0);

  const enrichedStock = stockEntries.map(([resId, amount]) => {
    const amt = amount as number;
    const isProduced = resId.startsWith('prod_');

    if (isProduced) {
      const prodInfo = estimateStoredProducedItem(state, resId);
      return {
        resId,
        amt,
        quality: prodInfo.quality,
        marketUnitPrice: prodInfo.retailBaseUnitPrice,
        itemTitle: `🏭 ${prodInfo.label}`,
        demandPercent: null as number | null,
        specialCategory: null as TradeSpecialCategory | null,
      };
    }

    const tradeInfo = estimateStoredTradeItem(state, resId);
    return {
      resId,
      amt,
      quality: tradeInfo.quality,
      marketUnitPrice: tradeInfo.marketUnitPrice,
      itemTitle: tradeInfo.name,
      demandPercent: tradeInfo.demandPercent,
      specialCategory: tradeInfo.specialCategory,
    };
  });

  const selectedItem = selectedResId
    ? enrichedStock.find(item => item.resId === selectedResId) ?? null
    : null;

  const activeNegotiations = (state.pendingNegotiations ?? []).filter(
    n => n.status === 'pending' || n.status === 'accepted' || n.status === 'counter'
  );
  const activeAuctions = (state.pendingAuctions ?? []).filter(
    a => a.status === 'pending' || a.status === 'won'
  );

  const openItemDetail = (resId: string, itemAmt: number, marketUnitPrice: number) => {
    setSelectedResId(resId);
    setAuctionQty(Math.min(itemAmt, Math.max(1, Math.min(10, itemAmt))));
    setAuctionReserve(Math.max(1, Math.round(marketUnitPrice * 1.05)));
  };

  // =========================================================================
  // MODAL 1: SPRZEDAŻ BEZPOŚREDNIA
  // =========================================================================
  const renderDirectSaleModal = () => {
    if (!directDraft) return null;

    const unitWithInst = calculateInstallmentPrice(directDraft.unitPrice, directDraft.installments);
    const totalWithInst = calculateInstallmentPrice(
      Math.round(directDraft.unitPrice * directDraft.amount),
      directDraft.installments
    );
    const unitRange = directDraft.isPriceRevealed
      ? { min: unitWithInst, max: unitWithInst, spreadPercent: 0 }
      : getRevenueRange(unitWithInst, accuracy, seniorAnalysts);
    const totalRange = directDraft.isPriceRevealed
      ? { min: totalWithInst, max: totalWithInst, spreadPercent: 0 }
      : getRevenueRange(totalWithInst, accuracy, seniorAnalysts);

    const presets = Array.from(
      new Set([1, 10, 50, directDraft.maxAmount].filter(n => n >= 1 && n <= directDraft.maxAmount))
    ).sort((a, b) => a - b);

    return (
      <div className="fixed inset-0 z-50 bg-black/60 flex items-center justify-center p-4 overflow-y-auto">
        <div className="bg-white rounded-xl shadow-xl border border-stone-300 max-w-lg w-full p-5 my-8 space-y-4 text-xs">
          <div className="flex justify-between items-start gap-3 border-b border-stone-200 pb-3">
            <div>
              <h2 className="text-lg font-bold text-stone-900">
                💰 Sprzedaż bezpośrednia: {directDraft.buyer.name}
              </h2>
              <p className="text-xs text-stone-600">
                Towar: <strong>{directDraft.productName}</strong> · Rozliczenie pojawi się w podsumowaniu kolejnego kwartału.
              </p>
            </div>
            <button
              type="button"
              onClick={() => setDirectDraft(null)}
              className="px-2.5 py-1 rounded border border-stone-300 hover:bg-stone-100 font-bold"
            >
              ✕
            </button>
          </div>

          {/* Liczba sztuk */}
          <div>
            <label className="block text-[10px] uppercase font-bold text-stone-500 mb-1">
              Liczba sztuk (maks. {directDraft.maxAmount})
            </label>
            <input
              type="number"
              min={1}
              max={directDraft.maxAmount}
              value={directDraft.amount}
              onChange={e =>
                setDirectDraft(d =>
                  d
                    ? { ...d, amount: Math.max(1, Math.min(d.maxAmount, Number(e.target.value) || 1)) }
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
                    onClick={() => setDirectDraft(d => (d ? { ...d, amount: n } : null))}
                    className={`flex-1 py-1 rounded border text-[10px] font-semibold ${
                      directDraft.amount === n
                        ? 'bg-stone-900 text-white border-stone-900'
                        : 'bg-stone-50 text-stone-700 border-stone-300 hover:bg-stone-100'
                    }`}
                  >
                    {n === directDraft.maxAmount && n > 1 && n !== 10 && n !== 50 ? `Maks. (${n})` : `${n}x`}
                  </button>
                ))}
              </div>
            )}
          </div>

          {/* Warunki płatności (raty) */}
          <div className="bg-stone-50 border border-stone-200 rounded-lg p-3 space-y-2">
            <div className="font-bold text-stone-800">Warunki płatności (liczba rat)</div>
            <div className="grid grid-cols-5 gap-1">
              {INSTALLMENT_OPTIONS.map(inst => (
                <button
                  key={inst}
                  type="button"
                  onClick={() => setDirectDraft(d => (d ? { ...d, installments: inst } : null))}
                  className={`py-1.5 rounded border text-[10px] font-semibold ${
                    directDraft.installments === inst
                      ? 'bg-stone-900 text-white border-stone-900'
                      : 'bg-white text-stone-700 border-stone-300 hover:bg-stone-100'
                  }`}
                >
                  {inst === 1 ? '1 (Od razu)' : `${inst}r.`}
                </button>
              ))}
            </div>
            <p className="text-[11px] text-stone-500">
              Rozłożenie na raty podnosi wartość kontraktu (+5% do +20%), ale wpływy są rozłożone w czasie.
            </p>
          </div>

          {/* Podsumowanie wyceny */}
          <div className="rounded-lg border border-emerald-300 bg-emerald-50 p-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <div>
              <div className="text-[10px] uppercase font-bold text-emerald-900">
                {directDraft.isPriceRevealed ? '✓ Uzgodniona wartość' : 'Orientacyjny przychód'}
              </div>
              <div className="font-mono font-bold text-base text-emerald-950">
                {directDraft.isPriceRevealed
                  ? formatMoney(totalWithInst, state)
                  : formatMoneyRange(totalRange.min, totalRange.max, state)}
              </div>
              <div className="text-[11px] text-emerald-800">
                Za 1 szt.:{' '}
                <strong className="font-mono">
                  {directDraft.isPriceRevealed
                    ? formatMoney(unitWithInst, state)
                    : formatMoneyRange(unitRange.min, unitRange.max, state)}
                </strong>
              </div>
            </div>

            <div className="flex gap-2 shrink-0">
              <button
                type="button"
                onClick={() => setDirectDraft(null)}
                className="px-3 py-2 rounded-lg border border-stone-300 bg-white text-stone-800 font-semibold hover:bg-stone-100"
              >
                Anuluj
              </button>
              <button
                type="button"
                onClick={() => {
                  sellGoods(
                    directDraft.buyer,
                    directDraft.resId,
                    directDraft.amount,
                    directDraft.unitPrice,
                    directDraft.installments,
                    directDraft.productName,
                    directDraft.specialCategory
                  );
                  setDirectDraft(null);
                }}
                className="px-4 py-2 rounded-lg bg-green-700 hover:bg-green-800 text-white font-bold"
              >
                💰 Potwierdź sprzedaż
              </button>
            </div>
          </div>
        </div>
      </div>
    );
  };

  // =========================================================================
  // MODAL 2: OSZUSTWO PRZY SPRZEDAŻY
  // =========================================================================
  const renderFraudModal = () => {
    if (!fraudDraft) return null;

    const loot = Math.max(10, Math.round(fraudDraft.unitPrice * fraudDraft.amount));
    const presets = Array.from(
      new Set([1, 10, 50, fraudDraft.maxAmount].filter(n => n >= 1 && n <= fraudDraft.maxAmount))
    ).sort((a, b) => a - b);

    return (
      <div className="fixed inset-0 z-50 bg-black/60 flex items-center justify-center p-4 overflow-y-auto">
        <div className="bg-white rounded-xl shadow-xl border-2 border-red-400 max-w-lg w-full p-5 my-8 space-y-4 text-xs">
          <div className="flex justify-between items-start gap-3 border-b border-red-200 pb-3">
            <div>
              <h2 className="text-lg font-bold text-red-900">
                🚨 OSZUSTWO: {fraudDraft.buyer.name}
              </h2>
              <p className="text-xs text-stone-600">
                Pobierasz zapłatę za <strong>{fraudDraft.productName}</strong> z góry bez wysyłania towaru z magazynu (stan na magazynie: {fraudDraft.warehouseStock} szt.). Reakcja kontrahenta pojawi się w kolejnej turze.
              </p>
            </div>
<button
              type="button"
              onClick={() => setFraudDraft(d => (d ? { ...d, method: 'nothing' } : null))}
              className={`w-full text-left p-3 rounded-lg border-2 transition ${
                fraudDraft.method === 'nothing'
                  ? 'border-red-600 bg-red-50'
                  : 'border-stone-200 bg-white hover:bg-stone-50'
              }`}
            >
              <div className="font-bold text-stone-900">📭 Nic nie wysyłaj</div>
              <div className="text-[11px] text-stone-600 mt-0.5">
                Bierzesz kasę i nic nie pakujesz. Jeśli kontrahent się zorientuje, będziesz musiał się tłumaczyć w Skrzynce.
              </div>
            </button>

            <button
              type="button"
              onClick={() => setFraudDraft(d => (d ? { ...d, method: 'newspapers' } : null))}
              className={`w-full text-left p-3 rounded-lg border-2 transition ${
                fraudDraft.method === 'newspapers'
                  ? 'border-red-600 bg-red-50'
                  : 'border-stone-200 bg-white hover:bg-stone-50'
              }`}
            >
              <div className="font-bold text-stone-900">📰 Wyślij paczkę z pociętymi gazetami</div>
              <div className="text-[11px] text-stone-600 mt-0.5">
                Karton wypchany makulaturą. Jeśli sprawa wyjdzie na jaw, czeka Cię gorąca korespondencja z innymi wymówkami.
              </div>
            </button>

            {state.ceo.inMafia && (
              <button
                type="button"
                onClick={() => setFraudDraft(d => (d ? { ...d, method: 'horse_head' } : null))}
                className={`w-full text-left p-3 rounded-lg border-2 transition ${
                  fraudDraft.method === 'horse_head'
                    ? 'border-red-700 bg-red-100/70'
                    : 'border-amber-300 bg-amber-50/40 hover:bg-amber-50'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="font-bold text-stone-900">🐴 Wyślij głowę konia</span>
                  <span className="text-[10px] bg-red-700 text-white px-1.5 py-0.5 rounded font-bold uppercase">
                    Tylko Mafia
                  </span>
                </div>
                <div className="text-[11px] text-stone-600 mt-0.5">
                  Propozycja nie do zakwestionowania — może uciszyć kontrahenta od razu, ale niesie ryzyko głośnego skandalu.
                </div>
              </button>
            )}
          </div>

          {/* Liczba sztuk na lewej fakturze */}
          <div>
            <label className="block text-[10px] uppercase font-bold text-stone-500 mb-1">
              Deklarowana liczba sztuk (maks. {fraudDraft.maxAmount})
            </label>
            <input
              type="number"
              min={1}
              max={fraudDraft.maxAmount}
              value={fraudDraft.amount}
              onChange={e =>
                setFraudDraft(d =>
                  d
                    ? { ...d, amount: Math.max(1, Math.min(d.maxAmount, Number(e.target.value) || 1)) }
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
                    onClick={() => setFraudDraft(d => (d ? { ...d, amount: n } : null))}
                    className={`flex-1 py-1 rounded border text-[10px] font-semibold ${
                      fraudDraft.amount === n
                        ? 'bg-red-700 text-white border-red-700'
                        : 'bg-stone-50 text-stone-700 border-stone-300 hover:bg-stone-100'
                    }`}
                  >
                    {n === fraudDraft.maxAmount && n > 1 && n !== 10 && n !== 50 ? `Maks. (${n})` : `${n}x`}
                  </button>
                ))}
              </div>
            )}
          </div>

          {/* Wybór metody oszustwa */}
          <div className="space-y-2">
            <div className="font-bold text-stone-800 uppercase text-[10px]">Wybierz sposób:</div>

            <button
              type="button"
              onClick={() => setFraudDraft(d => (d ? { ...d, method: 'nothing' } : null))}
              className={`w-full text-left p-3 rounded-lg border-2 transition ${
                fraudDraft.method === 'nothing'
                  ? 'border-red-600 bg-red-50'
                  : 'border-stone-200 bg-white hover:bg-stone-50'
              }`}
            >
              <div className="font-bold text-stone-900">📭 Nic nie wysyłaj</div>
              <div className="text-[11px] text-stone-600 mt-0.5">
                Bierzesz kasę i nic nie pakujesz. 15% szans, że kontrahent nie ogarnie i oleje; 85% szans, że w kolejnej turze zapyta o paczkę w Skrzynce.
              </div>
            </button>

            <button
              type="button"
              onClick={() => setFraudDraft(d => (d ? { ...d, method: 'newspapers' } : null))}
              className={`w-full text-left p-3 rounded-lg border-2 transition ${
                fraudDraft.method === 'newspapers'
                  ? 'border-red-600 bg-red-50'
                  : 'border-stone-200 bg-white hover:bg-stone-50'
              }`}
            >
              <div className="font-bold text-stone-900">📰 Wyślij paczkę z pociętymi gazetami</div>
              <div className="text-[11px] text-stone-600 mt-0.5">
                Karton wypchany makulaturą. 20% szans, że kontrahent nie zauważy i oleje; 80% szans na gorącą wiadomość w Skrzynce z innymi wymówkami.
              </div>
            </button>

            {state.ceo.inMafia && (
              <button
                type="button"
                onClick={() => setFraudDraft(d => (d ? { ...d, method: 'horse_head' } : null))}
                className={`w-full text-left p-3 rounded-lg border-2 transition ${
                  fraudDraft.method === 'horse_head'
                    ? 'border-red-700 bg-red-100/70'
                    : 'border-amber-300 bg-amber-50/40 hover:bg-amber-50'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="font-bold text-stone-900">🐴 Wyślij głowę konia</span>
                  <span className="text-[10px] bg-red-700 text-white px-1.5 py-0.5 rounded font-bold uppercase">
                    Tylko Mafia
                  </span>
                </div>
                <div className="text-[11px] text-stone-600 mt-0.5">
                  Propozycja nie do zakwestionowania. 80% szans, że przerażony kontrahent natychmiast odpuści (+3 mafia), 20% ryzyka głośnego skandalu.
                </div>
              </button>
            )}
          </div>

          {/* Podsumowanie i potwierdzenie */}
          <div className="rounded-lg border border-red-300 bg-red-50 p-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <div>
              <div className="text-[10px] uppercase font-bold text-red-900">
                Pobrana gotówka (szara strefa)
              </div>
              <div className="font-mono font-bold text-base text-red-950">
                +{formatMoney(loot, state)}
              </div>
              <div className="text-[11px] text-red-800">
                Tej decyzji nie można cofnąć (Undo).
              </div>
            </div>

            <div className="flex gap-2 shrink-0">
              <button
                type="button"
                onClick={() => setFraudDraft(null)}
                className="px-3 py-2 rounded-lg border border-stone-300 bg-white text-stone-800 font-semibold hover:bg-stone-100"
              >
                Anuluj
              </button>
              <button
                type="button"
                onClick={() => {
                  startSellFraud(
                    fraudDraft.buyer,
                    fraudDraft.resId,
                    fraudDraft.amount,
                    fraudDraft.unitPrice,
                    fraudDraft.productName,
                    fraudDraft.method
                  );
                  setFraudDraft(null);
                }}
                className="px-4 py-2 rounded-lg bg-red-600 hover:bg-red-700 text-white font-bold uppercase"
              >
                🚨 Wykonaj
              </button>
            </div>
          </div>
        </div>
      </div>
    );
  };

  // =========================================================================
  // MODAL 3: NEGOCJACJE
  // =========================================================================
  const renderNegotiationModal = () => {
    if (!negDraft) return null;

    const isCompetitor = negDraft.buyer.id.startsWith('comp_');
    const fairness = evaluateNegotiationFairness(
      state,
      negDraft.baselineUnitPrice,
      negDraft.amount,
      {
        unitPrice: negDraft.unitPrice,
        installmentShare: negDraft.installmentShare,
        installments: negDraft.installments,
        barter: negDraft.barter,
        employeeSwap: negDraft.employeeSwap,
        equityPercent: negDraft.equityPercent,
        officeItemId: negDraft.officeItemId,
      }
    );

    const toneClass =
      fairness.chanceTone === 'high'
        ? 'bg-emerald-50 border-emerald-300 text-emerald-900'
        : fairness.chanceTone === 'medium'
          ? 'bg-blue-50 border-blue-300 text-blue-900'
          : fairness.chanceTone === 'risky'
            ? 'bg-amber-50 border-amber-300 text-amber-900'
            : 'bg-red-50 border-red-300 text-red-900';

    const grossTotal = Math.round(negDraft.unitPrice * negDraft.amount);

    return (
      <div className="fixed inset-0 z-50 bg-black/60 flex items-center justify-center p-4 overflow-y-auto">
        <div className="bg-white rounded-xl shadow-xl border border-stone-300 max-w-xl w-full p-5 my-8 space-y-4 text-xs">
          <div className="flex justify-between items-start gap-3 border-b border-stone-200 pb-3">
            <div>
              <h2 className="text-lg font-bold text-stone-900">
                🤝 Negocjacje z: {negDraft.buyer.name}
              </h2>
              <p className="text-xs text-stone-600">
                Towar: <strong>{negDraft.productName}</strong> · Odpowiedź przyjdzie w Skrzynce odbiorczej w następnej turze. Towar nie jest blokowany — możesz rozmawiać z wieloma kupcami naraz.
              </p>
            </div>
            <button
              type="button"
              onClick={() => setNegDraft(null)}
              className="px-2.5 py-1 rounded border border-stone-300 hover:bg-stone-100 font-bold"
            >
              ✕
            </button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-[10px] uppercase font-bold text-stone-500 mb-1">
                Liczba sztuk (maks. {negDraft.maxAmount})
              </label>
              <input
                type="number"
                min={1}
                max={negDraft.maxAmount}
                value={negDraft.amount}
                onChange={e =>
                  setNegDraft(d =>
                    d
                      ? { ...d, amount: Math.max(1, Math.min(d.maxAmount, Number(e.target.value) || 1)) }
                      : null
                  )
                }
                className="w-full border rounded-lg p-2 font-mono font-bold text-sm"
              />
            </div>

            <div>
              <label className="block text-[10px] uppercase font-bold text-stone-500 mb-1">
                Proponowana cena / 1 szt. (bazowa: {formatMoney(negDraft.baselineUnitPrice, state)})
              </label>
              <input
                type="number"
                min={1}
                value={negDraft.unitPrice}
                onChange={e =>
                  setNegDraft(d => (d ? { ...d, unitPrice: Math.max(1, Number(e.target.value) || 1) } : null))
                }
                className="w-full border rounded-lg p-2 font-mono font-bold text-sm"
              />
              <div className="flex gap-1 mt-1.5">
                {[0.95, 1.1, 1.25, 1.4].map(mult => (
                  <button
                    key={mult}
                    type="button"
                    onClick={() =>
                      setNegDraft(d =>
                        d ? { ...d, unitPrice: Math.max(1, Math.round(d.baselineUnitPrice * mult)) } : null
                      )
                    }
                    className="flex-1 py-0.5 rounded border border-stone-300 bg-stone-50 hover:bg-stone-100 text-[10px] font-semibold"
                  >
                    {mult < 1 ? '-5%' : `+${Math.round((mult - 1) * 100)}%`}
                  </button>
                ))}
              </div>
            </div>
          </div>

          <div className="bg-stone-50 border border-stone-200 rounded-lg p-3 space-y-2">
            <div className="font-bold text-stone-800">Spłata w ratach (część lub całość)</div>
            <div className="grid grid-cols-5 gap-1">
              {INSTALLMENT_SHARES.map(share => (
                <button
                  key={share}
                  type="button"
                  onClick={() =>
                    setNegDraft(d =>
                      d
                        ? {
                            ...d,
                            installmentShare: share,
                            installments: share === 0 ? 1 : d.installments === 1 ? 6 : d.installments,
                          }
                        : null
                    )
                  }
                  className={`py-1 rounded border text-[10px] font-semibold ${
                    negDraft.installmentShare === share
                      ? 'bg-stone-900 text-white border-stone-900'
                      : 'bg-white text-stone-700 border-stone-300 hover:bg-stone-100'
                  }`}
                >
                  {share === 0 ? 'Od razu' : `${Math.round(share * 100)}% raty`}
                </button>
              ))}
            </div>
            {negDraft.installmentShare > 0 && (
              <div className="grid grid-cols-4 gap-1 pt-1">
                {([2, 6, 12, 24] as InstallmentOption[]).map(inst => (
                  <button
                    key={inst}
                    type="button"
                    onClick={() => setNegDraft(d => (d ? { ...d, installments: inst } : null))}
                    className={`py-1 rounded border text-[10px] font-semibold ${
                      negDraft.installments === inst
                        ? 'bg-blue-700 text-white border-blue-700'
                        : 'bg-white text-stone-700 border-stone-300 hover:bg-stone-100'
                    }`}
                  >
                    {inst} raty
                  </button>
                ))}
              </div>
            )}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <label className="flex items-start gap-2 bg-stone-50 border border-stone-200 rounded-lg p-2.5 cursor-pointer">
              <input
                type="checkbox"
                checked={negDraft.barter}
                onChange={e => setNegDraft(d => (d ? { ...d, barter: e.target.checked } : null))}
                className="mt-0.5"
              />
              <span>
                <strong className="block text-stone-900">🔄 Barter (30% w towarze)</strong>
                <span className="text-[11px] text-stone-500">
                  Część płatności dostajesz towarem do magazynu — kupiec chętniej akceptuje wyższą cenę.
                </span>
              </span>
            </label>

            <div className="bg-stone-50 border border-stone-200 rounded-lg p-2.5">
              <label className="block font-bold text-stone-900 mb-1">👥 Wymiana pracowników</label>
              <select
                value={negDraft.employeeSwap}
                onChange={e =>
                  setNegDraft(d =>
                    d ? { ...d, employeeSwap: e.target.value as EmployeeSwapMode } : null
                  )
                }
                className="w-full border rounded p-1.5 text-xs"
              >
                <option value="none">Bez wymiany kadry</option>
                <option value="take_worker">Przejmij +1 pracownika (zlecenie) w rozliczeniu</option>
                {totalWorkers > 0 && (
                  <option value="give_worker">Przekaż 1 pracownika (podbija cenę)</option>
                )}
              </select>
            </div>

            <div className="bg-stone-50 border border-stone-200 rounded-lg p-2.5">
              <label className="block font-bold text-stone-900 mb-1">📊 Procent udziałów</label>
              {isCompetitor ? (
                <select
                  value={negDraft.equityPercent}
                  onChange={e =>
                    setNegDraft(d => (d ? { ...d, equityPercent: Number(e.target.value) || 0 } : null))
                  }
                  className="w-full border rounded p-1.5 text-xs"
                >
                  <option value={0}>Bez udziałów (0%)</option>
                  <option value={2}>Dorzuć 2% udziałów firmy</option>
                  <option value={5}>Dorzuć 5% udziałów firmy</option>
                </select>
              ) : (
                <div className="text-[11px] text-stone-500 italic">
                  Dostępne tylko w negocjacjach ze spółkami konkurencyjnymi.
                </div>
              )}
            </div>

            <div className="bg-stone-50 border border-stone-200 rounded-lg p-2.5">
              <label className="block font-bold text-stone-900 mb-1">🪑 Przedmiot z biura</label>
              {state.company.inventory.length > 0 ? (
                <select
                  value={negDraft.officeItemId ?? ''}
                  onChange={e =>
                    setNegDraft(d => (d ? { ...d, officeItemId: e.target.value || null } : null))
                  }
                  className="w-full border rounded p-1.5 text-xs"
                >
                  <option value="">Bez przedmiotu</option>
                  {state.company.inventory.map(itemId => (
                    <option key={itemId} value={itemId}>
                      Dorzuć: {itemId}
                    </option>
                  ))}
                </select>
              ) : (
                <div className="text-[11px] text-stone-500 italic">Brak przedmiotów w biurze.</div>
              )}
            </div>
          </div>

          <div className={`rounded-lg border p-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2 ${toneClass}`}>
            <div>
              <div className="font-bold">{fairness.chanceLabel}</div>
              <div className="text-[11px]">
                Wartość oferty: <strong className="font-mono">{formatMoney(grossTotal, state)}</strong> ({negDraft.amount} szt. × {formatMoney(negDraft.unitPrice, state)})
              </div>
            </div>
            <div className="flex gap-2 shrink-0">
              <button
                type="button"
                onClick={() => setNegDraft(null)}
                className="px-3 py-2 rounded-lg border border-stone-300 bg-white text-stone-800 font-semibold hover:bg-stone-100"
              >
                Anuluj
              </button>
              <button
                type="button"
                onClick={() => {
                  startNegotiation({
                    buyer: negDraft.buyer,
                    resId: negDraft.resId,
                    amount: negDraft.amount,
                    baselineUnitPrice: negDraft.baselineUnitPrice,
                    productName: negDraft.productName,
                    specialCategory: negDraft.specialCategory,
                    terms: {
                      unitPrice: negDraft.unitPrice,
                      installmentShare: negDraft.installmentShare,
                      installments: negDraft.installments,
                      barter: negDraft.barter,
                      employeeSwap: negDraft.employeeSwap,
                      equityPercent: negDraft.equityPercent,
                      officeItemId: negDraft.officeItemId,
                    },
                  });
                  setNegDraft(null);
                }}
                className="px-4 py-2 rounded-lg bg-stone-900 hover:bg-stone-800 text-white font-bold"
              >
                📨 Wyślij ofertę
              </button>
            </div>
          </div>
        </div>
      </div>
    );
  };

  // =========================================================================
  // WIDOK 2: OFERTY POTENCJALNYCH KUPCÓW DLA WYBRANEGO TOWARU
  // =========================================================================
  if (selectedItem) {
    const badge = selectedItem.specialCategory ? SPECIAL_BADGES[selectedItem.specialCategory] : null;
    const maxForItem = Math.min(selectedItem.amt, remainingSell);
    const acceptingBuyers = buyers.filter(
      b => selectedItem.quality >= (b.req?.minQuality ?? 1)
    );
    const itemHasAuction = activeAuctions.some(a => a.resId === selectedItem.resId);

    return (
      <div className="p-4 md:p-6">
        {renderDirectSaleModal()}
        {renderFraudModal()}
        {renderNegotiationModal()}

        <div className="flex flex-col lg:flex-row justify-between items-start lg:items-center gap-3 mb-5">
          <button
            type="button"
            onClick={() => setSelectedResId(null)}
            className="text-xs sm:text-sm font-semibold text-stone-700 hover:text-stone-900 bg-white border border-stone-300 px-3.5 py-2 rounded-lg shadow-sm transition"
          >
            ← Powrót do towarów w magazynie ({enrichedStock.length})
          </button>

          <div className="flex flex-wrap items-center gap-2.5 shrink-0">
            <div className="bg-white border border-stone-200 rounded-lg px-3.5 py-2 shadow-sm text-right">
              <div className="text-[10px] text-stone-500 uppercase font-semibold">Zapytania o cenę</div>
              <div
                className={`text-sm font-bold font-mono ${
                  remainingInquiries === 0 ? 'text-amber-700' : 'text-stone-900'
                }`}
              >
                {remainingInquiries} / {maxInquiries}
              </div>
            </div>

            <div className="bg-white border border-stone-200 rounded-lg px-3.5 py-2 shadow-sm text-right">
              <div className="text-[10px] text-stone-500 uppercase font-semibold">Kupcy / kw.</div>
              <div className="text-sm font-bold font-mono text-stone-900">
                {acceptingBuyers.length} / {buyers.length} zainteresowanych
              </div>
            </div>

            <div className="bg-white border border-stone-200 rounded-lg px-3.5 py-2 shadow-sm text-right">
              <div className="text-[10px] text-stone-500 uppercase font-semibold">Limit sprzedaży / kw.</div>
              <div className={`text-sm font-bold font-mono ${remainingSell === 0 ? 'text-red-600' : 'text-stone-900'}`}>
                {soldThisTurn} / {sellLimit} szt.
              </div>
            </div>
          </div>
        </div>

        {/* Nagłówek wybranego towaru */}
        <div
          className={`bg-white rounded-xl shadow-sm border p-4 mb-5 ${
            selectedItem.specialCategory === 'bialy_kruk'
              ? 'border-purple-300 bg-purple-50/30'
              : 'border-stone-200'
          }`}
        >
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <div className="flex flex-wrap items-center gap-2 mb-1">
                <h1 className="text-xl font-bold text-stone-900">{selectedItem.itemTitle}</h1>
                {badge && (
                  <span className={`text-[10px] font-bold px-2 py-0.5 rounded border ${badge.className}`}>
                    {badge.label}
                  </span>
                )}
              </div>
              <p className="text-xs text-stone-600">
                Wybierz kupca poniżej — możesz zapytać o cenę, sprzedać bezpośrednio, wysłać negocjacje, spróbować oszustwa albo wystawić towar na licytację.
              </p>
            </div>

            <div className="grid grid-cols-3 gap-2 bg-stone-50 border border-stone-200 rounded-lg p-2.5 text-center shrink-0 min-w-[230px]">
              <div>
                <div className="text-[10px] text-stone-500 uppercase">Jakość</div>
                <div className="font-mono font-bold text-sm text-blue-800">{selectedItem.quality}/10</div>
              </div>
              <div>
                <div className="text-[10px] text-stone-500 uppercase">W magazynie</div>
                <div className="font-mono font-bold text-sm text-stone-900">{selectedItem.amt} szt.</div>
              </div>
              <div>
                <div className="text-[10px] text-stone-500 uppercase">Popyt</div>
                <div
                  className={`font-mono font-bold text-sm ${
                    selectedItem.demandPercent === null
                      ? 'text-stone-500'
                      : selectedItem.demandPercent >= 120
                        ? 'text-emerald-700'
                        : selectedItem.demandPercent <= 85
                          ? 'text-red-700'
                          : 'text-stone-800'
                  }`}
                >
                  {selectedItem.demandPercent !== null ? `${selectedItem.demandPercent}%` : '—'}
                </div>
              </div>
            </div>
          </div>
        </div>

        {/* PANEL LICYTACJI (gdy jest min. 2 chętnych kupców) */}
        {acceptingBuyers.length >= 2 && (
          <div className="bg-indigo-50 border border-indigo-200 rounded-xl p-4 mb-5 text-xs">
            <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
              <div>
                <div className="font-bold text-sm text-indigo-950">
                  🔨 Licytacja między kupcami ({acceptingBuyers.length} zainteresowanych)
                </div>
                <p className="text-indigo-900 mt-0.5">
                  Wystaw partię na licytację — kupcy będą się nawzajem przebijać, a wynik dostaniesz w Skrzynce w następnej turze.
                </p>
              </div>

              {itemHasAuction ? (
                <div className="px-3 py-2 rounded-lg bg-indigo-100 border border-indigo-300 text-indigo-950 font-bold shrink-0">
                  ✓ Licytacja tego towaru jest już w toku (wynik w Skrzynce)
                </div>
              ) : (
                <div className="flex flex-wrap items-end gap-2 shrink-0">
                  <div>
                    <label className="block text-[10px] font-bold uppercase text-indigo-900 mb-0.5">
                      Sztuk
                    </label>
                    <input
                      type="number"
                      min={1}
                      max={selectedItem.amt}
                      value={auctionQty}
                      onChange={e =>
                        setAuctionQty(Math.max(1, Math.min(selectedItem.amt, Number(e.target.value) || 1)))
                      }
                      className="w-20 border rounded p-1.5 font-mono font-bold text-xs"
                    />
                  </div>
                  <div>
                    <label className="block text-[10px] font-bold uppercase text-indigo-900 mb-0.5">
                      Cena min. / szt.
                    </label>
                    <input
                      type="number"
                      min={1}
                      value={auctionReserve}
                      onChange={e => setAuctionReserve(Math.max(1, Number(e.target.value) || 1))}
                      className="w-28 border rounded p-1.5 font-mono font-bold text-xs"
                    />
                  </div>
                  <button
                    type="button"
                    onClick={() =>
                      startAuction({
                        resId: selectedItem.resId,
                        amount: auctionQty,
                        reserveUnitPrice: auctionReserve,
                        productName: selectedItem.itemTitle,
                        specialCategory: selectedItem.specialCategory,
                        participants: acceptingBuyers.map(buyer => ({
                          buyer,
                          baselineUnitPrice: calculateBuyerOfferUnitPrice(
                            selectedItem.marketUnitPrice,
                            buyer,
                            selectedItem.quality
                          ),
                        })),
                      })
                    }
                    className="px-4 py-2 rounded-lg bg-indigo-700 hover:bg-indigo-800 text-white font-bold transition"
                  >
                    🔨 Wystaw na licytację
                  </button>
                </div>
              )}
            </div>
          </div>
        )}

        {remainingSell === 0 && (
          <div className="bg-amber-50 border border-amber-200 text-amber-950 rounded-lg p-3.5 mb-5 text-xs sm:text-sm">
            ⚠ Wykorzystałeś całą przepustowość sprzedażową na ten kwartał ({sellLimit} szt.).
          </div>
        )}

        {/* Karty potencjalnych kupców (bez inline ilości i rat) */}
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
          {buyers.map((buy) => {
            const isCompetitor = buy.id.startsWith('comp_');
            const minReqQuality = buy.req?.minQuality ?? 1;
            const isRefused = selectedItem.quality < minReqQuality;

            const offeredUnitPrice = calculateBuyerOfferUnitPrice(
              selectedItem.marketUnitPrice,
              buy,
              selectedItem.quality
            );

            const inquiryKey = getBuyerPriceInquiryKey(buy.id, selectedItem.resId);
            const revealedUnitPrice = state.revealedBuyerPrices?.[inquiryKey];
            const isPriceRevealed = typeof revealedUnitPrice === 'number';
            const effectiveUnitPrice = isPriceRevealed ? revealedUnitPrice : offeredUnitPrice;

            const unitRange = isPriceRevealed
              ? { min: effectiveUnitPrice, max: effectiveUnitPrice, spreadPercent: 0 }
              : getRevenueRange(effectiveUnitPrice, accuracy, seniorAnalysts);

            const fraudKey = `sell__${buy.id}__${selectedItem.resId}`;
            const fraudStatus = state.fraudAttemptedThisTurn?.[fraudKey];
            const alreadyNegotiating = activeNegotiations.some(
              n => n.buyerId === buy.id && n.resId === selectedItem.resId
            );

            return (
              <div
                key={buy.id}
                className={`rounded-xl border p-4 flex flex-col justify-between shadow-sm text-xs ${
                  isRefused
                    ? 'bg-red-50/40 border-red-200 opacity-75'
                    : isCompetitor
                      ? 'bg-amber-50/20 border-amber-300'
                      : 'bg-white border-stone-200'
                }`}
              >
                <div>
                  <div className="flex justify-between items-start gap-2 mb-1.5">
                    <h3 className="font-bold text-base text-stone-900">{buy.name}</h3>
                    <div className="flex flex-wrap gap-1 justify-end shrink-0">
                      {isCompetitor && (
                        <span className="text-[10px] bg-amber-100 text-amber-800 border border-amber-300 px-1.5 py-0.5 rounded font-bold uppercase">
                          Konkurencja
                        </span>
                      )}
                      {isRefused && (
                        <span className="text-[10px] text-red-700 font-bold uppercase bg-red-100 px-1.5 py-0.5 rounded">
                          Odrzuca jakość
                        </span>
                      )}
                    </div>
                  </div>

                  <p className="text-xs text-stone-600 mb-3 min-h-[32px]">{buy.desc}</p>

                  <div className="bg-stone-50 border border-stone-200 rounded-lg p-2.5 mb-3 space-y-1">
                    {buy.minQualityDesc && (
                      <div className="flex justify-between gap-2">
                        <span className="text-stone-500">Wymagania:</span>
                        <span className="font-semibold text-stone-800 text-right">{buy.minQualityDesc}</span>
                      </div>
                    )}
                    {buy.priceTierDesc && (
                      <div className="flex justify-between gap-2">
                        <span className="text-stone-500">Stawki:</span>
                        <span className="font-semibold text-stone-800 text-right">{buy.priceTierDesc}</span>
                      </div>
                    )}
                    {buy.complaints && (
                      <div className="text-[11px] text-red-600 italic pt-0.5">
                        ⚠ Ryzyko reklamacji przy niskiej jakości towaru.
                      </div>
                    )}
                  </div>
                </div>

                {isRefused ? (
                  <div className="text-xs text-red-700 italic bg-red-50 border border-red-200 rounded-lg p-2.5">
                    Ten kupiec nie skupuje towaru tej klasy jakościowej.
                  </div>
                ) : (
                  <div className="space-y-3">
                    {/* Oferta cenowa za 1 szt. */}
                    <div
                      className={`rounded-lg border p-2.5 ${
                        isPriceRevealed
                          ? 'bg-emerald-50 border-emerald-300'
                          : 'bg-stone-50 border-stone-200'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2 mb-1">
                        <span className="text-[10px] uppercase font-semibold text-stone-500">
                          {isPriceRevealed ? '✓ Konkretna oferta / 1 szt.' : 'Orientacyjnie / 1 szt.'}
                        </span>
                        {!isPriceRevealed && (
                          <span className="text-[10px] font-mono text-stone-500">
                            ±{unitRange.spreadPercent}%
                          </span>
                        )}
                      </div>
                      <div className="font-mono font-bold text-sm text-green-800">
                        {isPriceRevealed
                          ? formatMoney(effectiveUnitPrice, state)
                          : formatMoneyRange(unitRange.min, unitRange.max, state)}
                      </div>
                    </div>

                    {/* 4 czyste akcje */}
                    <div className="space-y-1.5">
                      <button
                        type="button"
                        onClick={() => askBuyerPrice(buy, selectedItem.resId, offeredUnitPrice)}
                        disabled={isPriceRevealed || remainingInquiries <= 0}
                        className="w-full py-1.5 px-3 rounded-lg border border-blue-300 bg-blue-50 hover:bg-blue-100 text-blue-900 font-semibold transition disabled:opacity-45"
                      >
                        {isPriceRevealed
                          ? '✓ Dokładna cena znana'
                          : `🔍 Zapytaj o cenę (${remainingInquiries}/${maxInquiries})`}
                      </button>

                      <button
                        type="button"
                        onClick={() =>
                          setDirectDraft({
                            buyer: buy,
                            resId: selectedItem.resId,
                            productName: selectedItem.itemTitle,
                            specialCategory: selectedItem.specialCategory,
                            maxAmount: maxForItem,
                            unitPrice: effectiveUnitPrice,
                            isPriceRevealed,
                            amount: Math.min(maxForItem, 1),
                            installments: 1,
                          })
                        }
                        disabled={maxForItem < 1}
                        className="w-full py-2 px-3 rounded-lg bg-green-700 hover:bg-green-800 text-white font-bold transition disabled:opacity-40"
                      >
                        💰 Sprzedaż bezpośrednia
                      </button>

                      {alreadyNegotiating ? (
                        <div className="text-center py-1.5 px-2 rounded-lg border border-blue-300 bg-blue-50 text-blue-900 font-bold text-[11px]">
                          🤝 Negocjacje w toku (sprawdź Skrzynkę w nast. turze)
                        </div>
                      ) : (
                        <button
                          type="button"
                          onClick={() =>
                            setNegDraft({
                              buyer: buy,
                              resId: selectedItem.resId,
                              productName: selectedItem.itemTitle,
                              specialCategory: selectedItem.specialCategory,
                              maxAmount: selectedItem.amt,
                              baselineUnitPrice: effectiveUnitPrice,
                              amount: Math.min(selectedItem.amt, Math.max(1, Math.min(10, selectedItem.amt))),
                              unitPrice: Math.max(1, Math.round(effectiveUnitPrice * 1.15)),
                              installmentShare: 0,
                              installments: 1,
                              barter: false,
                              employeeSwap: 'none',
                              equityPercent: 0,
                              officeItemId: null,
                            })
                          }
                          className="w-full py-1.5 px-3 rounded-lg border border-amber-400 bg-amber-50 hover:bg-amber-100 text-amber-950 font-bold transition"
                        >
                          🤝 Negocjuj warunki
                        </button>
                      )}

                      {fraudStatus ? (
                        <div className="text-center py-1.5 px-2 rounded-lg border border-amber-300 bg-amber-50 text-amber-950 text-[11px] font-bold">
                          🎭 Oszustwo wysłane (reakcja w nast. turze)
                        </div>
                      ) : (
                        <button
                          type="button"
                          onClick={() =>
                            setFraudDraft({
                              buyer: buy,
                              resId: selectedItem.resId,
                              productName: selectedItem.itemTitle,
                              warehouseStock: selectedItem.amt,
                              maxAmount: remainingSell,
                              unitPrice: effectiveUnitPrice,
                              amount: Math.min(remainingSell, Math.max(1, Math.min(selectedItem.amt, 10))),
                              method: 'nothing',
                            })
                          }
                          disabled={remainingSell < 1}
                          className="w-full py-2 px-3 rounded-lg bg-red-600 hover:bg-red-700 text-white font-bold uppercase tracking-wide transition disabled:opacity-40"
                        >
                          🚨 OSZUSTWO
                        </button>
                      )}
                    </div>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </div>
    );
  }

  // =========================================================================
  // WIDOK 1: LISTA TOWARÓW W MAGAZYNIE
  // =========================================================================
  return (
    <div className="p-4 md:p-6">
      <div className="flex flex-col lg:flex-row justify-between items-start lg:items-center mb-6 gap-3">
        <div>
          <h1 className="text-2xl font-bold">
            💰 Sprzedawaj {canSelfSellProduction ? 'Towar i Wyroby Własne' : 'Towar'} (Magazyn)
          </h1>
          <p className="text-sm text-stone-600">
            Kliknij towar w magazynie, aby zobaczyć oferty potencjalnych kupców ({buyers.length} w tej turze, limit: {maxBuyers}).
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 shrink-0">
          <div className="bg-white border border-stone-200 rounded-lg px-3.5 py-2 shadow-sm text-right">
            <div className="text-[10px] text-stone-500 uppercase font-semibold">Kupcy / kw.</div>
            <div className="text-base font-bold font-mono text-stone-900">
              {buyers.length} / {maxBuyers}
            </div>
          </div>

          <div className="bg-white border border-stone-200 rounded-lg px-3.5 py-2 shadow-sm text-right">
            <div className="text-[10px] text-stone-500 uppercase font-semibold">Zapytania o cenę</div>
            <div className="text-base font-bold font-mono text-stone-900">
              {remainingInquiries} / {maxInquiries}
            </div>
          </div>

          <div className="bg-white border border-stone-200 rounded-lg px-3.5 py-2 shadow-sm text-right">
            <div className="text-[10px] text-stone-500 uppercase font-semibold">Pora roku</div>
            <div className="text-base font-bold text-stone-900">
              {season.icon} {season.name}
            </div>
          </div>

          <div className="bg-white border border-stone-200 rounded-lg px-3.5 py-2 shadow-sm text-right">
            <div className="text-[10px] text-stone-500 uppercase font-semibold">Limit sprzedaży / kw.</div>
            <div className={`text-base font-bold font-mono ${remainingSell === 0 ? 'text-red-600' : 'text-stone-900'}`}>
              {soldThisTurn} / {sellLimit} szt.
            </div>
          </div>
        </div>
      </div>

      {/* REKLAMACJE DO ROZPATRZENIA */}
      {state.pendingComplaints?.length > 0 && (
        <div className="bg-red-50 border border-red-300 rounded-lg p-4 mb-6">
          <h2 className="text-sm font-bold text-red-900 mb-2">
            📋 Reklamacje od kontrahentów ({state.pendingComplaints.length})
          </h2>
          <div className="space-y-2">
            {state.pendingComplaints.map((comp) => (
              <div
                key={comp.id}
                className="bg-white border border-red-200 rounded p-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs"
              >
                <div>
                  <strong>{comp.buyerName}</strong> reklamuje towar <strong>„{comp.itemName}”</strong>.
                  <span className="text-stone-500 ml-1">
                    (Odrzucenie: -{comp.penalty} rep. publicznej i branżowej)
                  </span>
                </div>
                <div className="flex gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() => resolveComplaint(comp.id, true)}
                    className="px-3 py-1.5 rounded bg-emerald-700 hover:bg-emerald-800 text-white font-semibold"
                  >
                    Uznaj (-{formatMoney(complaintRefundCost, state)}, +2 rep.)
                  </button>
                  <button
                    type="button"
                    onClick={() => resolveComplaint(comp.id, false)}
                    className="px-3 py-1.5 rounded bg-red-600 hover:bg-red-700 text-white font-semibold"
                  >
                    Odrzuć (-{comp.penalty} rep.)
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* NEGOCJACJE I LICYTACJE W TOKU */}
      {(activeNegotiations.length > 0 || activeAuctions.length > 0) && (
        <div className="bg-blue-50 border border-blue-200 rounded-lg p-4 mb-6 space-y-2 text-xs">
          <h2 className="text-sm font-bold text-blue-950">
            🤝 Aktywne negocjacje ({activeNegotiations.length}) i licytacje ({activeAuctions.length})
          </h2>
          <div className="space-y-1.5">
            {activeNegotiations.map(n => (
              <div
                key={n.id}
                className="bg-white border border-blue-100 rounded p-2 flex flex-col sm:flex-row sm:items-center justify-between gap-1"
              >
                <span>
                  🤝 <strong>{n.buyerName}</strong> — {n.amount} szt. „{n.productName}” (
                  {formatMoney(n.proposed.unitPrice, state)}/szt.)
                </span>
                <span className="font-semibold text-blue-800">
                  {n.status === 'pending'
                    ? 'Oczekuje na odpowiedź w nast. turze'
                    : 'Odpowiedź czeka w Skrzynce odbiorczej!'}
                </span>
              </div>
            ))}
            {activeAuctions.map(a => (
              <div
                key={a.id}
                className="bg-white border border-indigo-100 rounded p-2 flex flex-col sm:flex-row sm:items-center justify-between gap-1"
              >
                <span>
                  🔨 Licytacja: {a.amount} szt. „{a.productName}” ({a.participants.length} kupców, cena min.{' '}
                  {formatMoney(a.reserveUnitPrice, state)}/szt.)
                </span>
                <span className="font-semibold text-indigo-800">
                  {a.status === 'pending'
                    ? 'Wynik w nast. turze'
                    : `Wygrał ${a.winnerBuyerName} — zatwierdź w Skrzynce!`}
                </span>
              </div>
            ))}
          </div>
        </div>
      )}

      {remainingSell === 0 && (
        <div className="bg-amber-50 border border-amber-200 text-amber-950 rounded-lg p-3.5 mb-5 text-xs sm:text-sm">
          ⚠ Wykorzystałeś całą przepustowość sprzedażową na ten kwartał ({sellLimit} szt.). Zatrudnij więcej pracowników w zakładce <b>Pracownicy</b>, aby zwiększyć limit obrotu.
        </div>
      )}

      {blockedProducedCount > 0 && (
        <div className="bg-amber-50 border border-amber-200 text-amber-950 rounded-lg p-3.5 mb-6 text-xs sm:text-sm">
          ℹ W magazynie znajduje się <strong>{blockedProducedCount} szt.</strong> wyrobów z własnej produkcji, ale obecny profil handlowy nie pasuje do profilu produkcyjnego — możesz zbyć je hurtowo na ekranie <b>🏭 Produkcja</b>.
        </div>
      )}

      {/* TRANSAKCJE W TOKU */}
      {state.pendingSales?.length > 0 && (
        <div className="bg-amber-50 border border-amber-200 rounded-lg p-4 mb-6">
          <h2 className="text-sm font-bold text-amber-900 mb-2">
            🚚 Zamówienia wysłane do kontrahentów (rozliczenie w podsumowaniu kwartału)
          </h2>
          <div className="space-y-1.5">
            {state.pendingSales.map((sale: PendingSale) => {
              const fallback = getRevenueRange(sale.estimatedRevenue, accuracy, seniorAnalysts);
              const minRev = sale.minRevenue ?? fallback.min;
              const maxRev = sale.maxRevenue ?? fallback.max;
              const isExact = sale.exactPrice || minRev === maxRev;

              return (
                <div
                  key={sale.id}
                  className="text-xs sm:text-sm bg-white p-2.5 rounded shadow-sm border border-amber-100 flex flex-col sm:flex-row justify-between items-start sm:items-center gap-1"
                >
                  <span>
                    Sprzedaż <strong>{sale.amount} szt.</strong>{' '}
                    {sale.productName ? `„${sale.productName}” ` : ''}
                    (Jakość {sale.quality}/10) do: <strong>{sale.buyerName}</strong>
                    {sale.installments && sale.installments > 1 && (
                      <span className="ml-2 text-stone-500 text-xs">({sale.installments} raty)</span>
                    )}
                  </span>
                  <span className="font-mono font-bold text-amber-800">
                    {isExact
                      ? `Uzgodniono: ${formatMoney(minRev, state)}`
                      : `Orientacyjnie: ${formatMoneyRange(minRev, maxRev, state)}`}
                  </span>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* LISTA TOWARÓW W MAGAZYNIE */}
      {enrichedStock.length === 0 ? (
        <div className="text-sm text-stone-500 italic bg-white p-8 rounded-xl text-center border border-dashed border-stone-300">
          Twój magazyn jest pusty ({totalSellableUnits} szt.). Sprowadź towar w zakładce <b>KUPUJ</b>
          {canSelfSellProduction ? ' lub złóż wyroby w magazynie na ekranie PRODUKCJA.' : '.'}
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {enrichedStock.map((item) => {
            const badge = item.specialCategory ? SPECIAL_BADGES[item.specialCategory] : null;
            const interestedBuyers = buyers.filter(b => item.quality >= (b.req?.minQuality ?? 1));

            let minEstOffer = Infinity;
            let maxEstOffer = 0;
            for (const buy of interestedBuyers) {
              const offeredUnit = calculateBuyerOfferUnitPrice(
                item.marketUnitPrice,
                buy,
                item.quality
              );
              const inquiryKey = getBuyerPriceInquiryKey(buy.id, item.resId);
              const revealed = state.revealedBuyerPrices?.[inquiryKey];
              if (typeof revealed === 'number') {
                minEstOffer = Math.min(minEstOffer, revealed);
                maxEstOffer = Math.max(maxEstOffer, revealed);
              } else {
                const r = getRevenueRange(offeredUnit, accuracy, seniorAnalysts);
                minEstOffer = Math.min(minEstOffer, r.min);
                maxEstOffer = Math.max(maxEstOffer, r.max);
              }
            }

            return (
              <button
                key={item.resId}
                type="button"
                onClick={() => openItemDetail(item.resId, item.amt, item.marketUnitPrice)}
                className={`text-left bg-white rounded-xl shadow-sm border p-4 flex flex-col justify-between transition hover:shadow-md hover:-translate-y-0.5 ${
                  item.specialCategory === 'bialy_kruk'
                    ? 'border-purple-400 bg-purple-50/20 hover:border-purple-500'
                    : interestedBuyers.length === 0
                      ? 'border-red-200 hover:border-red-300'
                      : 'border-stone-200 hover:border-stone-400'
                }`}
              >
                <div>
                  <div className="flex flex-wrap items-start justify-between gap-2 mb-2">
                    <h3 className="font-bold text-base text-stone-900">{item.itemTitle}</h3>
                    {badge && (
                      <span className={`text-[10px] font-bold px-1.5 py-0.5 rounded border shrink-0 ${badge.className}`}>
                        {badge.label}
                      </span>
                    )}
                  </div>

                  <div className="grid grid-cols-3 gap-2 bg-stone-50 border border-stone-200 rounded-lg p-2.5 mb-3 text-center">
                    <div>
                      <div className="text-[10px] text-stone-500 uppercase">Jakość</div>
                      <div className="font-mono font-bold text-sm text-blue-800">{item.quality}/10</div>
                    </div>
                    <div>
                      <div className="text-[10px] text-stone-500 uppercase">Magazyn</div>
                      <div className="font-mono font-bold text-sm text-stone-900">{item.amt} szt.</div>
                    </div>
                    <div>
                      <div className="text-[10px] text-stone-500 uppercase">Popyt</div>
                      <div
                        className={`font-mono font-bold text-sm ${
                          item.demandPercent === null
                            ? 'text-stone-500'
                            : item.demandPercent >= 120
                              ? 'text-emerald-700'
                              : item.demandPercent <= 85
                                ? 'text-red-700'
                                : 'text-stone-800'
                        }`}
                      >
                        {item.demandPercent !== null ? `${item.demandPercent}%` : '—'}
                      </div>
                    </div>
                  </div>

                  {interestedBuyers.length > 0 && Number.isFinite(minEstOffer) && (
                    <div className="text-xs text-stone-600 mb-3">
                      Oferty kupców / szt.:{' '}
                      <strong className="font-mono text-green-800">
                        {minEstOffer === maxEstOffer
                          ? formatMoney(minEstOffer, state)
                          : formatMoneyRange(minEstOffer, maxEstOffer, state)}
                      </strong>
                    </div>
                  )}
                </div>

                <div className="flex items-center justify-between pt-3 border-t border-stone-100 text-xs">
                  <span className="text-stone-500">
                    Zainteresowani kupcy:{' '}
                    <strong
                      className={`font-mono ${
                        interestedBuyers.length > 0 ? 'text-emerald-700' : 'text-red-700'
                      }`}
                    >
                      {interestedBuyers.length} / {buyers.length}
                    </strong>
                  </span>
                  <span className="font-bold text-stone-900">Zobacz oferty →</span>
                </div>
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}