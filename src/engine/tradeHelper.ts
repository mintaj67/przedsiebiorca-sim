import type {
  GameState,
  TradeSupplier,
  TradeBuyer,
  TradeProductDefinition,
  TradeProductOffer,
  TradeSpecialCategory,
  TradeQualityTier,
  TradeWhiteRavenDefinition,
  Competitor,
} from './types';
import { makeRng } from './rng';
import { getCategoryId } from './competition';
import { getCompanyActivities, getCategoryIdsForActivities } from './activityHelper';
import { getPriceIndex, scaleByInflation } from './economy';
import { TRADE_OFFER_LIMITS, MAX_NEWS } from './constants';
import { getWorldModifiers, isProductBanned } from './worldEvents';
import tradeData from '../data/trade_data.json';
import productionData from '../data/production_data.json';

export const TRADE_THROUGHPUT_CONFIG = {
  ceoBase: 20,
  bezUmowy: 15,
  zlecenie: 25,
  uop: 40,
} as const;

export interface SeasonInfo {
  quarter: 1 | 2 | 3 | 4;
  name: string;
  icon: string;
}

export function getSeasonInfo(quarter: 1 | 2 | 3 | 4): SeasonInfo {
  if (quarter === 1) return { quarter, name: 'Wiosna', icon: '🌱' };
  if (quarter === 2) return { quarter, name: 'Lato', icon: '☀️' };
  if (quarter === 3) return { quarter, name: 'Jesień', icon: '🍂' };
  return { quarter, name: 'Zima', icon: '❄️' };
}

export function getTradeThroughputLimit(state: GameState): number {
  const emp = state.company.employees;
  return (
    TRADE_THROUGHPUT_CONFIG.ceoBase +
    emp.bezUmowy * TRADE_THROUGHPUT_CONFIG.bezUmowy +
    emp.zlecenie * TRADE_THROUGHPUT_CONFIG.zlecenie +
    emp.uop * TRADE_THROUGHPUT_CONFIG.uop
  );
}

export function getRemainingTradeBuyLimit(state: GameState): number {
  return Math.max(0, getTradeThroughputLimit(state) - (state.tradeBoughtThisTurn ?? 0));
}

export function getRemainingTradeSellLimit(state: GameState): number {
  return Math.max(0, getTradeThroughputLimit(state) - (state.tradeSoldThisTurn ?? 0));
}

/** Maksymalna liczba sprzedawców (dostawców) losowanych w bieżącej turze: bazowo 3 + scouci sprzedażowi. */
export function getMaxSuppliersPerTurn(state: GameState): number {
  const salesScouts = state.company.scouts?.sales ?? 0;
  return TRADE_OFFER_LIMITS.baseSuppliers + Math.max(0, salesScouts);
}

/** Maksymalna liczba produktów u każdego sprzedawcy w bieżącej turze: bazowo 3 + scouci produktowi. */
export function getMaxProductsPerSupplier(state: GameState): number {
  const productScouts = state.company.scouts?.product ?? 0;
  return TRADE_OFFER_LIMITS.baseProductsPerSupplier + Math.max(0, productScouts);
}

/** Maksymalna liczba potencjalnych kupców (odbiorców) losowanych w bieżącej turze: bazowo 3 + scouci kupców. */
export function getMaxBuyersPerTurn(state: GameState): number {
  const buyerScouts = state.company.scouts?.buyers ?? 0;
  return TRADE_OFFER_LIMITS.baseBuyers + Math.max(0, buyerScouts);
}

/** Limit zapytań o dokładną cenę w bieżącej turze: bazowo 2 + 2 za każdego Młodszego analityka. */
export function getMaxPriceInquiriesPerTurn(state: GameState): number {
  const juniors = state.company.scouts?.juniorAnalyst ?? 0;
  return (
    TRADE_OFFER_LIMITS.basePriceInquiries +
    Math.max(0, juniors) * TRADE_OFFER_LIMITS.inquiriesPerJuniorAnalyst
  );
}

export function getRemainingPriceInquiries(state: GameState): number {
  return Math.max(0, getMaxPriceInquiriesPerTurn(state) - (state.priceInquiriesUsedThisTurn ?? 0));
}

export function getBuyerPriceInquiryKey(buyerId: string, resId: string): string {
  return `${buyerId}__${resId}`;
}

export function getRemainingOfferStock(
  state: GameState,
  offer: Pick<TradeProductOffer, 'offerKey' | 'availableStock'>
): number | null {
  if (offer.availableStock === null) return null;
  const bought = state.tradeOfferPurchasedThisTurn?.[offer.offerKey] ?? 0;
  return Math.max(0, offer.availableStock - bought);
}

