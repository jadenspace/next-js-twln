import type { CombinationFilters, CombinationRequest } from "./pattern-input";
import type { ConsecutivePattern } from "../types/pattern-filter.types";

const TOTAL_NUMBERS = 45;
const PICK_COUNT = 6;
const ALL_RATIOS_MASK = 0b1111111; // 0..6 모두 허용

/**
 * 조합 공식 C(n, k)
 */
export function combination(n: number, k: number): number {
  if (k < 0 || k > n) return 0;
  if (k === 0 || k === n) return 1;
  const r = Math.min(k, n - k);
  let result = 1;
  for (let i = 0; i < r; i++) {
    result *= n - i;
    result /= i + 1;
  }
  return Math.round(result);
}

/**
 * 캐시 히트율을 높이기 위한 요청 정규화 키 생성.
 * 배열 순서나 기본값 생략 여부가 달라도 동일한 조건이면 같은 키를 반환한다.
 */
export function normalizeCombinationCacheKey(req: CombinationRequest): string {
  const fixedNumbers = [...req.fixedNumbers].sort((a, b) => a - b);
  const excludedNumbers = [...req.excludedNumbers].sort((a, b) => a - b);

  if (!req.filters) {
    return JSON.stringify({ fixedNumbers, excludedNumbers, filters: null });
  }

  const oddEvenRatios = [...new Set(req.filters.oddEvenRatios)].sort();
  const highLowRatios = [...new Set(req.filters.highLowRatios)].sort();

  return JSON.stringify({
    fixedNumbers,
    excludedNumbers,
    filters: {
      sumRange: req.filters.sumRange,
      acRange: req.filters.acRange,
      oddEvenRatios,
      highLowRatios,
      consecutivePattern: req.filters.consecutivePattern ?? "any",
      sameEndDigit: req.filters.sameEndDigit ?? 0,
      sameSection: req.filters.sameSection ?? 0,
    },
  });
}

function parseRatioMask(ratios: string[]): number {
  if (ratios.length === 0) return ALL_RATIOS_MASK;
  let mask = 0;
  for (const ratio of ratios) {
    const colonIdx = ratio.indexOf(":");
    if (colonIdx <= 0) continue;
    const first = Number(ratio.slice(0, colonIdx));
    const second = Number(ratio.slice(colonIdx + 1));
    if (
      Number.isInteger(first) &&
      Number.isInteger(second) &&
      first >= 0 &&
      first <= PICK_COUNT &&
      first + second === PICK_COUNT
    ) {
      mask |= 1 << first;
    }
  }
  return mask;
}

function maskMinMax(mask: number): [number, number] {
  let min = PICK_COUNT + 1;
  let max = -1;
  for (let bit = 0; bit <= PICK_COUNT; bit++) {
    if ((mask & (1 << bit)) !== 0) {
      if (bit < min) min = bit;
      if (bit > max) max = bit;
    }
  }
  return [min, max];
}

function popcount32(v: number): number {
  let x = v - ((v >>> 1) & 0x55555555);
  x = (x & 0x33333333) + ((x >>> 2) & 0x33333333);
  return (((x + (x >>> 4)) & 0x0f0f0f0f) * 0x01010101) >>> 24;
}

/**
 * 힙 할당 없는 AC값 계산 (정렬된 6개 번호 전용).
 * 두 수의 차이는 항상 1..44 범위이므로 32비트 마스크 2개로 고유 차이 개수를 센다.
 */
function calculateACSorted6(a: Int8Array): number {
  let lo = 0; // 1..30 -> bits 1..30
  let hi = 0; // 31..44 -> bits 0..13
  for (let i = 0; i < 5; i++) {
    const ai = a[i];
    for (let j = i + 1; j < 6; j++) {
      const d = a[j] - ai;
      if (d < 31) {
        lo |= 1 << d;
      } else {
        hi |= 1 << (d - 31);
      }
    }
  }
  return popcount32(lo) + popcount32(hi) - 5;
}

