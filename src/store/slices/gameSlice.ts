import type { StateCreator } from 'zustand';
import type {
  ContractType,
  ScoutType,
  GameState,
  Pace,
  InstallmentOption,
  TradeSupplier,
  TradeBuyer,
  TradeProductOffer,
  TradeSpecialCategory,
  SellFraudMethod,
  SellFraudExcuseId,
  BuyFraudMethod,
  BuyFraudExcuseId,
  ServiceOrder,
  NewsItem,
  WarDemandType,
  AcquiredMode,
} from '../../engine/types';
import { MAX_NEWS } from '../../engine/constants';
import {
  nextTurn,
  consumeActivity as consumeActivityEngine,
  resolveEventChoice,
  dismissConsequence,
} from '../../engine/turn';
import {
  undoLastAction as undoLastActionEngine,
  applyHire,
  applyHireScout,
  applyLoan,
  applyChangeActivity,
  applyJoinParty,
  applyLeaveParty,
  applyEmergencyLoan,
  applySetPace,
  buyOfficeItem as buyOfficeItemEngine,
  toggleAccountant,
  changeCompanySize as changeCompanySizeEngine,
  buildBranch as buildBranchEngine,
  buyAd as buyAdEngine,
  rentWarehouse as rentWarehouseEngine,
  buyGoods as buyGoodsEngine,
  askBuyerPrice as askBuyerPriceEngine,
  sellGoods as sellGoodsEngine,
  resolveComplaint as resolveComplaintEngine,
  buyProductionTool as buyProductionToolEngine,
  buyProductionIngredient as buyProductionIngredientEngine,
  runRecipeBatch as runRecipeBatchEngine,
  runProductionBatch as runProductionBatchEngine,
  sellProducedStock as sellProducedStockEngine,
  buyRawMaterials as buyRawMaterialsEngine,
  produceGoods as produceGoodsEngine,
  toggleService as toggleServiceEngine,
  acceptServiceOrder as acceptServiceOrderEngine,
} from '../../engine/actions';
import {
  startNegotiation as startNegotiationEngine,
  startAuction as startAuctionEngine,
  respondToNegotiation as respondToNegotiationEngine,
  respondToAuction as respondToAuctionEngine,
  type StartNegotiationParams,
  type StartAuctionParams,
} from '../../engine/negotiations';
import {
  startSellFraud as startSellFraudEngine,
  respondToFraudExcuse as respondToFraudExcuseEngine,
  respondToFraudFollowup as respondToFraudFollowupEngine,
  startBuyFraud as startBuyFraudEngine,
  respondToBuyFraudExcuse as respondToBuyFraudExcuseEngine,
  respondToBuyFraudFollowup as respondToBuyFraudFollowupEngine,
} from '../../engine/fraud';
import {
  interactWithCompetitor as interactWithCompetitorEngine,
  proposeAlliance as proposeAllianceEngine,
  breakAlliance as breakAllianceEngine,
  takeAllyLoan as takeAllyLoanEngine,
  declareWar as declareWarEngine,
  performWarAction as performWarActionEngine,
  surrenderWar as surrenderWarEngine,
  resolvePlayerWarVictory as resolvePlayerWarVictoryEngine,
  acquireCompetitor as acquireCompetitorEngine,
  buyBackEquity as buyBackEquityEngine,
  requestParentBailout as requestParentBailoutEngine,
} from '../../engine/competition';
import { startTaxCombat } from '../../engine/combat';
import { startChase } from '../../engine/chase';
import { autosave } from '../autosave';

