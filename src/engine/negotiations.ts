import type {
  GameState,
  TradeBuyer,
  TradeNegotiation,
  TradeNegotiationTerms,
  PendingAuction,
  TradeSpecialCategory,
  TradeProductDefinition,
} from './types';
import { makeRng } from './rng';
import { recomputeReputation } from './reputation';
import { formatMoney } from './currency';
import { getPriceIndex, scaleByInflation } from './economy';
import { MAX_NEWS, COMPANY_SIZE_CONFIG, WORKER_CONFIG } from './constants';
import { grantEquityToCompetitor } from './competition';
import { captureUndoSnapshot, recordTurnAction } from './actions';
import { estimateStoredTradeItem, getGoodsActivityId } from './tradeHelper';
import { estimateStoredProducedItem } from './productionHelper';
import tradeData from '../data/trade_data.json';

const clamp = (x: number) => Math.max(0, Math.min(100, x));
const MAX_NEGOTIATION_ROUNDS = 3;

export interface StartNegotiationParams {
  buyer: TradeBuyer;
  resId: string;
  amount: number;
  baselineUnitPrice: number;
  productName: string;
  specialCategory: TradeSpecialCategory | null;
  terms: TradeNegotiationTerms;
}

export interface StartAuctionParams {
  resId: string;
  amount: number;
  reserveUnitPrice: number;
  productName: string;
  specialCategory: TradeSpecialCategory | null;
  participants: Array<{
    buyer: TradeBuyer;
    baselineUnitPrice: number;
  }>;
}

/** Wylicza efektywny mnożnik ceny, na jaki kupiec jest skłonny przystać przy danych warunkach. */
export function evaluateNegotiationFairness(
  state: GameState,
  baselineUnitPrice: number,
  amount: number,
  terms: TradeNegotiationTerms
): {
  targetUnitPrice: number;
  priceRatio: number;
  chanceLabel: string;
  chanceTone: 'high' | 'medium' | 'risky' | 'extreme';
} {
  let allowance = 1.05; // +5% marginesu na bazie samej rozmowy

  // Raty zwiększają gotowość kupca do wyższej ceny
  const instTierBonus =
    terms.installments === 24
      ? 0.16
      : terms.installments === 12
        ? 0.12
        : terms.installments === 6
          ? 0.08
          : terms.installments === 2
            ? 0.04
            : 0;
  allowance += instTierBonus * Math.max(0, Math.min(1, terms.installmentShare));

  // Barter (kupiec płaci 30% własnym towarem) — lżej dla jego gotówki
  if (terms.barter) {
    allowance += 0.09;
  }

  // Reputacja branżowa lekko pomaga w negocjacjach
  const repMod = ((state.company.reputation.opiniaBranza ?? 50) - 50) * 0.002;
  allowance += repMod;

  // Wymiana pracownika i bonusy majątkowe przeliczone na wartość 1 sztuki
  const safeAmount = Math.max(1, amount);
  const zlecenieValue = scaleByInflation(WORKER_CONFIG.zlecenie.wage * 1.4, state);
  const itemBonusValue = scaleByInflation(4500, state);

  let flatBonus = 0;
  if (terms.employeeSwap === 'give_worker') flatBonus += zlecenieValue;
  if (terms.employeeSwap === 'take_worker') flatBonus -= zlecenieValue;
  if (terms.officeItemId) flatBonus += itemBonusValue;
  if (terms.equityPercent > 0) {
    flatBonus += Math.round(baselineUnitPrice * safeAmount * (terms.equityPercent * 0.05));
  }

  const targetUnitPrice = Math.max(
    1,
    Math.round(baselineUnitPrice * allowance + flatBonus / safeAmount)
  );
  const priceRatio = terms.unitPrice / Math.max(1, targetUnitPrice);

  if (priceRatio <= 1.02) {
    return { targetUnitPrice, priceRatio, chanceLabel: 'Wysoka szansa na zgodę', chanceTone: 'high' };
  }
  if (priceRatio <= 1.18) {
    return { targetUnitPrice, priceRatio, chanceLabel: 'Umiarkowana (możliwa kontroferta)', chanceTone: 'medium' };
  }
  if (priceRatio <= 1.38) {
    return { targetUnitPrice, priceRatio, chanceLabel: 'Ryzykowna (twarde targi)', chanceTone: 'risky' };
  }
  return { targetUnitPrice, priceRatio, chanceLabel: 'Zaporowa (wysokie ryzyko odrzucenia)', chanceTone: 'extreme' };
}