/**
 * PatternFilter.checkConsecutivePattern 과 동일한 연속번호 패턴 검사 (정렬된 6개 번호).
 */
function matchesConsecutivePatternSorted6(
  a: Int8Array,
  pattern: ConsecutivePattern,
): boolean {
  if (pattern === "any") return true;

  let maxRun = 1;
  let runsGe2 = 0;
  let runsEq2 = 0;
  let runLen = 1;

  for (let i = 1; i < 6; i++) {
    if (a[i] === a[i - 1] + 1) {
      runLen++;
    } else {
      if (runLen > maxRun) maxRun = runLen;
      if (runLen >= 2) runsGe2++;
      if (runLen === 2) runsEq2++;
      runLen = 1;
    }
  }
  if (runLen > maxRun) maxRun = runLen;
  if (runLen >= 2) runsGe2++;
  if (runLen === 2) runsEq2++;

  switch (pattern) {
    case "none":
      return runsGe2 === 0;
    case "2-pair-1":
      return runsGe2 === 1 && maxRun === 2;
    case "2-pair-2":
      return runsEq2 === 2 && maxRun === 2;
    case "3-run-1":
      return runsGe2 === 1 && maxRun === 3;
    case "4-run-1":
      return runsGe2 === 1 && maxRun === 4;
    default:
      return true;
  }
}

interface CompiledContext {
  fixedSorted: Int8Array;
  availSorted: Int8Array;
  remainingToSelect: number;
  sumMin: number;
  sumMax: number;
  acMin: number;
  acMax: number;
  checkAc: boolean;
  oddMask: number;
  oddMin: number;
  oddMax: number;
  highMask: number;
  highMin: number;
  highMax: number;
  consecutivePattern: ConsecutivePattern;
  forbidConsecutive: boolean;
  sameEndDigitLimit: number;
  sameSectionLimit: number;
  baseSum: number;
  baseOdd: number;
  baseHigh: number;
  endDigitCounts: Int8Array;
  sectionCounts: Int8Array;
  adjacentToFixed: Uint8Array;
  suffixMinSum: Int16Array[];
  suffixMaxSum: Int16Array[];
  impossible: boolean;
  unrestricted: boolean;
}