export interface GameSlice {
  doTurn: () => void;
  undoLastAction: () => void;
  consumeActivity: (activityId: string) => void;
  resolveEvent: (eventId: string, choiceId: string) => void;
  dismissConsequence: () => void;
  dismissIntro: () => void;
  joinParty: (partyId: string) => void;
  leaveParty: () => void;
  changeActivity: (activity: string | string[]) => void;
  takeEmergencyLoan: () => void;
  hireWorker: (contract: ContractType, delta: number) => void;
  hireScout: (scoutType: ScoutType, delta: number) => void;
  takeLoan: (source: 'bank' | 'szara_strefa', amount: number) => void;
  setPace: (pace: Pace) => void;
  buyOfficeItem: (itemId: string, price: number) => void;
  toggleAccountant: () => void;
  dismissElection: () => void;
  dismissPresidentialResult: () => void;
  changeCompanySize: (direction: 'up' | 'down') => void;
  buildBranch: () => void;
  buyAd: (type: 'radio' | 'tv' | 'internet') => void;
  rentWarehouse: () => void;
  buyGoods: (
    supplier: TradeSupplier,
    offer: TradeProductOffer,
    amount: number,
    installments?: InstallmentOption
  ) => void;
  askBuyerPrice: (buyer: TradeBuyer, resId: string, offeredUnitPrice: number) => void;
  sellGoods: (
    buyer: TradeBuyer,
    resId: string,
    amount: number,
    unitPrice: number,
    installments?: InstallmentOption,
    productName?: string,
    specialCategory?: TradeSpecialCategory | null
  ) => void;
  startSellFraud: (
    buyer: TradeBuyer,
    resId: string,
    amount: number,
    offeredUnitPrice: number,
    productName: string,
    method: SellFraudMethod
  ) => void;
  respondToFraudExcuse: (fraudId: string, excuseId: SellFraudExcuseId) => void;
  respondToFraudFollowup: (fraudId: string, action: 'send_goods' | 'ignore') => void;
  startBuyFraud: (
    supplier: TradeSupplier,
    offer: TradeProductOffer,
    amount: number,
    method: BuyFraudMethod
  ) => void;
  respondToBuyFraudExcuse: (fraudId: string, excuseId: BuyFraudExcuseId) => void;
  respondToBuyFraudFollowup: (fraudId: string, action: 'pay_money' | 'ignore') => void;
  startNegotiation: (params: StartNegotiationParams) => void;
  startAuction: (params: StartAuctionParams) => void;
  respondToNegotiation: (negotiationId: string, action: 'accept' | 'counter' | 'reject') => void;
  respondToAuction: (auctionId: string, action: 'accept' | 'reject') => void;
  resolveComplaint: (id: string, accept: boolean) => void;
  // --- Konkurencja, sojusze, wojny i przejęcia ---
  interactCompetitor: (compId: string, type: 'positive' | 'negative') => void;
  proposeAlliance: (compId: string) => void;
  breakAlliance: (compId: string) => void;
  takeAllyLoan: (compId: string, amount: number) => void;
  declareWar: (compId: string) => void;
  performWarAction: (compId: string, warActionId: string) => void;
  surrenderWar: (compId: string) => void;
  resolvePlayerWarVictory: (
    warId: string,
    demands: WarDemandType[],
    acquisitionMode?: AcquiredMode
  ) => void;
  acquireCompetitor: (compId: string, postMode: AcquiredMode) => void;
  buyBackEquity: (holderId: string, percent: number) => void;
  requestParentBailout: () => void;
  // --- Produkcja ---
  buyProductionTool: (toolId: string) => void;
  buyProductionIngredient: (offerKey: string, amount: number) => void;
  runRecipeBatch: (
    recipeId: string,
    toolId: string,
    workersCount: number,
    optionalIngredientIds?: string[],
    sellNowAmount?: number
  ) => void;
  runProductionBatch: (
    ingredientId: string,
    toolId: string,
    workersCount: number,
    sellNowAmount?: number
  ) => void;
  sellProducedStock: (resId: string, amount: number) => void;
  buyRawMaterials: (supplier: TradeSupplier, amount: number, installments?: InstallmentOption) => void;
  produceGoods: (rawResId: string, amount: number) => void;
  // --- Usługi ---
  toggleService: (serviceId: string) => void;
  acceptServiceOrder: (order: ServiceOrder) => void;
  // --- Debug ---
  debugSendTestMessage: () => void;
  debugStartTaxCombat: () => void;
  debugStartChase: () => void;
}

interface CommitOptions {
  allowAfterGameOver?: boolean;
}

