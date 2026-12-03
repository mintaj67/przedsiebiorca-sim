import { useGameStore } from '../../store/gameStore';
import type { ContractType, ScoutType } from '../../engine/types';
import { WORKER_CONFIG, SCOUT_CONFIG, ACCOUNTANT_COST } from '../../engine/constants';
import { scaleByInflation } from '../../engine/economy';
import { formatMoney } from '../../engine/currency';
import {
  TRADE_THROUGHPUT_CONFIG,
  getTradeThroughputLimit,
  getMaxSuppliersPerTurn,
  getMaxProductsPerSupplier,
  getMaxBuyersPerTurn,
  getMaxPriceInquiriesPerTurn,
  getRevenueRange,
} from '../../engine/tradeHelper';

const CONTRACT_PERKS: Record<ContractType, string> = {
  bezUmowy: 'Najniższy koszt, ale pogarsza opinię w Skarbówce i nie obniża podatku dochodowego.',
  zlecenie: 'Średni koszt i umiarkowany wpływ na Skarbówkę. Bez odprawy przy zwolnieniu.',
  uop: 'Największa przepustowość handlowa, poprawia opinię w Skarbówce i jakość w produkcji. Wymaga odprawy przy zwolnieniu.',
};

const ROLE_ICONS: Record<ScoutType, string> = {
  sales: '🕵️',
  product: '🔎',
  buyers: '🤝',
  juniorAnalyst: '🧮',
  seniorAnalyst: '📈',
};

const SCOUT_ROLES: ScoutType[] = ['sales', 'product', 'buyers'];
const ANALYST_ROLES: ScoutType[] = ['juniorAnalyst', 'seniorAnalyst'];

