export type Phase = 'chaos' | 'duopol' | 'invasion';
export type Difficulty = 'easy' | 'medium' | 'hard';
export type Pace = 'quarter' | 'year';
export type CompanySize = 'micro' | 'small' | 'medium' | 'large' | 'very_large' | 'corporation';
export type AppScreen = 'menu' | 'start' | 'game' | 'options' | 'about' | 'saves' | 'achievements';
export type PoliticalSide = 'PZPR' | 'independent' | 'opposition' | 'none';
export type Ideology = 'radical_right' | 'moderate_right' | 'center' | 'moderate_left' | 'radical_left';
export type PartySize = 'very_small' | 'small' | 'medium' | 'large' | 'very_large';
export type LegalForm = 'cywilna' | 'zoo' | 'sa' | 'holding';
export type ContractType = 'bezUmowy' | 'zlecenie' | 'uop';
export type ScoutType = 'sales' | 'product' | 'buyers' | 'juniorAnalyst' | 'seniorAnalyst';
export type MainCategoryId = 'handel' | 'produkcja' | 'uslugi';

export interface PendingHire {
  id: string;
  contract: ContractType;
  count: number;
  hiredOnTurn: number;
}

export interface Scouts {
  sales: number;
  product: number;
  buyers?: number;
  juniorAnalyst?: number;
  seniorAnalyst?: number;
}

export interface PendingScoutHire {
  id: string;
  scoutType: ScoutType;
  count: number;
  hiredOnTurn: number;
}

export interface ScheduledWhiteRaven {
  branchId: string;
  ravenId: string;
  supplierId: string;
  supplierName: string;
  appearsOnTurn: number;
}

// --- Zjawiska globalne i radykalna polityka rządu ---
export type WorldEventKind = 'market' | 'policy';
export type WorldEventType =
  | 'hyperinflation'
  | 'zero_demand'
  | 'mega_demand'
  | 'product_ban'
  | 'tax_crackdown'
  | 'market_frenzy'
  | 'policy_social_tax'
  | 'policy_state_control'
  | 'policy_deregulation'
  | 'policy_protectionism'
  | 'policy_cooling';

export interface WorldEvent {
  id: string;
  type: WorldEventType;
  kind: WorldEventKind;
  title: string;
  badge: string;
  description: string;
  startedTurn: number;
  turnsLeft: number;
  totalTurns: number;
  bannedProductIds?: string[];
  bannedProductNames?: string[];
  partyId?: string;
}

export interface WorldModifiers {
  demandMultiplier: number;
  productionPriceMultiplier: number;
  inflationTargetDelta: number;
  taxRateDelta: number;
  wageMultiplier: number;
  loanRateDelta: number;
  taxOfficePenaltyMultiplier: number;
  taxOfficeThresholdDelta: number;
  aiAggressionMultiplier: number;
  employeeUnrestChanceBonus: number;
  bannedProductIds: string[];
}

export type TurnActionTarget =
  | 'main'
  | 'news'
  | 'changeActivity'
  | 'buy'
  | 'sell'
  | 'production'
  | 'services'
  | 'marketing'
  | 'party'
  | 'competition'
  | 'employees'
  | 'office'
  | 'activity'
  | 'statistics'
  | 'mafiaActivity'
  | 'rankings'
  | 'achievements'
  | 'stats';

export interface TurnActionEntry {
  id: string;
  icon: string;
  category: string;
  text: string;
  target: TurnActionTarget;
  canUndo?: boolean;
}

export interface Reputation {
  branza: number;
  opiniaPubliczna: number;
  opiniaPracownicy: number;
  opiniaBranza: number;
  opiniaMafia: number;
  opiniaMedia: number;
  opiniaPolitycy: number;
  opiniaSkarbowa: number;
  dokladnoscPrzewidywan: number;
  bazowaDokladnosc?: number;
  ogolna: number;
}

export interface Wplywy {
  przychodyZDzialalnosci: number;
  srodkiZKredytow: number;
  dofinansowania: number;
  dofinansowaniaSzaraStrefa: number;
  dochodPasywny: number;
  splatyZobowiazan: number;
}

export interface Wydatki {
  splacaneKredyty: number;
  pracownicy: number;
  czynsz: number;
  podatki: number;
  kary: number;
  wydatkiNieplanowane: number;
  zakupy: number;
  inne: number;
}

