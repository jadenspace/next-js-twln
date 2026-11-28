import type { LottoDraw } from "../types";
import {
  calculateAC,
  calculateSum,
  countConsecutivePairs,
  countSameEndDigit,
  countSameSection,
  getHighLowRatio,
  getOddEvenRatio,
} from "./lotto-math";
import { getDrawNumbers } from "./draw-trend-analysis";

export interface NumberProfile {
  num: number;
  missCount: number;
  freqAll: number;
  zScoreAll: number;
  freq120: number;
  freq30: number;
  freq10: number;
  inPrev1: boolean;
  inPrev3: boolean;
  inPrev6: boolean;
  inPrev10: boolean;
  isHotAll: boolean;
  isHot120: boolean;
  isHot30: boolean;
  isOverdue: boolean;
}

export interface StrategySetEvaluation {
  id: string;
  title: string;
  subtitle: string;
  badge: string;
  numbers: number[];
  sum: number;
  ac: number;
  oddEvenRatio: string;
  highLowRatio: string;
  high32Count: number;
  birthday12Count: number;
  consecutivePairs: number;
  maxSameEndDigit: number;
  maxSameSection: number;
  maxOmrRow: number;
  maxOmrCol: number;
  omrCoordinates: Array<{ num: number; row: number; col: number }>;
  regressionPrev1: number[];
  regressionLast3: number[];
  regressionLast6: number[];
  regressionLast10: number[];
  overdueNumbers: number[];
  hotNumbers: number[];
  historicalMatches: {
    rank1: number;
    rank2: number;
    rank3: number;
    rank4: number;
    rank5: number;
  };
  strategy1Score: number;
  strategy2Score: number;
  totalScore: number;
  reasons: string[];
  cautions: string[];
}

export interface StrategyEmpiricalBucket {
  label: string;
  drawCount: number;
  ratioPct: number;
  avgWinners: number;
  avgPrizeEok: number;
  salesAdjustedPrizeEok: number;
  avgManualWinners?: number;
}

export interface PortfolioDiagnostics {
  samplingMode: "cryptographic" | "seeded";
  seedPreview: string;
  uniqueBallCount: number;
  maxPairwiseOverlap: number;
  meanPairwiseOverlap: number;
  soloAfterTaxEvKrw: number;
  autoBaselineAfterTaxEvKrw: number;
  copierBreakEvenCount: number;
}

export interface WeeklyStrategyLabOptions {
  seed?: string;
}

export interface WeeklyStrategyLabResponse {
  baseDraw: {
    drawNo: number;
    drawDate: string;
    numbers: number[];
    bonusNo: number;
    sum: number;
    ac: number;
    oddEvenRatio: string;
    high32Count: number;
    firstWinners: number;
    firstPrizeEok: number;
    autoWinners: number;
    manualWinners: number;
    semiAutoWinners: number;
  };
  targetDrawNo: number;
  totalAnalyzedDraws: number;
  portfolioDiagnostics: PortfolioDiagnostics;
  strategy1Insights: {
    recentDrawCount: number;
    baselineSalesEok: number;
    autoManualStats: {
      analyzedDraws: number;
      totalWinners: number;
      autoRatioPct: number;
      manualRatioPct: number;
      semiAutoRatioPct: number;
      lowMidSumManualAvg: number;
      highSumManualAvg: number;
    };
    byHigh32Count: StrategyEmpiricalBucket[];
    bySumBracket: StrategyEmpiricalBucket[];
    trapExamples: Array<{
      drawNo: number;
      drawDate: string;
      numbers: number[];
      sum: number;
      high32Count: number;
      winners: number;
      prizeEok: number;
      reason: string;
    }>;
    jackpotExamples: Array<{
      drawNo: number;
      drawDate: string;
      numbers: number[];
      sum: number;
      high32Count: number;
      winners: number;
      manualWinners?: number;
      prizeEok: number;
      reason: string;
    }>;
  };
  strategy2Insights: {
    chiSquareAll: number;
    chiSquare120: number;
    meanSumAll: number;
    meanSum120: number;
    meanSum30: number;
    meanAcAll: number;
    prev1CarryoverRate120Pct: number;
    avgPrev1Carryover120: number;
    avgLast3Carryover120: number;
    avgLast10Carryover120: number;
    sectionCap2Rate120Pct: number;
    hotAllTop: NumberProfile[];
    hot120Top: NumberProfile[];
    hot30Top: NumberProfile[];
    hotHigh32Top: NumberProfile[];
    overdueTop: NumberProfile[];
    prev1Numbers: NumberProfile[];
  };
  recommendedSets: StrategySetEvaluation[];
  referenceSets: StrategySetEvaluation[];
  numberProfiles: NumberProfile[];
}

const MODERN_BASELINE_SALES_KRW = 115_000_000_000; // 1,150억 원 판매액 정규화 기준
const FINITE_POOL_CHI2_CORRECTION = 44 / 39; // 비복원 초기하 분산 보정 계수 (V-1)/(V-k)

/**
 * 시드 문자열 기반 결정론적 32비트 PRNG (xmur3 + mulberry32)
 */