function compileContext(
  fixedNumbers: number[],
  availableNumbers: number[],
  filters: CombinationFilters,
): CompiledContext {
  const fixedSorted = Int8Array.from([...fixedNumbers].sort((a, b) => a - b));
  const availSorted = Int8Array.from(
    [...availableNumbers].sort((a, b) => a - b),
  );
  const remainingToSelect = PICK_COUNT - fixedSorted.length;

  const sumMin = filters.sumRange[0];
  const sumMax = filters.sumRange[1];
  const acMin = filters.acRange[0];
  const acMax = filters.acRange[1];
  const checkAc = acMin > 0 || acMax < 10;

  const oddMask = parseRatioMask(filters.oddEvenRatios);
  const highMask = parseRatioMask(filters.highLowRatios);
  const [oddMin, oddMax] = maskMinMax(oddMask);
  const [highMin, highMax] = maskMinMax(highMask);

  const consecutivePattern: ConsecutivePattern =
    filters.consecutivePattern ?? "any";
  const forbidConsecutive = consecutivePattern === "none";
  const sameEndDigitLimit = filters.sameEndDigit ?? 0;
  const sameSectionLimit = filters.sameSection ?? 0;

  const endDigitCounts = new Int8Array(10);
  const sectionCounts = new Int8Array(9);
  const adjacentToFixed = new Uint8Array(TOTAL_NUMBERS + 2);

  let baseSum = 0;
  let baseOdd = 0;
  let baseHigh = 0;
  let impossible =
    remainingToSelect < 0 ||
    availSorted.length < remainingToSelect ||
    oddMask === 0 ||
    highMask === 0;

  for (let i = 0; i < fixedSorted.length; i++) {
    const n = fixedSorted[i];
    baseSum += n;
    if ((n & 1) === 1) baseOdd++;
    if (n > 22) baseHigh++;

    const d = n % 10;
    endDigitCounts[d]++;
    if (sameEndDigitLimit > 0 && endDigitCounts[d] > sameEndDigitLimit) {
      impossible = true;
    }

    const s = Math.floor((n - 1) / 5);
    sectionCounts[s]++;
    if (sameSectionLimit > 0 && sectionCounts[s] > sameSectionLimit) {
      impossible = true;
    }

    if (forbidConsecutive) {
      if (i > 0 && n === fixedSorted[i - 1] + 1) {
        impossible = true;
      }
      adjacentToFixed[n - 1] = 1;
      adjacentToFixed[n + 1] = 1;
    }
  }

  // 접미사 최소/최대 합 테이블: suffixMinSum[need][start]
  const n = availSorted.length;
  const suffixMinSum: Int16Array[] = [];
  const suffixMaxSum: Int16Array[] = [];
  for (let need = 0; need <= Math.max(0, remainingToSelect); need++) {
    const minArr = new Int16Array(n + 1);
    const maxArr = new Int16Array(n + 1);
    for (let start = 0; start <= n - need; start++) {
      let minS = 0;
      let maxS = 0;
      for (let t = 0; t < need; t++) {
        minS += availSorted[start + t];
        maxS += availSorted[n - 1 - t];
      }
      minArr[start] = minS;
      maxArr[start] = maxS;
    }
    suffixMinSum.push(minArr);
    suffixMaxSum.push(maxArr);
  }

  const unrestricted =
    !impossible &&
    sumMin <= 21 &&
    sumMax >= 255 &&
    !checkAc &&
    oddMask === ALL_RATIOS_MASK &&
    highMask === ALL_RATIOS_MASK &&
    consecutivePattern === "any" &&
    sameEndDigitLimit <= 0 &&
    sameSectionLimit <= 0;

  return {
    fixedSorted,
    availSorted,
    remainingToSelect,
    sumMin,
    sumMax,
    acMin,
    acMax,
    checkAc,
    oddMask,
    oddMin,
    oddMax,
    highMask,
    highMin,
    highMax,
    consecutivePattern,
    forbidConsecutive,
    sameEndDigitLimit,
    sameSectionLimit,
    baseSum,
    baseOdd,
    baseHigh,
    endDigitCounts,
    sectionCounts,
    adjacentToFixed,
    suffixMinSum,
    suffixMaxSum,
    impossible,
    unrestricted,
  };
}

function mergeSortedFixedAndPicked(
  fixed: Int8Array,
  picked: Int8Array,
  pickedLen: number,
  out: Int8Array,
): void {
  const fLen = fixed.length;
  if (fLen === 0) {
    for (let i = 0; i < 6; i++) out[i] = picked[i];
    return;
  }
  let fi = 0;
  let pi = 0;
  let oi = 0;
  while (fi < fLen && pi < pickedLen) {
    if (fixed[fi] < picked[pi]) {
      out[oi++] = fixed[fi++];
    } else {
      out[oi++] = picked[pi++];
    }
  }
  while (fi < fLen) out[oi++] = fixed[fi++];
  while (pi < pickedLen) out[oi++] = picked[pi++];
}

function evaluateLeaf(
  ctx: CompiledContext,
  picked: Int8Array,
  merged: Int8Array,
  oddCount: number,
  highCount: number,
): boolean {
  if ((ctx.oddMask & (1 << oddCount)) === 0) return false;
  if ((ctx.highMask & (1 << highCount)) === 0) return false;

  mergeSortedFixedAndPicked(
    ctx.fixedSorted,
    picked,
    ctx.remainingToSelect,
    merged,
  );

  if (
    ctx.consecutivePattern !== "any" &&
    !matchesConsecutivePatternSorted6(merged, ctx.consecutivePattern)
  ) {
    return false;
  }

  if (ctx.checkAc) {
    const ac = calculateACSorted6(merged);
    if (ac < ctx.acMin || ac > ctx.acMax) return false;
  }

  return true;
}