export interface FinanceHistoryEntry {
  turn: number;
  year: number;
  quarter: 1 | 2 | 3 | 4;
  stanKonta: number;
  wplywy: Wplywy;
  wydatki: Wydatki;
}

export interface Finances {
  stanKonta: number;
  wplywy: Wplywy;
  wydatki: Wydatki;
  history?: FinanceHistoryEntry[];
}

export interface Employees {
  bezUmowy: number;
  zlecenie: number;
  uop: number;
}

export interface Loan {
  id: string;
  source: 'bank' | 'szara_strefa' | 'zakup_raty' | 'sojusznik';
  principal: number;
  remaining: number;
  interestRate: number;
  quartersLeft: number;
  lenderId?: string;
}

export interface ExternalEquityStake {
  holderId: string;
  percent: number;
  acquiredTurn: number;
}

export interface Company {
  name: string;
  suffix: string;
  usePrefix?: boolean;
  size: CompanySize;
  legalForm: LegalForm;
  activity: string;
  activities?: string[];
  employees: Employees;
  scouts?: Scouts;
  finances: Finances;
  reputation: Reputation;
  loans: Loan[];
  lastActivityChangeTurn: number;
  hasAccountant: boolean;
  inventory: string[];
  ownedTools?: string[];
  branches: number;
  resources: Record<string, number>;
  warehouseCapacity: number;
  externalEquity?: ExternalEquityStake[];
  parentCompanyId?: string | null;
  parentDispleasure?: number;
}

export interface PartySizeSchedule {
  from: number;
  to: number;
  size: PartySize;
}

export interface Party {
  id: string;
  name: string;
  descriptions: string[];
  descriptionAfterJoin: string;
  ideology: Ideology;
  sizeSchedule: PartySizeSchedule[];
  pzprAvailable: 'yes' | 'no' | 'both';
  isPSL?: boolean;
  special?: string;
  economicView: number;
  socialView: number;
  activeFrom: number;
  activeTo: number;
}

export interface President {
  id: string;
  name: string;
  partyId: string | null;
  termStart: number;
  termEnd: number;
}

export interface ElectionResult {
  year: number;
  seats: Record<string, number>;
  coalition: string[];
  premierId: string | null;
}

export interface PresidentialCandidate {
  id: string;
  name: string;
  partyId: string | null;
  partyLabel?: string;
  votesPercent: number;
}

export interface PresidentialResult {
  year: number;
  candidates: PresidentialCandidate[];
  winner: PresidentialCandidate;
  secondRound: boolean;
  secondRoundCandidates?: PresidentialCandidate[];
}

export interface PoliticsState {
  parties: Party[];
  president: President | null;
  premierId: string | null;
  rulingCoalition: string[];
  lastElection: ElectionResult | null;
  nextParliamentaryElection: number;
  nextPresidentialElection: number;
  pslAvailable: boolean;
  partySchedule: Record<string, { from: number; to: number }>;
}

export interface CEO {
  party: PoliticalSide;
  currentPartyId: string | null;
  inMafia: boolean;
  partySwitchesByPhase: Record<Phase, number>;
  flags: string[];
  lastMafiaInvitationTurn: number | null;
}

export interface EventConditions {
  yearMin?: number;
  yearMax?: number;
  phase?: Phase[];
  difficulty?: Difficulty[];
  party?: PoliticalSide[];
  currentPartyId?: string[];
  rulingParty?: string[];
  mafiaMember?: boolean;
  minReputation?: Partial<Reputation>;
  maxReputation?: Partial<Reputation>;
  minStanKonta?: number;
  maxStanKonta?: number;
  legalForm?: LegalForm[];
  activities?: string[];
  flags?: string[];
  notFlags?: string[];
  hasParty?: boolean;
  hasItem?: string;
}