export function describeTermsSummary(
  state: GameState,
  amount: number,
  terms: TradeNegotiationTerms
): string {
  const gross = Math.round(terms.unitPrice * amount);
  const parts: string[] = [
    `${formatMoney(terms.unitPrice, state)}/szt. (łącznie ${formatMoney(gross, state)})`,
  ];

  if (terms.installmentShare > 0 && terms.installments > 1) {
    const pct = Math.round(terms.installmentShare * 100);
    parts.push(`${pct}% w ${terms.installments} ratach`);
  } else {
    parts.push('płatność od razu');
  }

  if (terms.barter) parts.push('30% barter (towar)');
  if (terms.employeeSwap === 'take_worker') parts.push('+1 pracownik (zlecenie) dla Ciebie');
  if (terms.employeeSwap === 'give_worker') parts.push('przekazujesz 1 pracownika');
  if (terms.equityPercent > 0) parts.push(`oddajesz ${terms.equityPercent}% udziałów`);
  if (terms.officeItemId) parts.push(`dorzucasz przedmiot: ${terms.officeItemId}`);

  return parts.join(' · ');
}

/**
 * Wysyła propozycję negocjacyjną do kupca (BEZ blokowania towaru w magazynie —
 * możesz negocjować z kilkoma kontrahentami naraz i wybrać najlepszą ofertę w nast. turze).
 */
export function startNegotiation(state: GameState, params: StartNegotiationParams): GameState {
  const { buyer, resId, amount, baselineUnitPrice, productName, specialCategory, terms } = params;
  if (amount <= 0 || terms.unitPrice <= 0) return state;

  const available = state.company.resources[resId] || 0;
  if (available < amount) return state;

  // Nie wysyłamy duplikatu do tego samego kupca na ten sam towar w tej samej turze
  const existing = (state.pendingNegotiations ?? []).find(
    n =>
      n.buyerId === buyer.id &&
      n.resId === resId &&
      (n.status === 'pending' || n.status === 'accepted' || n.status === 'counter')
  );
  if (existing) return state;

  const quality = resId.startsWith('prod_')
    ? estimateStoredProducedItem(state, resId).quality
    : estimateStoredTradeItem(state, resId).quality;

  if (buyer.req?.minQuality && quality < buyer.req.minQuality) return state;

  const isCompetitor = buyer.id.startsWith('comp_');
  const sanitizedTerms: TradeNegotiationTerms = {
    ...terms,
    unitPrice: Math.max(1, Math.round(terms.unitPrice)),
    installmentShare: terms.installments <= 1 ? 0 : Math.max(0, Math.min(1, terms.installmentShare)),
    equityPercent: isCompetitor ? Math.max(0, Math.min(10, terms.equityPercent)) : 0,
    officeItemId:
      terms.officeItemId && state.company.inventory.includes(terms.officeItemId)
        ? terms.officeItemId
        : null,
  };

  const s = captureUndoSnapshot(state);
  if (!Array.isArray(s.pendingNegotiations)) s.pendingNegotiations = [];

  const neg: TradeNegotiation = {
    id: `neg_${s.turn}_${s.pendingNegotiations.length}_${buyer.id}`,
    createdTurn: s.turn,
    round: 1,
    buyerId: buyer.id,
    buyerName: buyer.name,
    buyerIsCompetitor: isCompetitor,
    buyerComplaints: buyer.complaints,
    resId,
    productName,
    quality,
    specialCategory,
    amount,
    baselineUnitPrice,
    proposed: sanitizedTerms,
    status: 'pending',
  };

  s.pendingNegotiations.push(neg);

  recordTurnAction(s, {
    icon: '🤝',
    category: 'Negocjacje',
    text: `Wysłano ofertę do ${buyer.name}: ${amount} szt. „${productName}” (${describeTermsSummary(s, amount, sanitizedTerms)}).`,
    target: 'sell',
  });

  return s;
}