interface RawSupplierJson {
  id: string;
  name: string;
  tier?: TradeQualityTier;
  quality?: number;
  qualityLabel?: string;
  qualityDesc?: string;
  price?: number;
  priceBias?: number;
  desc?: string;
  req?: {
    minRep?: number;
    maxRep?: number;
    minRepBranza?: number;
    minRepMafia?: number;
    minRepPubliczna?: number;
  };
}

interface RawBuyerJson {
  id: string;
  name: string;
  priceBias?: number;
  priceTierDesc?: string;
  minQualityDesc?: string;
  multiplier?: number;
  desc: string;
  req?: { minRepPubliczna?: number; minQuality?: number };
  complaints: boolean;
}

interface TradeDataJson {
  _todoDemand?: string;
  suppliers: RawSupplierJson[];
  buyers?: RawBuyerJson[];
  products?: TradeProductDefinition[];
  whiteRavens?: TradeWhiteRavenDefinition[];
}

export interface StoredTradeItemEstimate {
  resId: string;
  productId: string | null;
  name: string;
  quality: number;
  demandPercent: number;
  marketUnitPrice: number;
  specialCategory: TradeSpecialCategory | null;
  isBanned?: boolean;
}

/**
 * Wylicza przedział orientacyjnego przychodu [min, max] na podstawie Dokładności Przewidywań (0-100%)
 * oraz liczby zatrudnionych Starszych analityków finansowych (każdy tnie szerokość rozrzutu o ~45%).
 */
export function getRevenueRange(
  estimatedRevenue: number,
  accuracy: number,
  seniorAnalysts = 0
): { min: number; max: number; spreadPercent: number } {
  const clampedAcc = Math.max(0, Math.min(100, accuracy ?? 50));
  let spread = 0.45 - (clampedAcc / 100) * 0.40;
  const safeSeniors = Math.max(0, seniorAnalysts);
  if (safeSeniors > 0) {
    spread = Math.max(0.015, spread * Math.pow(0.55, safeSeniors));
  }
  const min = Math.max(1, Math.round(estimatedRevenue * (1 - spread)));
  const max = Math.max(min, Math.round(estimatedRevenue * (1 + spread)));
  return {
    min,
    max,
    spreadPercent: Math.round(spread * 100),
  };
}

/** Deterministycznie ustala dokładną cenę za 1 szt., którą kupiec podaje po Zapytaniu o cenę. */
export function rollExactBuyerUnitPrice(
  state: GameState,
  buyerId: string,
  resId: string,
  offeredUnitPrice: number
): number {
  const accuracy = state.company.reputation.dokladnoscPrzewidywan ?? 50;
  const seniorAnalysts = state.company.scouts?.seniorAnalyst ?? 0;
  const { min, max } = getRevenueRange(offeredUnitPrice, accuracy, seniorAnalysts);
  const rng = makeRng(`${state.seed}:price-inquiry:${buyerId}:${resId}`, state.turn * 83 + 19);
  return Math.max(1, Math.round(min + rng.next() * (max - min)));
}

/** Zwraca podkategorię towarową gracza (Handel lub Produkcja + Handel). */
export function getGoodsActivityId(state: GameState): string {
  const acts = getCompanyActivities(state.company);
  return acts.find(id => id.startsWith('handel_') || id.startsWith('prod_')) || state.company.activity;
}

function getBranchTradeEntry(state: GameState): { branchId: string; data: TradeDataJson } {
  const goodsAct = getGoodsActivityId(state);
  const categoryId = getCategoryId(goodsAct) || '';
  const tradeRecord = tradeData as unknown as Record<string, TradeDataJson>;

  if (tradeRecord[goodsAct]) return { branchId: goodsAct, data: tradeRecord[goodsAct] };
  if (tradeRecord[categoryId]) return { branchId: categoryId, data: tradeRecord[categoryId] };
  if (tradeRecord.default) return { branchId: 'default', data: tradeRecord.default };
  return { branchId: 'handel_odziez', data: tradeRecord.handel_odziez };
}

function getAllCatalogProducts(): TradeProductDefinition[] {
  const tradeRecord = tradeData as unknown as Record<string, TradeDataJson>;
  const map = new Map<string, TradeProductDefinition>();
  for (const branch of Object.values(tradeRecord)) {
    for (const p of branch?.products ?? []) {
      map.set(p.id, p);
    }
  }
  return Array.from(map.values());
}

function getAllCatalogWhiteRavens(): TradeWhiteRavenDefinition[] {
  const tradeRecord = tradeData as unknown as Record<string, TradeDataJson>;
  const map = new Map<string, TradeWhiteRavenDefinition>();
  for (const branch of Object.values(tradeRecord)) {
    for (const r of branch?.whiteRavens ?? []) {
      map.set(r.id, r);
    }
  }
  return Array.from(map.values());
}

export function describeSupplierQuality(quality: number): string {
  if (quality <= 2) return 'Jakość słaba';
  if (quality <= 4) return 'Przeciętna, bez szału';
  if (quality <= 6) return 'Jakość solidna';
  if (quality <= 8) return 'Wysoka półka';
  return 'Najwyższa półka / premium';
}

