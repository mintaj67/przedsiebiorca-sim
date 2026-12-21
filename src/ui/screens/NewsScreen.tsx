import { useState, useEffect } from 'react';
import { useGameStore } from '../../store/gameStore';
import { formatMoney } from '../../engine/currency';
import { FRAUD_EXCUSE_OPTIONS } from '../../engine/fraud';
import type { NewsCategory, NewsItem } from '../../engine/types';

const CATEGORY_COLORS: Record<NewsCategory, string> = {
  rumor: 'bg-purple-100 text-purple-800',
  poll: 'bg-blue-100 text-blue-800',
  party: 'bg-amber-100 text-amber-800',
  economy: 'bg-green-100 text-green-800',
  custom: 'bg-stone-100 text-stone-700',
};

const CATEGORY_LABELS: Record<NewsCategory, string> = {
  rumor: 'Plotka',
  poll: 'Sondaż',
  party: 'Partia',
  economy: 'Raport',
  custom: 'Wiadomość',
};

export function isCompanyInboxItem(item: NewsItem): boolean {
  if (item.choices && item.choices.length > 0) return true;
  if (item.negotiationId || item.auctionId || item.fraudCaseId) return true;
  if (item.category === 'custom') return true;
  if (
    item.id.startsWith('quarterly_summary_') ||
    item.id.startsWith('complaint_notice_') ||
    item.id.startsWith('negotiation_') ||
    item.id.startsWith('auction_') ||
    item.id.startsWith('fraud_') ||
    item.id.startsWith('sales_report_') ||
    item.id.startsWith('services_report_') ||
    item.id.startsWith('hires_joined_') ||
    item.id.startsWith('debug_msg_')
  ) {
    return true;
  }
  return false;
}

function itemNeedsDecision(item: NewsItem): boolean {
  if (item.resolved) return false;
  if (item.choices && item.choices.length > 0) return true;
  if (item.negotiationId || item.auctionId || item.fraudCaseId) return true;
  return false;
}