export interface EventEffects {
  reputation?: Partial<Reputation>;
  stanKonta?: number;
  wplywy?: Partial<Wplywy>;
  wydatki?: Partial<Wydatki>;
  flagsAdd?: string[];
  flagsRemove?: string[];
  joinMafia?: boolean;
  leaveMafia?: boolean;
  setParty?: PoliticalSide;
  setCurrentPartyId?: string;
  divideFinances?: boolean;
  employeesDelta?: { bezUmowy?: number; zlecenie?: number; uop?: number };
  addItem?: string;
  parentDispleasureDelta?: number;
  joinWarAsAlly?: { warId: string; allyId: string };
  refuseWarCall?: { allyId: string };
  sellEquityTo?: { holderId: string; percent: number; cashReceived: number };
  addTribute?: {
    payerId: 'player' | string;
    receiverId: 'player' | string;
    amountPerQuarter: number;
    quartersLeft: number;
  };
  payReparationsTo?: { compId: string; amount: number };
  startWarWith?: string;
}

export interface Gamble {
  winChance: number;
  onWin: EventEffects;
  onLose: EventEffects;
  winText?: string;
  loseText?: string;
}

export interface EventOutcome {
  weight: number;
  description: string;
  effects: EventEffects;
}

export interface EventChoice {
  id: string;
  label: string;
  description?: string;
  effects?: EventEffects;
  gamble?: Gamble;
  outcomes?: EventOutcome[];
  requires?: EventConditions;
}

export interface GameEvent {
  id: string;
  title: string;
  description: string;
  weight: number;
  once?: boolean;
  conditions: EventConditions;
  choices: EventChoice[];
}

export interface Activity {
  id: string;
  label: string;
  description: string;
  weight: number;
  conditions: EventConditions;
  effects: EventEffects;
}

export interface ActivityItem {
  id: string;
  name: string;
  rep: number;
  mafia: number;
  synergyGroups?: string[];
  locked?: boolean;
}

export interface ActivityCategory {
  id: MainCategoryId | string;
  name: string;
  activities: ActivityItem[];
}

export type NewsCategory = 'rumor' | 'poll' | 'party' | 'economy' | 'custom';

export interface NewsChoice {
  id: string;
  label: string;
  description?: string;
  effects?: EventEffects;
  requires?: EventConditions;
}

export interface NewsItem {
  id: string;
  turn: number;
  year: number;
  quarter: 1 | 2 | 3 | 4;
  headline: string;
  body?: string;
  category: NewsCategory;
  read: boolean;
  choices?: NewsChoice[];
  expiresAtTurn?: number;
  resolved?: boolean;
  resolvedChoiceId?: string;
  onExpireEffects?: EventEffects;
  negotiationId?: string;
  auctionId?: string;
  fraudCaseId?: string;
  buyFraudCaseId?: string;
}

export interface ChoiceResult {
  eventId: string;
  eventTitle: string;
  choiceId: string;
  choiceLabel: string;
  consequenceLines: string[];
  gambleResult?: 'win' | 'lose';
  outcomeDescription?: string;
}

export interface CombatLogEntry {
  text: string;
  type: 'player' | 'enemy' | 'system';
}

export interface CombatState {
  type: 'skarbowka';
  playerHp: number;
  playerHpMax: number;
  enemyHp: number;
  enemyHpMax: number;
  round: number;
  log: CombatLogEntry[];
  finished: boolean;
  result: 'win' | 'lose' | 'draw' | null;
}

export interface Point {
  x: number;
  y: number;
}

export interface ChaseState {
  player: Point;
  enemies: Point[];
  gridSize: number;
  grid: number[][];
  turn: number;
  maxTurns: number;
  finished: boolean;
  result: 'escaped' | 'caught' | null;
}

// --- Handel i Produkcja ---
export type InstallmentOption = 1 | 2 | 6 | 12 | 24;
export type TradeSpecialCategory = 'hit_sezonu' | 'deficytowy' | 'bialy_kruk';
export type TradeQualityTier = 'slaba' | 'solidna' | 'wysoka' | 'losowa';
export type EmployeeSwapMode = 'none' | 'take_worker' | 'give_worker';
export type SellFraudMethod = 'nothing' | 'newspapers' | 'horse_head';
export type SellFraudExcuseId =
  | 'blame_post'
  | 'wrong_address'
  | 'already_arrived'
  | 'dog_ate'
  | 'bad_condition'
  | 'mistake'
  | 'valuable_newspapers';

export type BuyFraudMethod = 'fake_transfer' | 'newspapers' | 'horse_head';
export type BuyFraudExcuseId =
  | 'blame_bank'
  | 'wrong_account'
  | 'already_paid'
  | 'dog_ate_cash'
  | 'bank_error'
  | 'mistake_envelope'
  | 'valuable_newspapers_buy';