export function EmployeesScreen() {
  const { state, hireWorker, hireScout, toggleAccountant } = useGameStore();
  if (!state) return null;

  const workers = state.company.employees;
  const scouts = state.company.scouts ?? { sales: 0, product: 0 };
  const pendingHires = state.pendingHires ?? [];
  const pendingScoutHires = state.pendingScoutHires ?? [];
  const accountantCost = scaleByInflation(ACCOUNTANT_COST, state);
  const tradeLimit = getTradeThroughputLimit(state);
  const maxSuppliers = getMaxSuppliersPerTurn(state);
  const maxProductsPerSupplier = getMaxProductsPerSupplier(state);
  const maxBuyers = getMaxBuyersPerTurn(state);
  const maxInquiries = getMaxPriceInquiriesPerTurn(state);
  const seniorCount = scouts.seniorAnalyst ?? 0;
  const currentSpread = getRevenueRange(
    1000,
    state.company.reputation.dokladnoscPrzewidywan ?? 50,
    seniorCount
  ).spreadPercent;

  const getPendingCount = (contract: ContractType) =>
    pendingHires
      .filter(h => h.contract === contract)
      .reduce((sum, h) => sum + h.count, 0);

  const getPendingScoutCount = (scoutType: ScoutType) =>
    pendingScoutHires
      .filter(h => h.scoutType === scoutType)
      .reduce((sum, h) => sum + h.count, 0);

  const totalPendingWorkers = pendingHires.reduce((sum, h) => sum + h.count, 0);
  const totalPendingScouts = pendingScoutHires
    .filter(h => SCOUT_CONFIG[h.scoutType]?.group === 'scout')
    .reduce((sum, h) => sum + h.count, 0);
  const totalPendingAnalysts = pendingScoutHires
    .filter(h => SCOUT_CONFIG[h.scoutType]?.group === 'analyst')
    .reduce((sum, h) => sum + h.count, 0);
  const totalPending = totalPendingWorkers + totalPendingScouts + totalPendingAnalysts;

  const renderSpecialistRow = (st: ScoutType) => {
    const cfg = SCOUT_CONFIG[st];
    const count = scouts[st] ?? 0;
    const pending = getPendingScoutCount(st);
    const scaledWage = scaleByInflation(cfg.wage, state);
    const atLimit = count + pending >= cfg.maxCount;

    let bonusLabel = '';
    if (st === 'sales') bonusLabel = `Aktywny limit: ${maxSuppliers} dostawców / turę`;
    else if (st === 'product') bonusLabel = `Aktywny limit: ${maxProductsPerSupplier} produktów u dostawcy`;
    else if (st === 'buyers') bonusLabel = `Aktywny limit: ${maxBuyers} kupców / turę`;
    else if (st === 'juniorAnalyst') bonusLabel = `Aktywny limit: ${maxInquiries} zapytań o cenę / turę`;
    else if (st === 'seniorAnalyst') bonusLabel = `Obecny rozrzut widełek: ±${currentSpread}%`;

    return (
      <div
        key={st}
        className="flex items-center justify-between p-3 border-b border-stone-100 last:border-b-0 gap-3"
      >
        <div>
          <div className="font-semibold flex items-center gap-2 flex-wrap">
            <span>
              {ROLE_ICONS[st]} {cfg.label}
            </span>
            <span className="text-[11px] font-mono bg-stone-100 text-stone-700 border border-stone-200 px-2 py-0.5 rounded-full">
              {count} / {cfg.maxCount}
            </span>
            {pending > 0 && (
              <span className="text-[11px] font-bold bg-amber-100 text-amber-900 border border-amber-300 px-2 py-0.5 rounded-full">
                +{pending} od nast. tury
              </span>
            )}
          </div>
          <div className="text-xs text-stone-700 font-medium mt-0.5">
            Pensja: <span className="font-mono">{formatMoney(scaledWage, state)}</span> / kw. ·{' '}
            <b>{bonusLabel}</b>
          </div>
          <div className="text-[11px] text-stone-500 mt-1">{cfg.description}</div>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => hireScout(st, -1)}
            disabled={count === 0 && pending === 0}
            className="w-8 h-8 rounded border bg-white hover:bg-stone-50 disabled:opacity-30"
          >
            −
          </button>
          <span className="w-10 text-center font-mono">{count}</span>
          <button
            type="button"
            onClick={() => hireScout(st, 1)}
            disabled={atLimit}
            className="w-8 h-8 rounded border bg-white hover:bg-stone-50 disabled:opacity-30"
          >
            +
          </button>
        </div>
      </div>
    );
  };

  return (
    <div className="p-6">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 mb-2">
        <h1 className="text-2xl font-bold">Pracownicy</h1>
        <div className="flex flex-wrap gap-2 shrink-0">
          <div className="bg-white border border-stone-200 rounded-lg px-3.5 py-2 shadow-sm text-right">
            <div className="text-[10px] uppercase font-semibold text-stone-500">
              Przepustowość handlowa / kw.
            </div>
            <div className="text-sm font-bold font-mono text-stone-900">
              {tradeLimit} szt. kupna · {tradeLimit} szt. sprzedaży
            </div>
          </div>

          <div className="bg-white border border-stone-200 rounded-lg px-3.5 py-2 shadow-sm text-right">
            <div className="text-[10px] uppercase font-semibold text-stone-500">
              Zasięg rynkowy / kw.
            </div>
            <div className="text-sm font-bold font-mono text-stone-900">
              {maxSuppliers} dost. · {maxProductsPerSupplier} prod. · {maxBuyers} kupców
            </div>
          </div>

          <div className="bg-white border border-stone-200 rounded-lg px-3.5 py-2 shadow-sm text-right">
            <div className="text-[10px] uppercase font-semibold text-stone-500">
              Analityka cenowa
            </div>
            <div className="text-sm font-bold font-mono text-stone-900">
              {maxInquiries} zapytań/kw. · ±{currentSpread}%
            </div>
          </div>
        </div>
      </div>

      <p className="text-sm text-stone-600 mb-6">
        Pracownicy zwiększają limit obrotu w handlu, obsadzają usługi i przydzielasz ich do produkcji. Scouci poszerzają ofertę rynku, a analitycy finansowi pozwalają precyzyjnie badać ceny kupców. Nowo zakontraktowani dołączają w <b>kolejnej turze</b>.
      </p>

      {totalPending > 0 && (
        <div className="bg-amber-50 border border-amber-300 text-amber-950 rounded-lg p-3.5 mb-5 text-xs sm:text-sm">
          ⏳ Oczekujący na rozpoczęcie pracy w następnym kwartale:{' '}
          {[
            totalPendingWorkers > 0 ? `+${totalPendingWorkers} os. (załoga)` : '',
            totalPendingScouts > 0 ? `+${totalPendingScouts} os. (scouci)` : '',
            totalPendingAnalysts > 0 ? `+${totalPendingAnalysts} os. (analitycy)` : '',
          ]
            .filter(Boolean)
            .join(' · ')}
        </div>
      )}

      {/* KSIĘGOWA */}
      <div className="bg-white rounded-lg shadow-sm border border-stone-200 p-4 mb-6">
        <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-3">
          <div>
            <div className="font-semibold flex items-center gap-2 flex-wrap">
              <span>🧮 Pani Grażyna (Księgowa)</span>
              {state.company.hasAccountant && (
                <span className="text-xs bg-green-100 text-green-800 px-2 py-0.5 rounded font-semibold">
                  Zatrudniona
                </span>
              )}
            </div>
            <div className="text-xs text-stone-600 mt-1">
              Koszt: {formatMoney(accountantCost, state)} / kwartał. Zwiększa opinię w Urzędzie Skarbowym o +3 co turę oraz poprawia dokładność wycen handlowych.
            </div>
          </div>
          <button
            onClick={toggleAccountant}
            className={`px-4 py-2 rounded text-sm font-semibold shrink-0 transition ${
              state.company.hasAccountant
                ? 'bg-red-100 text-red-800 hover:bg-red-200'
                : 'bg-stone-900 text-white hover:bg-stone-800'
            }`}
          >
            {state.company.hasAccountant ? 'Zwolnij' : 'Zatrudnij'}
          </button>
        </div>
      </div>

      {/* SCOUCI HANDLOWI */}
      <div className="bg-white rounded-lg shadow-sm border border-stone-200 p-4 mb-6">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-1 mb-3">
          <h2 className="font-bold">🕵️ Scouci handlowi (osobna rola)</h2>
          <span className="text-xs text-stone-500">
            Bazowo: 3 dostawców · 3 produkty u dostawcy · 3 kupców
          </span>
        </div>
        {SCOUT_ROLES.map(renderSpecialistRow)}
      </div>

      {/* ANALITYCY FINANSOWI */}
      <div className="bg-white rounded-lg shadow-sm border border-stone-200 p-4 mb-6">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-1 mb-3">
          <h2 className="font-bold">📈 Analitycy finansowi</h2>
          <span className="text-xs text-stone-500">
            Bazowo: 2 zapytania o dokładną cenę na turę
          </span>
        </div>
        {ANALYST_ROLES.map(renderSpecialistRow)}
      </div>

      {/* ZATRUDNIENIE ZAŁOGI */}
      <div className="bg-white rounded-lg shadow-sm border border-stone-200 p-4 mb-6">
        <h2 className="font-bold mb-3">Zatrudnienie załogi</h2>
        {(['bezUmowy', 'zlecenie', 'uop'] as ContractType[]).map(c => {
          const count = workers[c];
          const pending = getPendingCount(c);
          const scaledWage = scaleByInflation(WORKER_CONFIG[c].wage, state);
          const throughputBonus = TRADE_THROUGHPUT_CONFIG[c];

          return (
            <div key={c} className="flex items-center justify-between p-3 border-b border-stone-100 last:border-b-0 gap-3">
              <div>
                <div className="font-semibold flex items-center gap-2 flex-wrap">
                  <span>
                    {c === 'bezUmowy' ? 'Bez umowy' : c === 'zlecenie' ? 'Umowa zlecenie' : 'Umowa o pracę'}
                  </span>
                  {pending > 0 && (
                    <span className="text-[11px] font-bold bg-amber-100 text-amber-900 border border-amber-300 px-2 py-0.5 rounded-full">
                      +{pending} od nast. tury
                    </span>
                  )}
                </div>
                <div className="text-xs text-stone-700 font-medium mt-0.5">
                  Pensja: <span className="font-mono">{formatMoney(scaledWage, state)}</span> / kw. · Handel: <b>+{throughputBonus} szt./kw.</b> · Produkcja/Usługi: <b>+1 etat</b>
                </div>
                <div className="text-[11px] text-stone-500 mt-1">
                  {CONTRACT_PERKS[c]}
                </div>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => hireWorker(c, -1)}
                  disabled={count === 0 && pending === 0}
                  className="w-8 h-8 rounded border bg-white hover:bg-stone-50 disabled:opacity-30"
                >
                  −
                </button>
                <span className="w-10 text-center font-mono">{count}</span>
                <button
                  type="button"
                  onClick={() => hireWorker(c, 1)}
                  className="w-8 h-8 rounded border bg-white hover:bg-stone-50"
                >
                  +
                </button>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}