/**
 * Wystawia partię towaru na licytację pomiędzy kilkoma zainteresowanymi kupcami (rozstrzygnięcie w nast. turze).
 */
export function startAuction(state: GameState, params: StartAuctionParams): GameState {
  const { resId, amount, reserveUnitPrice, productName, specialCategory, participants } = params;
  if (amount <= 0 || participants.length < 2) return state;

  const available = state.company.resources[resId] || 0;
  if (available < amount) return state;

  const alreadyRunning = (state.pendingAuctions ?? []).some(
    a => a.resId === resId && (a.status === 'pending' || a.status === 'won')
  );
  if (alreadyRunning) return state;

  const quality = resId.startsWith('prod_')
    ? estimateStoredProducedItem(state, resId).quality
    : estimateStoredTradeItem(state, resId).quality;

  const s = captureUndoSnapshot(state);
  if (!Array.isArray(s.pendingAuctions)) s.pendingAuctions = [];

  const auction: PendingAuction = {
    id: `auc_${s.turn}_${s.pendingAuctions.length}`,
    createdTurn: s.turn,
    resId,
    productName,
    quality,
    specialCategory,
    amount,
    reserveUnitPrice: Math.max(1, Math.round(reserveUnitPrice)),
    participants: participants.map(p => ({
      buyerId: p.buyer.id,
      buyerName: p.buyer.name,
      baselineUnitPrice: p.baselineUnitPrice,
      complaints: p.buyer.complaints,
    })),
    status: 'pending',
  };

  s.pendingAuctions.push(auction);

  recordTurnAction(s, {
    icon: '🔨',
    category: 'Licytacja',
    text: `Wystawiono ${amount} szt. „${productName}” na licytację dla ${participants.length} kupców (cena min.: ${formatMoney(auction.reserveUnitPrice, s)}/szt.).`,
    target: 'sell',
  });

  return s;
}

/**
 * Rozpatruje oczekujące negocjacje na początku nowej tury i wrzuca odpowiedzi do Skrzynki odbiorczej.
 */
export function resolvePendingNegotiations(state: GameState): void {
  const list = state.pendingNegotiations ?? [];
  if (list.length === 0) return;

  for (let i = 0; i < list.length; i++) {
    const neg = list[i];
    if (neg.status !== 'pending') continue;

    const rng = makeRng(`${state.seed}:neg-resolve:${neg.id}`, state.turn * 47 + neg.round * 13 + i);
    const { targetUnitPrice, priceRatio } = evaluateNegotiationFairness(
      state,
      neg.baselineUnitPrice,
      neg.amount,
      neg.proposed
    );

    const moodRoll = (rng.next() - 0.5) * 0.14; // -7% .. +7%
    const effectiveRatio = priceRatio + moodRoll;

    if (effectiveRatio <= 1.03) {
      neg.status = 'accepted';
      state.news.unshift({
        id: `negotiation_acc_${state.turn}_${i}_${neg.id}`,
        turn: state.turn,
        year: state.year,
        quarter: state.quarter,
        headline: `🤝 ${neg.buyerName} akceptuje warunki (${neg.productName})`,
        body: [
          `Kontrahent ${neg.buyerName} zgodził się na Twoją propozycję zakupu ${neg.amount} szt. „${neg.productName}” (jakość ${neg.quality}/10).`,
          ``,
          `Uzgodnione warunki:`,
          `• ${describeTermsSummary(state, neg.amount, neg.proposed)}`,
          ``,
          `Możesz sfinalizować umowę poniżej albo wybrać lepszą ofertę z innych rozmów (towar zejdzie z magazynu dopiero w momencie podpisania).`,
        ].join('\n'),
        category: 'economy',
        read: false,
        resolved: false,
        negotiationId: neg.id,
      });
    } else if (effectiveRatio <= 1.38 && neg.round < MAX_NEGOTIATION_ROUNDS) {
      const counterUnitPrice = Math.max(
        1,
        Math.round(targetUnitPrice * (0.94 + rng.next() * 0.10))
      );
      const counterTerms: TradeNegotiationTerms = {
        ...neg.proposed,
        unitPrice: Math.min(neg.proposed.unitPrice - 1, counterUnitPrice),
        installmentShare:
          neg.proposed.installmentShare === 0 && rng.next() < 0.35
            ? 0.5
            : neg.proposed.installmentShare,
        installments:
          neg.proposed.installmentShare === 0 && neg.proposed.installments === 1
            ? 6
            : neg.proposed.installments,
      };
      if (counterTerms.unitPrice < 1) counterTerms.unitPrice = 1;
      if (counterTerms.installmentShare === 0) counterTerms.installments = 1;

      neg.counter = counterTerms;
      neg.status = 'counter';

      state.news.unshift({
        id: `negotiation_cnt_${state.turn}_${i}_${neg.id}`,
        turn: state.turn,
        year: state.year,
        quarter: state.quarter,
        headline: `💬 Kontroferta od ${neg.buyerName} (${neg.productName})`,
        body: [
          `${neg.buyerName} uważa, że Twoja cena za ${neg.amount} szt. „${neg.productName}” jest zbyt wysoka, ale chce się dogadać (runda ${neg.round}/${MAX_NEGOTIATION_ROUNDS}).`,
          ``,
          `Twoja propozycja:`,
          `• ${describeTermsSummary(state, neg.amount, neg.proposed)}`,
          ``,
          `Kontroferta kupca:`,
          `• ${describeTermsSummary(state, neg.amount, counterTerms)}`,
        ].join('\n'),
        category: 'economy',
        read: false,
        resolved: false,
        negotiationId: neg.id,
      });
    } else {
      neg.status = 'rejected';
      state.news.unshift({
        id: `negotiation_rej_${state.turn}_${i}_${neg.id}`,
        turn: state.turn,
        year: state.year,
        quarter: state.quarter,
        headline: `✕ ${neg.buyerName} odrzuca negocjacje (${neg.productName})`,
        body: `${neg.buyerName} uznał Twoje warunki za ${neg.amount} szt. „${neg.productName}” (${describeTermsSummary(state, neg.amount, neg.proposed)}) za nie do przyjęcia i zakończył rozmowy.`,
        category: 'economy',
        read: false,
        resolved: true,
        negotiationId: neg.id,
      });
    }

    if (state.news.length > MAX_NEWS) state.news.pop();
  }
}

