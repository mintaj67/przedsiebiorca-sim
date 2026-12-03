import { useState, useMemo, useEffect } from 'react';
import { useGameStore } from '../../store/gameStore';
import { COMPANY_SIZE_CONFIG } from '../../engine/constants';
import {
  generateTradeSuppliers,
  getTradeThroughputLimit,
  getRemainingTradeBuyLimit,
  getRemainingOfferStock,
  getMaxSuppliersPerTurn,
  getMaxProductsPerSupplier,
} from '../../engine/tradeHelper';
import { getAllianceTradeDiscount } from '../../engine/competition';
import { calculateInstallmentPrice } from '../../engine/actions';
import { formatMoney } from '../../engine/currency';
import { scaleByInflation } from '../../engine/economy';
import type { InstallmentOption, TradeSpecialCategory } from '../../engine/types';

const INSTALLMENT_OPTIONS: InstallmentOption[] = [1, 2, 6, 12, 24];

const SPECIAL_BADGES: Record<TradeSpecialCategory, { label: string; className: string }> = {
  hit_sezonu: {
    label: '🔥 HIT SEZONU',
    className: 'bg-orange-100 text-orange-900 border-orange-300',
  },
  deficytowy: {
    label: '⚠️ TOWAR DEFICYTOWY',
    className: 'bg-red-100 text-red-900 border-red-300',
  },
  bialy_kruk: {
    label: '💎 BIAŁY KRUK',
    className: 'bg-purple-100 text-purple-900 border-purple-300',
  },
};

