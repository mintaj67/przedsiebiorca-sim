import { useState, useMemo, useEffect } from 'react';
import { useGameStore } from '../../store/gameStore';
import {
  generateTradeBuyers,
  getRevenueRange,
  getTradeThroughputLimit,
  getRemainingTradeSellLimit,
  estimateStoredTradeItem,
  calculateBuyerOfferUnitPrice,
  getSeasonInfo,
} from '../../engine/tradeHelper';
import { estimateStoredProducedItem } from '../../engine/productionHelper';
import {
  getCompanyActivities,
  canSelfSellProducedGoods,
} from '../../engine/activityHelper';
import { calculateInstallmentPrice } from '../../engine/actions';
import { formatMoneyRange } from '../../engine/currency';
import type { InstallmentOption, PendingSale, TradeSpecialCategory } from '../../engine/types';

const INSTALLMENT_OPTIONS: InstallmentOption[] = [1, 2, 6, 12, 24];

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

export function SellScreen() {
  const { state, sellGoods } = useGameStore();
  const [selectedBuyerId, setSelectedBuyerId] = useState<string | null>(null);
  const [installmentsMap, setInstallmentsMap] = useState<Record<string, InstallmentOption>>({});

  useEffect(() => {
    setSelectedBuyerId(null);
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
    state?.macroStats?.development,
    state?.competitors,
  ]);

  if (!state) return null;

  const accuracy = state.company.reputation.dokladnoscPrzewidywan ?? 50;
  const companyActivities = getCompanyActivities(state.company);
  const canSelfSellProduction = canSelfSellProducedGoods(companyActivities);

  const sellLimit = getTradeThroughputLimit(state);
  const soldThisTurn = state.tradeSoldThisTurn ?? 0;
  const remainingSell = getRemainingTradeSellLimit(state);
  const season = getSeasonInfo(state.quarter);

  const allNonRawEntries = Object.entries(state.company.resources || {}).filter(
    ([resId, amount]) => !resId.startsWith('raw_') && (amount as number) > 0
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

  const selectedBuyer = selectedBuyerId
    ? buyers.find(b => b.id === selectedBuyerId) ?? null
    : null;

  const getInst = (key: string): InstallmentOption => installmentsMap[key] ?? 1;
  const setInst = (key: string, val: InstallmentOption) =>
    setInstallmentsMap(prev => ({ ...prev, [key]: val }));

  // =========================================================================
  // WIDOK 2: PRODUKTY DO SPRZEDAŻY WYBRANEMU ODBIORCY
  // =========================================================================
  if (selectedBuyer) {
    const isCompetitor = selectedBuyer.id.startsWith('comp_');
    const minReqQuality = selectedBuyer.req?.minQuality ?? 1;

    return (
      <div className="p-4 md:p-6">
        <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-3 mb-5">
          <button
            type="button"
            onClick={() => setSelectedBuyerId(null)}
            className="text-xs sm:text-sm font-semibold text-stone-700 hover:text-stone-900 bg-white border border-stone-300 px-3.5 py-2 rounded-lg shadow-sm transition"
          >
            ← Powrót do listy odbiorców ({buyers.length})
          </button>

          <div className="flex flex-wrap items-center gap-2.5 shrink-0">
            <div className="bg-white border border-stone-200 rounded-lg px-3.5 py-2 shadow-sm text-right">
              <div className="text-[10px] text-stone-500 uppercase font-semibold">Towar do zbytu</div>
              <div className="text-sm font-bold font-mono text-stone-900">
                {totalSellableUnits} szt. ({enrichedStock.length} poz.)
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

        {/* Nagłówek wybranego odbiorcy */}
        <div
          className={`bg-white rounded-xl shadow-sm border p-4 mb-5 ${
            isCompetitor ? 'border-amber-300 bg-amber-50/20' : 'border-stone-200'
          }`}
        >
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 mb-1.5">
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="text-xl font-bold text-stone-900">{selectedBuyer.name}</h1>
              {isCompetitor && (
                <span className="text-[10px] bg-amber-100 text-amber-800 border border-amber-300 px-2 py-0.5 rounded font-bold uppercase">
                  Konkurencja
                </span>
              )}
            </div>

            <div className="flex flex-wrap gap-2 text-xs">
              {selectedBuyer.minQualityDesc && (
                <span className="bg-stone-50 border border-stone-200 rounded px-2.5 py-1 text-stone-700">
                  <span className="text-stone-500">Wymagania: </span>
                  <strong className="text-stone-900">{selectedBuyer.minQualityDesc}</strong>
                </span>
              )}
              {selectedBuyer.priceTierDesc && (
                <span className="bg-stone-50 border border-stone-200 rounded px-2.5 py-1 text-stone-700">
                  <span className="text-stone-500">Stawki: </span>
                  <strong className="text-stone-900">{selectedBuyer.priceTierDesc}</strong>
                </span>
              )}
            </div>
          </div>

          <p className="text-sm text-stone-600">{selectedBuyer.desc}</p>
          {selectedBuyer.complaints && (
            <div className="text-xs text-red-600 italic mt-1.5">
              ⚠ Ten odbiorca może złożyć reklamację przy sprzedaży towaru niskiej jakości.
            </div>
          )}
        </div>

        {remainingSell === 0 && (
          <div className="bg-amber-50 border border-amber-200 text-amber-950 rounded-lg p-3.5 mb-5 text-xs sm:text-sm">
            ⚠ Wykorzystałeś całą przepustowość sprzedażową na ten kwartał ({sellLimit} szt.).
          </div>
        )}

        {/* Lista produktów w magazynie */}
        {enrichedStock.length === 0 ? (
          <div className="text-sm text-stone-500 italic bg-white p-8 rounded-xl text-center border border-dashed border-stone-300">
            Brak towarów do sprzedaży w magazynie. Kup produkty w zakładce <b>KUPUJ</b>
            {canSelfSellProduction ? ' lub złóż wyroby w magazynie na ekranie PRODUKCJA.' : '.'}
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
            {enrichedStock.map((item) => {
              const offeredUnitPrice = calculateBuyerOfferUnitPrice(
                item.marketUnitPrice,
                selectedBuyer,
                item.quality
              );

              const paymentKey = `${selectedBuyer.id}_${item.resId}`;
              const itemInstallments = getInst(paymentKey);
              const estUnit = calculateInstallmentPrice(offeredUnitPrice, itemInstallments);
              const unitRange = getRevenueRange(estUnit, accuracy);
              const isRefused = item.quality < minReqQuality;
              const badge = item.specialCategory ? SPECIAL_BADGES[item.specialCategory] : null;

              return (
                <div
                  key={item.resId}
                  className={`rounded-xl border p-4 flex flex-col justify-between shadow-sm text-xs ${
                    isRefused
                      ? 'bg-red-50/40 border-red-200'
                      : item.specialCategory === 'bialy_kruk'
                        ? 'bg-purple-50/40 border-purple-300'
                        : 'bg-white border-stone-200'
                  }`}
                >
                  <div>
                    <div className="flex flex-wrap items-center justify-between gap-1.5 mb-1.5">
                      <span className="font-bold text-base text-stone-900">{item.itemTitle}</span>
                      {isRefused && (
                        <span className="text-[10px] text-red-700 font-bold uppercase bg-red-100 px-2 py-0.5 rounded shrink-0">
                          Odrzuca jakość
                        </span>
                      )}
                    </div>

                    {badge && (
                      <div className="mb-2">
                        <span className={`text-[10px] font-bold px-1.5 py-0.5 rounded border ${badge.className}`}>
                          {badge.label}
                        </span>
                      </div>
                    )}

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
                  </div>

                  {isRefused ? (
                    <div className="text-xs text-red-700 italic bg-red-50 border border-red-200 rounded-lg p-2.5">
                      Ten kontrahent nie skupuje towaru tej klasy jakościowej.
                    </div>
                  ) : (
                    <div>
                      <div className="text-xs text-stone-600 mb-2.5">
                        Orientacyjnie za 1 szt.:{' '}
                        <span className="font-mono font-bold text-green-800">
                          {formatMoneyRange(unitRange.min, unitRange.max, state)}
                        </span>
                      </div>

                      <div className="mb-2.5">
                        <div className="text-[10px] text-stone-500 uppercase font-semibold mb-1">
                          Liczba rat:
                        </div>
                        <div className="grid grid-cols-5 gap-1">
                          {INSTALLMENT_OPTIONS.map((inst) => (
                            <button
                              key={inst}
                              type="button"
                              onClick={() => setInst(paymentKey, inst)}
                              className={`py-1 rounded text-[10px] font-semibold border transition ${
                                itemInstallments === inst
                                  ? 'bg-stone-900 text-white border-stone-900'
                                  : 'bg-white text-stone-700 border-stone-300 hover:bg-stone-100'
                              }`}
                            >
                              {inst === 1 ? '1x' : `${inst}r.`}
                            </button>
                          ))}
                        </div>
                      </div>

                      <div className="flex gap-1.5 pt-1">
                        <button
                          type="button"
                          onClick={() =>
                            sellGoods(
                              selectedBuyer,
                              item.resId,
                              1,
                              offeredUnitPrice,
                              itemInstallments,
                              item.itemTitle,
                              item.specialCategory
                            )
                          }
                          disabled={item.amt < 1 || remainingSell < 1}
                          className="flex-1 bg-green-700 hover:bg-green-800 text-white py-2 rounded-lg text-xs font-semibold disabled:opacity-40"
                        >
                          Sprzedaj 1x
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            sellGoods(
                              selectedBuyer,
                              item.resId,
                              10,
                              offeredUnitPrice,
                              itemInstallments,
                              item.itemTitle,
                              item.specialCategory
                            )
                          }
                          disabled={item.amt < 10 || remainingSell < 10}
                          className="flex-1 bg-green-800 hover:bg-green-900 text-white py-2 rounded-lg text-xs font-semibold disabled:opacity-40"
                        >
                          10x
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            sellGoods(
                              selectedBuyer,
                              item.resId,
                              50,
                              offeredUnitPrice,
                              itemInstallments,
                              item.itemTitle,
                              item.specialCategory
                            )
                          }
                          disabled={item.amt < 50 || remainingSell < 50}
                          className="flex-1 bg-green-900 hover:bg-black text-white py-2 rounded-lg text-xs font-semibold disabled:opacity-40"
                        >
                          50x
                        </button>
                      </div>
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

  // =========================================================================
  // WIDOK 1: PRZEGLĄD KONTRAHENTÓW (ODBIORCÓW)
  // =========================================================================
  return (
    <div className="p-4 md:p-6">
      <div className="flex flex-col lg:flex-row justify-between items-start lg:items-center mb-6 gap-3">
        <div>
          <h1 className="text-2xl font-bold">
            💰 Sprzedawaj {canSelfSellProduction ? 'Towar i Wyroby Własne' : 'Towar'} (Odbiorcy)
          </h1>
          <p className="text-sm text-stone-600">
            Dostępni odbiorcy w tym kwartale: <strong>{buyers.length}</strong>. Kliknij kontrahenta, aby sprzedać mu produkty z magazynu.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 shrink-0">
          <div className="bg-white border border-stone-200 rounded-lg px-3.5 py-2 shadow-sm text-right">
            <div className="text-[10px] text-stone-500 uppercase font-semibold">Odbiorcy / kw.</div>
            <div className="text-base font-bold font-mono text-stone-900">{buyers.length}</div>
          </div>

          <div className="bg-white border border-stone-200 rounded-lg px-3.5 py-2 shadow-sm text-right">
            <div className="text-[10px] text-stone-500 uppercase font-semibold">Towar w magazynie</div>
            <div className="text-base font-bold font-mono text-stone-900">
              {totalSellableUnits} szt.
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
            🚚 Zamówienia wysłane do kontrahentów (ostateczne rozliczenie w wiadomości w następnej turze)
          </h2>
          <div className="space-y-1.5">
            {state.pendingSales.map((sale: PendingSale) => {
              const fallback = getRevenueRange(sale.estimatedRevenue, accuracy);
              const minRev = sale.minRevenue ?? fallback.min;
              const maxRev = sale.maxRevenue ?? fallback.max;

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
                    Orientacyjnie: {formatMoneyRange(minRev, maxRev, state)}
                  </span>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Karty odbiorców — bez listy produktów w środku */}
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
        {buyers.map((buy) => {
          const isCompetitor = buy.id.startsWith('comp_');
          const minReqQuality = buy.req?.minQuality ?? 1;
          const acceptedCount = enrichedStock.filter(item => item.quality >= minReqQuality).length;

          return (
            <button
              key={buy.id}
              type="button"
              onClick={() => setSelectedBuyerId(buy.id)}
              className={`text-left bg-white rounded-xl shadow-sm border p-4 flex flex-col justify-between transition hover:shadow-md hover:-translate-y-0.5 ${
                isCompetitor
                  ? 'border-amber-300 bg-amber-50/20 hover:border-amber-400'
                  : 'border-stone-200 hover:border-stone-400'
              }`}
            >
              <div>
                <div className="flex justify-between items-start gap-2 mb-1.5">
                  <h3 className="font-bold text-base text-stone-900">{buy.name}</h3>
                  {isCompetitor && (
                    <span className="text-[10px] bg-amber-100 text-amber-800 border border-amber-300 px-1.5 py-0.5 rounded font-bold uppercase shrink-0">
                      Konkurencja
                    </span>
                  )}
                </div>

                <p className="text-xs text-stone-600 mb-3 min-h-[32px]">{buy.desc}</p>

                <div className="bg-stone-50 border border-stone-200 rounded-lg p-2.5 mb-3 space-y-1 text-xs">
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

              <div className="flex items-center justify-between pt-3 border-t border-stone-100 text-xs">
                <span className="text-stone-500">
                  {enrichedStock.length === 0 ? (
                    'Pusty magazyn'
                  ) : (
                    <>
                      Przyjmuje:{' '}
                      <strong className={`font-mono ${acceptedCount > 0 ? 'text-emerald-700' : 'text-red-700'}`}>
                        {acceptedCount} / {enrichedStock.length} poz.
                      </strong>
                    </>
                  )}
                </span>
                <span className="font-bold text-stone-900">Sprzedaj →</span>
              </div>
            </button>
          );
        })}
      </div>
    </div>
  );
}