export interface PendingSellFraud {
  id: string;
  createdTurn: number;
  method: SellFraudMethod;
  buyerId: string;
  buyerName: string;
  buyerIsCompetitor: boolean;
  resId: string;
  productName: string;
  amount: number;
  lootAmount: number;
  status:
    | 'pending'
    | 'ignored'
    | 'awaiting_excuse'
    | 'awaiting_followup'
    | 'resolved_success'
    | 'resolved_neutral_sent'
    | 'resolved_neutral_ignored'
    | 'resolved_fail';
  chosenExcuse?: SellFraudExcuseId;
  replyText?: string;
}

export interface PendingBuyFraud {
  id: string;
  createdTurn: number;
  method: BuyFraudMethod;
  supplierId: string;
  supplierName: string;
  supplierIsCompetitor: boolean;
  offerKey: string;
  productId: string;
  productName: string;
  amount: number;
  owedAmount: number;
  status:
    | 'pending'
    | 'ignored'
    | 'awaiting_excuse'
    | 'awaiting_followup'
    | 'resolved_success'
    | 'resolved_neutral_paid'
    | 'resolved_neutral_ignored'
    | 'resolved_fail';
  chosenExcuse?: BuyFraudExcuseId;
  replyText?: string;
}

export interface TradeNegotiationTerms {
  unitPrice: number;
  installmentShare: number;
  installments: InstallmentOption;
  barter: boolean;
  employeeSwap: EmployeeSwapMode;
  equityPercent: number;
  officeItemId: string | null;
}

export interface TradeNegotiation {
  id: string;
  createdTurn: number;
  round: number;
  buyerId: string;
  buyerName: string;
  buyerIsCompetitor: boolean;
  buyerComplaints: boolean;
  resId: string;
  productName: string;
  quality: number;
  specialCategory: TradeSpecialCategory | null;
  amount: number;
  baselineUnitPrice: number;
  proposed: TradeNegotiationTerms;
  counter?: TradeNegotiationTerms;
  status: 'pending' | 'accepted' | 'counter' | 'rejected' | 'completed' | 'cancelled';
}

export interface PendingAuction {
  id: string;
  createdTurn: number;
  resId: string;
  productName: string;
  quality: number;
  specialCategory: TradeSpecialCategory | null;
  amount: number;
  reserveUnitPrice: number;
  participants: Array<{
    buyerId: string;
    buyerName: string;
    baselineUnitPrice: number;
    complaints: boolean;
  }>;
  status: 'pending' | 'won' | 'failed' | 'completed' | 'cancelled';
  winnerBuyerId?: string;
  winnerBuyerName?: string;
  winningUnitPrice?: number;
  winnerComplaints?: boolean;
  biddingLog?: string[];
}

export interface TradeReceivable {
  id: string;
  buyerName: string;
  productName: string;
  amountPerQuarter: number;
  quartersLeft: number;
}

export interface TradeProductDefinition {
  id: string;
  name: string;
  desc?: string;
  basePrice: number;
  quality?: number;
  qualityRange?: [number, number];
  tier?: TradeQualityTier;
  isMysteryBag?: boolean;
  seasonalDemand?: [number, number, number, number];
  supplierIds?: string[];
  exclusiveSupplierId?: string;
  alwaysSpecial?: TradeSpecialCategory;
  req?: {
    minRep?: number;
    maxRep?: number;
    minRepBranza?: number;
    minRepPubliczna?: number;
    minRepMafia?: number;
  };
}

export interface TradeWhiteRavenDefinition {
  id: string;
  name: string;
  desc?: string;
  quality: number;
  basePrice: number;
  stockRange: [number, number];
  portalHeadline: string;
  portalBody: string;
}

export interface TradeProductOffer {
  offerKey: string;
  productId: string;
  name: string;
  desc: string;
  quality: number;
  qualityRange?: [number, number];
  isMysteryBag?: boolean;
  buyPrice: number;
  demandPercent: number;
  specialCategory: TradeSpecialCategory | null;
  isExclusive: boolean;
  availableStock: number | null;
  isBanned?: boolean;
}