/**
 * Symuluje licytacje między kupcami na początku nowej tury i wrzuca wynik do Skrzynki.
 */
export function resolvePendingAuctions(state: GameState): void {
  const auctions = state.pendingAuctions ?? [];
  if (auctions.length === 0) return;

  for (let i = 0; i < auctions.length; i++) {
    const auc = auctions[i];
    if (auc.status !== 'pending') continue;

    const rng = makeRng(`${state.seed}:auction-resolve:${auc.id}`, state.turn * 61 + i * 19);

    // Każdy uczestnik losuje swój tajny sufit licytacji (102%..136% jego ceny bazowej)
    const maxBids = auc.participants.map(p => ({
      ...p,
      maxBid: Math.max(1, Math.round(p.baselineUnitPrice * (1.02 + rng.next() * 0.34))),
    }));

    maxBids.sort((a, b) => b.maxBid - a.maxBid);
    const leader = maxBids[0];
    const runnerUp = maxBids[1];

    const log: string[] = [];
    const startBid = Math.max(
      auc.reserveUnitPrice,
      Math.round(Math.min(...maxBids.map(m => m.baselineUnitPrice)) * 0.95)
    );

    if (!leader || leader.maxBid < auc.reserveUnitPrice) {
      auc.status = 'failed';
      auc.biddingLog = [
        `• Cena wywoławcza: ${formatMoney(auc.reserveUnitPrice, state)}/szt.`,
        `• Żaden z ${auc.participants.length} kupców nie zdecydował się przebić ceny minimalnej.`,
      ];

      state.news.unshift({
        id: `auction_fail_${state.turn}_${i}_${auc.id}`,
        turn: state.turn,
        year: state.year,
        quarter: state.quarter,
        headline: `🔨 Licytacja bez rozstrzygnięcia (${auc.productName})`,
        body: [
          `Licytacja ${auc.amount} szt. „${auc.productName}” zakończyła się fiaskiem — kupcy uznali cenę minimalną (${formatMoney(auc.reserveUnitPrice, state)}/szt.) za zaporową.`,
          ``,
          `Przebieg:`,
          ...auc.biddingLog,
        ].join('\n'),
        category: 'economy',
        read: false,
        resolved: true,
        auctionId: auc.id,
      });
    } else {
      // Zwycięzca płaci nieco ponad sufit drugiego oferenta (lub cenę minimalną, jeśli drugi odpadł wcześniej)
      const step = Math.max(2, Math.round(leader.baselineUnitPrice * 0.04));
      const secondCap = runnerUp ? runnerUp.maxBid : auc.reserveUnitPrice;
      const winningUnitPrice = Math.min(
        leader.maxBid,
        Math.max(auc.reserveUnitPrice, Math.min(leader.maxBid, secondCap + step))
      );

      log.push(`• Otwarcie licytacji (${auc.participants.length} kupców): start od ${formatMoney(startBid, state)}/szt.`);
      if (runnerUp && runnerUp.maxBid >= auc.reserveUnitPrice) {
        log.push(`• ${runnerUp.buyerName} podbija stawkę aż do ${formatMoney(runnerUp.maxBid, state)}/szt.`);
        log.push(`• ${leader.buyerName} przebija na ${formatMoney(winningUnitPrice, state)}/szt. — reszta pasuje!`);
      } else {
        log.push(`• Pozostali kupcy wycofali się przy cenie minimalnej.`);
        log.push(`• ${leader.buyerName} wygrywa ofertą ${formatMoney(winningUnitPrice, state)}/szt.`);
      }

      auc.status = 'won';
      auc.winnerBuyerId = leader.buyerId;
      auc.winnerBuyerName = leader.buyerName;
      auc.winningUnitPrice = winningUnitPrice;
      auc.winnerComplaints = leader.complaints;
      auc.biddingLog = log;

      const totalWin = Math.round(winningUnitPrice * auc.amount);
      state.news.unshift({
        id: `auction_win_${state.turn}_${i}_${auc.id}`,
        turn: state.turn,
        year: state.year,
        quarter: state.quarter,
        headline: `🔨 Wynik licytacji: ${leader.buyerName} daje ${formatMoney(totalWin, state)}`,
        body: [
          `Zakończyła się licytacja ${auc.amount} szt. „${auc.productName}” (jakość ${auc.quality}/10).`,
          `Zwycięzca: ${leader.buyerName} — ${formatMoney(winningUnitPrice, state)}/szt. (łącznie ${formatMoney(totalWin, state)} gotówką).`,
          ``,
          `Przebieg licytacji:`,
          ...log,
        ].join('\n'),
        category: 'economy',
        read: false,
        resolved: false,
        auctionId: auc.id,
      });
    }

    if (state.news.length > MAX_NEWS) state.news.pop();
  }
}

