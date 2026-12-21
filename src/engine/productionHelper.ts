import type {
  GameState,
  TradeSupplier,
  TradeBuyer,
  Competitor,
  ProductionDataFile,
  ProductionIngredient,
  ProductionRecipe,
  ProductionTool,
  CompanySize,
} from './types';
import { makeRng } from './rng';
import { getCompanyActivities, getActivityName } from './activityHelper';
import { generateTradeBuyers, getRevenueRange } from './tradeHelper';
import { getPriceIndex, getInflationRate, scaleByInflation } from './economy';
import { SIZE_ORDER, getAllianceTradeDiscount, getPlayerAllies } from './competition';
import { COMPANY_SIZE_CONFIG } from './constants';
import { getWorldModifiers } from './worldEvents';
import productionDataRaw from '../data/production_data.json';

const productionData = productionDataRaw as unknown as ProductionDataFile;

const BASE_CEO_CAPACITY = 5;
const CAPACITY_PER_WORKER = 5;
const INGREDIENTS_PER_TURN = 4;
const STARTER_INGREDIENT_AMOUNT = 12;

const BASE_COST_BY_QUALITY = [0, 25, 40, 65, 85, 110, 170, 240, 350, 480, 600];
const BASE_WHOLESALE_BY_QUALITY = [0, 60, 95, 150, 195, 240, 370, 520, 760, 1050, 1300];

export interface ProductionMarketFactors {
  demandScore: number;
  demandLabel: string;
  demandMultiplier: number;
  reputationScore: number;
  reputationMultiplier: number;
  branchRepScore: number;
  branchRepMultiplier: number;
  inflationRate: number;
  priceIndex: number;
  combinedMultiplier: number;
}

export interface EvaluatedIngredient extends ProductionIngredient {
  effectiveUnitCost: number;
  effectiveWholesalePrice: number;
  meetsRequirements: boolean;
  missingReasons: string[];
  isCompetitor?: boolean;
}

export interface IngredientMarketOffer {
  offerKey: string;
  ingredientId: string;
  name: string;
  desc: string;
  role: 'main' | 'optional';
  quality: number;
  unitCost: number;
  availableStock: number | null;
  meetsRequirements: boolean;
  missingReasons: string[];
  isCompetitor?: boolean;
  competitorNote?: string;
  optionalEffect?: ProductionIngredient['optionalEffect'];
}

export interface StoredIngredientItem {
  resId: string;
  ingredientId: string;
  name: string;
  desc: string;
  role: 'main' | 'optional';
  quality: number;
  stock: number;
  optionalEffect?: ProductionIngredient['optionalEffect'];
}

export interface EvaluatedTool extends ProductionTool {
  effectiveCost: number;
  owned: boolean;
  meetsRequirements: boolean;
  missingReasons: string[];
}

export interface EvaluatedRecipe extends ProductionRecipe {
  meetsRequirements: boolean;
  missingReasons: string[];
  ingredientDetails: Array<{
    ingredientId: string;
    name: string;
    requiredPerUnit: number;
    ownedStock: number;
  }>;
  maxCraftableByStock: number;
}

export interface RecipeBatchEstimate {
  recipe: EvaluatedRecipe;
  tool: EvaluatedTool;
  factors: ProductionMarketFactors;
  workersCount: number;
  maxByWorkers: number;
  maxByStock: number;
  rawUnits: number;
  outputUnits: number;
  consumedMain: Array<{ resId: string; ingredientId: string; name: string; quality: number; amount: number }>;
  consumedOptional: Array<{ resId: string; ingredientId: string; name: string; quality: number; amount: number }>;
  totalConsumedStock: number;
  baseQuality: number;
  quality: number;
  estimatedUnitPrice: number;
  unitMinPrice: number;
  unitMaxPrice: number;
  estimatedTotalRevenue: number;
  totalMinRevenue: number;
  totalMaxRevenue: number;
  spreadPercent: number;
}

export interface ProductionBatchEstimate {
  ingredient: EvaluatedIngredient;
  tool: EvaluatedTool;
  factors: ProductionMarketFactors;
  workersCount: number;
  units: number;
  unitCost: number;
  totalCost: number;
  quality: number;
  estimatedUnitPrice: number;
  unitMinPrice: number;
  unitMaxPrice: number;
  estimatedTotalRevenue: number;
  totalMinRevenue: number;
  totalMaxRevenue: number;
  spreadPercent: number;
}

export interface StoredProducedItemEstimate {
  resId: string;
  label: string;
  ingredientName: string;
  quality: number;
  stock: number;
  estimatedUnitPrice: number;
  unitMinPrice: number;
  unitMaxPrice: number;
  retailBaseUnitPrice: number;
}

/** Zwraca klucz magazynowy dla składnika o konkretnej jakości. */
export function makeIngredientResId(ingredientId: string, quality: number): string {
  const safeQ = Math.min(10, Math.max(1, Math.round(quality)));
  return `ing__${ingredientId}__q${safeQ}`;
}