function tierToDefaultQuality(tier?: TradeQualityTier): number {
  if (tier === 'slaba') return 2;
  if (tier === 'solidna') return 5;
  if (tier === 'wysoka') return 9;
  return 5;
}

function tierToDefaultPriceBias(tier?: TradeQualityTier): number {
  if (tier === 'slaba') return 0.90;
  if (tier === 'solidna') return 0.95;
  if (tier === 'wysoka') return 1.02;
  return 0.94;
}

function tierToDefaultDescription(sup: RawSupplierJson): string {
  if (sup.desc) return sup.desc;
  if (sup.tier === 'slaba') {
    return sup.req?.maxRep !== undefined
      ? 'Półoficjalne źródło dostępne przy niskiej reputacji firmy.'
      : 'Tani towar z niższej półki — niska cena zakupu, ale większe ryzyko reklamacji.';
  }
  if (sup.tier === 'solidna') {
    return 'Sprawdzony dostawca ze średniej półki — przyzwoity stosunek jakości do ceny.';
  }
  if (sup.tier === 'wysoka') {
    return 'Renomowany dostawca markowego asortymentu — wymaga wysokiej reputacji firmy.';
  }
  return 'Nieprzewidywalny punkt handlowy — trafisz tu pełen przekrój towaru i worki w ciemno.';
}

export function describeBuyerMinQuality(minQuality: number): string {
  if (minQuality <= 1) return 'Bierze wszystko jak leci';
  if (minQuality <= 3) return 'Akceptuje podstawowy towar';
  if (minQuality <= 5) return 'Wymaga przyzwoitej jakości';
  if (minQuality <= 7) return 'Wymaga wysokiej jakości';
  return 'Tylko towar z najwyższej półki';
}

export function describeBuyerPriceTier(priceBias: number): string {
  if (priceBias < 0.92) return 'Płaci skromnie';
  if (priceBias < 1.02) return 'Płaci przeciętnie';
  if (priceBias < 1.14) return 'Płaci uczciwie';
  return 'Płaci bardzo dobrze';
}

function describeCompetitorRelation(opinion: number): string {
  if (opinion >= 70) return 'przyjazne';
  if (opinion >= 55) return 'poprawne';
  if (opinion >= 35) return 'chłodne';
  return 'napięte';
}

function isShadySupplier(s: RawSupplierJson): boolean {
  return Boolean(
    s.req?.maxRep !== undefined || s.req?.minRepMafia !== undefined || s.tier === 'losowa'
  );
}

function meetsSupplierRequirements(state: GameState, s: RawSupplierJson): boolean {
  const req = s.req;
  if (!req) return true;
  const rep = state.company.reputation;
  if (req.minRep !== undefined && rep.ogolna < req.minRep) return false;
  if (req.maxRep !== undefined && rep.ogolna > req.maxRep) return false;
  if (req.minRepBranza !== undefined && rep.opiniaBranza < req.minRepBranza) return false;
  if (req.minRepPubliczna !== undefined && rep.opiniaPubliczna < req.minRepPubliczna) return false;
  if (req.minRepMafia !== undefined && rep.opiniaMafia < req.minRepMafia) return false;
  return true;
}

function meetsProductRequirements(state: GameState, p: TradeProductDefinition): boolean {
  const req = p.req;
  if (!req) return true;
  const rep = state.company.reputation;
  if (req.minRep !== undefined && rep.ogolna < req.minRep) return false;
  if (req.maxRep !== undefined && rep.ogolna > req.maxRep) return false;
  if (req.minRepBranza !== undefined && rep.opiniaBranza < req.minRepBranza) return false;
  if (req.minRepPubliczna !== undefined && rep.opiniaPubliczna < req.minRepPubliczna) return false;
  if (req.minRepMafia !== undefined && rep.opiniaMafia < req.minRepMafia) return false;
  return true;
}