const yieldToEventLoop = (): Promise<void> =>
  new Promise((resolve) => setImmediate(resolve));

export interface CountCombinationsOptions {
  signal?: AbortSignal;
  /** 이벤트 루프 양보 주기 (방문 노드 단위). 기본 65536 */
  yieldEvery?: number;
}

/**
 * Branch-and-Bound 가지치기 + 힙 할당 없는 전수 조합 카운터.
 * - abort 시 즉시 중단하고 null 을 반환한다.
 * - 일정 주기마다 이벤트 루프에 양보해 서버 전체 응답 블로킹을 방지한다.
 */
export async function countMatchingCombinations(
  fixedNumbers: number[],
  availableNumbers: number[],
  filters: CombinationFilters,
  options: CountCombinationsOptions = {},
): Promise<number | null> {
  const { signal, yieldEvery = 65536 } = options;
  if (signal?.aborted) return null;

  const ctx = compileContext(fixedNumbers, availableNumbers, filters);
  if (ctx.impossible) return 0;
  if (ctx.unrestricted) {
    return combination(ctx.availSorted.length, ctx.remainingToSelect);
  }

  const picked = new Int8Array(PICK_COUNT);
  const merged = new Int8Array(PICK_COUNT);

  if (ctx.remainingToSelect === 0) {
    if (ctx.baseSum < ctx.sumMin || ctx.baseSum > ctx.sumMax) return 0;
    return evaluateLeaf(ctx, picked, merged, ctx.baseOdd, ctx.baseHigh) ? 1 : 0;
  }

  const avail = ctx.availSorted;
  const n = avail.length;
  const k = ctx.remainingToSelect;
  const {
    sumMin,
    sumMax,
    oddMin,
    oddMax,
    highMin,
    highMax,
    forbidConsecutive,
    sameEndDigitLimit,
    sameSectionLimit,
    endDigitCounts,
    sectionCounts,
    adjacentToFixed,
    suffixMinSum,
    suffixMaxSum,
  } = ctx;

  let passCount = 0;

  const dfsSync = (
    depth: number,
    startIdx: number,
    curSum: number,
    curOdd: number,
    curHigh: number,
    prevVal: number,
  ): void => {
    const need = k - depth;

    if (need === 0) {
      if (evaluateLeaf(ctx, picked, merged, curOdd, curHigh)) {
        passCount++;
      }
      return;
    }

    const maxStart = n - need;
    if (startIdx > maxStart) return;

    // 합계 가지치기
    if (curSum + suffixMinSum[need][startIdx] > sumMax) return;
    if (curSum + suffixMaxSum[need][startIdx] < sumMin) return;

    // 홀수/고번호 개수 가지치기
    if (curOdd > oddMax || curOdd + need < oddMin) return;
    if (curHigh > highMax || curHigh + need < highMin) return;

    const minNeededNext = suffixMinSum[need - 1];
    const maxNeededNext = suffixMaxSum[need - 1];

    for (let idx = startIdx; idx <= maxStart; idx++) {
      const val = avail[idx];

      if (forbidConsecutive) {
        if (val === prevVal + 1 || adjacentToFixed[val] === 1) continue;
      }

      const nextSum = curSum + val;
      if (nextSum + minNeededNext[idx + 1] > sumMax) {
        // avail 은 오름차순이므로 이후 idx 는 합이 더 크다 -> 즉시 종료
        break;
      }
      if (nextSum + maxNeededNext[idx + 1] < sumMin) continue;

      const d = val % 10;
      if (sameEndDigitLimit > 0 && endDigitCounts[d] >= sameEndDigitLimit) {
        continue;
      }

      const s = Math.floor((val - 1) / 5);
      if (sameSectionLimit > 0 && sectionCounts[s] >= sameSectionLimit) {
        continue;
      }

      picked[depth] = val;
      endDigitCounts[d]++;
      sectionCounts[s]++;

      dfsSync(
        depth + 1,
        idx + 1,
        nextSum,
        curOdd + (val & 1),
        curHigh + (val > 22 ? 1 : 0),
        val,
      );

      endDigitCounts[d]--;
      sectionCounts[s]--;
    }
  };

  // 최상위 분기(depth = 0)마다 취소 체크 및 주기적 이벤트 루프 양보
  let opsSinceYield = 0;
  const maxStart0 = n - k;
  const minAfter0 = suffixMinSum[k - 1];
  const maxAfter0 = suffixMaxSum[k - 1];

  for (let idx0 = 0; idx0 <= maxStart0; idx0++) {
    if (signal?.aborted) return null;

    const val = avail[idx0];
    if (forbidConsecutive && adjacentToFixed[val] === 1) continue;

    const nextSum = ctx.baseSum + val;
    if (nextSum + minAfter0[idx0 + 1] > sumMax) break;
    if (nextSum + maxAfter0[idx0 + 1] < sumMin) continue;

    const d = val % 10;
    if (sameEndDigitLimit > 0 && endDigitCounts[d] >= sameEndDigitLimit) {
      continue;
    }

    const s = Math.floor((val - 1) / 5);
    if (sameSectionLimit > 0 && sectionCounts[s] >= sameSectionLimit) {
      continue;
    }

    picked[0] = val;
    endDigitCounts[d]++;
    sectionCounts[s]++;

    if (k === 1) {
      if (
        evaluateLeaf(
          ctx,
          picked,
          merged,
          ctx.baseOdd + (val & 1),
          ctx.baseHigh + (val > 22 ? 1 : 0),
        )
      ) {
        passCount++;
      }
      opsSinceYield++;
    } else {
      // depth = 1 에서 2단계 청크 양보로 최대 지연 시간을 ~10ms 이내로 유지
      const maxStart1 = n - (k - 1);
      for (let idx1 = idx0 + 1; idx1 <= maxStart1; idx1++) {
        if (signal?.aborted) {
          endDigitCounts[d]--;
          sectionCounts[s]--;
          return null;
        }

        const val1 = avail[idx1];
        if (
          forbidConsecutive &&
          (val1 === val + 1 || adjacentToFixed[val1] === 1)
        ) {
          continue;
        }

        const sum1 = nextSum + val1;
        if (sum1 + suffixMinSum[k - 2][idx1 + 1] > sumMax) break;
        if (sum1 + suffixMaxSum[k - 2][idx1 + 1] < sumMin) continue;

        const d1 = val1 % 10;
        if (sameEndDigitLimit > 0 && endDigitCounts[d1] >= sameEndDigitLimit) {
          continue;
        }
        const s1 = Math.floor((val1 - 1) / 5);
        if (sameSectionLimit > 0 && sectionCounts[s1] >= sameSectionLimit) {
          continue;
        }

        picked[1] = val1;
        endDigitCounts[d1]++;
        sectionCounts[s1]++;

        dfsSync(
          2,
          idx1 + 1,
          sum1,
          ctx.baseOdd + (val & 1) + (val1 & 1),
          ctx.baseHigh + (val > 22 ? 1 : 0) + (val1 > 22 ? 1 : 0),
          val1,
        );

        endDigitCounts[d1]--;
        sectionCounts[s1]--;

        opsSinceYield += combination(n - idx1 - 1, k - 2);
        if (opsSinceYield >= yieldEvery) {
          opsSinceYield = 0;
          await yieldToEventLoop();
        }
      }
    }

    endDigitCounts[d]--;
    sectionCounts[s]--;
  }

  return passCount;
}