/** Parsuje klucz magazynowy składnika (`ing__<id>__q<quality>`). */
export function parseIngredientResId(resId: string): { ingredientId: string; quality: number } | null {
  if (!resId.startsWith('ing__')) return null;
  const idx = resId.lastIndexOf('__q');
  if (idx <= 5) return null;
  const ingredientId = resId.slice(5, idx);
  const quality = Math.min(10, Math.max(1, parseInt(resId.slice(idx + 3), 10) || 1));
  return { ingredientId, quality };
}

/** Zwraca klucz magazynowy dla wyrobu z receptury o konkretnej jakości. */
export function makeProducedResId(recipeId: string, quality: number): string {
  const safeQ = Math.min(10, Math.max(1, Math.round(quality)));
  return `prod__${recipeId}__q${safeQ}`;
}

/** Zwraca podkategorię produkcyjną gracza (np. 'prod_azbest'). */
export function getProductionActivityId(state: GameState): string {
  const activities = getCompanyActivities(state.company);
  return activities.find(id => id.startsWith('prod_')) || state.company.activity;
}

/** Zwraca pakiet startowy składników umożliwiający uruchomienie pierwszej partii dla wybranej produkcji. */
export function getStarterProductionResources(activityIds: string[]): Record<string, number> {
  const prodActId = activityIds.find(id => id.startsWith('prod_'));
  if (!prodActId) return {};

  const recipes = productionData.recipes ?? [];
  const simpleRecipe =
    recipes.find(r => r.activityId === prodActId && r.tier === 'simple') ??
    recipes.find(r => r.activityId === prodActId);

  if (!simpleRecipe) return {};

  const starter: Record<string, number> = {};
  for (const req of simpleRecipe.ingredients) {
    const ingDef = (productionData.ingredients ?? []).find(i => i.id === req.ingredientId);
    const quality = ingDef?.quality ?? 4;
    const resId = makeIngredientResId(req.ingredientId, quality);
    starter[resId] = (starter[resId] ?? 0) + req.amount * STARTER_INGREDIENT_AMOUNT;
  }

  return starter;
}

/** Łączna liczba osób możliwych do przydzielenia do produkcji (Prezes + zatrudnieni pracownicy). */
export function getTotalProductionWorkers(state: GameState): number {
  const emp = state.company.employees;
  return 1 + emp.bezUmowy + emp.zlecenie + emp.uop;
}

/** Liczba wolnych osób do produkcji w bieżącym kwartale. */
export function getAvailableProductionWorkers(state: GameState): number {
  const total = getTotalProductionWorkers(state);
  const used = state.productionWorkersUsedThisTurn ?? 0;
  return Math.max(0, total - used);
}

/** Lista ID posiadanych na stałe narzędzi produkcyjnych (zawsze zawiera zestaw bazowy). */
export function getOwnedToolIds(state: GameState): string[] {
  const owned = Array.isArray(state.company.ownedTools) ? state.company.ownedTools : [];
  return owned.includes('tool_basic') ? owned : ['tool_basic', ...owned];
}

function getUopQualityBonus(state: GameState): number {
  const emp = state.company.employees;
  const totalWorkers = emp.bezUmowy + emp.zlecenie + emp.uop;
  return totalWorkers > 0 && emp.uop / totalWorkers >= 0.5 ? 1 : 0;
}

function describeDemand(score: number): string {
  if (score >= 80) return 'Bardzo wysoki';
  if (score >= 62) return 'Wysoki';
  if (score >= 40) return 'Umiarkowany';
  if (score >= 22) return 'Niski';
  return 'Załamanie popytu';
}