export const createGameSlice: StateCreator<any, [], [], GameSlice> = (set, get) => {
  const commit = (fn: (s: GameState) => GameState, opts: CommitOptions = {}) => {
    const s: GameState | null = get().state;
    if (!s) return;
    if (s.gameOver && !opts.allowAfterGameOver) return;

    const next = fn(s);
    if (next === s) return;

    set({ state: next, savesVersion: Date.now() });
    try {
      autosave(next, get().currentSlotId);
    } catch (err) {
      console.error('[autosave] zapis nie powiódł się:', err);
    }
  };

  return {
    // --- Tura i Okna ---
    doTurn: () => commit(nextTurn),
    undoLastAction: () => commit(undoLastActionEngine),
    consumeActivity: (id) => commit((s) => consumeActivityEngine(s, id)),
    resolveEvent: (eventId, choiceId) => commit((s) => resolveEventChoice(s, eventId, choiceId)),
    dismissConsequence: () => commit(dismissConsequence, { allowAfterGameOver: true }),
    dismissIntro: () => commit((s) => ({ ...s, showIntro: false }), { allowAfterGameOver: true }),

    // --- Polityka ---
    joinParty: (partyId) => commit((s) => applyJoinParty(s, partyId)),
    leaveParty: () => commit(applyLeaveParty),
    dismissElection: () =>
      commit((s) => ({ ...s, lastElectionResult: null }), { allowAfterGameOver: true }),
    dismissPresidentialResult: () =>
      commit((s) => ({ ...s, lastPresidentialResult: null }), { allowAfterGameOver: true }),

    // --- Firma ---
    changeActivity: (activity) => commit((s) => applyChangeActivity(s, activity)),
    hireWorker: (contract, delta) => commit((s) => applyHire(s, contract, delta)),
    hireScout: (scoutType, delta) => commit((s) => applyHireScout(s, scoutType, delta)),
    setPace: () => commit((s) => applySetPace(s, 'quarter')),
    buyOfficeItem: (itemId, price) => commit((s) => buyOfficeItemEngine(s, itemId, price)),
    toggleAccountant: () => commit(toggleAccountant),
    changeCompanySize: (direction) => commit((s) => changeCompanySizeEngine(s, direction)),
    buildBranch: () => commit(buildBranchEngine),
    buyAd: (type) => commit((s) => buyAdEngine(s, type)),
    rentWarehouse: () => commit(rentWarehouseEngine),

    // --- Finanse ---
    takeEmergencyLoan: () => commit(applyEmergencyLoan),
    takeLoan: (source, amount) => commit((s) => applyLoan(s, source, amount)),

    // --- Handel, oszustwa, negocjacje i licytacje ---
    buyGoods: (supplier, offer, amount, installments = 1) =>
      commit((s) => buyGoodsEngine(s, supplier, offer, amount, installments)),
    askBuyerPrice: (buyer, resId, offeredUnitPrice) =>
      commit((s) => askBuyerPriceEngine(s, buyer, resId, offeredUnitPrice)),
    sellGoods: (buyer, resId, amount, unitPrice, installments = 1, productName, specialCategory) =>
      commit((s) =>
        sellGoodsEngine(s, buyer, resId, amount, unitPrice, installments, productName, specialCategory)
      ),
    startSellFraud: (buyer, resId, amount, offeredUnitPrice, productName, method) =>
      commit((s) =>
        startSellFraudEngine(s, buyer, resId, amount, offeredUnitPrice, productName, method)
      ),
    respondToFraudExcuse: (fraudId, excuseId) =>
      commit((s) => respondToFraudExcuseEngine(s, fraudId, excuseId)),
    respondToFraudFollowup: (fraudId, action) =>
      commit((s) => respondToFraudFollowupEngine(s, fraudId, action)),
    startBuyFraud: (supplier, offer, amount, method) =>
      commit((s) => startBuyFraudEngine(s, supplier, offer, amount, method)),
    respondToBuyFraudExcuse: (fraudId, excuseId) =>
      commit((s) => respondToBuyFraudExcuseEngine(s, fraudId, excuseId)),
    respondToBuyFraudFollowup: (fraudId, action) =>
      commit((s) => respondToBuyFraudFollowupEngine(s, fraudId, action)),
    startNegotiation: (params) => commit((s) => startNegotiationEngine(s, params)),
    startAuction: (params) => commit((s) => startAuctionEngine(s, params)),
    respondToNegotiation: (negotiationId, action) =>
      commit((s) => respondToNegotiationEngine(s, negotiationId, action)),
    respondToAuction: (auctionId, action) =>
      commit((s) => respondToAuctionEngine(s, auctionId, action)),
    resolveComplaint: (id, accept) => commit((s) => resolveComplaintEngine(s, id, accept)),

    // --- Konkurencja, sojusze, wojny i przejęcia ---
    interactCompetitor: (compId, type) =>
      commit((s) => interactWithCompetitorEngine(s, compId, type)),
    proposeAlliance: (compId) => commit((s) => proposeAllianceEngine(s, compId)),
    breakAlliance: (compId) => commit((s) => breakAllianceEngine(s, compId)),
    takeAllyLoan: (compId, amount) => commit((s) => takeAllyLoanEngine(s, compId, amount)),
    declareWar: (compId) => commit((s) => declareWarEngine(s, compId)),
    performWarAction: (compId, warActionId) =>
      commit((s) => performWarActionEngine(s, compId, warActionId)),
    surrenderWar: (compId) => commit((s) => surrenderWarEngine(s, compId)),
    resolvePlayerWarVictory: (warId, demands, acquisitionMode = 'subsidiary') =>
      commit((s) => resolvePlayerWarVictoryEngine(s, warId, demands, acquisitionMode)),
    acquireCompetitor: (compId, postMode) =>
      commit((s) => acquireCompetitorEngine(s, compId, postMode)),
    buyBackEquity: (holderId, percent) =>
      commit((s) => buyBackEquityEngine(s, holderId, percent)),
    requestParentBailout: () => commit(requestParentBailoutEngine),

    // --- Produkcja ---
    buyProductionTool: (toolId) => commit((s) => buyProductionToolEngine(s, toolId)),
    buyProductionIngredient: (offerKey, amount) =>
      commit((s) => buyProductionIngredientEngine(s, offerKey, amount)),
    runRecipeBatch: (
      recipeId,
      toolId,
      workersCount,
      optionalIngredientIds = [],
      sellNowAmount = 0
    ) =>
      commit((s) =>
        runRecipeBatchEngine(
          s,
          recipeId,
          toolId,
          workersCount,
          optionalIngredientIds,
          sellNowAmount
        )
      ),
    runProductionBatch: (ingredientId, toolId, workersCount, sellNowAmount = 0) =>
      commit((s) =>
        runProductionBatchEngine(s, ingredientId, toolId, workersCount, sellNowAmount)
      ),
    sellProducedStock: (resId, amount) =>
      commit((s) => sellProducedStockEngine(s, resId, amount)),
    buyRawMaterials: (supplier, amount, installments = 1) =>
      commit((s) => buyRawMaterialsEngine(s, supplier, amount, installments)),
    produceGoods: (rawResId, amount) =>
      commit((s) => produceGoodsEngine(s, rawResId, amount)),

    // --- Usługi ---
    toggleService: (serviceId) => commit((s) => toggleServiceEngine(s, serviceId)),
    acceptServiceOrder: (order) => commit((s) => acceptServiceOrderEngine(s, order)),

    // --- Tryb debugowania ---
    debugSendTestMessage: () =>
      commit((s) => {
        const next = structuredClone(s);
        const msg: NewsItem = {
          id: `debug_msg_${next.turn}_${Date.now()}`,
          turn: next.turn,
          year: next.year,
          quarter: next.quarter,
          headline: '[DEBUG] Testowa wiadomość',
          body: `To jest testowa wiadomość wygenerowana w trybie debugowania (${next.year} Q${next.quarter}, tura ${next.turn}).`,
          category: 'economy',
          read: false,
        };
        next.news.unshift(msg);
        if (next.news.length > MAX_NEWS) next.news.pop();
        return next;
      }),

    debugStartTaxCombat: () =>
      commit((s) => {
        const next = structuredClone(s);
        startTaxCombat(next);
        return next;
      }),

    debugStartChase: () =>
      commit((s) => {
        const next = structuredClone(s);
        startChase(next);
        return next;
      }),
  };
};