/**
 * 기각 샘플링이 실패할 정도로 유효 조합이 희소한 경우 사용하는 결정적 저수지(Reservoir) 샘플러.
 * Branch-and-Bound 가지치기 탐색으로 유효 조합을 순회하며 균등 확률로 count 개를 추출한다.
 */
export function sampleMatchingCombinations(
  fixedNumbers: number[],
  availableNumbers: number[],
  filters: CombinationFilters,
  count: number,
  extraPredicate?: (sortedSix: number[]) => boolean,
  maxMatchesToInspect: number = 20000,
): number[][] {
  if (count <= 0) return [];

  const ctx = compileContext(fixedNumbers, availableNumbers, filters);
  if (ctx.impossible) return [];

  const picked = new Int8Array(PICK_COUNT);
  const merged = new Int8Array(PICK_COUNT);
  const reservoir: number[][] = [];
  let seen = 0;

  const recordMatch = () => {
    const candidate = [
      merged[0],
      merged[1],
      merged[2],
      merged[3],
      merged[4],
      merged[5],
    ];
    if (extraPredicate && !extraPredicate(candidate)) return;

    seen++;
    if (reservoir.length < count) {
      reservoir.push(candidate);
    } else {
      const replaceIdx = Math.floor(Math.random() * seen);
      if (replaceIdx < count) {
        reservoir[replaceIdx] = candidate;
      }
    }
  };

  if (ctx.remainingToSelect === 0) {
    if (
      ctx.baseSum >= ctx.sumMin &&
      ctx.baseSum <= ctx.sumMax &&
      evaluateLeaf(ctx, picked, merged, ctx.baseOdd, ctx.baseHigh)
    ) {
      recordMatch();
    }
    return reservoir;
  }

  const avail = ctx.availSorted;
  const n = avail.length;
  const k = ctx.remainingToSelect;
  const {
    sumMin,
    sumMax,
    oddMin,
    oddMax,
    highMin,
    highMax,
    forbidConsecutive,
    sameEndDigitLimit,
    sameSectionLimit,
    endDigitCounts,
    sectionCounts,
    adjacentToFixed,
    suffixMinSum,
    suffixMaxSum,
  } = ctx;

  const dfs = (
    depth: number,
    startIdx: number,
    curSum: number,
    curOdd: number,
    curHigh: number,
    prevVal: number,
  ): void => {
    if (seen >= maxMatchesToInspect) return;

    const need = k - depth;
    if (need === 0) {
      if (evaluateLeaf(ctx, picked, merged, curOdd, curHigh)) {
        recordMatch();
      }
      return;
    }

    const maxStart = n - need;
    if (startIdx > maxStart) return;
    if (curSum + suffixMinSum[need][startIdx] > sumMax) return;
    if (curSum + suffixMaxSum[need][startIdx] < sumMin) return;
    if (curOdd > oddMax || curOdd + need < oddMin) return;
    if (curHigh > highMax || curHigh + need < highMin) return;

    const minNeededNext = suffixMinSum[need - 1];
    const maxNeededNext = suffixMaxSum[need - 1];

    for (let idx = startIdx; idx <= maxStart; idx++) {
      if (seen >= maxMatchesToInspect) return;

      const val = avail[idx];
      if (
        forbidConsecutive &&
        (val === prevVal + 1 || adjacentToFixed[val] === 1)
      ) {
        continue;
      }

      const nextSum = curSum + val;
      if (nextSum + minNeededNext[idx + 1] > sumMax) break;
      if (nextSum + maxNeededNext[idx + 1] < sumMin) continue;

      const d = val % 10;
      if (sameEndDigitLimit > 0 && endDigitCounts[d] >= sameEndDigitLimit) {
        continue;
      }

      const s = Math.floor((val - 1) / 5);
      if (sameSectionLimit > 0 && sectionCounts[s] >= sameSectionLimit) {
        continue;
      }

      picked[depth] = val;
      endDigitCounts[d]++;
      sectionCounts[s]++;

      dfs(
        depth + 1,
        idx + 1,
        nextSum,
        curOdd + (val & 1),
        curHigh + (val > 22 ? 1 : 0),
        val,
      );

      endDigitCounts[d]--;
      sectionCounts[s]--;
    }
  };

  dfs(0, 0, ctx.baseSum, ctx.baseOdd, ctx.baseHigh, -10);
  return reservoir;
}