export interface TradeSupplier {
  id: string;
  name: string;
  desc: string;
  tier?: TradeQualityTier;
  qualityDesc?: string;
  quality: number;
  price: number;
  products?: TradeProductOffer[];
  req?: {
    minRep?: number;
    maxRep?: number;
    minRepBranza?: number;
    minRepMafia?: number;
    minRepPubliczna?: number;
  };
}

export interface TradeBuyer {
  id: string;
  name: string;
  desc: string;
  priceBias?: number;
  priceTierDesc?: string;
  minQualityDesc?: string;
  multiplier?: number;
  complaints: boolean;
  req?: {
    minRepPubliczna?: number;
    minQuality?: number;
  };
}

export type ProductionIngredientRole = 'main' | 'optional';
export type ProductionRecipeTier = 'simple' | 'medium' | 'advanced';

export interface ProductionOptionalEffect {
  qualityBonus?: number;
  priceMultiplier?: number;
  yieldBonusPercent?: number;
}

export interface ProductionIngredient {
  id: string;
  name: string;
  desc: string;
  role?: ProductionIngredientRole;
  activities?: string[];
  quality: number;
  qualityRange?: [number, number];
  unitCost: number;
  baseWholesalePrice?: number;
  optionalEffect?: ProductionOptionalEffect;
  req?: {
    minRepBranza?: number;
    minRepMafia?: number;
  };
}

export interface ProductionRecipeIngredient {
  ingredientId: string;
  amount: number;
}

export interface ProductionRecipe {
  id: string;
  name: string;
  desc: string;
  activityId: string;
  tier: ProductionRecipeTier;
  ingredients: ProductionRecipeIngredient[];
  optionalIngredientIds?: string[];
  baseWholesalePrice: number;
  req?: {
    minSize?: CompanySize;
    minRepBranza?: number;
    minRepMafia?: number;
  };
}

export interface ProductionTool {
  id: string;
  name: string;
  desc: string;
  cost: number;
  unitsPerWorker: number;
  qualityBonus: number;
  req?: {
    minSize?: CompanySize;
    minRepBranza?: number;
  };
}

export interface ProductionDataFile {
  ingredients: ProductionIngredient[];
  recipes?: ProductionRecipe[];
  tools: ProductionTool[];
  default?: {
    suppliers: TradeSupplier[];
    buyers: TradeBuyer[];
  };
}

export interface Complaint {
  id: string;
  itemName: string;
  buyerName: string;
  penalty: number;
}

export interface PendingSale {
  id: string;
  buyerName: string;
  resId: string;
  productName?: string;
  specialCategory?: TradeSpecialCategory | null;
  amount: number;
  estimatedRevenue: number;
  minRevenue?: number;
  maxRevenue?: number;
  exactPrice?: boolean;
  quality: number;
  hasComplaints: boolean;
  installments?: InstallmentOption;
}

// --- Konkurencja, dyplomacja, wojny i przejęcia ---
export type Trend = -1 | 0 | 1;
export type CompetitorCharacter = 'aggressive' | 'neutral' | 'peaceful';
export type CompetitorStatus = 'active' | 'bankrupt' | 'acquired';
export type AcquiredMode = 'branch' | 'liquidated' | 'subsidiary';
export type WarDemandType = 'reparations' | 'tribute' | 'subjugate' | 'acquire';

export interface CompetitorTrend {
  value: Trend;
  reputation: Trend;
  condition: Trend;
}

export interface Competitor {
  id: string;
  name: string;
  description: string;
  motto: string;
  character: CompetitorCharacter;
  categories: string[];
  status: CompetitorStatus;
  size: CompanySize;
  reputation: number;
  value: number;
  condition: number;
  opinionOfPlayer: number;
  baseReputation: number;
  baseCondition: number;
  baseOpinion: number;
  trend: CompetitorTrend;
  allies: string[];
  rivals: string[];
  isAlliedWithPlayer: boolean;
  atWarWithPlayer: boolean;
  dependentOn?: 'player' | string | null;
  acquiredBy?: 'player' | string | null;
  acquiredMode?: AcquiredMode | null;
  subsidiaryIncome?: number;
}

export interface WarActionDefinition {
  id: string;
  label: string;
  description: string;
  baseCost: number;
  warScoreGain: number;
  enemyConditionDelta: number;
  enemyReputationDelta: number;
  requiresMafia?: boolean;
  reputationEffects?: Partial<Reputation>;
}