/**
 * Rozlicza kwartalne raty z wynegocjowanych wcześniej kontraktów (wywoływane przed tickEconomy).
 */
export function resolveTradeReceivables(state: GameState): { lines: string[]; total: number } {
  const list = state.tradeReceivables ?? [];
  if (list.length === 0) return { lines: [], total: 0 };

  let total = 0;
  const lines: string[] = [];
  const remaining = [];

  for (const rec of list) {
    if (rec.quartersLeft <= 0) continue;
    total += rec.amountPerQuarter;
    state.company.finances.stanKonta += rec.amountPerQuarter;
    state.company.finances.wplywy.przychodyZDzialalnosci += rec.amountPerQuarter;

    const nextLeft = rec.quartersLeft - 1;
    lines.push(
      `• Rata od ${rec.buyerName} („${rec.productName}”): +${formatMoney(rec.amountPerQuarter, state)}${nextLeft > 0 ? ` (pozostało ${nextLeft} rat)` : ' (spłacono w całości)'}.`
    );

    if (nextLeft > 0) {
      remaining.push({ ...rec, quartersLeft: nextLeft });
    }
  }

  state.tradeReceivables = remaining;
  return { lines, total };
}

function addBarterGoods(state: GameState, barterValue: number, seedKey: string): string {
  const goodsAct = getGoodsActivityId(state);
  const tradeRecord = tradeData as unknown as Record<string, { products?: TradeProductDefinition[] }>;
  const products = (
    tradeRecord[goodsAct]?.products ??
    tradeRecord.handel_odziez?.products ??
    []
  ).filter(p => !p.isMysteryBag && p.alwaysSpecial !== 'bialy_kruk');

  const currentStock = Object.values(state.company.resources).reduce((a, b) => a + b, 0);
  const capacity =
    state.company.warehouseCapacity || COMPANY_SIZE_CONFIG[state.company.size].warehouseCapacity;
  const freeSpace = Math.max(0, capacity - currentStock);

  if (products.length === 0 || freeSpace <= 0) {
    const fallbackCash = Math.round(barterValue * 0.85);
    state.company.finances.stanKonta += fallbackCash;
    state.company.finances.wplywy.przychodyZDzialalnosci += fallbackCash;
    return `brak miejsca w magazynie na barter → zamieniono na ${formatMoney(fallbackCash, state)} gotówki`;
  }

  const rng = makeRng(`${state.seed}:barter:${seedKey}`, state.turn * 73 + 5);
  const picked = rng.pick(products);
  const qRange = picked.qualityRange ?? [picked.quality ?? 5, picked.quality ?? 5];
  const rolledQ = rng.int(qRange[0], qRange[1]);
  const unitVal = Math.max(10, Math.round(picked.basePrice * getPriceIndex(state)));
  const units = Math.max(1, Math.min(freeSpace, Math.round((barterValue * 1.1) / unitVal)));

  const resId = `item__${picked.id}__q${rolledQ}`;
  state.company.resources[resId] = (state.company.resources[resId] || 0) + units;

  return `barter: +${units} szt. „${picked.name}” (jakość ${rolledQ}/10)`;
}