function shuffleWithRng<T>(items: T[], rng: ReturnType<typeof makeRng>): T[] {
  const copy = [...items];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = rng.int(0, i);
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

function getQuarterlySpecialMap(
  state: GameState,
  products: TradeProductDefinition[]
): Map<string, TradeSpecialCategory> {
  const map = new Map<string, TradeSpecialCategory>();
  if (products.length === 0) return map;

  const rng = makeRng(`${state.seed}:trade-special`, state.turn * 67 + state.quarter * 13);

  for (const p of products) {
    if (p.alwaysSpecial) {
      map.set(p.id, p.alwaysSpecial);
    }
  }

  const normalPool = products.filter(p => !map.has(p.id) && !p.isMysteryBag);
  if (normalPool.length === 0) return map;

  if (rng.next() < 0.65) {
    const deficitPick = rng.pick(normalPool);
    if (deficitPick) {
      map.set(deficitPick.id, 'deficytowy');
    }
  }

  return map;
}

/**
 * TODO / PRZYPOMNIENIE:
 * Obecnie popyt bazowy na produkty w handlu losowany jest co turę (ok. 72%–140%)
 * i mnożony przez aktywne Zjawiska Globalne (worldEvents.ts).
 * W kolejnej iteracji zamienić bazową losowość na system oparty o pory roku (Q1–Q4).
 */
function getProductDemandFactor(
  state: GameState,
  productId: string,
  special: TradeSpecialCategory | null
): number {
  const demandRng = makeRng(`${state.seed}:prod-random-demand:${productId}`, state.turn * 29 + 7);
  const worldMods = getWorldModifiers(state);
  let factor = (0.72 + demandRng.next() * 0.68) * worldMods.demandMultiplier;

  if (special === 'hit_sezonu') factor *= 1.3;
  else if (special === 'deficytowy') factor *= 1.25;
  else if (special === 'bialy_kruk') factor *= 1.35;

  return Math.max(0.3, Math.min(2.5, factor));
}

function buildProductOffer(
  state: GameState,
  supplierId: string,
  supplierPriceBias: number,
  product: TradeProductDefinition,
  special: TradeSpecialCategory | null,
  devFactor: number,
  repDiscount: number,
  rng: ReturnType<typeof makeRng>
): TradeProductOffer {
  const priceIndex = getPriceIndex(state);
  const demandFactor = getProductDemandFactor(state, product.id, special);
  const banned = isProductBanned(state, product.id);

  const qRange: [number, number] = product.qualityRange
    ? product.qualityRange
    : [product.quality ?? 5, product.quality ?? 5];

  const isMysteryBag = Boolean(product.isMysteryBag);
  const rolledQuality = isMysteryBag ? 0 : rng.int(qRange[0], qRange[1]);

  const midQ = (qRange[0] + qRange[1]) / 2;
  const qualityPriceMod = isMysteryBag ? 1.0 : 1 + (rolledQuality - midQ) * 0.05;

  let specialBuyMod = 1.0;
  let availableStock: number | null = null;

  if (special === 'hit_sezonu') {
    specialBuyMod = 1.18;
  } else if (special === 'deficytowy') {
    specialBuyMod = 1.12;
    availableStock = rng.int(3, 12);
  } else if (special === 'bialy_kruk') {
    specialBuyMod = 1.25;
    availableStock = rng.int(1, 2);
  }

  if (banned) {
    specialBuyMod *= 1.25;
    availableStock = availableStock !== null ? Math.min(availableStock, 6) : rng.int(2, 6);
  }

  const vendorJitter = 0.94 + rng.next() * 0.12;
  const rawBuyPrice =
    product.basePrice *
    priceIndex *
    demandFactor *
    supplierPriceBias *
    qualityPriceMod *
    specialBuyMod *
    devFactor *
    (1 - repDiscount) *
    vendorJitter;

  const fallbackDesc = isMysteryBag
    ? 'Kot w worku — realna jakość (1–10) losuje się dopiero po zakupie i otwarciu partii.'
    : `Asortyment z półki: ${
        product.tier === 'slaba'
          ? 'niska jakość'
          : product.tier === 'solidna'
            ? 'średnia jakość'
            : product.tier === 'wysoka'
              ? 'wysoka jakość'
              : 'jakość zmienna'
      }.`;

  const baseDesc = product.desc ?? fallbackDesc;
  const finalDesc = banned
    ? `[OBJĘTY ZAKAZEM / KONTRABANDA] ${baseDesc}`
    : baseDesc;

  return {
    offerKey: `${supplierId}__${product.id}`,
    productId: product.id,
    name: product.name,
    desc: finalDesc,
    quality: rolledQuality,
    qualityRange: qRange,
    isMysteryBag,
    buyPrice: Math.max(5, Math.round(rawBuyPrice)),
    demandPercent: Math.round(demandFactor * 100),
    specialCategory: special,
    isExclusive: Boolean(
      product.exclusiveSupplierId === supplierId ||
        (product.supplierIds && product.supplierIds.length === 1 && product.supplierIds[0] === supplierId)
    ),
    availableStock,
    isBanned: banned,
  };
}

function buildWhiteRavenOffer(
  state: GameState,
  supplierId: string,
  raven: TradeWhiteRavenDefinition,
  rng: ReturnType<typeof makeRng>
): TradeProductOffer {
  const priceIndex = getPriceIndex(state);
  const demandFactor = getProductDemandFactor(state, raven.id, 'bialy_kruk');
  const stockMin = raven.stockRange?.[0] ?? 1;
  const stockMax = raven.stockRange?.[1] ?? 2;
  const availableStock = rng.int(stockMin, Math.max(stockMin, stockMax));
  const buyPrice = Math.max(20, Math.round(raven.basePrice * priceIndex * (0.95 + rng.next() * 0.1)));

  return {
    offerKey: `${supplierId}__${raven.id}`,
    productId: raven.id,
    name: raven.name,
    desc:
      raven.desc ??
      'Legendarny unikat zapowiedziany w prasie branżowej. Ściśle limitowana liczba sztuk i premia do reputacji przy sprzedaży.',
    quality: raven.quality,
    qualityRange: [raven.quality, raven.quality],
    isMysteryBag: false,
    buyPrice,
    demandPercent: Math.round(demandFactor * 100),
    specialCategory: 'bialy_kruk',
    isExclusive: true,
    availableStock,
    isBanned: false,
  };
}

function pickProductsForSupplier(
  state: GameState,
  sup: RawSupplierJson,
  eligibleProducts: TradeProductDefinition[],
  maxProducts: number,
  rng: ReturnType<typeof makeRng>
): TradeProductDefinition[] {
  // Legalni dostawcy wycofują zbanowane produkty; źródła półoficjalne/losowe nadal mogą je sprzedawać
  const shady = isShadySupplier(sup);
  const availableForSup = shady
    ? eligibleProducts
    : eligibleProducts.filter(p => !isProductBanned(state, p.id));
  const pool = availableForSup.length > 0 ? availableForSup : eligibleProducts;

  const mysteryBags = pool.filter(p => p.isMysteryBag);
  const nonMystery = pool.filter(p => !p.isMysteryBag);

  const picked: TradeProductDefinition[] = [];
  const usedIds = new Set<string>();

  const addOne = (item: TradeProductDefinition | undefined) => {
    if (!item || usedIds.has(item.id) || picked.length >= maxProducts) return;
    picked.push(item);
    usedIds.add(item.id);
  };

  if (sup.tier === 'losowa') {
    const shuffledBags = shuffleWithRng(mysteryBags, rng);
    const bagTarget = Math.min(shuffledBags.length, rng.next() < 0.55 ? 2 : 1, maxProducts);
    for (let i = 0; i < bagTarget; i++) {
      addOne(shuffledBags[i]);
    }
    const restPool = shuffleWithRng(
      pool.filter(p => !usedIds.has(p.id)),
      rng
    );
    for (const p of restPool) {
      if (picked.length >= maxProducts) break;
      addOne(p);
    }
    return picked;
  }

  const tierMatched = nonMystery.filter(p => {
    if (p.exclusiveSupplierId) return p.exclusiveSupplierId === sup.id;
    if (Array.isArray(p.supplierIds) && p.supplierIds.length > 0) {
      return p.supplierIds.includes(sup.id);
    }
    if (sup.tier && p.tier) return p.tier === sup.tier;
    return true;
  });

  if (mysteryBags.length > 0 && rng.next() < 0.12) {
    addOne(rng.pick(mysteryBags));
  }

  const shuffledTier = shuffleWithRng(tierMatched, rng);
  for (const p of shuffledTier) {
    if (picked.length >= maxProducts) break;
    addOne(p);
  }

  if (picked.length === 0 && pool.length > 0) {
    addOne(pool[0]);
  }

  return picked;
}

export function scheduleNextWhiteRaven(state: GameState): void {
  if (state.scheduledWhiteRaven && state.scheduledWhiteRaven.appearsOnTurn < state.turn) {
    state.scheduledWhiteRaven = null;
  }

  if (state.scheduledWhiteRaven) return;

  const activeCats = getCategoryIdsForActivities(getCompanyActivities(state.company));
  if (!activeCats.includes('handel') || state.turn < 2) return;

  const { branchId, data } = getBranchTradeEntry(state);
  const ravens = data.whiteRavens ?? [];
  if (ravens.length === 0) return;

  const validSuppliers = (data.suppliers ?? []).filter(s => meetsSupplierRequirements(state, s));
  if (validSuppliers.length === 0) return;

  const rng = makeRng(`${state.seed}:white-raven-schedule`, state.turn * 53 + 17);
  if (rng.next() >= 0.22) return;

  const pickedRaven = rng.pick(ravens);
  const pickedSupplier = rng.pick(validSuppliers);
  if (!pickedRaven || !pickedSupplier) return;

  state.scheduledWhiteRaven = {
    branchId,
    ravenId: pickedRaven.id,
    supplierId: pickedSupplier.id,
    supplierName: pickedSupplier.name,
    appearsOnTurn: state.turn + 1,
  };

  const body = pickedRaven.portalBody.replaceAll('{{supplierName}}', pickedSupplier.name);

  state.news.unshift({
    id: `white_raven_hint_${state.turn}_${pickedRaven.id}`,
    turn: state.turn,
    year: state.year,
    quarter: state.quarter,
    headline: `📰 ${pickedRaven.portalHeadline}`,
    body,
    category: 'economy',
    read: false,
  });
  if (state.news.length > MAX_NEWS) state.news.pop();
}

export function generateTradeSuppliers(state: GameState): TradeSupplier[] {
  const { branchId, data: branchData } = getBranchTradeEntry(state);
  const rng = makeRng(state.seed, state.turn * 31 + 44);
  const maxSuppliers = getMaxSuppliersPerTurn(state);
  const maxProductsPerSupplier = getMaxProductsPerSupplier(state);

  const dev = state.macroStats?.development ?? 40;
  const devFactor = 1 - Math.min(0.12, Math.max(-0.12, (dev - 40) * 0.0025));
  const repBranza = state.company.reputation.opiniaBranza;
  const repDiscount = Math.min(0.10, (repBranza / 100) * 0.10);

  const allProducts = branchData?.products ?? [];
  const eligibleProducts = allProducts.filter(p => meetsProductRequirements(state, p));
  const specialMap = getQuarterlySpecialMap(state, eligibleProducts);

  const activeRavenSchedule =
    state.scheduledWhiteRaven &&
    state.scheduledWhiteRaven.appearsOnTurn === state.turn &&
    state.scheduledWhiteRaven.branchId === branchId
      ? state.scheduledWhiteRaven
      : null;

  const scheduledRavenDef = activeRavenSchedule
    ? (branchData.whiteRavens ?? []).find(r => r.id === activeRavenSchedule.ravenId) ?? null
    : null;

  const builtSuppliers: TradeSupplier[] = [];

  if (branchData?.suppliers) {
    const validSuppliers = branchData.suppliers.filter(s => {
      if (activeRavenSchedule && s.id === activeRavenSchedule.supplierId) return true;
      return meetsSupplierRequirements(state, s);
    });

    for (const sup of validSuppliers) {
      const supQuality = sup.quality ?? tierToDefaultQuality(sup.tier);
      const supBias = sup.priceBias ?? tierToDefaultPriceBias(sup.tier);
      const hasScheduledRaven = Boolean(
        activeRavenSchedule && scheduledRavenDef && sup.id === activeRavenSchedule.supplierId
      );

      const slotsForRegular = hasScheduledRaven
        ? Math.max(0, maxProductsPerSupplier - 1)
        : maxProductsPerSupplier;

      const pickedDefs = pickProductsForSupplier(
        state,
        sup,
        eligibleProducts,
        slotsForRegular,
        rng
      );
      const offers: TradeProductOffer[] = pickedDefs.map(p =>
        buildProductOffer(
          state,
          sup.id,
          supBias,
          p,
          specialMap.get(p.id) ?? null,
          devFactor,
          repDiscount,
          rng
        )
      );

      if (hasScheduledRaven && scheduledRavenDef) {
        offers.unshift(buildWhiteRavenOffer(state, sup.id, scheduledRavenDef, rng));
      }

      if (offers.length > 0) {
        builtSuppliers.push({
          id: sup.id,
          name: sup.name,
          desc: tierToDefaultDescription(sup),
          tier: sup.tier,
          qualityDesc: sup.qualityLabel ?? sup.qualityDesc ?? describeSupplierQuality(supQuality),
          quality: supQuality,
          price: offers[0].buyPrice,
          products: offers,
          req: sup.req,
        });
      }
    }
  }

  const eligibleComps = (state.competitors ?? []).filter(
    c => (c.status ?? 'active') === 'active' && !c.atWarWithPlayer
  );
  if (eligibleComps.length > 0 && eligibleProducts.length > 0) {
    const comp: Competitor = rng.pick([...eligibleComps]);
    if (comp) {
      const compQuality = Math.min(
        10,
        Math.max(2, Math.round((comp.reputation * 0.6 + comp.condition * 0.4) / 10))
      );

      let compBias = 0.96;
      if (comp.isAlliedWithPlayer) compBias *= 0.86;
      else if (comp.opinionOfPlayer < 40) compBias *= 1.12;
      else if (comp.opinionOfPlayer > 60) compBias *= 0.93;
      if (comp.condition < 35) compBias *= 0.84;

      const compPool = eligibleProducts.filter(
        p => !p.exclusiveSupplierId && !p.isMysteryBag && !isProductBanned(state, p.id)
      );
      const pickedForComp = shuffleWithRng(
        compPool.length > 0 ? compPool : eligibleProducts,
        rng
      ).slice(0, Math.min(maxProductsPerSupplier, 3));

      const compOffers = pickedForComp.map(p =>
        buildProductOffer(
          state,
          `comp_${comp.id}`,
          compBias,
          p,
          specialMap.get(p.id) ?? null,
          devFactor,
          0,
          rng
        )
      );

      const relationWord = describeCompetitorRelation(comp.opinionOfPlayer);
      builtSuppliers.push({
        id: `comp_${comp.id}`,
        name: `${comp.name}`,
        desc:
          comp.condition < 35
            ? `Wyprzedaż zapasów w trudnej sytuacji finansowej. Relacje z Tobą: ${relationWord}.`
            : `Oferta hurtowa od konkurencyjnej spółki. Relacje z Tobą: ${relationWord}.`,
        qualityDesc: describeSupplierQuality(compQuality),
        quality: compQuality,
        price: compOffers[0]?.buyPrice ?? 100,
        products: compOffers,
      });
    }
  }

  if (activeRavenSchedule) {
    const pinned = builtSuppliers.find(s => s.id === activeRavenSchedule.supplierId);
    const others = shuffleWithRng(
      builtSuppliers.filter(s => s.id !== activeRavenSchedule.supplierId),
      rng
    );
    return pinned ? [pinned, ...others].slice(0, maxSuppliers) : others.slice(0, maxSuppliers);
  }

  return shuffleWithRng(builtSuppliers, rng).slice(0, maxSuppliers);
}

/**
 * Wspólna lista potencjalnych kupców (bazowo 3 na turę + scouci kupców).
 * Podczas boomu popytowego kupcy obniżają minimalne wymagania jakościowe o 1.
 */
export function generateTradeBuyers(state: GameState): TradeBuyer[] {
  const goodsAct = getGoodsActivityId(state);
  const categoryId = getCategoryId(goodsAct) || '';
  const tradeRecord = tradeData as unknown as Record<string, TradeDataJson>;
  const prodRecord = productionData as unknown as Record<string, TradeDataJson>;
  const maxBuyers = getMaxBuyersPerTurn(state);
  const worldMods = getWorldModifiers(state);
  const isDemandBoom = worldMods.demandMultiplier >= 1.4;

  const branchData = goodsAct.startsWith('prod_')
    ? (prodRecord[goodsAct] || tradeRecord[goodsAct] || prodRecord.default || tradeRecord.default || tradeRecord.handel_odziez)
    : (tradeRecord[goodsAct] || tradeRecord[categoryId] || tradeRecord.default || tradeRecord.handel_odziez);

  const rng = makeRng(state.seed, state.turn * 43 + 71);
  const result: TradeBuyer[] = [];

  const dev = state.macroStats?.development ?? 40;
  const devMod = Math.max(-0.06, Math.min(0.08, (dev - 40) * 0.0015));

  if (branchData?.buyers) {
    const valid = branchData.buyers.filter((b) => {
      if (b.req?.minRepPubliczna && state.company.reputation.opiniaPubliczna < b.req.minRepPubliczna) {
        return false;
      }
      return true;
    });

    for (const buy of valid) {
      const rawMinQuality = buy.req?.minQuality ?? 1;
      const minQuality = isDemandBoom ? Math.max(1, rawMinQuality - 1) : rawMinQuality;
      const baseBias =
        typeof buy.priceBias === 'number'
          ? buy.priceBias
          : buy.multiplier
            ? Math.max(0.88, Math.min(1.22, 0.78 + buy.multiplier * 0.12))
            : 1.02;

      const jitter = (rng.next() - 0.5) * 0.08;
      const finalBias = Math.round(Math.max(0.8, Math.min(1.3, baseBias + devMod + jitter)) * 100) / 100;

      result.push({
        id: buy.id,
        name: buy.name,
        desc: buy.desc,
        priceBias: finalBias,
        priceTierDesc: buy.priceTierDesc ?? describeBuyerPriceTier(finalBias),
        minQualityDesc: buy.minQualityDesc ?? describeBuyerMinQuality(minQuality),
        complaints: buy.complaints,
        req: {
          minRepPubliczna: buy.req?.minRepPubliczna,
          minQuality,
        },
      });
    }
  }

  const eligibleComps = (state.competitors ?? []).filter(
    c => (c.status ?? 'active') === 'active' && !c.atWarWithPlayer
  );
  if (eligibleComps.length > 0) {
    const comp: Competitor = rng.pick([...eligibleComps]);
    if (comp) {
      let compMinQuality = 1;
      if (comp.reputation >= 75) compMinQuality = 7;
      else if (comp.reputation >= 50) compMinQuality = 4;
      if (isDemandBoom) compMinQuality = Math.max(1, compMinQuality - 1);

      let compBias = 0.94 + (comp.condition / 100) * 0.24;
      if (comp.isAlliedWithPlayer) compBias *= 1.08;
      else if (comp.opinionOfPlayer < 35) compBias *= 0.88;
      else if (comp.opinionOfPlayer > 65) compBias *= 1.05;
      compBias = Math.round(Math.max(0.82, Math.min(1.28, compBias)) * 100) / 100;

      const relationWord = describeCompetitorRelation(comp.opinionOfPlayer);
      result.push({
        id: `comp_${comp.id}`,
        name: `${comp.name}`,
        desc:
          comp.reputation >= 60
            ? `Renomowana spółka poszukująca solidnych partii. Relacje z Tobą: ${relationWord}.`
            : `Spółka konkurencyjna szukająca okazji hurtowych. Relacje z Tobą: ${relationWord}.`,
        priceBias: compBias,
        priceTierDesc: describeBuyerPriceTier(compBias),
        minQualityDesc: describeBuyerMinQuality(compMinQuality),
        complaints: comp.reputation > 40,
        req: {
          minQuality: compMinQuality,
        },
      });
    }
  }

  return shuffleWithRng(result, rng).slice(0, maxBuyers);
}

export function estimateStoredTradeItem(
  state: GameState,
  resId: string
): StoredTradeItemEstimate {
  const priceIndex = getPriceIndex(state);
  const { data: branchData } = getBranchTradeEntry(state);
  const allCatalog = getAllCatalogProducts();
  const allRavens = getAllCatalogWhiteRavens();
  const branchProducts = branchData?.products ?? [];
  const specialMap = getQuarterlySpecialMap(state, branchProducts);

  if (resId.startsWith('item__')) {
    const parts = resId.split('__');
    const productId = parts[1] ?? '';
    const qStr = (parts[2] ?? 'q1').replace(/^q/, '');
    const parsedQuality = Math.min(10, Math.max(1, parseInt(qStr, 10) || 1));

    const ravenDef =
      (branchData.whiteRavens ?? []).find(r => r.id === productId) ??
      allRavens.find(r => r.id === productId);

    if (ravenDef) {
      const demandFactor = getProductDemandFactor(state, ravenDef.id, 'bialy_kruk');
      const marketUnitPrice = Math.max(
        20,
        Math.round(ravenDef.basePrice * priceIndex * demandFactor * 1.65)
      );
      return {
        resId,
        productId: ravenDef.id,
        name: ravenDef.name,
        quality: ravenDef.quality,
        demandPercent: Math.round(demandFactor * 100),
        marketUnitPrice,
        specialCategory: 'bialy_kruk',
        isBanned: false,
      };
    }

    const def =
      branchProducts.find(p => p.id === productId) ??
      allCatalog.find(p => p.id === productId);

    if (def) {
      const special = specialMap.get(def.id) ?? def.alwaysSpecial ?? null;
      const demandFactor = getProductDemandFactor(state, def.id, special);
      const banned = isProductBanned(state, def.id);

      const qRange = def.qualityRange ?? [def.quality ?? parsedQuality, def.quality ?? parsedQuality];
      const midQ = (qRange[0] + qRange[1]) / 2;
      const qualityScale = def.isMysteryBag
        ? Math.max(0.4, Math.min(2.1, 0.4 + ((parsedQuality - 1) / 9) * 1.7))
        : Math.max(0.8, Math.min(1.25, 1 + (parsedQuality - midQ) * 0.08));

      let specialSellMod = 1.15;
      if (special === 'hit_sezonu') specialSellMod = 1.32;
      else if (special === 'deficytowy') specialSellMod = 1.42;
      else if (special === 'bialy_kruk') specialSellMod = 1.75;

      // Zakazany towar: bez pleców w mafii sprzedaje się za ułamek ceny; w mafii daje premię czarnorynkową
      const banMod = banned ? (state.ceo.inMafia ? 1.35 : 0.55) : 1.0;

      const marketUnitPrice = Math.max(
        5,
        Math.round(def.basePrice * priceIndex * demandFactor * qualityScale * specialSellMod * banMod)
      );

      return {
        resId,
        productId: def.id,
        name: banned ? `${def.name} [ZAKAZANY]` : def.name,
        quality: parsedQuality,
        demandPercent: Math.round(demandFactor * 100),
        marketUnitPrice,
        specialCategory: special,
        isBanned: banned,
      };
    }

    return {
      resId,
      productId,
      name: productId || 'Towar',
      quality: parsedQuality,
      demandPercent: 100,
      marketUnitPrice: Math.max(5, scaleByInflation(parsedQuality * 95 + 60, state)),
      specialCategory: null,
      isBanned: isProductBanned(state, productId),
    };
  }

  const legacyParts = resId.split('_');
  const quality = Math.min(10, Math.max(1, parseInt(legacyParts[legacyParts.length - 1], 10) || 1));
  return {
    resId,
    productId: null,
    name: 'Partia towaru (starszy zapas)',
    quality,
    demandPercent: 100,
    marketUnitPrice: Math.max(5, scaleByInflation(quality * 95 + 60, state)),
    specialCategory: null,
    isBanned: false,
  };
}

export function calculateBuyerOfferUnitPrice(
  marketUnitPrice: number,
  buyer: TradeBuyer,
  itemQuality: number
): number {
  const bias = buyer.priceBias ?? 1.0;
  const minQ = buyer.req?.minQuality ?? 1;
  const qualityBonus = Math.min(0.08, Math.max(0, (itemQuality - minQ) * 0.02));
  return Math.max(5, Math.round(marketUnitPrice * bias * (1 + qualityBonus)));
}