export interface ActiveWar {
  id: string;
  attackerId: 'player' | string;
  defenderId: 'player' | string;
  warScore: number;
  startedTurn: number;
  maxTurns: number;
  attackerAllies: string[];
  defenderAllies: string[];
  actionsUsedThisTurn?: string[];
}

export interface PendingWarResolution {
  warId: string;
  loserId: string;
  loserName: string;
  reparationsAmount: number;
  tributePerQuarter: number;
  tributeQuarters: number;
  canAcquire: boolean;
  finalWarScore: number;
}

export interface TributeObligation {
  id: string;
  payerId: 'player' | string;
  receiverId: 'player' | string;
  amountPerQuarter: number;
  quartersLeft: number;
}

export interface PlayerSnapshot {
  value: number;
  reputation: number;
  condition: number;
  rank: number;
}

// --- Usługi (Stała oferta usług) ---
export interface ServiceRequirements {
  minSize?: CompanySize;
  minWorkers?: number;
  minRepPubliczna?: number;
  minRepBranza?: number;
  minRepMafia?: number;
}

export interface ServiceDefinition {
  id: string;
  title: string;
  desc: string;
  basePayout: number;
  workersRequired: number;
  risk: number;
  repGain: number;
  req?: ServiceRequirements;
  activities?: string[];
}

export type ServiceOrder = ServiceDefinition;

export interface ActiveServiceContract {
  id: string;
  orderId: string;
  title: string;
  client: string;
  payout: number;
  workersRequired: number;
  risk: number;
  repGain: number;
}

export interface GameState {
  schemaVersion: number;
  seed: string;
  turn: number;
  year: number;
  quarter: 1 | 2 | 3 | 4;
  phase: Phase;
  difficulty: Difficulty;
  pace: Pace;
  denominated: boolean;
  ceo: CEO;
  company: Company;
  politics: PoliticsState;
  pendingEvents: GameEvent[];
  lastEventTurn?: number | null;
  currentActivities: string[];
  history: string[];
  bankruptWarningTurns: number;
  lastChoiceResult: ChoiceResult | null;
  chosenActivityThisTurn: string | null;
  lastElectionResult: ElectionResult | null;
  lastPresidentialResult: PresidentialResult | null;
  activeCombat: CombatState | null;
  skarbowkaVisitTurn: number | null;
  news: NewsItem[];
  activeChase: ChaseState | null;
  showIntro: boolean;
  profitabilityScore: number;
  profitabilityTrend: 'up2' | 'up1' | 'neutral' | 'down1' | 'down2';
  pendingComplaints: Complaint[];
  pendingSales: PendingSale[];
  pendingHires?: PendingHire[];
  pendingScoutHires?: PendingScoutHire[];
  scheduledWhiteRaven?: ScheduledWhiteRaven | null;
  activeServiceIds?: string[];
  activeServiceContracts?: ActiveServiceContract[];

  turnActions?: TurnActionEntry[];
  undoStack?: GameState[];
  lastTradeNotice?: string | null;
  productionWorkersUsedThisTurn?: number;
  productionUsedThisTurn?: number;
  productionOfferPurchasedThisTurn?: Record<string, number>;
  tradeBoughtThisTurn?: number;
  tradeSoldThisTurn?: number;
  tradeOfferPurchasedThisTurn?: Record<string, number>;
  priceInquiriesUsedThisTurn?: number;
  revealedBuyerPrices?: Record<string, number>;
  fraudAttemptedThisTurn?: Record<string, 'pending' | 'success' | 'fail'>;
  pendingNegotiations?: TradeNegotiation[];
  pendingAuctions?: PendingAuction[];
  pendingSellFrauds?: PendingSellFraud[];
  pendingBuyFrauds?: PendingBuyFraud[];
  tradeReceivables?: TradeReceivable[];
  interactionPoints: number;
  competitors: Competitor[];
  competitionCategory: string;
  playerPrev: PlayerSnapshot | null;
  activeWars?: ActiveWar[];
  tributes?: TributeObligation[];
  pendingWarResolution?: PendingWarResolution | null;
  activeWorldEvents?: WorldEvent[];

  macroStats: {
    unemployment: number;
    development: number;
    inflationRate: number;
    priceIndex: number;
  };
  gameOver: null | { reason: string };
}