function applyDealFinalization(
  state: GameState,
  params: {
    buyerId: string;
    buyerName: string;
    buyerIsCompetitor: boolean;
    buyerComplaints: boolean;
    resId: string;
    productName: string;
    quality: number;
    specialCategory: TradeSpecialCategory | null;
    amount: number;
    terms: TradeNegotiationTerms;
    dealKey: string;
  }
): string | null {
  const available = state.company.resources[params.resId] || 0;
  if (available < params.amount) return null;

  if (params.terms.employeeSwap === 'give_worker') {
    const emp = state.company.employees;
    if (emp.zlecenie + emp.uop + emp.bezUmowy < 1) return null;
  }
  if (params.terms.officeItemId && !state.company.inventory.includes(params.terms.officeItemId)) {
    return null;
  }

  // Zdejmujemy towar z magazynu
  state.company.resources[params.resId] -= params.amount;
  if (state.company.resources[params.resId] <= 0) {
    delete state.company.resources[params.resId];
  }

  const gross = Math.round(params.terms.unitPrice * params.amount);
  const extrasSummary: string[] = [];

  let cashTotal = gross;
  if (params.terms.barter) {
    const barterValue = Math.round(gross * 0.30);
    cashTotal = gross - barterValue;
    extrasSummary.push(addBarterGoods(state, barterValue, params.dealKey));
  }

  let upfrontCash = cashTotal;
  if (params.terms.installmentShare > 0 && params.terms.installments > 1) {
    const installmentPool = Math.round(cashTotal * params.terms.installmentShare);
    upfrontCash = cashTotal - installmentPool;
    const perQuarter = Math.max(1, Math.round(installmentPool / params.terms.installments));

    // Pierwsza rata wpływa od razu z zaliczką, reszta w kolejnych kwartałach
    upfrontCash += perQuarter;
    if (params.terms.installments > 1) {
      if (!Array.isArray(state.tradeReceivables)) state.tradeReceivables = [];
      state.tradeReceivables.push({
        id: `rec_${state.turn}_${state.tradeReceivables.length}`,
        buyerName: params.buyerName,
        productName: params.productName,
        amountPerQuarter: perQuarter,
        quartersLeft: params.terms.installments - 1,
      });
      extrasSummary.push(
        `${params.terms.installments - 1} rat po ${formatMoney(perQuarter, state)}/kw.`
      );
    }
  }

  if (upfrontCash > 0) {
    state.company.finances.stanKonta += upfrontCash;
    state.company.finances.wplywy.przychodyZDzialalnosci += upfrontCash;
  }

  // Wymiana pracownika
  if (params.terms.employeeSwap === 'take_worker') {
    state.company.employees.zlecenie += 1;
    extrasSummary.push('+1 pracownik (zlecenie)');
  } else if (params.terms.employeeSwap === 'give_worker') {
    const emp = state.company.employees;
    if (emp.zlecenie > 0) emp.zlecenie -= 1;
    else if (emp.uop > 0) emp.uop -= 1;
    else if (emp.bezUmowy > 0) emp.bezUmowy -= 1;
    extrasSummary.push('-1 pracownik');
  }

  // Udziały dla konkurenta
  if (params.terms.equityPercent > 0 && params.buyerIsCompetitor) {
    const compId = params.buyerId.replace(/^comp_/, '');
    grantEquityToCompetitor(state, compId, params.terms.equityPercent, 0);
    extrasSummary.push(`przekazano ${params.terms.equityPercent}% udziałów`);
  }

  // Przedmiot z biura
  if (params.terms.officeItemId) {
    state.company.inventory = state.company.inventory.filter(id => id !== params.terms.officeItemId);
    extrasSummary.push(`przekazano przedmiot: ${params.terms.officeItemId}`);
  }

  // Reputacja proporcjonalna do realnej wartości transakcji + Biały Kruk
  const realValue = gross / getPriceIndex(state);
  let repGain = realValue >= 1500 ? Math.min(3, Math.max(1, Math.floor(realValue / 6000))) : 0;
  if (params.specialCategory === 'bialy_kruk') repGain += 2;
  if (repGain > 0) {
    state.company.reputation.opiniaBranza = clamp(state.company.reputation.opiniaBranza + repGain);
  }

  // Ryzyko reklamacji dla słabej jakości
  if (params.buyerComplaints && params.quality < 5) {
    const compRng = makeRng(`${state.seed}:deal-comp:${params.dealKey}`, state.turn * 41);
    const chance = 0.55 - params.quality * 0.1;
    if (compRng.next() < chance) {
      state.pendingComplaints.push({
        id: `comp_deal_${state.turn}_${state.pendingComplaints.length}`,
        itemName: params.productName,
        buyerName: params.buyerName,
        penalty: 10 - params.quality,
      });
    }
  }

  state.company.reputation = recomputeReputation(state);

  const extraText = extrasSummary.length > 0 ? ` (${extrasSummary.join(', ')})` : '';
  return `Sfinalizowano umowę z ${params.buyerName}: ${params.amount} szt. „${params.productName}” → +${formatMoney(upfrontCash, state)} od razu${extraText}.`;
}