export function BuyScreen() {
  const { state, buyGoods, attemptBuyFraud, rentWarehouse } = useGameStore();
  const [selectedSupplierId, setSelectedSupplierId] = useState<string | null>(null);
  const [installmentsByOffer, setInstallmentsByOffer] = useState<Record<string, InstallmentOption>>({});
  const [fraudQtyByOffer, setFraudQtyByOffer] = useState<Record<string, number>>({});

  useEffect(() => {
    setSelectedSupplierId(null);
    setFraudQtyByOffer({});
  }, [state?.turn]);

  const suppliers = useMemo(() => {
    if (!state) return [];
    return generateTradeSuppliers(state);
  }, [
    state?.seed,
    state?.turn,
    state?.quarter,
    state?.company.reputation,
    state?.company.activity,
    state?.company.activities,
    state?.company.scouts,
    state?.scheduledWhiteRaven,
    state?.macroStats?.development,
    state?.macroStats?.priceIndex,
    state?.competitors,
  ]);

  if (!state) return null;

  const currentStock = Object.values(state.company.resources || {}).reduce((a, b) => a + b, 0);
  const capacity =
    state.company.warehouseCapacity ||
    COMPANY_SIZE_CONFIG[state.company.size]?.warehouseCapacity ||
    50;
  const freeWarehouse = Math.max(0, capacity - currentStock);
  const isFull = freeWarehouse <= 0;
  const warehouseCost = scaleByInflation(10000, state);

  const buyLimit = getTradeThroughputLimit(state);
  const boughtThisTurn = state.tradeBoughtThisTurn ?? 0;
  const remainingBuy = getRemainingTradeBuyLimit(state);
  const allianceDiscount = getAllianceTradeDiscount(state);
  const maxSuppliers = getMaxSuppliersPerTurn(state);
  const maxProductsPerSupplier = getMaxProductsPerSupplier(state);

  const scheduledRaven = state.scheduledWhiteRaven;
  const isRavenHereNow = Boolean(scheduledRaven && scheduledRaven.appearsOnTurn === state.turn);
  const isRavenNextTurn = Boolean(scheduledRaven && scheduledRaven.appearsOnTurn === state.turn + 1);

  const selectedSupplier = selectedSupplierId
    ? suppliers.find(s => s.id === selectedSupplierId) ?? null
    : null;

  const getInst = (offerKey: string): InstallmentOption => installmentsByOffer[offerKey] ?? 1;
  const setInst = (offerKey: string, val: InstallmentOption) =>
    setInstallmentsByOffer(prev => ({ ...prev, [offerKey]: val }));

  const getFraudQty = (offerKey: string, maxCanBuy: number): number => {
    if (maxCanBuy <= 0) return 0;
    const raw = fraudQtyByOffer[offerKey] ?? 1;
    return Math.max(1, Math.min(maxCanBuy, raw));
  };
  const setFraudQty = (offerKey: string, val: number) =>
    setFraudQtyByOffer(prev => ({ ...prev, [offerKey]: val }));

  const calcTotal = (unitPrice: number, amount: number, inst: InstallmentOption) => {
    const bulkDiscount = amount >= 50 ? 0.25 : amount >= 10 ? 0.10 : 0;
    const totalDiscount = Math.min(0.45, bulkDiscount + allianceDiscount);
    const base = Math.round(unitPrice * amount * (1 - totalDiscount));
    return calculateInstallmentPrice(base, inst);
  };

  // =========================================================================
  // WIDOK 2: PRODUKTY WYBRANEGO DOSTAWCY
  // =========================================================================
  if (selectedSupplier) {
    const isCompetitor = selectedSupplier.id.startsWith('comp_');
    const products = selectedSupplier.products ?? [];

    return (
      <div className="p-4 md:p-6">
        <div className="flex flex-col lg:flex-row justify-between items-start lg:items-center gap-3 mb-5">
          <button
            type="button"
            onClick={() => setSelectedSupplierId(null)}
            className="text-xs sm:text-sm font-semibold text-stone-700 hover:text-stone-900 bg-white border border-stone-300 px-3.5 py-2 rounded-lg shadow-sm transition"
          >
            ← Powrót do listy dostawców ({suppliers.length})
          </button>

          <div className="flex flex-wrap items-center gap-2.5 shrink-0">
            <div className="bg-white border border-stone-200 rounded-lg px-3.5 py-2 shadow-sm text-right">
              <div className="text-[10px] text-stone-500 uppercase font-semibold">Limit kupna / kw.</div>
              <div className={`text-sm font-bold font-mono ${remainingBuy === 0 ? 'text-red-600' : 'text-stone-900'}`}>
                {boughtThisTurn} / {buyLimit} szt.
              </div>
            </div>

            <div className="bg-white border border-stone-200 rounded-lg px-3.5 py-2 shadow-sm text-right">
              <div className="text-[10px] text-stone-500 uppercase font-semibold">Magazyn</div>
              <div className={`text-sm font-bold font-mono ${isFull ? 'text-red-600' : 'text-stone-900'}`}>
                {currentStock} / {capacity} szt.
              </div>
            </div>

            <button
              type="button"
              onClick={rentWarehouse}
              disabled={state.company.finances.stanKonta < warehouseCost}
              className="bg-stone-900 hover:bg-stone-800 text-white px-3.5 py-2 rounded-lg text-xs font-semibold transition disabled:opacity-40"
            >
              +50 miejsc ({formatMoney(warehouseCost, state)})
            </button>
          </div>
        </div>

        <div
          className={`bg-white rounded-xl shadow-sm border p-4 mb-5 ${
            isCompetitor ? 'border-amber-300 bg-amber-50/20' : 'border-stone-200'
          }`}
        >
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 mb-1.5">
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="text-xl font-bold text-stone-900">{selectedSupplier.name}</h1>
              {isCompetitor && (
                <span className="text-[10px] bg-amber-100 text-amber-800 border border-amber-300 px-2 py-0.5 rounded font-bold uppercase">
                  Konkurencja
                </span>
              )}
              {selectedSupplier.req?.maxRep !== undefined && (
                <span className="text-[10px] bg-stone-200 text-stone-800 border border-stone-300 px-2 py-0.5 rounded font-bold uppercase">
                  Niska rep.
                </span>
              )}
              {selectedSupplier.req?.minRep !== undefined && (
                <span className="text-[10px] bg-emerald-100 text-emerald-900 border border-emerald-300 px-2 py-0.5 rounded font-bold uppercase">
                  Wysoka rep.
                </span>
              )}
            </div>

            {selectedSupplier.qualityDesc && (
              <div className="text-xs bg-stone-50 border border-stone-200 rounded px-3 py-1 text-stone-700 shrink-0">
                <span className="text-stone-500">Jakość asortymentu: </span>
                <span className="font-semibold text-stone-900">{selectedSupplier.qualityDesc}</span>
              </div>
            )}
          </div>
          <p className="text-sm text-stone-600">{selectedSupplier.desc}</p>
        </div>

        {remainingBuy === 0 && (
          <div className="bg-amber-50 border border-amber-200 text-amber-950 rounded-lg p-3.5 mb-5 text-xs sm:text-sm">
            ⚠ Wykorzystałeś całą przepustowość zakupową na ten kwartał ({buyLimit} szt.).
          </div>
        )}

        {allianceDiscount > 0 && (
          <div className="bg-emerald-50 border border-emerald-200 text-emerald-950 rounded-lg px-3.5 py-2 mb-5 text-xs">
            🤝 Aktywny rabat sojuszniczy: <strong>-{Math.round(allianceDiscount * 100)}%</strong> (wliczony w kwoty na przyciskach).
          </div>
        )}

        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
          {products.map((offer) => {
            const offerInst = getInst(offer.offerKey);
            const remainingOfferStock = getRemainingOfferStock(state, offer);
            const isSoldOut = remainingOfferStock !== null && remainingOfferStock <= 0;
            const isMystery = Boolean(offer.isMysteryBag);

            const maxCanBuyNow = Math.min(
              freeWarehouse,
              remainingBuy,
              remainingOfferStock ?? Number.MAX_SAFE_INTEGER
            );

            const cost1 = calcTotal(offer.buyPrice, 1, offerInst);
            const cost10 = calcTotal(offer.buyPrice, 10, offerInst);
            const cost50 = calcTotal(offer.buyPrice, 50, offerInst);
            const costAllLimited =
              remainingOfferStock !== null && remainingOfferStock > 1
                ? calcTotal(offer.buyPrice, Math.min(remainingOfferStock, maxCanBuyNow), offerInst)
                : 0;

            const fraudKey = `buy__${offer.offerKey}`;
            const fraudStatus = state.fraudAttemptedThisTurn?.[fraudKey];
            const fraudQty = getFraudQty(offer.offerKey, maxCanBuyNow);
            const fraudPresetAmounts = Array.from(
              new Set([1, 10, 50, maxCanBuyNow].filter(n => n >= 1 && n <= maxCanBuyNow))
            ).sort((a, b) => a - b);

            const badge = offer.specialCategory ? SPECIAL_BADGES[offer.specialCategory] : null;
            const demandColor =
              offer.demandPercent >= 120
                ? 'text-emerald-700'
                : offer.demandPercent <= 85
                  ? 'text-red-700'
                  : 'text-stone-800';

            return (
              <div
                key={offer.offerKey}
                className={`rounded-xl border p-4 flex flex-col justify-between shadow-sm text-xs ${
                  isSoldOut
                    ? 'bg-stone-100 border-stone-200 opacity-60'
                    : offer.specialCategory === 'bialy_kruk'
                      ? 'bg-purple-50/50 border-purple-300'
                      : offer.specialCategory === 'hit_sezonu'
                        ? 'bg-orange-50/40 border-orange-200'
                        : offer.specialCategory === 'deficytowy'
                          ? 'bg-red-50/40 border-red-200'
                          : isMystery
                            ? 'bg-indigo-50/40 border-indigo-200'
                            : 'bg-white border-stone-200'
                }`}
              >
                <div>
                  <div className="flex flex-wrap items-center gap-1.5 mb-1.5">
                    <span className="font-bold text-stone-900 text-base">{offer.name}</span>
                    {badge && (
                      <span className={`text-[10px] font-bold px-1.5 py-0.5 rounded border ${badge.className}`}>
                        {badge.label}
                      </span>
                    )}
                    {isMystery && (
                      <span className="text-[10px] font-bold px-1.5 py-0.5 rounded border bg-indigo-100 text-indigo-900 border-indigo-300">
                        🎒 KOT W WORKU
                      </span>
                    )}
                    {offer.isExclusive && offer.specialCategory !== 'bialy_kruk' && (
                      <span className="text-[10px] font-bold px-1.5 py-0.5 rounded border bg-amber-50 text-amber-900 border-amber-300">
                        ★ Ekskluzywny
                      </span>
                    )}
                  </div>

                  <p className="text-xs text-stone-600 mb-3">{offer.desc}</p>

                  <div className="grid grid-cols-3 gap-2 bg-stone-50 border border-stone-200 rounded-lg p-2.5 mb-3 text-center">
                    <div>
                      <div className="text-[10px] text-stone-500 uppercase">Jakość</div>
                      {isMystery ? (
                        <div className="font-mono font-bold text-sm text-indigo-800" title="Losowana po zakupie">
                          ? (1–10)
                        </div>
                      ) : (
                        <div className="font-mono font-bold text-sm text-blue-800">{offer.quality}/10</div>
                      )}
                    </div>
                    <div>
                      <div className="text-[10px] text-stone-500 uppercase">Popyt</div>
                      <div className={`font-mono font-bold text-sm ${demandColor}`}>{offer.demandPercent}%</div>
                    </div>
                    <div>
                      <div className="text-[10px] text-stone-500 uppercase">Cena / szt.</div>
                      <div className="font-mono font-bold text-sm text-stone-900">
                        {formatMoney(offer.buyPrice, state)}
                      </div>
                    </div>
                  </div>

                  {remainingOfferStock !== null && (
                    <div className="text-xs font-semibold text-red-800 mb-3">
                      {isSoldOut
                        ? 'Wyprzedano u tego dostawcy w tej turze.'
                        : `Ograniczony zapas u dostawcy: ${remainingOfferStock} / ${offer.availableStock} szt.`}
                    </div>
                  )}
                </div>

                {!isSoldOut && (
                  <div>
                    <div className="mb-2.5">
                      <div className="text-[10px] text-stone-500 uppercase font-semibold mb-1">
                        Liczba rat:
                      </div>
                      <div className="grid grid-cols-5 gap-1">
                        {INSTALLMENT_OPTIONS.map((inst) => (
                          <button
                            key={inst}
                            type="button"
                            onClick={() => setInst(offer.offerKey, inst)}
                            className={`py-1 rounded text-[10px] font-semibold border transition ${
                              offerInst === inst
                                ? 'bg-stone-900 text-white border-stone-900'
                                : 'bg-white text-stone-700 border-stone-300 hover:bg-stone-100'
                            }`}
                          >
                            {inst === 1 ? '1 (Got.)' : `${inst}r.`}
                          </button>
                        ))}
                      </div>
                    </div>

                    <div className="space-y-1.5">
                      <button
                        type="button"
                        onClick={() => buyGoods(selectedSupplier, offer, 1, offerInst)}
                        disabled={
                          maxCanBuyNow < 1 ||
                          (offerInst === 1 && state.company.finances.stanKonta < cost1)
                        }
                        className="w-full flex justify-between items-center bg-white hover:bg-stone-100 border border-stone-300 px-3 py-2 rounded-lg transition disabled:opacity-40"
                      >
                        <span className="font-bold">Kup 1 szt.</span>
                        <span className="font-mono font-semibold">{formatMoney(cost1, state)}</span>
                      </button>

                      {remainingOfferStock !== null ? (
                        remainingOfferStock > 1 && maxCanBuyNow > 1 && (
                          <button
                            type="button"
                            onClick={() =>
                              buyGoods(
                                selectedSupplier,
                                offer,
                                Math.min(remainingOfferStock, maxCanBuyNow),
                                offerInst
                              )
                            }
                            disabled={
                              offerInst === 1 && state.company.finances.stanKonta < costAllLimited
                            }
                            className="w-full flex justify-between items-center bg-blue-700 hover:bg-blue-800 text-white px-3 py-2 rounded-lg font-semibold transition disabled:opacity-40"
                          >
                            <span>Kup maks. ({Math.min(remainingOfferStock, maxCanBuyNow)} szt.)</span>
                            <span className="font-mono font-bold">
                              {formatMoney(costAllLimited, state)}
                            </span>
                          </button>
                        )
                      ) : (
                        <>
                          <button
                            type="button"
                            onClick={() => buyGoods(selectedSupplier, offer, 10, offerInst)}
                            disabled={
                              maxCanBuyNow < 10 ||
                              (offerInst === 1 && state.company.finances.stanKonta < cost10)
                            }
                            className="w-full flex justify-between items-center bg-blue-50 hover:bg-blue-100 border border-blue-200 text-blue-950 px-3 py-2 rounded-lg transition disabled:opacity-40"
                          >
                            <div>
                              <span className="font-bold">Kup 10 szt.</span>
                              <span className="text-[10px] text-blue-700 font-semibold ml-1.5 bg-blue-100 px-1.5 py-0.5 rounded">
                                -10%
                              </span>
                            </div>
                            <span className="font-mono font-bold">{formatMoney(cost10, state)}</span>
                          </button>

                          <button
                            type="button"
                            onClick={() => buyGoods(selectedSupplier, offer, 50, offerInst)}
                            disabled={
                              maxCanBuyNow < 50 ||
                              (offerInst === 1 && state.company.finances.stanKonta < cost50)
                            }
                            className="w-full flex justify-between items-center bg-blue-700 hover:bg-blue-800 text-white px-3 py-2 rounded-lg font-semibold transition disabled:opacity-40"
                          >
                            <div>
                              <span className="font-bold">Kup 50 szt.</span>
                              <span className="text-[10px] text-blue-200 font-semibold ml-1.5 bg-blue-800/80 px-1.5 py-0.5 rounded">
                                -25%
                              </span>
                            </div>
                            <span className="font-mono font-bold">{formatMoney(cost50, state)}</span>
                          </button>
                        </>
                      )}

                      {/* Opcja OSZUSTWA przy zakupie */}
                      <div className="pt-2 mt-2 border-t border-stone-200">
                        {fraudStatus ? (
                          <div
                            className={`text-center py-1.5 px-2 rounded-lg border text-[11px] font-bold ${
                              fraudStatus === 'success'
                                ? 'bg-amber-50 border-amber-300 text-amber-900'
                                : 'bg-red-50 border-red-300 text-red-800'
                            }`}
                          >
                            {fraudStatus === 'success'
                              ? '🎭 Oszustwo udane w tej turze'
                              : '🚨 Wpadka przy oszustwie w tej turze'}
                          </div>
                        ) : (
                          <div className="space-y-1.5">
                            {fraudPresetAmounts.length > 1 && (
                              <div className="flex gap-1">
                                {fraudPresetAmounts.map((n) => (
                                  <button
                                    key={n}
                                    type="button"
                                    onClick={() => setFraudQty(offer.offerKey, n)}
                                    className={`flex-1 py-0.5 rounded text-[10px] font-semibold border transition ${
                                      fraudQty === n
                                        ? 'bg-red-700 text-white border-red-700'
                                        : 'bg-white text-stone-700 border-stone-300 hover:bg-stone-100'
                                    }`}
                                  >
                                    {n === maxCanBuyNow && n > 1 && n !== 10 && n !== 50 ? `Maks. (${n})` : `${n}x`}
                                  </button>
                                ))}
                              </div>
                            )}
                            <button
                              type="button"
                              onClick={() => attemptBuyFraud(selectedSupplier, offer, fraudQty)}
                              disabled={maxCanBuyNow < 1 || fraudQty < 1}
                              title="Spróbuj przejąć towar na lewy weksel bez płacenia. Wpadka mocno zbija reputację."
                              className="w-full py-2 px-3 rounded-lg bg-red-600 hover:bg-red-700 text-white font-bold uppercase tracking-wide transition disabled:opacity-40"
                            >
                              🚨 OSZUSTWO ({Math.max(1, fraudQty)} szt. za darmo)
                            </button>
                          </div>
                        )}
                      </div>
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
  // WIDOK 1: PRZEGLĄD KONTRAHENTÓW (DOSTAWCÓW)
  // =========================================================================
  return (
    <div className="p-4 md:p-6">
      <div className="flex flex-col lg:flex-row justify-between items-start lg:items-center mb-6 gap-3">
        <div>
          <h1 className="text-2xl font-bold">🛒 Kupuj Towar (Dostawcy)</h1>
          <p className="text-sm text-stone-600">
            Dostępni dostawcy w tym kwartale: <strong>{suppliers.length}</strong> (limit: {maxSuppliers} dost., do {maxProductsPerSupplier} prod. u każdego). Kliknij kontrahenta, aby zobaczyć jego asortyment.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 shrink-0">
          <div className="bg-white border border-stone-200 rounded-lg px-3.5 py-2 shadow-sm text-right">
            <div className="text-[10px] text-stone-500 uppercase font-semibold">Dostawcy / kw.</div>
            <div className="text-base font-bold font-mono text-stone-900">
              {suppliers.length} / {maxSuppliers}
            </div>
          </div>

          <div className="bg-white border border-stone-200 rounded-lg px-3.5 py-2 shadow-sm text-right">
            <div className="text-[10px] text-stone-500 uppercase font-semibold">Limit kupna / kw.</div>
            <div className={`text-base font-bold font-mono ${remainingBuy === 0 ? 'text-red-600' : 'text-stone-900'}`}>
              {boughtThisTurn} / {buyLimit} szt.
            </div>
          </div>

          <div className="bg-white border border-stone-200 rounded-lg px-3.5 py-2 shadow-sm text-right">
            <div className="text-[10px] text-stone-500 uppercase font-semibold">Magazyn</div>
            <div className={`text-base font-bold font-mono ${isFull ? 'text-red-600' : 'text-stone-900'}`}>
              {currentStock} / {capacity} szt.
            </div>
          </div>

          <button
            type="button"
            onClick={rentWarehouse}
            disabled={state.company.finances.stanKonta < warehouseCost}
            className="bg-stone-900 hover:bg-stone-800 text-white px-3.5 py-2.5 rounded-lg text-xs font-semibold transition disabled:opacity-40"
          >
            +50 miejsc ({formatMoney(warehouseCost, state)})
          </button>
        </div>
      </div>

      {isRavenHereNow && scheduledRaven && (
        <div className="bg-purple-50 border border-purple-300 text-purple-950 rounded-lg p-3.5 mb-5 text-xs sm:text-sm flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <div>
            💎 <strong>Biały Kruk na rynku!</strong> Zgodnie z doniesieniami portalu branżowego, u dostawcy{' '}
            <strong>{scheduledRaven.supplierName}</strong> czeka limitowana partia unikatu.
          </div>
          {suppliers.some(s => s.id === scheduledRaven.supplierId) && (
            <button
              type="button"
              onClick={() => setSelectedSupplierId(scheduledRaven.supplierId)}
              className="px-3 py-1.5 rounded bg-purple-700 hover:bg-purple-800 text-white text-xs font-bold shrink-0"
            >
              Otwórz ofertę →
            </button>
          )}
        </div>
      )}

      {isRavenNextTurn && scheduledRaven && (
        <div className="bg-indigo-50 border border-indigo-200 text-indigo-950 rounded-lg p-3.5 mb-5 text-xs sm:text-sm">
          📰 <strong>Zapowiedź z prasy branżowej:</strong> w przyszłym kwartale u dostawcy{' '}
          <strong>{scheduledRaven.supplierName}</strong> ma pojawić się Biały Kruk.
        </div>
      )}

      {remainingBuy === 0 && (
        <div className="bg-amber-50 border border-amber-200 text-amber-950 rounded-lg p-3.5 mb-5 text-xs sm:text-sm">
          ⚠ Wykorzystałeś całą przepustowość zakupową na ten kwartał ({buyLimit} szt.). Zatrudnij więcej pracowników w zakładce <b>Pracownicy</b>, aby zwiększyć limit obrotu.
        </div>
      )}

      {allianceDiscount > 0 && (
        <div className="bg-emerald-50 border border-emerald-200 text-emerald-950 rounded-lg px-3.5 py-2 mb-5 text-xs">
          🤝 Aktywny rabat sojuszniczy: <strong>-{Math.round(allianceDiscount * 100)}%</strong> u wszystkich dostawców.
        </div>
      )}

      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
        {suppliers.map((sup) => {
          const isCompetitor = sup.id.startsWith('comp_');
          const products = sup.products ?? [];
          const hasWhiteRaven = products.some(p => p.specialCategory === 'bialy_kruk');
          const hasDeficit = products.some(p => p.specialCategory === 'deficytowy');
          const hasMystery = products.some(p => p.isMysteryBag);

          return (
            <button
              key={sup.id}
              type="button"
              onClick={() => setSelectedSupplierId(sup.id)}
              className={`text-left bg-white rounded-xl shadow-sm border p-4 flex flex-col justify-between transition hover:shadow-md hover:-translate-y-0.5 ${
                hasWhiteRaven
                  ? 'border-purple-400 bg-purple-50/20 hover:border-purple-500'
                  : isCompetitor
                    ? 'border-amber-300 bg-amber-50/20 hover:border-amber-400'
                    : 'border-stone-200 hover:border-stone-400'
              }`}
            >
              <div>
                <div className="flex justify-between items-start gap-2 mb-1.5">
                  <h3 className="font-bold text-base text-stone-900">{sup.name}</h3>
                  <div className="flex flex-wrap gap-1 justify-end shrink-0">
                    {isCompetitor && (
                      <span className="text-[10px] bg-amber-100 text-amber-800 border border-amber-300 px-1.5 py-0.5 rounded font-bold uppercase">
                        Konkurencja
                      </span>
                    )}
                    {sup.req?.maxRep !== undefined && (
                      <span className="text-[10px] bg-stone-200 text-stone-800 border border-stone-300 px-1.5 py-0.5 rounded font-bold uppercase">
                        Niska rep.
                      </span>
                    )}
                    {sup.req?.minRep !== undefined && (
                      <span className="text-[10px] bg-emerald-100 text-emerald-900 border border-emerald-300 px-1.5 py-0.5 rounded font-bold uppercase">
                        Wysoka rep.
                      </span>
                    )}
                  </div>
                </div>

                <p className="text-xs text-stone-600 mb-3 min-h-[32px]">{sup.desc}</p>

                {sup.qualityDesc && (
                  <div className="text-xs bg-stone-50 border border-stone-200 rounded-lg px-2.5 py-1.5 text-stone-700 mb-3">
                    <span className="text-stone-500">Jakość asortymentu: </span>
                    <span className="font-semibold text-stone-900">{sup.qualityDesc}</span>
                  </div>
                )}

                {(hasWhiteRaven || hasDeficit || hasMystery) && (
                  <div className="flex flex-wrap gap-1.5 mb-3">
                    {hasWhiteRaven && (
                      <span className="text-[10px] font-bold px-2 py-0.5 rounded border bg-purple-100 text-purple-900 border-purple-300">
                        💎 Biały Kruk
                      </span>
                    )}
                    {hasDeficit && (
                      <span className="text-[10px] font-bold px-2 py-0.5 rounded border bg-red-100 text-red-900 border-red-300">
                        ⚠️ Towar deficytowy
                      </span>
                    )}
                    {hasMystery && (
                      <span className="text-[10px] font-bold px-2 py-0.5 rounded border bg-indigo-100 text-indigo-900 border-indigo-300">
                        🎒 Kot w worku
                      </span>
                    )}
                  </div>
                )}
              </div>

              <div className="flex items-center justify-between pt-3 border-t border-stone-100 text-xs">
                <span className="text-stone-500">
                  Produkty w ofercie: <strong className="font-mono text-stone-900">{products.length}</strong>
                </span>
                <span className="font-bold text-stone-900">Zobacz produkty →</span>
              </div>
            </button>
          );
        })}
      </div>
    </div>
  );
}