export function NewsScreen() {
  const {
    state,
    markNewsRead,
    resolveNewsChoice,
    respondToNegotiation,
    respondToAuction,
    respondToFraudExcuse,
    respondToFraudFollowup,
  } = useGameStore();
  const [selectedId, setSelectedId] = useState<string | null>(null);

  const inboxItems = state ? state.news.filter(isCompanyInboxItem) : [];
  const selected: NewsItem | null =
    inboxItems.find(n => n.id === selectedId) ?? inboxItems[0] ?? null;

  useEffect(() => {
    if (selected && !selected.read && !itemNeedsDecision(selected)) {
      markNewsRead(selected.id);
    }
  }, [selected?.id, selected?.read, selected?.resolved, markNewsRead]);

  if (!state) return null;

  const selectedNeg = selected?.negotiationId
    ? (state.pendingNegotiations ?? []).find(n => n.id === selected.negotiationId) ?? null
    : null;

  const selectedAuc = selected?.auctionId
    ? (state.pendingAuctions ?? []).find(a => a.id === selected.auctionId) ?? null
    : null;

  const selectedFraud = selected?.fraudCaseId
    ? (state.pendingSellFrauds ?? []).find(f => f.id === selected.fraudCaseId) ?? null
    : null;

  const totalWorkers =
    state.company.employees.bezUmowy +
    state.company.employees.zlecenie +
    state.company.employees.uop;

  return (
    <div className="p-4 md:p-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 mb-4">
        <div>
          <h1 className="text-2xl font-bold mb-1">✉ Skrzynka odbiorcza</h1>
          <p className="text-sm text-stone-600">
            Podsumowania kwartału, reklamacje, odpowiedzi z negocjacji, licytacji oraz sprawy sporne z kontrahentami.
          </p>
        </div>
        <span className="text-xs font-semibold bg-stone-200 text-stone-800 px-3 py-1 rounded-full self-start sm:self-auto">
          Wiadomości: {inboxItems.length}
        </span>
      </div>

      {inboxItems.length === 0 ? (
        <div className="bg-white rounded-lg shadow-sm p-8 text-center text-stone-500">
          Skrzynka odbiorcza jest pusta.
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          {/* Lista po lewej */}
          <div className="md:col-span-1 bg-white rounded-lg shadow-sm overflow-hidden">
            <div className="max-h-[600px] overflow-y-auto">
              {inboxItems.map(item => {
                const isSelected = selected?.id === item.id;
                const hasPendingAction = itemNeedsDecision(item);
                return (
                  <button
                    key={item.id}
                    onClick={() => setSelectedId(item.id)}
                    className={`w-full text-left px-3 py-3 border-b border-stone-100 last:border-b-0 transition ${
                      isSelected ? 'bg-stone-100 border-l-4 border-l-stone-900' : 'hover:bg-stone-50'
                    }`}
                  >
                    <div className="flex items-center gap-2 mb-1 flex-wrap">
                      <span className={`text-[10px] px-1.5 py-0.5 rounded font-semibold ${CATEGORY_COLORS[item.category]}`}>
                        {CATEGORY_LABELS[item.category]}
                      </span>
                      {hasPendingAction && (
                        <span className="text-[10px] px-1.5 py-0.5 rounded font-semibold bg-red-500 text-white">
                          AKCJA
                        </span>
                      )}
                      <span className="text-xs text-stone-400 font-mono">
                        {item.year} Q{item.quarter}
                      </span>
                      {(!item.read || hasPendingAction) && (
                        <span className={`w-2 h-2 rounded-full ml-auto ${hasPendingAction ? 'bg-red-500' : 'bg-blue-500'}`} />
                      )}
                    </div>
                    <div className={`text-sm ${isSelected ? 'font-bold' : item.read && !hasPendingAction ? 'font-medium' : 'font-bold'} text-stone-900`}>
                      {item.headline}
                    </div>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Treść po prawej */}
          <div className="md:col-span-2 bg-white rounded-lg shadow-sm p-4 md:p-6">
            {selected ? (
              <article>
                <div className="flex items-center gap-2 mb-3 flex-wrap">
                  <span className={`text-xs px-2 py-0.5 rounded font-semibold ${CATEGORY_COLORS[selected.category]}`}>
                    {CATEGORY_LABELS[selected.category]}
                  </span>
                  <span className="text-xs text-stone-500 font-mono">
                    {selected.year} Q{selected.quarter}
                  </span>
                </div>
                <h2 className="text-xl font-bold mb-3">{selected.headline}</h2>
                <p className="text-stone-700 leading-relaxed whitespace-pre-line">
                  {selected.body ?? 'Brak dodatkowych szczegółów.'}
                </p>

                {/* Standardowe decyzje ActionableNews */}
                {selected.choices && !selected.resolved && (
                  <div className="mt-6 border-t border-stone-200 pt-4">
                    <div className="text-xs uppercase tracking-wide text-stone-500 mb-3">
                      Wymaga decyzji
                      {selected.expiresAtTurn !== undefined && (
                        <span className="ml-2 text-red-600">
                          (wygasa za {Math.max(0, selected.expiresAtTurn - state.turn)} tur)
                        </span>
                      )}
                    </div>
                    <div className="flex flex-col gap-2">
                      {selected.choices.map(c => (
                        <button
                          key={c.id}
                          onClick={() => resolveNewsChoice(selected.id, c.id)}
                          className="text-left border-2 border-stone-200 rounded-lg p-3 hover:border-stone-900 hover:bg-stone-50 transition"
                        >
                          <div className="font-semibold">{c.label}</div>
                          {c.description && (
                            <div className="text-xs text-stone-600 mt-1">{c.description}</div>
                          )}
                        </button>
                      ))}
                    </div>
                  </div>
                )}

                {/* Decyzje dla OSZUSTWA: etap 1 (wybór wymówki) */}
                {selectedFraud && !selected.resolved && selectedFraud.status === 'awaiting_excuse' && (() => {
                  const options =
                    selectedFraud.method === 'newspapers'
                      ? FRAUD_EXCUSE_OPTIONS.newspapers
                      : FRAUD_EXCUSE_OPTIONS.nothing;

                  return (
                    <div className="mt-6 border-t border-stone-200 pt-4 space-y-2.5">
                      <div className="text-xs uppercase tracking-wide text-stone-500">
                        Wybierz odpowiedź dla kontrahenta ({selectedFraud.buyerName})
                      </div>
                      <div className="flex flex-col gap-2">
                        {options.map(opt => (
                          <button
                            key={opt.id}
                            type="button"
                            onClick={() => respondToFraudExcuse(selectedFraud.id, opt.id)}
                            className="text-left border-2 border-stone-200 rounded-lg p-3 hover:border-stone-900 hover:bg-stone-50 transition"
                          >
                            <div className="font-semibold text-stone-900">{opt.label}</div>
                            <div className="text-xs text-stone-600 mt-0.5">{opt.hint}</div>
                          </button>
                        ))}
                      </div>
                    </div>
                  );
                })()}

                {/* Decyzje dla OSZUSTWA: etap 2 (wariant neutralny — wyślij towar albo olej) */}
                {selectedFraud && !selected.resolved && selectedFraud.status === 'awaiting_followup' && (() => {
                  const stockNow = state.company.resources[selectedFraud.resId] || 0;
                  const hasStock = stockNow >= selectedFraud.amount;

                  return (
                    <div className="mt-6 border-t border-stone-200 pt-4 space-y-2.5">
                      <div className="text-xs uppercase tracking-wide text-stone-500">
                        Druga szansa — zdecyduj (w magazynie: {stockNow} / {selectedFraud.amount} szt.)
                      </div>

                      {!hasStock && (
                        <div className="text-xs text-amber-900 bg-amber-50 border border-amber-300 rounded p-2.5">
                          ⚠ Nie masz teraz wystarczającej liczby sztuk „{selectedFraud.productName}” w magazynie, aby dosłać paczkę. Możesz dokupić towar albo olać sprawę.
                        </div>
                      )}

                      <div className="flex flex-col gap-2">
                        <button
                          type="button"
                          disabled={!hasStock}
                          onClick={() => respondToFraudFollowup(selectedFraud.id, 'send_goods')}
                          className="text-left border-2 border-emerald-500 bg-emerald-50 hover:bg-emerald-100 rounded-lg p-3 transition disabled:opacity-40"
                        >
                          <div className="font-bold text-emerald-900">
                            📦 Wyślij zaległy towar ({selectedFraud.amount} szt. „{selectedFraud.productName}”)
                          </div>
                          <div className="text-xs text-emerald-800 mt-0.5">
                            Towar schodzi z magazynu. Nic się nie stanie lub czeka Cię co najwyżej minimalny spadek reputacji.
                          </div>
                        </button>

                        <button
                          type="button"
                          onClick={() => respondToFraudFollowup(selectedFraud.id, 'ignore')}
                          className="text-left border-2 border-red-300 bg-red-50 hover:bg-red-100 rounded-lg p-3 transition"
                        >
                          <div className="font-bold text-red-900">
                            🤷 Olej sprawę (nic nie wysyłaj)
                          </div>
                          <div className="text-xs text-red-800 mt-0.5">
                            Zatrzymujesz towar i pieniądze, ale ryzykujesz znaczny spadek reputacji w branży.
                          </div>
                        </button>
                      </div>
                    </div>
                  );
                })()}

                {/* Decyzje dla odpowiedzi z NEGOCJACJI */}
                {selectedNeg && !selected.resolved && (selectedNeg.status === 'accepted' || selectedNeg.status === 'counter') && (() => {
                  const activeTerms =
                    selectedNeg.status === 'counter' && selectedNeg.counter
                      ? selectedNeg.counter
                      : selectedNeg.proposed;
                  const stockNow = state.company.resources[selectedNeg.resId] || 0;
                  const hasStock = stockNow >= selectedNeg.amount;
                  const missingWorker = activeTerms.employeeSwap === 'give_worker' && totalWorkers < 1;
                  const missingItem =
                    Boolean(activeTerms.officeItemId) &&
                    !state.company.inventory.includes(activeTerms.officeItemId!);
                  const canFinalize = hasStock && !missingWorker && !missingItem;
                  const midPrice = selectedNeg.counter
                    ? Math.max(1, Math.round((selectedNeg.proposed.unitPrice + selectedNeg.counter.unitPrice) / 2))
                    : activeTerms.unitPrice;

                  return (
                    <div className="mt-6 border-t border-stone-200 pt-4 space-y-2.5">
                      <div className="text-xs uppercase tracking-wide text-stone-500">
                        Decyzja w sprawie negocjacji (stan w magazynie: {stockNow} / {selectedNeg.amount} szt.)
                      </div>

                      {!hasStock && (
                        <div className="text-xs text-red-700 bg-red-50 border border-red-200 rounded p-2.5">
                          ⚠ Brak wystarczającej ilości towaru w magazynie — prawdopodobnie sprzedałeś go już innemu kontrahentowi.
                        </div>
                      )}
                      {missingWorker && (
                        <div className="text-xs text-red-700 bg-red-50 border border-red-200 rounded p-2.5">
                          ⚠ Brak pracownika do przekazania w ramach tej umowy.
                        </div>
                      )}
                      {missingItem && (
                        <div className="text-xs text-red-700 bg-red-50 border border-red-200 rounded p-2.5">
                          ⚠ Nie posiadasz już zadeklarowanego przedmiotu biurowego ({activeTerms.officeItemId}).
                        </div>
                      )}

                      <div className="flex flex-col gap-2">
                        <button
                          type="button"
                          disabled={!canFinalize}
                          onClick={() => respondToNegotiation(selectedNeg.id, 'accept')}
                          className="text-left border-2 border-emerald-500 bg-emerald-50 hover:bg-emerald-100 rounded-lg p-3 transition disabled:opacity-40"
                        >
                          <div className="font-bold text-emerald-900">
                            {selectedNeg.status === 'counter'
                              ? `✓ Akceptuj kontrofertę (${formatMoney(activeTerms.unitPrice * selectedNeg.amount, state)})`
                              : `✓ Podpisz umowę i sprzedaj (${formatMoney(activeTerms.unitPrice * selectedNeg.amount, state)})`}
                          </div>
                          <div className="text-xs text-emerald-800 mt-0.5">
                            Towar zejdzie z magazynu od razu, a gotówka (lub pierwsza rata i dodatki) trafi do firmy.
                          </div>
                        </button>

                        {selectedNeg.status === 'counter' && selectedNeg.round < 3 && (
                          <button
                            type="button"
                            onClick={() => respondToNegotiation(selectedNeg.id, 'counter')}
                            className="text-left border-2 border-blue-300 bg-blue-50 hover:bg-blue-100 rounded-lg p-3 transition"
                          >
                            <div className="font-bold text-blue-900">
                              💬 Negocjuj dalej — zaproponuj {formatMoney(midPrice, state)}/szt.
                            </div>
                            <div className="text-xs text-blue-800 mt-0.5">
                              Spotkanie w połowie drogi między Twoją ofertą a kontrofertą kupca. Odpowiedź w następnej turze.
                            </div>
                          </button>
                        )}

                        <button
                          type="button"
                          onClick={() => respondToNegotiation(selectedNeg.id, 'reject')}
                          className="text-left border-2 border-stone-200 hover:border-red-400 hover:bg-red-50 rounded-lg p-3 transition"
                        >
                          <div className="font-semibold text-stone-800">✕ Odrzuć i zakończ rozmowy</div>
                        </button>
                      </div>
                    </div>
                  );
                })()}

                {/* Decyzje dla wyniku LICYTACJI */}
                {selectedAuc && !selected.resolved && selectedAuc.status === 'won' && (() => {
                  const stockNow = state.company.resources[selectedAuc.resId] || 0;
                  const hasStock = stockNow >= selectedAuc.amount;
                  const totalWin = Math.round((selectedAuc.winningUnitPrice ?? 0) * selectedAuc.amount);

                  return (
                    <div className="mt-6 border-t border-stone-200 pt-4 space-y-2.5">
                      <div className="text-xs uppercase tracking-wide text-stone-500">
                        Rozstrzygnięcie licytacji (stan w magazynie: {stockNow} / {selectedAuc.amount} szt.)
                      </div>

                      {!hasStock && (
                        <div className="text-xs text-red-700 bg-red-50 border border-red-200 rounded p-2.5">
                          ⚠ Brak wystarczającej ilości towaru w magazynie, aby sfinalizować licytację.
                        </div>
                      )}

                      <div className="flex flex-col gap-2">
                        <button
                          type="button"
                          disabled={!hasStock}
                          onClick={() => respondToAuction(selectedAuc.id, 'accept')}
                          className="text-left border-2 border-emerald-500 bg-emerald-50 hover:bg-emerald-100 rounded-lg p-3 transition disabled:opacity-40"
                        >
                          <div className="font-bold text-emerald-900">
                            🔨 Przybij młotkiem i sprzedaj za {formatMoney(totalWin, state)}
                          </div>
                          <div className="text-xs text-emerald-800 mt-0.5">
                            Zwycięzca: {selectedAuc.winnerBuyerName} · płatność od razu do kasy firmy.
                          </div>
                        </button>

                        <button
                          type="button"
                          onClick={() => respondToAuction(selectedAuc.id, 'reject')}
                          className="text-left border-2 border-stone-200 hover:border-red-400 hover:bg-red-50 rounded-lg p-3 transition"
                        >
                          <div className="font-semibold text-stone-800">
                            ✕ Anuluj licytację (-2 opinia w branży)
                          </div>
                        </button>
                      </div>
                    </div>
                  );
                })()}

                {/* Po decyzji */}
                {selected.resolved && selected.resolvedChoiceId && (
                  <div className="mt-6 border-t border-stone-200 pt-4">
                    {selected.resolvedChoiceId === '__expired__' ? (
                      <p className="text-sm text-stone-500 italic">
                        Zignorowano. Sprawa się przedawniła.
                      </p>
                    ) : (
                      <p className="text-sm text-stone-500 italic">
                        Decyzja: {selected.choices?.find(c => c.id === selected.resolvedChoiceId)?.label ?? selected.resolvedChoiceId}
                      </p>
                    )}
                  </div>
                )}
              </article>
            ) : (
              <p className="text-stone-500 text-sm">Wybierz wiadomość z listy po lewej.</p>
            )}
          </div>
        </div>
      )}
    </div>
  );
}