function shuffleWithRng<T>(items: T[], rng: ReturnType<typeof makeRng>): T[] {
  const copy = [...items];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = rng.int(0, i);
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

function getIngredientMissingReasons(state: GameState, ing: ProductionIngredient): string[] {
  const missingReasons: string[] = [];
  if (ing.req?.minRepBranza && state.company.reputation.opiniaBranza < ing.req.minRepBranza) {
    missingReasons.push(`Opinia w branży ≥ ${ing.req.minRepBranza}`);
  }
  if (ing.req?.minRepMafia && state.company.reputation.opiniaMafia < ing.req.minRepMafia) {
    missingReasons.push(`Opinia mafii ≥ ${ing.req.minRepMafia}`);
  }
  return missingReasons;
}

function getRecipeMissingReasons(state: GameState, recipe: ProductionRecipe): string[] {
  const missingReasons: string[] = [];
  const currentSizeIdx = SIZE_ORDER.indexOf(state.company.size);

  if (recipe.req?.minSize) {
    const reqIdx = SIZE_ORDER.indexOf(recipe.req.minSize);
    if (currentSizeIdx < reqIdx) {
      const label = COMPANY_SIZE_CONFIG[recipe.req.minSize]?.label ?? recipe.req.minSize;
      missingReasons.push(`Rozmiar firmy: min. ${label}`);
    }
  }
  if (recipe.req?.minRepBranza && state.company.reputation.opiniaBranza < recipe.req.minRepBranza) {
    missingReasons.push(`Opinia w branży ≥ ${recipe.req.minRepBranza}`);
  }
  if (recipe.req?.minRepMafia && state.company.reputation.opiniaMafia < recipe.req.minRepMafia) {
    missingReasons.push(`Opinia mafii ≥ ${recipe.req.minRepMafia}`);
  }
  return missingReasons;
}

export function getProductionMarketFactors(state: GameState): ProductionMarketFactors {
  const prodActId = getProductionActivityId(state);
  const rng = makeRng(`${state.seed}:prod-demand:${prodActId}`, state.turn * 17 + 5);
  const worldMods = getWorldModifiers(state);

  const dev = state.macroStats?.development ?? 40;
  const unemployment = state.macroStats?.unemployment ?? 10;
  const quarterlySwing = rng.int(-16, 16);

  const baseDemandScore = Math.max(
    5,
    Math.min(100, Math.round(50 + (dev - 40) * 0.45 - (unemployment - 10) * 0.5 + quarterlySwing))
  );
  const demandScore = Math.max(
    5,
    Math.min(100, Math.round(baseDemandScore * worldMods.demandMultiplier))
  );
  const baseDemandMultiplier = 0.75 + (baseDemandScore / 100) * 0.5;
  const demandMultiplier = Math.max(
    0.3,
    Math.min(2.5, Math.round(baseDemandMultiplier * worldMods.demandMultiplier * 100) / 100)
  );

  const reputationScore = Math.max(0, Math.min(100, Math.round(state.company.reputation.ogolna ?? 50)));
  const reputationMultiplier = 0.85 + (reputationScore / 100) * 0.3;

  const branchRepScore = Math.max(0, Math.min(100, Math.round(state.company.reputation.opiniaBranza ?? 50)));
  const branchRepMultiplier = 0.85 + (branchRepScore / 100) * 0.3;

  const priceIndex = getPriceIndex(state);
  const inflationRate = getInflationRate(state);

  const combinedMultiplier = Math.max(
    0.35,
    demandMultiplier *
      reputationMultiplier *
      branchRepMultiplier *
      worldMods.productionPriceMultiplier
  );

  return {
    demandScore,
    demandLabel: describeDemand(demandScore),
    demandMultiplier,
    reputationScore,
    reputationMultiplier,
    branchRepScore,
    branchRepMultiplier,
    inflationRate,
    priceIndex,
    combinedMultiplier,
  };
}

/** Zwraca wszystkie składniki główne i opcjonalne dostępne w magazynie gracza. */
export function getStoredIngredients(state: GameState): StoredIngredientItem[] {
  const catalog = productionData.ingredients ?? [];
  const items: StoredIngredientItem[] = [];

  for (const [resId, rawStock] of Object.entries(state.company.resources || {})) {
    const stock = rawStock as number;
    if (stock <= 0) continue;
    const parsed = parseIngredientResId(resId);
    if (!parsed) continue;
    const def = catalog.find(i => i.id === parsed.ingredientId);
    if (!def) continue;

    items.push({
      resId,
      ingredientId: parsed.ingredientId,
      name: def.name,
      desc: def.desc,
      role: def.role ?? 'main',
      quality: parsed.quality,
      stock,
      optionalEffect: def.optionalEffect,
    });
  }

  return items.sort((a, b) => a.name.localeCompare(b.name) || b.quality - a.quality);
}

/** Łączny zapas danego składnika (wszystkie jakości razem) w magazynie. */
export function getIngredientStockTotal(state: GameState, ingredientId: string): number {
  let total = 0;
  for (const [resId, rawStock] of Object.entries(state.company.resources || {})) {
    const stock = rawStock as number;
    if (stock <= 0) continue;
    const parsed = parseIngredientResId(resId);
    if (parsed && parsed.ingredientId === ingredientId) {
      total += stock;
    }
  }
  return total;
}

/** Zwraca kwartalne oferty składników głównych i dodatków opcjonalnych do zakupu do magazynu. */
export function getProductionIngredientOffers(state: GameState): IngredientMarketOffer[] {
  const prodActId = getProductionActivityId(state);
  const factors = getProductionMarketFactors(state);
  const dev = state.macroStats?.development ?? 40;
  const devFactor = 1 - Math.min(0.15, Math.max(-0.15, (dev - 40) * 0.003));
  const repDiscount = Math.min(0.12, (factors.branchRepScore / 100) * 0.12);
  const allianceDiscount = getAllianceTradeDiscount(state);
  const totalDiscount = Math.min(0.35, repDiscount + allianceDiscount);

  const catalog = productionData.ingredients ?? [];
  const mainForActivity = catalog.filter(
    i => (i.role ?? 'main') === 'main' && (!i.activities || i.activities.includes(prodActId))
  );
  const optionals = catalog.filter(i => i.role === 'optional');

  const rng = makeRng(`${state.seed}:prod-market:${prodActId}`, state.turn * 31 + 7);
  const offers: IngredientMarketOffer[] = [];

  for (const ing of mainForActivity) {
    const missingReasons = getIngredientMissingReasons(state, ing);
    const qMin = ing.qualityRange?.[0] ?? Math.max(1, ing.quality - 1);
    const qMax = ing.qualityRange?.[1] ?? Math.min(10, ing.quality + 1);
    const quality = rng.int(qMin, Math.max(qMin, qMax));
    const qualityPriceFactor = 0.8 + ((quality - ing.quality) * 0.07);
    const unitCost = Math.max(
      5,
      Math.round(ing.unitCost * factors.priceIndex * devFactor * Math.max(0.65, qualityPriceFactor) * (1 - totalDiscount))
    );

    offers.push({
      offerKey: `market__${ing.id}__q${quality}`,
      ingredientId: ing.id,
      name: ing.name,
      desc: ing.desc,
      role: 'main',
      quality,
      unitCost,
      availableStock: null,
      meetsRequirements: missingReasons.length === 0,
      missingReasons,
      isCompetitor: false,
    });
  }

  // Dodatki opcjonalne
  for (const opt of optionals) {
    const missingReasons = getIngredientMissingReasons(state, opt);
    const quality = opt.quality;
    const unitCost = Math.max(
      5,
      Math.round(opt.unitCost * factors.priceIndex * devFactor * (1 - totalDiscount))
    );

    offers.push({
      offerKey: `opt__${opt.id}__q${quality}`,
      ingredientId: opt.id,
      name: opt.name,
      desc: opt.desc,
      role: 'optional',
      quality,
      unitCost,
      availableStock: null,
      meetsRequirements: missingReasons.length === 0,
      missingReasons,
      isCompetitor: false,
      optionalEffect: opt.optionalEffect,
    });
  }

  // Okazjonalna nadwyżka konkretnego składnika od konkurencji
  const eligibleComps = (state.competitors ?? []).filter(
    c => (c.status ?? 'active') === 'active' && !c.atWarWithPlayer
  );
  if (eligibleComps.length > 0 && mainForActivity.length > 0) {
    const compRng = makeRng(`${state.seed}:prod-comp-offer:${prodActId}`, state.turn * 43 + 13);
    const allies = getPlayerAllies(state);
    const preferredPool = allies.length > 0 && compRng.next() < 0.55 ? allies : eligibleComps;
    const comp: Competitor | undefined = compRng.pick([...preferredPool]);
    const targetIng = compRng.pick([...mainForActivity]);

    if (comp && targetIng) {
      const compQuality = Math.min(
        10,
        Math.max(2, Math.round((comp.reputation * 0.6 + comp.condition * 0.4) / 10))
      );
      let unitCost = Math.round(targetIng.unitCost * factors.priceIndex);
      let note = `Opinia o Tobie: ${Math.round(comp.opinionOfPlayer)}%.`;

      if (comp.isAlliedWithPlayer) {
        unitCost = Math.round(unitCost * 0.78);
        note = 'Cena sojusznicza (-22%).';
      } else if (comp.opinionOfPlayer < 40) {
        unitCost = Math.round(unitCost * 1.12);
      } else if (comp.opinionOfPlayer > 60) {
        unitCost = Math.round(unitCost * 0.9);
      }
      if (comp.condition < 35) {
        unitCost = Math.round(unitCost * 0.8);
      }

      offers.push({
        offerKey: `comp__${comp.id}__${targetIng.id}__q${compQuality}`,
        ingredientId: targetIng.id,
        name: targetIng.name,
        desc: `Nadwyżki od ${comp.name}. ${note}`,
        role: 'main',
        quality: compQuality,
        unitCost: Math.max(5, unitCost),
        availableStock: compRng.int(8, 25),
        meetsRequirements: true,
        missingReasons: [],
        isCompetitor: true,
        competitorNote: comp.name,
      });
    }
  }

  return offers;
}

/** Zwraca receptury przypisane do aktywnej podkategorii produkcyjnej gracza. */
export function getProductionRecipes(state: GameState): EvaluatedRecipe[] {
  const prodActId = getProductionActivityId(state);
  const catalog = productionData.ingredients ?? [];
  const recipes = (productionData.recipes ?? []).filter(r => r.activityId === prodActId);

  return recipes.map((recipe) => {
    const missingReasons = getRecipeMissingReasons(state, recipe);
    const ingredientDetails = recipe.ingredients.map((req) => {
      const def = catalog.find(i => i.id === req.ingredientId);
      const ownedStock = getIngredientStockTotal(state, req.ingredientId);
      return {
        ingredientId: req.ingredientId,
        name: def?.name ?? req.ingredientId,
        requiredPerUnit: req.amount,
        ownedStock,
      };
    });

    const maxCraftableByStock =
      ingredientDetails.length === 0
        ? 0
        : Math.min(
            ...ingredientDetails.map(d =>
              d.requiredPerUnit > 0 ? Math.floor(d.ownedStock / d.requiredPerUnit) : 0
            )
          );

    return {
      ...recipe,
      meetsRequirements: missingReasons.length === 0,
      missingReasons,
      ingredientDetails,
      maxCraftableByStock,
    };
  });
}

function pickStacksForConsumption(
  state: GameState,
  ingredientId: string,
  neededAmount: number
): Array<{ resId: string; ingredientId: string; name: string; quality: number; amount: number }> {
  const stacks = getStoredIngredients(state)
    .filter(s => s.ingredientId === ingredientId)
    .sort((a, b) => b.quality - a.quality);

  const picked: Array<{ resId: string; ingredientId: string; name: string; quality: number; amount: number }> = [];
  let left = neededAmount;

  for (const s of stacks) {
    if (left <= 0) break;
    const take = Math.min(s.stock, left);
    if (take > 0) {
      picked.push({
        resId: s.resId,
        ingredientId: s.ingredientId,
        name: s.name,
        quality: s.quality,
        amount: take,
      });
      left -= take;
    }
  }

  return picked;
}

/** Wylicza szczegóły partii dla wybranej receptury, narzędzia, liczby pracowników i dodatków opcjonalnych. */
export function estimateRecipeBatch(
  state: GameState,
  recipeId: string,
  toolId: string,
  workersCount: number,
  optionalIngredientIds: string[] = []
): RecipeBatchEstimate | null {
  const recipe = getProductionRecipes(state).find(r => r.id === recipeId);
  const tool = getProductionTools(state).find(t => t.id === toolId);
  if (!recipe || !tool) return null;

  const factors = getProductionMarketFactors(state);
  const safeWorkers = Math.max(1, Math.floor(workersCount));
  const maxByWorkers = safeWorkers * tool.unitsPerWorker;
  const maxByStock = recipe.maxCraftableByStock;
  const rawUnits = Math.min(maxByWorkers, maxByStock);

  const consumedMain: RecipeBatchEstimate['consumedMain'] = [];
  const consumedOptional: RecipeBatchEstimate['consumedOptional'] = [];

  let weightedQSum = 0;
  let weightedQCount = 0;

  if (rawUnits > 0) {
    for (const req of recipe.ingredients) {
      const picked = pickStacksForConsumption(state, req.ingredientId, req.amount * rawUnits);
      consumedMain.push(...picked);
      for (const p of picked) {
        weightedQSum += p.quality * p.amount;
        weightedQCount += p.amount;
      }
    }
  }

  const baseQuality = weightedQCount > 0 ? Math.round(weightedQSum / weightedQCount) : 4;

  let optQualityBonus = 0;
  let optPriceMultiplier = 1;
  let optYieldBonusPercent = 0;

  const allowedOpts = new Set(recipe.optionalIngredientIds ?? []);
  const catalog = productionData.ingredients ?? [];

  for (const optId of optionalIngredientIds) {
    if (!allowedOpts.has(optId)) continue;
    const def = catalog.find(i => i.id === optId);
    if (!def?.optionalEffect) continue;

    if (rawUnits > 0 && getIngredientStockTotal(state, optId) >= rawUnits) {
      consumedOptional.push(...pickStacksForConsumption(state, optId, rawUnits));
      optQualityBonus += def.optionalEffect.qualityBonus ?? 0;
      optPriceMultiplier *= def.optionalEffect.priceMultiplier ?? 1;
      optYieldBonusPercent += def.optionalEffect.yieldBonusPercent ?? 0;
    }
  }

  const outputUnits =
    rawUnits > 0 ? Math.max(rawUnits, Math.round(rawUnits * (1 + optYieldBonusPercent / 100))) : 0;

  const quality = Math.min(
    10,
    Math.max(1, baseQuality + tool.qualityBonus + getUopQualityBonus(state) + optQualityBonus)
  );

  const qualityDelta = Math.max(0, quality - 4);
  const qualityMultiplier = 1 + qualityDelta * 0.08;
  const estimatedUnitPrice = Math.max(
    10,
    Math.round(
      recipe.baseWholesalePrice *
        factors.priceIndex *
        factors.combinedMultiplier *
        qualityMultiplier *
        optPriceMultiplier
    )
  );

  const accuracy = state.company.reputation.dokladnoscPrzewidywan ?? 50;
  const seniorAnalysts = state.company.scouts?.seniorAnalyst ?? 0;
  const unitRange = getRevenueRange(estimatedUnitPrice, accuracy, seniorAnalysts);
  const estimatedTotalRevenue = estimatedUnitPrice * outputUnits;
  const totalRange = getRevenueRange(estimatedTotalRevenue, accuracy, seniorAnalysts);

  const totalConsumedStock =
    consumedMain.reduce((s, x) => s + x.amount, 0) +
    consumedOptional.reduce((s, x) => s + x.amount, 0);

  return {
    recipe,
    tool,
    factors,
    workersCount: safeWorkers,
    maxByWorkers,
    maxByStock,
    rawUnits,
    outputUnits,
    consumedMain,
    consumedOptional,
    totalConsumedStock,
    baseQuality,
    quality,
    estimatedUnitPrice,
    unitMinPrice: unitRange.min,
    unitMaxPrice: unitRange.max,
    estimatedTotalRevenue,
    totalMinRevenue: totalRange.min,
    totalMaxRevenue: totalRange.max,
    spreadPercent: unitRange.spreadPercent,
  };
}

function evaluateAllCatalogIngredients(state: GameState): EvaluatedIngredient[] {
  const ingredients = productionData.ingredients ?? [];
  const factors = getProductionMarketFactors(state);
  const dev = state.macroStats?.development ?? 40;
  const devFactor = 1 - Math.min(0.15, Math.max(-0.15, (dev - 40) * 0.003));
  const repDiscount = Math.min(0.12, (factors.branchRepScore / 100) * 0.12);
  const allianceDiscount = getAllianceTradeDiscount(state);
  const totalDiscount = Math.min(0.35, repDiscount + allianceDiscount);

  return ingredients.map((ing) => {
    const missingReasons = getIngredientMissingReasons(state, ing);
    const fallbackWholesale = BASE_WHOLESALE_BY_QUALITY[ing.quality] ?? ing.unitCost * 2.2;
    const rawWholesale = ing.baseWholesalePrice ?? fallbackWholesale;

    const effectiveUnitCost = Math.max(
      5,
      Math.round(ing.unitCost * factors.priceIndex * devFactor * (1 - totalDiscount))
    );
    const effectiveWholesalePrice = Math.max(
      10,
      Math.round(rawWholesale * factors.priceIndex * factors.combinedMultiplier)
    );

    return {
      ...ing,
      effectiveUnitCost,
      effectiveWholesalePrice,
      meetsRequirements: missingReasons.length === 0,
      missingReasons,
      isCompetitor: false,
    };
  });
}

export function getProductionIngredients(state: GameState): EvaluatedIngredient[] {
  const allCatalog = evaluateAllCatalogIngredients(state).filter(i => (i.role ?? 'main') === 'main');
  const factors = getProductionMarketFactors(state);
  const poolRng = makeRng(`${state.seed}:prod-ingredients-pool`, state.turn * 29 + 11);

  const unlocked = shuffleWithRng(
    allCatalog.filter(i => i.meetsRequirements),
    poolRng
  );
  const locked = shuffleWithRng(
    allCatalog.filter(i => !i.meetsRequirements),
    poolRng
  );

  const guaranteedUnlocked = unlocked.slice(0, Math.min(3, INGREDIENTS_PER_TURN));
  const remainingPool = shuffleWithRng(
    [...unlocked.slice(guaranteedUnlocked.length), ...locked],
    poolRng
  );

  const pickedCatalog = [
    ...guaranteedUnlocked,
    ...remainingPool.slice(0, Math.max(0, INGREDIENTS_PER_TURN - guaranteedUnlocked.length)),
  ].sort((a, b) => a.quality - b.quality || a.effectiveUnitCost - b.effectiveUnitCost);

  const list: EvaluatedIngredient[] = [...pickedCatalog];

  const eligibleComps = (state.competitors ?? []).filter(
    c => (c.status ?? 'active') === 'active' && !c.atWarWithPlayer
  );

  if (eligibleComps.length > 0) {
    const compRng = makeRng(`${state.seed}:prod-comp-ing`, state.turn * 37 + 19);
    const allies = getPlayerAllies(state);
    const friendsOfAllies = new Set<string>();
    for (const a of allies) {
      for (const fId of a.allies ?? []) friendsOfAllies.add(fId);
    }

    const preferredPool =
      allies.length > 0 && compRng.next() < 0.55 ? allies : eligibleComps;
    const comp: Competitor | undefined = compRng.pick([...preferredPool]);

    if (comp) {
      const compQuality = Math.min(
        10,
        Math.max(2, Math.round((comp.reputation * 0.6 + comp.condition * 0.4) / 10))
      );
      const baseCost = BASE_COST_BY_QUALITY[compQuality] ?? 110;
      const baseWholesale = BASE_WHOLESALE_BY_QUALITY[compQuality] ?? 240;

      let compUnitCost = Math.round(baseCost * factors.priceIndex);
      let relationNote = `Opinia o Tobie: ${Math.round(comp.opinionOfPlayer)}%.`;

      if (comp.isAlliedWithPlayer) {
        compUnitCost = Math.round(compUnitCost * 0.78);
        relationNote = 'Cena sojusznicza (-22%).';
      } else if (friendsOfAllies.has(comp.id)) {
        compUnitCost = Math.round(compUnitCost * 0.88);
        relationNote = 'Zniżka po znajomości przez sojusznika (-12%).';
      } else if (comp.opinionOfPlayer < 40) {
        compUnitCost = Math.round(compUnitCost * (1 + (40 - comp.opinionOfPlayer) * 0.01));
      } else if (comp.opinionOfPlayer > 60) {
        compUnitCost = Math.round(compUnitCost * 0.9);
      }

      if (comp.condition < 35) {
        compUnitCost = Math.round(compUnitCost * 0.8);
      }

      const effectiveWholesalePrice = Math.max(
        10,
        Math.round(baseWholesale * factors.priceIndex * factors.combinedMultiplier)
      );

      list.push({
        id: `comp_ing_${comp.id}`,
        name: `${comp.name}`,
        desc: `Nadwyżki magazynowe składników. ${relationNote}`,
        quality: compQuality,
        unitCost: baseCost,
        baseWholesalePrice: baseWholesale,
        effectiveUnitCost: Math.max(5, compUnitCost),
        effectiveWholesalePrice,
        meetsRequirements: true,
        missingReasons: [],
        isCompetitor: true,
      });
    }
  }

  return list;
}

export function getProductionTools(state: GameState): EvaluatedTool[] {
  const tools = productionData.tools ?? [];
  const ownedIds = getOwnedToolIds(state);
  const currentSizeIdx = SIZE_ORDER.indexOf(state.company.size);

  return tools.map((tool) => {
    const missingReasons: string[] = [];
    if (tool.req?.minSize) {
      const reqIdx = SIZE_ORDER.indexOf(tool.req.minSize as CompanySize);
      if (currentSizeIdx < reqIdx) {
        const label = COMPANY_SIZE_CONFIG[tool.req.minSize as CompanySize]?.label ?? tool.req.minSize;
        missingReasons.push(`Rozmiar firmy: min. ${label}`);
      }
    }
    if (tool.req?.minRepBranza && state.company.reputation.opiniaBranza < tool.req.minRepBranza) {
      missingReasons.push(`Opinia w branży ≥ ${tool.req.minRepBranza}`);
    }

    const owned = ownedIds.includes(tool.id);
    const effectiveCost = tool.cost > 0 ? scaleByInflation(tool.cost, state) : 0;

    return {
      ...tool,
      effectiveCost,
      owned,
      meetsRequirements: missingReasons.length === 0,
      missingReasons,
    };
  });
}

export function estimateProductionBatch(
  state: GameState,
  ingredientId: string,
  toolId: string,
  workersCount: number
): ProductionBatchEstimate | null {
  const ingredient =
    getProductionIngredients(state).find(i => i.id === ingredientId) ??
    evaluateAllCatalogIngredients(state).find(i => i.id === ingredientId);
  const tool = getProductionTools(state).find(t => t.id === toolId);
  if (!ingredient || !tool) return null;

  const factors = getProductionMarketFactors(state);
  const safeWorkers = Math.max(1, Math.floor(workersCount));
  const units = safeWorkers * tool.unitsPerWorker;
  const quality = Math.min(10, Math.max(1, ingredient.quality + tool.qualityBonus + getUopQualityBonus(state)));

  const qualityDelta = Math.max(0, quality - ingredient.quality);
  const qualityMultiplier = 1 + qualityDelta * 0.12;
  const estimatedUnitPrice = Math.max(
    10,
    Math.round(ingredient.effectiveWholesalePrice * qualityMultiplier)
  );

  const accuracy = state.company.reputation.dokladnoscPrzewidywan ?? 50;
  const seniorAnalysts = state.company.scouts?.seniorAnalyst ?? 0;
  const unitRange = getRevenueRange(estimatedUnitPrice, accuracy, seniorAnalysts);
  const estimatedTotalRevenue = estimatedUnitPrice * units;
  const totalRange = getRevenueRange(estimatedTotalRevenue, accuracy, seniorAnalysts);

  return {
    ingredient,
    tool,
    factors,
    workersCount: safeWorkers,
    units,
    unitCost: ingredient.effectiveUnitCost,
    totalCost: ingredient.effectiveUnitCost * units,
    quality,
    estimatedUnitPrice,
    unitMinPrice: unitRange.min,
    unitMaxPrice: unitRange.max,
    estimatedTotalRevenue,
    totalMinRevenue: totalRange.min,
    totalMaxRevenue: totalRange.max,
    spreadPercent: unitRange.spreadPercent,
  };
}

export function estimateStoredProducedItem(
  state: GameState,
  resId: string
): StoredProducedItemEstimate {
  const stock = state.company.resources[resId] ?? 0;
  const factors = getProductionMarketFactors(state);
  const prodName = getActivityName(getProductionActivityId(state));

  // Nowy format: prod__<recipeId>__q<quality>
  if (resId.startsWith('prod__')) {
    const idx = resId.lastIndexOf('__q');
    const recipeId = idx > 6 ? resId.slice(6, idx) : '';
    const quality = idx > 6 ? Math.min(10, Math.max(1, parseInt(resId.slice(idx + 3), 10) || 1)) : 1;
    const recipe = (productionData.recipes ?? []).find(r => r.id === recipeId);
    const label = recipe ? recipe.name : `${prodName} (wyrób)`;

    const baseWholesale = recipe?.baseWholesalePrice ?? (BASE_WHOLESALE_BY_QUALITY[quality] ?? quality * 90 + 60);
    const qualityMultiplier = 1 + Math.max(0, quality - 4) * 0.08;
    const estimatedUnitPrice = Math.max(
      10,
      Math.round(baseWholesale * factors.priceIndex * factors.combinedMultiplier * qualityMultiplier)
    );

    const accuracy = state.company.reputation.dokladnoscPrzewidywan ?? 50;
    const seniorAnalysts = state.company.scouts?.seniorAnalyst ?? 0;
    const unitRange = getRevenueRange(estimatedUnitPrice, accuracy, seniorAnalysts);

    return {
      resId,
      label,
      ingredientName: label,
      quality,
      stock,
      estimatedUnitPrice,
      unitMinPrice: unitRange.min,
      unitMaxPrice: unitRange.max,
      retailBaseUnitPrice: estimatedUnitPrice,
    };
  }

  // Starszy format: prod_<ingredientId>_<quality>
  const parts = resId.split('_');
  const quality = Math.min(10, Math.max(1, parseInt(parts[parts.length - 1], 10) || 1));
  const middleId = parts.slice(1, -1).join('_');
  const allIngredients = evaluateAllCatalogIngredients(state);
  const matchedIng = allIngredients.find(i => i.id === middleId);

  let ingredientName = matchedIng?.name ?? 'Wyrób gotowy';
  if (!matchedIng && middleId.startsWith('comp_ing_')) {
    const compId = middleId.slice('comp_ing_'.length);
    const comp = (state.competitors ?? []).find(c => c.id === compId);
    ingredientName = comp ? `składniki od ${comp.name}` : 'składniki od konkurencji';
  }

  let estimatedUnitPrice: number;
  if (matchedIng) {
    const qualityDelta = Math.max(0, quality - matchedIng.quality);
    estimatedUnitPrice = Math.max(
      10,
      Math.round(matchedIng.effectiveWholesalePrice * (1 + qualityDelta * 0.12))
    );
  } else {
    const baseWholesale = BASE_WHOLESALE_BY_QUALITY[quality] ?? (quality * 90 + 60);
    estimatedUnitPrice = Math.max(
      10,
      Math.round(baseWholesale * factors.priceIndex * factors.combinedMultiplier)
    );
  }

  const accuracy = state.company.reputation.dokladnoscPrzewidywan ?? 50;
  const seniorAnalysts = state.company.scouts?.seniorAnalyst ?? 0;
  const unitRange = getRevenueRange(estimatedUnitPrice, accuracy, seniorAnalysts);

  return {
    resId,
    label: `${prodName} (${ingredientName})`,
    ingredientName,
    quality,
    stock,
    estimatedUnitPrice,
    unitMinPrice: unitRange.min,
    unitMaxPrice: unitRange.max,
    retailBaseUnitPrice: estimatedUnitPrice,
  };
}

// --- Eksporty zachowane dla kompatybilności wstecznej ---

export function getProductionCapacity(state: GameState): number {
  const emp = state.company.employees;
  const totalWorkers = emp.bezUmowy + emp.zlecenie + emp.uop;
  return BASE_CEO_CAPACITY + totalWorkers * CAPACITY_PER_WORKER;
}

export function generateProductionSuppliers(state: GameState): TradeSupplier[] {
  const branchData = productionData.default;
  const rng = makeRng(state.seed, state.turn * 37 + 19);
  const result: TradeSupplier[] = [];

  const priceIndex = getPriceIndex(state);
  const dev = state.macroStats?.development ?? 40;
  const devFactor = 1 - Math.min(0.15, Math.max(-0.15, (dev - 40) * 0.003));
  const repBranza = state.company.reputation.opiniaBranza;
  const repDiscount = Math.min(0.12, (repBranza / 100) * 0.12);
  const allianceDiscount = getAllianceTradeDiscount(state);
  const totalDiscount = Math.min(0.35, repDiscount + allianceDiscount);

  if (branchData?.suppliers) {
    const valid = branchData.suppliers.filter(s => {
      if (s.req?.minRepBranza && state.company.reputation.opiniaBranza < s.req.minRepBranza) return false;
      if (s.req?.minRepMafia && state.company.reputation.opiniaMafia < s.req.minRepMafia) return false;
      return true;
    });

    for (const sup of valid) {
      const calculatedPrice = Math.round(sup.price * priceIndex * devFactor * (1 - totalDiscount));
      result.push({
        id: sup.id,
        name: sup.name,
        desc: sup.desc,
        quality: sup.quality,
        price: Math.max(5, calculatedPrice),
        req: sup.req,
      });
    }
  }

  const eligibleComps = (state.competitors ?? []).filter(
    c => (c.status ?? 'active') === 'active' && !c.atWarWithPlayer
  );
  if (eligibleComps.length > 0) {
    const comp: Competitor = rng.pick([...eligibleComps]);
    if (comp) {
      const compQuality = Math.min(10, Math.max(2, Math.round((comp.reputation * 0.6 + comp.condition * 0.4) / 10)));
      let baseCompPrice = Math.round((compQuality * 110 + 70) * priceIndex);
      if (comp.isAlliedWithPlayer) {
        baseCompPrice = Math.round(baseCompPrice * 0.78);
      } else if (comp.opinionOfPlayer < 40) {
        baseCompPrice = Math.round(baseCompPrice * (1 + (40 - comp.opinionOfPlayer) * 0.01));
      } else if (comp.opinionOfPlayer > 60) {
        baseCompPrice = Math.round(baseCompPrice * 0.9);
      }
      if (comp.condition < 35) {
        baseCompPrice = Math.round(baseCompPrice * 0.8);
      }

      result.push({
        id: `comp_${comp.id}`,
        name: `${comp.name} (Surowce / Konkurent)`,
        desc: `Nadwyżki magazynowe półproduktów. Opinia o Tobie: ${Math.round(comp.opinionOfPlayer)}%.`,
        quality: compQuality,
        price: Math.max(5, baseCompPrice),
      });
    }
  }

  return result.sort(() => rng.next() - 0.5).slice(0, 3);
}

export function generateProductionBuyers(state: GameState): TradeBuyer[] {
  return generateTradeBuyers(state);
}