/**
 * Obsługa decyzji gracza w Skrzynce odbiorczej dla odpowiedzi z negocjacji.
 */
export function respondToNegotiation(
  state: GameState,
  negotiationId: string,
  action: 'accept' | 'counter' | 'reject'
): GameState {
  const idx = (state.pendingNegotiations ?? []).findIndex(n => n.id === negotiationId);
  if (idx < 0) return state;

  const orig = state.pendingNegotiations![idx];
  if (orig.status !== 'accepted' && orig.status !== 'counter') return state;

  const s = structuredClone(state);
  s.undoStack = [];
  const neg = s.pendingNegotiations![idx];
  const newsItem = s.news.find(n => n.negotiationId === negotiationId && !n.resolved);

  if (action === 'reject') {
    neg.status = 'cancelled';
    if (newsItem) {
      newsItem.resolved = true;
      newsItem.resolvedChoiceId = 'Odrzucono / wycofano się z negocjacji';
      newsItem.read = true;
    }
    recordTurnAction(s, {
      icon: '✕',
      category: 'Negocjacje',
      text: `Zakończono negocjacje z ${neg.buyerName} (${neg.productName}) bez podpisania umowy.`,
      target: 'news',
      canUndo: false,
    });
    return s;
  }

  if (action === 'counter') {
    if (neg.status !== 'counter' || !neg.counter || neg.round >= MAX_NEGOTIATION_ROUNDS) {
      return state;
    }
    // Kontrpropozycja w połowie drogi między Twoją ofertą a kontrofertą kupca
    const midPrice = Math.max(
      1,
      Math.round((neg.proposed.unitPrice + neg.counter.unitPrice) / 2)
    );
    neg.proposed = {
      ...neg.counter,
      unitPrice: midPrice,
    };
    neg.counter = undefined;
    neg.round += 1;
    neg.status = 'pending';

    if (newsItem) {
      newsItem.resolved = true;
      newsItem.resolvedChoiceId = `Wysłano kontrpropozycję: ${formatMoney(midPrice, s)}/szt. (runda ${neg.round})`;
      newsItem.read = true;
    }

    recordTurnAction(s, {
      icon: '💬',
      category: 'Negocjacje',
      text: `Wysłano kontrpropozycję do ${neg.buyerName}: ${formatMoney(midPrice, s)}/szt. (odpowiedź w nast. turze).`,
      target: 'news',
      canUndo: false,
    });
    return s;
  }

  // action === 'accept'
  const activeTerms = neg.status === 'counter' && neg.counter ? neg.counter : neg.proposed;
  const summary = applyDealFinalization(s, {
    buyerId: neg.buyerId,
    buyerName: neg.buyerName,
    buyerIsCompetitor: neg.buyerIsCompetitor,
    buyerComplaints: neg.buyerComplaints,
    resId: neg.resId,
    productName: neg.productName,
    quality: neg.quality,
    specialCategory: neg.specialCategory,
    amount: neg.amount,
    terms: activeTerms,
    dealKey: neg.id,
  });

  if (!summary) return state;

  neg.status = 'completed';
  if (newsItem) {
    newsItem.resolved = true;
    newsItem.resolvedChoiceId = 'Podpisano umowę i zrealizowano transakcję';
    newsItem.read = true;
  }

  recordTurnAction(s, {
    icon: '✅',
    category: 'Negocjacje',
    text: summary,
    target: 'news',
    canUndo: false,
  });

  return s;
}