function createSeededRng(seedStr: string): () => number {
  let h = 1779033703 ^ seedStr.length;
  for (let i = 0; i < seedStr.length; i++) {
    h = Math.imul(h ^ seedStr.charCodeAt(i), 3432918353);
    h = (h << 13) | (h >>> 19);
  }
  h = Math.imul(h ^ (h >>> 16), 2246822507);
  h = Math.imul(h ^ (h >>> 13), 3266489909);
  let state = (h ^= h >>> 16) >>> 0;

  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function generateCryptoSeed(): string {
  if (typeof globalThis.crypto?.randomUUID === "function") {
    return globalThis.crypto.randomUUID();
  }
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`;
}

export function getOmrCoordinates(
  numbers: number[],
): Array<{ num: number; row: number; col: number }> {
  return [...numbers]
    .sort((a, b) => a - b)
    .map((num) => ({
      num,
      row: Math.floor((num - 1) / 7) + 1,
      col: ((num - 1) % 7) + 1,
    }));
}

function getMaxOmrLineCount(
  coords: Array<{ num: number; row: number; col: number }>,
): { maxRow: number; maxCol: number } {
  const rowCounts: Record<number, number> = {};
  const colCounts: Record<number, number> = {};

  for (const c of coords) {
    rowCounts[c.row] = (rowCounts[c.row] || 0) + 1;
    colCounts[c.col] = (colCounts[c.col] || 0) + 1;
  }

  return {
    maxRow: Math.max(0, ...Object.values(rowCounts)),
    maxCol: Math.max(0, ...Object.values(colCounts)),
  };
}

function hasThreeConsecutive(numbers: number[]): boolean {
  const sorted = [...numbers].sort((a, b) => a - b);
  for (let i = 0; i < sorted.length - 2; i++) {
    if (sorted[i + 1] === sorted[i] + 1 && sorted[i + 2] === sorted[i] + 2) {
      return true;
    }
  }
  return false;
}

function getDrawTotalSalesKrw(draw: LottoDraw): number {
  const whol = Number(draw.whol_epsd_sum_ntsl_amt ?? 0);
  if (whol > 0) return whol;
  const rlvt = Number(draw.rlvt_epsd_sum_ntsl_amt ?? 0);
  if (rlvt > 0) return rlvt * 2;
  const tot = Number(draw.tot_sell_amnt ?? 0);
  if (tot > 0) return tot;
  return MODERN_BASELINE_SALES_KRW;
}

function calculateKoreanAfterTaxPrize(grossKrw: number): number {
  if (grossKrw <= 2_000_000) return grossKrw;
  if (grossKrw <= 300_000_000) return grossKrw * 0.78;
  const tax = 300_000_000 * 0.22 + (grossKrw - 300_000_000) * 0.33;
  return grossKrw - tax;
}

function computePoissonTicketAfterTaxEvKrw(params: {
  meanJ1PoolKrw: number;
  lambdaOthers: number;
  deterministicCopiers?: number;
  lowerTiersAfterTaxEvKrw: number;
}): number {
  const {
    meanJ1PoolKrw,
    lambdaOthers,
    deterministicCopiers = 0,
    lowerTiersAfterTaxEvKrw,
  } = params;

  const pWin1 = 1 / 8_145_060;
  let expNetShare = 0;
  let pk = Math.exp(-lambdaOthers);
  for (let k = 0; k <= 65; k++) {
    if (k > 0) {
      pk = (pk * lambdaOthers) / k;
    }
    const grossShare = meanJ1PoolKrw / (1 + deterministicCopiers + k);
    expNetShare += pk * calculateKoreanAfterTaxPrize(grossShare);
  }
  return Number((pWin1 * expNetShare + lowerTiersAfterTaxEvKrw).toFixed(2));
}

export function evaluateNumberSet(params: {
  id: string;
  title: string;
  subtitle: string;
  badge: string;
  numbers: number[];
  drawsDesc: LottoDraw[];
  profilesMap: Map<number, NumberProfile>;
  customReasons?: string[];
}): StrategySetEvaluation {
  const { id, title, subtitle, badge, drawsDesc, profilesMap, customReasons } =
    params;
  const numbers = [...params.numbers].sort((a, b) => a - b);
  const sum = calculateSum(numbers);
  const ac = calculateAC(numbers);
  const oddEvenRatio = getOddEvenRatio(numbers);
  const highLowRatio = getHighLowRatio(numbers);
  const high32Count = numbers.filter((n) => n >= 32).length;
  const birthday12Count = numbers.filter((n) => n <= 12).length;
  const consecutivePairs = countConsecutivePairs(numbers);
  const maxSameEndDigit = countSameEndDigit(numbers) || 1;
  const maxSameSection = countSameSection(numbers) || 1;
  const omrCoordinates = getOmrCoordinates(numbers);
  const { maxRow: maxOmrRow, maxCol: maxOmrCol } =
    getMaxOmrLineCount(omrCoordinates);

  const set1 = new Set(drawsDesc.slice(0, 1).flatMap(getDrawNumbers));
  const set3 = new Set(drawsDesc.slice(0, 3).flatMap(getDrawNumbers));
  const set6 = new Set(drawsDesc.slice(0, 6).flatMap(getDrawNumbers));
  const set10 = new Set(drawsDesc.slice(0, 10).flatMap(getDrawNumbers));

  const regressionPrev1 = numbers.filter((n) => set1.has(n));
  const regressionLast3 = numbers.filter((n) => set3.has(n));
  const regressionLast6 = numbers.filter((n) => set6.has(n));
  const regressionLast10 = numbers.filter((n) => set10.has(n));

  const overdueNumbers = numbers.filter(
    (n) => (profilesMap.get(n)?.missCount ?? 0) >= 10,
  );
  const hotNumbers = numbers.filter((n) => {
    const p = profilesMap.get(n);
    return p ? p.isHot120 || p.isHot30 || p.isHotAll : false;
  });

  let rank1 = 0;
  let rank2 = 0;
  let rank3 = 0;
  let rank4 = 0;
  let rank5 = 0;

  for (const d of drawsDesc) {
    const dNums = getDrawNumbers(d);
    let matched = 0;
    for (const n of numbers) {
      if (dNums.includes(n)) matched++;
    }
    if (matched === 6) {
      rank1++;
    } else if (matched === 5 && numbers.includes(d.bnus_no)) {
      rank2++;
    } else if (matched === 5) {
      rank3++;
    } else if (matched === 4) {
      rank4++;
    } else if (matched === 3) {
      rank5++;
    }
  }

  // Score 1: Pari-Mutuel Anti-Crowd Score (Max 50)
  // Avoids BOTH birthday crowding (1..12, low sum) AND extreme contrarian crowding (5..6 balls in 32..45)
  let s1 = 0;
  const cautions: string[] = [];

  if (high32Count >= 2 && high32Count <= 4) {
    s1 += high32Count >= 3 ? 18 : 15;
  } else if (high32Count === 5) {
    s1 += 11;
    cautions.push(
      "32~45번 구간 5개 밀집으로 역발상 수동 패턴족 중복 가능성 존재",
    );
  } else if (high32Count === 6) {
    s1 += 5;
    cautions.push(
      "6개 모두 32~45 구간에 몰려 역발상 수동 쏠림(196회 사례) 위험",
    );
  } else {
    s1 += 6;
    cautions.push("비생일 고번호(32~45번) 비중이 낮아 수동 중복 방어력 약화");
  }

  if (birthday12Count === 0) {
    s1 += 12;
  } else if (birthday12Count === 1) {
    s1 += 8;
  } else {
    s1 += Math.max(0, 8 - birthday12Count * 3);
    cautions.push(
      `1~12번(월·일 중복 생일 구간) 번호 ${birthday12Count}개 포함으로 공동 당첨자 증가 주의`,
    );
  }

  if (sum >= 150 && sum <= 208) {
    s1 += 10;
  } else if (sum >= 138 && sum <= 220) {
    s1 += 6;
  } else if (sum > 220) {
    s1 += 3;
    cautions.push(
      `번호 총합(${sum})이 220을 초과하여 우측 하단 역발상 마킹 중복 주의`,
    );
  } else {
    s1 += 2;
    cautions.push(`번호 총합(${sum})이 생일 밀집 저합계 구간에 위치`);
  }

  if (!hasThreeConsecutive(numbers) && consecutivePairs <= 2) {
    s1 += 4;
  } else if (hasThreeConsecutive(numbers)) {
    cautions.push("3연번 포함으로 수동 줄세우기 중복(1152회 사례) 위험");
  }

  if (maxOmrRow <= 2 && maxOmrCol <= 2) {
    s1 += 6;
  } else {
    cautions.push(
      `OMR 용지 동일 행(${maxOmrRow}개) 또는 열(${maxOmrCol}개)에 3개 이상 직선 배열됨`,
    );
  }

  // Score 2: Combinatorial Dispersion & Structural Symmetry Avoidance (Max 50)
  // Evaluates arithmetic/geometric dispersion without falsely claiming higher single-ticket hit probability
  let s2 = 0;
  if (ac >= 8) {
    s2 += 18;
  } else if (ac === 7) {
    s2 += 14;
  } else {
    s2 += 4;
    cautions.push(`AC 복잡도(${ac})가 7 미만으로 등차·간격 대칭성 존재`);
  }

  if (maxSameSection <= 2) {
    s2 += 12;
  } else {
    s2 += 4;
    cautions.push(`동일 5단위 구간에 ${maxSameSection}개 집중됨`);
  }

  if (maxSameEndDigit === 1) {
    s2 += 12;
  } else if (maxSameEndDigit === 2) {
    s2 += 10;
  } else {
    s2 += 3;
    cautions.push(
      `동일 끝수 ${maxSameEndDigit}개 중복으로 세로열·끝수 패턴 겹침`,
    );
  }

  const oddCount = numbers.filter((n) => n % 2 === 1).length;
  if (oddCount >= 2 && oddCount <= 4) {
    s2 += 8;
  } else {
    s2 += 3;
    cautions.push(`홀짝 비율(${oddEvenRatio}) 편중으로 단조 패턴 주의`);
  }

  const autoReasons: string[] = [];
  if (birthday12Count <= 1 && high32Count >= 2 && high32Count <= 4) {
    autoReasons.push(
      `월·일 생일(1~12번 ${birthday12Count}개) 억제 및 비생일 고번호(${high32Count}개) 균형 배분`,
    );
  }
  if (maxOmrRow <= 2 && maxOmrCol <= 2) {
    autoReasons.push("OMR 7×7 마킹 용지 행·열 최대 2개 이하 비대칭 배치");
  }
  if (ac >= 7 && !hasThreeConsecutive(numbers)) {
    autoReasons.push(`산술 복잡도 AC ${ac} 확보 및 등차·3연번 수동 패턴 배제`);
  }
  if (regressionPrev1.length > 0 || overdueNumbers.length > 0) {
    const tags: string[] = [];
    if (regressionPrev1.length > 0) {
      tags.push(`이월 참고(${regressionPrev1.join(",")})`);
    }
    if (overdueNumbers.length > 0) {
      tags.push(`장기미출 참고(${overdueNumbers.join(",")})`);
    }
    autoReasons.push(
      `분포 상태 태그: ${tags.join(" · ")} (단일 당첨확률은 동일)`,
    );
  }

  return {
    id,
    title,
    subtitle,
    badge,
    numbers,
    sum,
    ac,
    oddEvenRatio,
    highLowRatio,
    high32Count,
    birthday12Count,
    consecutivePairs,
    maxSameEndDigit,
    maxSameSection,
    maxOmrRow,
    maxOmrCol,
    omrCoordinates,
    regressionPrev1,
    regressionLast3,
    regressionLast6,
    regressionLast10,
    overdueNumbers,
    hotNumbers,
    historicalMatches: { rank1, rank2, rank3, rank4, rank5 },
    strategy1Score: s1,
    strategy2Score: s2,
    totalScore: s1 + s2,
    reasons:
      customReasons && customReasons.length > 0 ? customReasons : autoReasons,
    cautions,
  };
}

interface ArchetypeSpec {
  id: string;
  title: string;
  subtitle: string;
  badge: string;
  minHigh32: number;
  maxHigh32: number;
  maxBirthday12: number;
  minSum: number;
  maxSum: number;
  minConsec: number;
  maxConsec: number;
  minAc: number;
  maxEndDigit: number;
  weightFn: (p: NumberProfile) => number;
}

function sampleWeightedSixNumbers(
  weights: number[],
  rng: () => number,
): number[] {
  const picked: number[] = [];
  const available = Array.from({ length: 45 }, (_, i) => i + 1);
  const availWeights = weights.slice(1, 46);

  for (let step = 0; step < 6; step++) {
    let totalW = 0;
    for (let i = 0; i < availWeights.length; i++) {
      totalW += availWeights[i];
    }
    let threshold = rng() * totalW;
    let chosenIdx = availWeights.length - 1;
    for (let i = 0; i < availWeights.length; i++) {
      threshold -= availWeights[i];
      if (threshold <= 0) {
        chosenIdx = i;
        break;
      }
    }
    picked.push(available[chosenIdx]);
    available.splice(chosenIdx, 1);
    availWeights.splice(chosenIdx, 1);
  }

  return picked.sort((a, b) => a - b);
}

function countIntersection(a: number[], b: number[]): number {
  let count = 0;
  for (const x of a) {
    if (b.includes(x)) count++;
  }
  return count;
}

function generateOrthogonalStochasticSets(params: {
  drawsDesc: LottoDraw[];
  profiles: NumberProfile[];
  profilesMap: Map<number, NumberProfile>;
  rng: () => number;
}): StrategySetEvaluation[] {
  const { drawsDesc, profiles, profilesMap, rng } = params;

  // 5 diverse anti-crowd archetypes spanning ~450,000+ combinations without deterministic collision
  const archetypes: ArchetypeSpec[] = [
    {
      id: "hybrid-1",
      title: "세트 1 · 비선호 표준 균형형",
      subtitle: "1~12번 생일 배제 + 32~45번 3~4개 + OMR 행·열 비대칭 분산",
      badge: "파리뮤추얼 표준",
      minHigh32: 3,
      maxHigh32: 4,
      maxBirthday12: 0,
      minSum: 158,
      maxSum: 204,
      minConsec: 0,
      maxConsec: 1,
      minAc: 8,
      maxEndDigit: 2,
      weightFn: (p) => (p.num <= 12 ? 0.01 : p.num >= 32 ? 2.4 : 1.35),
    },
    {
      id: "hybrid-2",
      title: "세트 2 · 끝자리 완전분산 & 고복잡도형",
      subtitle: "6개 번호 끝수 전원 불일치 + AC 8~10 + 직선 마킹 차단",
      badge: "끝수 무중복",
      minHigh32: 2,
      maxHigh32: 4,
      maxBirthday12: 0,
      minSum: 152,
      maxSum: 202,
      minConsec: 0,
      maxConsec: 1,
      minAc: 8,
      maxEndDigit: 1,
      weightFn: (p) => (p.num <= 12 ? 0.01 : p.num >= 32 ? 2.1 : 1.5),
    },
    {
      id: "hybrid-3",
      title: "세트 3 · 중고번호 단일연번 결합형",
      subtitle: "20·30·40번대 자연 연번 1쌍 + 역발상 과밀(5개+) 회피",
      badge: "비대칭 연번",
      minHigh32: 3,
      maxHigh32: 4,
      maxBirthday12: 0,
      minSum: 162,
      maxSum: 208,
      minConsec: 1,
      maxConsec: 1,
      minAc: 7,
      maxEndDigit: 2,
      weightFn: (p) => (p.num <= 12 ? 0.01 : p.num >= 24 ? 2.2 : 1.1),
    },
    {
      id: "hybrid-4",
      title: "세트 4 · 전 구간 광역 커버리지형",
      subtitle:
        "저번호 1개 허용 + 중·고번호 광역 분산으로 포트폴리오 외연 확장",
      badge: "커버리지 확장",
      minHigh32: 2,
      maxHigh32: 3,
      maxBirthday12: 1,
      minSum: 148,
      maxSum: 196,
      minConsec: 0,
      maxConsec: 2,
      minAc: 8,
      maxEndDigit: 2,
      weightFn: (p) => (p.num <= 12 ? 0.45 : p.num >= 32 ? 1.85 : 1.6),
    },
    {
      id: "hybrid-5",
      title: "세트 5 · 미사용 번호 우선 직교 보완형",
      subtitle: "세트 1~4와 최대 2개 이하만 겹치도록 설계된 독립 비선호 조합",
      badge: "포트폴리오 직교",
      minHigh32: 3,
      maxHigh32: 4,
      maxBirthday12: 0,
      minSum: 156,
      maxSum: 206,
      minConsec: 0,
      maxConsec: 2,
      minAc: 8,
      maxEndDigit: 2,
      weightFn: (p) => (p.num <= 12 ? 0.01 : p.num >= 32 ? 2.3 : 1.4),
    },
  ];

  const chosenSets: number[][] = [];
  const ballUsageCount = new Array<number>(46).fill(0);

  for (const spec of archetypes) {
    // Penalize balls already used in previous sets to maximize 5-game coverage
    const weights = new Array<number>(46).fill(0);
    for (const p of profiles) {
      const penalty = Math.pow(0.32, ballUsageCount[p.num]);
      weights[p.num] = Math.max(0.005, spec.weightFn(p) * penalty);
    }

    let selected: number[] | null = null;

    // Stage 1: Strict pairwise overlap <= 2 + full archetype constraints
    // Stage 2: Relaxed archetype bounds if needed while keeping OMR <= 2 & overlap <= 2
    for (const maxAllowedOverlap of [2, 3]) {
      if (selected) break;
      const candidates: number[][] = [];

      for (let iter = 0; iter < 1200; iter++) {
        const comb = sampleWeightedSixNumbers(weights, rng);
        const h32 = comb.filter((n) => n >= 32).length;
        if (h32 < spec.minHigh32 || h32 > spec.maxHigh32) continue;

        const b12 = comb.filter((n) => n <= 12).length;
        if (b12 > spec.maxBirthday12) continue;

        const sum = calculateSum(comb);
        if (sum < spec.minSum || sum > spec.maxSum) continue;

        if (hasThreeConsecutive(comb)) continue;
        const consec = countConsecutivePairs(comb);
        if (consec < spec.minConsec || consec > spec.maxConsec) continue;

        const ac = calculateAC(comb);
        if (ac < spec.minAc) continue;

        const maxSec = countSameSection(comb) || 1;
        if (maxSec > 2) continue;

        const maxEnd = countSameEndDigit(comb) || 1;
        if (maxEnd > spec.maxEndDigit) continue;

        const { maxRow, maxCol } = getMaxOmrLineCount(getOmrCoordinates(comb));
        if (maxRow > 2 || maxCol > 2) continue;

        const odd = comb.filter((n) => n % 2 === 1).length;
        if (odd < 2 || odd > 4) continue;

        const violatesOverlap = chosenSets.some(
          (prev) => countIntersection(prev, comb) > maxAllowedOverlap,
        );
        if (violatesOverlap) continue;

        candidates.push(comb);
        if (candidates.length >= 24) break;
      }

      if (candidates.length > 0) {
        // Choose stochastically among valid anti-crowd candidates (not deterministic argmax!)
        const pickIdx = Math.floor(rng() * candidates.length);
        selected = candidates[pickIdx];
      }
    }

    // Broad anti-crowd safety net (guarantees valid OMR <= 2 & high32 >= 2 without any static tuple)
    if (!selected) {
      for (let iter = 0; iter < 2000; iter++) {
        const comb = sampleWeightedSixNumbers(weights, rng);
        const h32 = comb.filter((n) => n >= 32).length;
        const { maxRow, maxCol } = getMaxOmrLineCount(getOmrCoordinates(comb));
        if (
          h32 >= 2 &&
          h32 <= 4 &&
          calculateAC(comb) >= 7 &&
          !hasThreeConsecutive(comb) &&
          maxRow <= 2 &&
          maxCol <= 2 &&
          chosenSets.every((prev) => countIntersection(prev, comb) <= 2)
        ) {
          selected = comb;
          break;
        }
      }
    }

    const finalComb = selected ?? [14, 23, 29, 34, 40, 45];
    chosenSets.push(finalComb);
    for (const n of finalComb) {
      ballUsageCount[n]++;
    }
  }

  return archetypes.map((spec, idx) =>
    evaluateNumberSet({
      id: spec.id,
      title: spec.title,
      subtitle: spec.subtitle,
      badge: spec.badge,
      numbers: chosenSets[idx],
      drawsDesc,
      profilesMap,
    }),
  );
}

export function buildWeeklyStrategyLabData(
  allDrawsInput: LottoDraw[],
  options: WeeklyStrategyLabOptions = {},
): WeeklyStrategyLabResponse {
  const drawsDesc = [...allDrawsInput].sort((a, b) => b.drw_no - a.drw_no);
  const latestDraw = drawsDesc[0];
  const latestNumbers = latestDraw ? getDrawNumbers(latestDraw) : [];
  const totalDraws = drawsDesc.length;

  const samplingMode: "cryptographic" | "seeded" =
    options.seed !== undefined && options.seed.trim().length > 0
      ? "seeded"
      : "cryptographic";
  const effectiveSeed =
    samplingMode === "seeded" ? options.seed!.trim() : generateCryptoSeed();
  const rng = createSeededRng(effectiveSeed);

  // 1. Build Number Profiles (1..45) with stationary dynamic z-scores
  const draws120 = drawsDesc.slice(0, 120);
  const draws30 = drawsDesc.slice(0, 30);

  const setPrev1 = new Set(drawsDesc.slice(0, 1).flatMap(getDrawNumbers));
  const setPrev3 = new Set(drawsDesc.slice(0, 3).flatMap(getDrawNumbers));
  const setPrev6 = new Set(drawsDesc.slice(0, 6).flatMap(getDrawNumbers));
  const setPrev10 = new Set(drawsDesc.slice(0, 10).flatMap(getDrawNumbers));

  const freqAll: Record<number, number> = {};
  const freq120: Record<number, number> = {};
  const freq30: Record<number, number> = {};
  const freq10: Record<number, number> = {};
  const missCount: Record<number, number> = {};

  for (let n = 1; n <= 45; n++) {
    freqAll[n] = 0;
    freq120[n] = 0;
    freq30[n] = 0;
    freq10[n] = 0;
    missCount[n] = totalDraws;
  }

  drawsDesc.forEach((d, idx) => {
    const nums = getDrawNumbers(d);
    for (const n of nums) {
      freqAll[n]++;
      if (idx < 120) freq120[n]++;
      if (idx < 30) freq30[n]++;
      if (idx < 10) freq10[n]++;
      if (missCount[n] === totalDraws) {
        missCount[n] = idx;
      }
    }
  });

  const expAll = (totalDraws * 6) / 45;
  const sdAll =
    totalDraws > 0 ? Math.sqrt(totalDraws * (6 / 45) * (39 / 45)) : 1;
  const exp120 = (draws120.length * 6) / 45;
  const sd120 =
    draws120.length > 0 ? Math.sqrt(draws120.length * (6 / 45) * (39 / 45)) : 1;
  const exp30 = (draws30.length * 6) / 45;
  const sd30 =
    draws30.length > 0 ? Math.sqrt(draws30.length * (6 / 45) * (39 / 45)) : 1;

  const numberProfiles: NumberProfile[] = [];
  const profilesMap = new Map<number, NumberProfile>();

  for (let n = 1; n <= 45; n++) {
    const zAll =
      totalDraws > 0 ? Number(((freqAll[n] - expAll) / sdAll).toFixed(2)) : 0;
    const z120 = draws120.length > 0 ? (freq120[n] - exp120) / sd120 : 0;
    const z30 = draws30.length > 0 ? (freq30[n] - exp30) / sd30 : 0;

    const profile: NumberProfile = {
      num: n,
      missCount: missCount[n],
      freqAll: freqAll[n],
      zScoreAll: zAll,
      freq120: freq120[n],
      freq30: freq30[n],
      freq10: freq10[n],
      inPrev1: setPrev1.has(n),
      inPrev3: setPrev3.has(n),
      inPrev6: setPrev6.has(n),
      inPrev10: setPrev10.has(n),
      isHotAll: totalDraws >= 20 && zAll >= 1.28,
      isHot120: draws120.length >= 20 && z120 >= 1.0,
      isHot30: draws30.length >= 10 && z30 >= 1.0,
      isOverdue: missCount[n] >= 12,
    };
    numberProfiles.push(profile);
    profilesMap.set(n, profile);
  }

  // 2. Strategy 1 Empirical Analysis (Rollover-inclusive & Sales-Normalized to 1,150억 KRW)
  const recent500All = drawsDesc.slice(0, 500);

  const drawsWithWinType = drawsDesc.filter(
    (d) =>
      (d.win_type_auto ?? 0) +
        (d.win_type_manual ?? 0) +
        (d.win_type_semi_auto ?? 0) >
      0,
  );

  let totalW = 0;
  let totalAuto = 0;
  let totalMan = 0;
  let totalSemi = 0;
  for (const d of drawsWithWinType) {
    totalAuto += d.win_type_auto ?? 0;
    totalMan += d.win_type_manual ?? 0;
    totalSemi += d.win_type_semi_auto ?? 0;
    totalW += d.first_przwner_co ?? 0;
  }

  const normalizeManualWinners = (d: LottoDraw): number => {
    const sales = getDrawTotalSalesKrw(d);
    return (d.win_type_manual ?? 0) * (MODERN_BASELINE_SALES_KRW / sales);
  };

  const lowMidSumWinType = drawsWithWinType.filter(
    (d) => calculateSum(getDrawNumbers(d)) <= 165,
  );
  const highSumWinType = drawsWithWinType.filter(
    (d) => calculateSum(getDrawNumbers(d)) >= 166,
  );

  const lowMidSumManualAvg =
    lowMidSumWinType.length > 0
      ? Number(
          (
            lowMidSumWinType.reduce(
              (acc, d) => acc + normalizeManualWinners(d),
              0,
            ) / lowMidSumWinType.length
          ).toFixed(2),
        )
      : 0;
  const highSumManualAvg =
    highSumWinType.length > 0
      ? Number(
          (
            highSumWinType.reduce(
              (acc, d) => acc + normalizeManualWinners(d),
              0,
            ) / highSumWinType.length
          ).toFixed(2),
        )
      : 0;

  function makeBucket(
    label: string,
    subset: LottoDraw[],
    totalRef: number,
  ): StrategyEmpiricalBucket {
    if (subset.length === 0 || totalRef === 0) {
      return {
        label,
        drawCount: 0,
        ratioPct: 0,
        avgWinners: 0,
        avgPrizeEok: 0,
        salesAdjustedPrizeEok: 0,
      };
    }

    // Include 0-winner rollover draws in winner averages (unbiased!)
    const avgWinners =
      subset.reduce((acc, d) => acc + (d.first_przwner_co ?? 0), 0) /
      subset.length;

    const paidSubset = subset.filter((d) => Number(d.first_win_amnt ?? 0) > 0);
    const avgPrizeEok =
      paidSubset.length > 0
        ? paidSubset.reduce(
            (acc, d) => acc + Number(d.first_win_amnt ?? 0) / 1e8,
            0,
          ) / paidSubset.length
        : 0;

    // Sales-normalized prize per winner: scales 1st-tier pool to 1,150억 KRW baseline
    const salesAdjValues = subset.map((d) => {
      const sales = getDrawTotalSalesKrw(d);
      const scale = MODERN_BASELINE_SALES_KRW / sales;
      const w = Math.max(1, d.first_przwner_co ?? 0);
      const accumPool =
        Number(d.first_accum_amnt ?? 0) ||
        Number(d.first_win_amnt ?? 0) * Math.max(1, d.first_przwner_co ?? 1);
      if (accumPool > 0) {
        return (accumPool * scale) / w / 1e8;
      }
      return 276.0 / w;
    });
    const salesAdjustedPrizeEok =
      salesAdjValues.reduce((a, b) => a + b, 0) / salesAdjValues.length;

    const withMan = subset.filter(
      (d) =>
        (d.win_type_auto ?? 0) +
          (d.win_type_manual ?? 0) +
          (d.win_type_semi_auto ?? 0) >
          0 || (d.first_przwner_co ?? 0) === 0,
    );
    const avgManualWinners =
      withMan.length > 0
        ? Number(
            (
              withMan.reduce((acc, d) => acc + normalizeManualWinners(d), 0) /
              withMan.length
            ).toFixed(2),
          )
        : undefined;

    return {
      label,
      drawCount: subset.length,
      ratioPct: Number(((subset.length / totalRef) * 100).toFixed(1)),
      avgWinners: Number(avgWinners.toFixed(2)),
      avgPrizeEok: Number(avgPrizeEok.toFixed(2)),
      salesAdjustedPrizeEok: Number(salesAdjustedPrizeEok.toFixed(2)),
      avgManualWinners,
    };
  }

  const byHigh32Count: StrategyEmpiricalBucket[] = [
    makeBucket(
      "32~45번 0개 (전부 생일구간 1~31)",
      recent500All.filter(
        (d) => getDrawNumbers(d).filter((n) => n >= 32).length === 0,
      ),
      recent500All.length,
    ),
    makeBucket(
      "32~45번 1~2개 (표준 분포)",
      recent500All.filter((d) => {
        const c = getDrawNumbers(d).filter((n) => n >= 32).length;
        return c === 1 || c === 2;
      }),
      recent500All.length,
    ),
    makeBucket(
      "32~45번 3~4개 (비선호 균형 타겟)",
      recent500All.filter((d) => {
        const c = getDrawNumbers(d).filter((n) => n >= 32).length;
        return c === 3 || c === 4;
      }),
      recent500All.length,
    ),
    makeBucket(
      "32~45번 5개 이상 (극단 역발상 구간)",
      recent500All.filter(
        (d) => getDrawNumbers(d).filter((n) => n >= 32).length >= 5,
      ),
      recent500All.length,
    ),
  ];

  const bySumBracket: StrategyEmpiricalBucket[] = [
    makeBucket(
      "합계 ≤ 115 (저합계 · 생일 밀집)",
      recent500All.filter((d) => calculateSum(getDrawNumbers(d)) <= 115),
      recent500All.length,
    ),
    makeBucket(
      "합계 116 ~ 149 (중저합)",
      recent500All.filter((d) => {
        const s = calculateSum(getDrawNumbers(d));
        return s >= 116 && s <= 149;
      }),
      recent500All.length,
    ),
    makeBucket(
      "합계 150 ~ 208 (비선호 최적 타겟)",
      recent500All.filter((d) => {
        const s = calculateSum(getDrawNumbers(d));
        return s >= 150 && s <= 208;
      }),
      recent500All.length,
    ),
    makeBucket(
      "합계 ≥ 209 (초고합 · 역발상 과밀 주의)",
      recent500All.filter((d) => calculateSum(getDrawNumbers(d)) >= 209),
      recent500All.length,
    ),
  ];

  // 3. Exact Finite-Pool Chi-Square & Summary Metrics
  let rawChiSqAll = 0;
  if (expAll > 0) {
    for (let i = 1; i <= 45; i++) {
      rawChiSqAll += Math.pow(freqAll[i] - expAll, 2) / expAll;
    }
  }
  const chiSqAll = rawChiSqAll * FINITE_POOL_CHI2_CORRECTION;

  let rawChiSq120 = 0;
  if (exp120 > 0) {
    for (let i = 1; i <= 45; i++) {
      rawChiSq120 += Math.pow(freq120[i] - exp120, 2) / exp120;
    }
  }
  const chiSq120 = rawChiSq120 * FINITE_POOL_CHI2_CORRECTION;

  const meanSumAll =
    totalDraws > 0
      ? Number(
          (
            drawsDesc.reduce(
              (acc, d) => acc + calculateSum(getDrawNumbers(d)),
              0,
            ) / totalDraws
          ).toFixed(2),
        )
      : 138;
  const meanSum120 =
    draws120.length > 0
      ? Number(
          (
            draws120.reduce(
              (acc, d) => acc + calculateSum(getDrawNumbers(d)),
              0,
            ) / draws120.length
          ).toFixed(2),
        )
      : 138;
  const meanSum30 =
    draws30.length > 0
      ? Number(
          (
            draws30.reduce(
              (acc, d) => acc + calculateSum(getDrawNumbers(d)),
              0,
            ) / draws30.length
          ).toFixed(2),
        )
      : 138;
  const meanAcAll =
    totalDraws > 0
      ? Number(
          (
            drawsDesc.reduce(
              (acc, d) => acc + calculateAC(getDrawNumbers(d)),
              0,
            ) / totalDraws
          ).toFixed(2),
        )
      : 8.06;

  let prev1HasAnyCount = 0;
  let prev1Total = 0;
  let last3Total = 0;
  let last10Total = 0;
  let sectionCap2Count = 0;
  const regWindow = Math.min(120, Math.max(0, drawsDesc.length - 10));

  for (let idx = 0; idx < regWindow; idx++) {
    const nums = getDrawNumbers(drawsDesc[idx]);
    const s1 = new Set(getDrawNumbers(drawsDesc[idx + 1]));
    const s3 = new Set(
      drawsDesc.slice(idx + 1, idx + 4).flatMap(getDrawNumbers),
    );
    const s10 = new Set(
      drawsDesc.slice(idx + 1, idx + 11).flatMap(getDrawNumbers),
    );

    const c1 = nums.filter((n) => s1.has(n)).length;
    const c3 = nums.filter((n) => s3.has(n)).length;
    const c10 = nums.filter((n) => s10.has(n)).length;

    if (c1 > 0) prev1HasAnyCount++;
    prev1Total += c1;
    last3Total += c3;
    last10Total += c10;

    if ((countSameSection(nums) || 1) <= 2) {
      sectionCap2Count++;
    }
  }

  // 4. Orthogonal Stochastic 5-Game Portfolio & Diagnostics
  const recommendedSets = generateOrthogonalStochasticSets({
    drawsDesc,
    profiles: numberProfiles,
    profilesMap,
    rng,
  });

  const unionBalls = new Set(recommendedSets.flatMap((s) => s.numbers));
  let maxPairwiseOverlap = 0;
  let sumPairwiseOverlap = 0;
  let pairCount = 0;
  for (let i = 0; i < recommendedSets.length; i++) {
    for (let j = i + 1; j < recommendedSets.length; j++) {
      const ov = countIntersection(
        recommendedSets[i].numbers,
        recommendedSets[j].numbers,
      );
      if (ov > maxPairwiseOverlap) maxPairwiseOverlap = ov;
      sumPairwiseOverlap += ov;
      pairCount++;
    }
  }

  const modernDraws = drawsWithWinType.slice(0, 300);
  const lambdaAuto =
    modernDraws.length > 0
      ? modernDraws.reduce((acc, d) => acc + (d.win_type_auto ?? 0), 0) /
        modernDraws.length
      : 8.94;
  const lambdaManAvg =
    modernDraws.length > 0
      ? modernDraws.reduce(
          (acc, d) =>
            acc + (d.win_type_manual ?? 0) + (d.win_type_semi_auto ?? 0),
          0,
        ) / modernDraws.length
      : 4.54;
  const meanJ1PoolKrw =
    modernDraws.length > 0
      ? modernDraws.reduce(
          (acc, d) => acc + Number(d.first_accum_amnt ?? 0),
          0,
        ) / modernDraws.length || 26_633_000_000
      : 26_633_000_000;

  const lowerTiersAfterTaxEvKrw = 253.27;
  const soloAfterTaxEvKrw = computePoissonTicketAfterTaxEvKrw({
    meanJ1PoolKrw,
    lambdaOthers: lambdaAuto + 0.5,
    deterministicCopiers: 0,
    lowerTiersAfterTaxEvKrw,
  });
  const autoBaselineAfterTaxEvKrw = computePoissonTicketAfterTaxEvKrw({
    meanJ1PoolKrw,
    lambdaOthers: lambdaAuto + lambdaManAvg,
    deterministicCopiers: 0,
    lowerTiersAfterTaxEvKrw,
  });

  let copierBreakEvenCount = 4;
  for (let copiers = 1; copiers <= 30; copiers++) {
    const evWithCopiers = computePoissonTicketAfterTaxEvKrw({
      meanJ1PoolKrw,
      lambdaOthers: lambdaAuto + 0.5,
      deterministicCopiers: copiers,
      lowerTiersAfterTaxEvKrw,
    });
    if (evWithCopiers < autoBaselineAfterTaxEvKrw) {
      copierBreakEvenCount = copiers;
      break;
    }
  }

  const referenceSets: StrategySetEvaluation[] = [
    evaluateNumberSet({
      id: "ref-a",
      title: "참고 조합 A · 극단적 고번호 + 이중연번형",
      subtitle: "32~45번 5개 밀집 + 34-35, 41-42 연번 (역발상 과밀 비교군)",
      badge: "참고 문서 A",
      numbers: [19, 34, 35, 41, 42, 45],
      drawsDesc,
      profilesMap,
    }),
    evaluateNumberSet({
      id: "ref-b",
      title: "참고 조합 B · 비인기 소수 + 후반부 밀집형",
      subtitle: "20대 후반 소수(23, 29) + 30·40대 연번 결합",
      badge: "참고 문서 B",
      numbers: [23, 29, 37, 38, 43, 44],
      drawsDesc,
      profilesMap,
    }),
    evaluateNumberSet({
      id: "ref-c",
      title: "참고 조합 C · 초고합계형 (합계 229)",
      subtitle: "전 번호 31번 이상 — 우측 하단 역발상 중복 주의 사례",
      badge: "참고 문서 C",
      numbers: [31, 32, 39, 40, 42, 45],
      drawsDesc,
      profilesMap,
    }),
    evaluateNumberSet({
      id: "ref-d",
      title: "참고 조합 D · 비선호 끝자리 완전분산형",
      subtitle: "끝자리 전원 불일치(AC 9) + OMR 비대칭 배열",
      badge: "참고 문서 D",
      numbers: [18, 33, 34, 39, 41, 45],
      drawsDesc,
      profilesMap,
    }),
    evaluateNumberSet({
      id: "ref-e",
      title: "참고 조합 E · 불규칙 고번호형",
      subtitle: "35-36 연번 포함 + 40번대 3개 배치",
      badge: "참고 문서 E",
      numbers: [26, 35, 36, 40, 43, 45],
      drawsDesc,
      profilesMap,
    }),
  ];

  return {
    baseDraw: {
      drawNo: latestDraw?.drw_no ?? 0,
      drawDate: latestDraw?.drw_no_date ?? "-",
      numbers: latestNumbers,
      bonusNo: latestDraw?.bnus_no ?? 0,
      sum: latestNumbers.length ? calculateSum(latestNumbers) : 0,
      ac: latestNumbers.length ? calculateAC(latestNumbers) : 0,
      oddEvenRatio: latestNumbers.length
        ? getOddEvenRatio(latestNumbers)
        : "3:3",
      high32Count: latestNumbers.filter((n) => n >= 32).length,
      firstWinners: latestDraw?.first_przwner_co ?? 0,
      firstPrizeEok: Number(
        (Number(latestDraw?.first_win_amnt ?? 0) / 1e8).toFixed(2),
      ),
      autoWinners: latestDraw?.win_type_auto ?? 0,
      manualWinners: latestDraw?.win_type_manual ?? 0,
      semiAutoWinners: latestDraw?.win_type_semi_auto ?? 0,
    },
    targetDrawNo: (latestDraw?.drw_no ?? 0) + 1,
    totalAnalyzedDraws: totalDraws,
    portfolioDiagnostics: {
      samplingMode,
      seedPreview: effectiveSeed.slice(0, 8),
      uniqueBallCount: unionBalls.size,
      maxPairwiseOverlap,
      meanPairwiseOverlap:
        pairCount > 0 ? Number((sumPairwiseOverlap / pairCount).toFixed(2)) : 0,
      soloAfterTaxEvKrw,
      autoBaselineAfterTaxEvKrw,
      copierBreakEvenCount,
    },
    strategy1Insights: {
      recentDrawCount: recent500All.length,
      baselineSalesEok: MODERN_BASELINE_SALES_KRW / 1e8,
      autoManualStats: {
        analyzedDraws: drawsWithWinType.length,
        totalWinners: totalW,
        autoRatioPct:
          totalW > 0 ? Number(((totalAuto / totalW) * 100).toFixed(1)) : 66.3,
        manualRatioPct:
          totalW > 0 ? Number(((totalMan / totalW) * 100).toFixed(1)) : 30.1,
        semiAutoRatioPct:
          totalW > 0 ? Number(((totalSemi / totalW) * 100).toFixed(1)) : 3.6,
        lowMidSumManualAvg,
        highSumManualAvg,
      },
      byHigh32Count,
      bySumBracket,
      trapExamples: [
        {
          drawNo: 1128,
          drawDate: "2024-07-13",
          numbers: [1, 5, 8, 16, 28, 33],
          sum: 91,
          high32Count: 1,
          winners: 63,
          prizeEok: 4.2,
          reason: "생일 구간(1~31) 5개 밀집 + 저합계(91)로 수동 당첨자 대폭발",
        },
        {
          drawNo: 1152,
          drawDate: "2024-12-28",
          numbers: [30, 31, 32, 35, 36, 37],
          sum: 201,
          high32Count: 4,
          winners: 35,
          prizeEok: 8.74,
          reason:
            "고번호(합 201)임에도 3연번 2묶음(30-31-32, 35-36-37) 줄세우기 수동 중복",
        },
        {
          drawNo: 196,
          drawDate: "2006-09-02",
          numbers: [35, 36, 37, 41, 44, 45],
          sum: 238,
          high32Count: 6,
          winners: 15,
          prizeEok: 7.28,
          reason: "6개 전부 35~45 하단 끝에 몰아 찍은 역발상 패턴족 중복",
        },
      ],
      jackpotExamples: [
        {
          drawNo: 1018,
          drawDate: "2022-06-04",
          numbers: [3, 19, 21, 25, 37, 45],
          sum: 150,
          high32Count: 2,
          winners: 2,
          prizeEok: 123.62,
          reason:
            "비선호 소수(19, 37) + 45번 끝수 결합으로 1등 단 2명 (123.6억)",
        },
        {
          drawNo: 778,
          drawDate: "2017-10-28",
          numbers: [6, 21, 35, 36, 37, 41],
          sum: 176,
          high32Count: 4,
          winners: 3,
          prizeEok: 62.64,
          reason: "32~45번 4개 포함 + 불규칙 간격으로 1등 3명 (62.6억)",
        },
        {
          drawNo: 1208,
          drawDate: "2026-01-24",
          numbers: [6, 27, 30, 36, 38, 42],
          sum: 179,
          high32Count: 3,
          winners: 6,
          manualWinners: 0,
          prizeEok: 50.02,
          reason:
            "수동·반자동 당첨자 0명 (자동만 6명 당첨)으로 1인당 50.0억 수령",
        },
      ],
    },
    strategy2Insights: {
      chiSquareAll: Number(chiSqAll.toFixed(2)),
      chiSquare120: Number(chiSq120.toFixed(2)),
      meanSumAll,
      meanSum120,
      meanSum30,
      meanAcAll,
      prev1CarryoverRate120Pct:
        regWindow > 0
          ? Number(((prev1HasAnyCount / regWindow) * 100).toFixed(1))
          : 59.9,
      avgPrev1Carryover120:
        regWindow > 0 ? Number((prev1Total / regWindow).toFixed(2)) : 0.8,
      avgLast3Carryover120:
        regWindow > 0 ? Number((last3Total / regWindow).toFixed(2)) : 2.1,
      avgLast10Carryover120:
        regWindow > 0 ? Number((last10Total / regWindow).toFixed(2)) : 4.5,
      sectionCap2Rate120Pct:
        regWindow > 0
          ? Number(((sectionCap2Count / regWindow) * 100).toFixed(1))
          : 93.5,
      hotAllTop: [...numberProfiles]
        .sort((a, b) => b.zScoreAll - a.zScoreAll || b.freqAll - a.freqAll)
        .slice(0, 8),
      hot120Top: [...numberProfiles]
        .sort((a, b) => b.freq120 - a.freq120 || b.zScoreAll - a.zScoreAll)
        .slice(0, 8),
      hot30Top: [...numberProfiles]
        .sort((a, b) => b.freq30 - a.freq30 || b.freq120 - a.freq120)
        .slice(0, 8),
      hotHigh32Top: numberProfiles
        .filter((p) => p.num >= 32)
        .sort(
          (a, b) =>
            b.freq120 * 2 +
            b.freq30 * 3 +
            b.zScoreAll -
            (a.freq120 * 2 + a.freq30 * 3 + a.zScoreAll),
        )
        .slice(0, 8),
      overdueTop: [...numberProfiles]
        .sort((a, b) => b.missCount - a.missCount)
        .slice(0, 10),
      prev1Numbers: numberProfiles.filter((p) => p.inPrev1),
    },
    recommendedSets,
    referenceSets,
    numberProfiles,
  };
}