/**
 * Obsługa decyzji gracza w Skrzynce odbiorczej po zakończonej licytacji.
 */
export function respondToAuction(
  state: GameState,
  auctionId: string,
  action: 'accept' | 'reject'
): GameState {
  const idx = (state.pendingAuctions ?? []).findIndex(a => a.id === auctionId);
  if (idx < 0) return state;

  const orig = state.pendingAuctions![idx];
  if (orig.status !== 'won' || !orig.winnerBuyerId || !orig.winningUnitPrice) return state;

  const s = structuredClone(state);
  s.undoStack = [];
  const auc = s.pendingAuctions![idx];
  const newsItem = s.news.find(n => n.auctionId === auctionId && !n.resolved);

  if (action === 'reject') {
    auc.status = 'cancelled';
    s.company.reputation.opiniaBranza = clamp(s.company.reputation.opiniaBranza - 2);
    s.company.reputation = recomputeReputation(s);

    if (newsItem) {
      newsItem.resolved = true;
      newsItem.resolvedChoiceId = 'Anulowano licytację (-2 opinia w branży)';
      newsItem.read = true;
    }

    recordTurnAction(s, {
      icon: '🔨',
      category: 'Licytacja',
      text: `Anulowano wygraną licytację „${auc.productName}” (-2 rep. branży).`,
      target: 'news',
      canUndo: false,
    });
    return s;
  }

  const summary = applyDealFinalization(s, {
    buyerId: auc.winnerBuyerId!,
    buyerName: auc.winnerBuyerName ?? 'Kupiec',
    buyerIsCompetitor: auc.winnerBuyerId!.startsWith('comp_'),
    buyerComplaints: Boolean(auc.winnerComplaints),
    resId: auc.resId,
    productName: auc.productName,
    quality: auc.quality,
    specialCategory: auc.specialCategory,
    amount: auc.amount,
    terms: {
      unitPrice: auc.winningUnitPrice!,
      installmentShare: 0,
      installments: 1,
      barter: false,
      employeeSwap: 'none',
      equityPercent: 0,
      officeItemId: null,
    },
    dealKey: auc.id,
  });

  if (!summary) return state;

  auc.status = 'completed';
  if (newsItem) {
    newsItem.resolved = true;
    newsItem.resolvedChoiceId = `Sprzedano zwycięzcy: ${auc.winnerBuyerName}`;
    newsItem.read = true;
  }

  recordTurnAction(s, {
    icon: '🔨',
    category: 'Licytacja',
    text: summary,
    target: 'news',
    canUndo: false,
  });

  return s;
}