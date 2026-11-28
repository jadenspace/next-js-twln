import { describe, expect, it } from "vitest";
import {
  combination,
  countMatchingCombinations,
  normalizeCombinationCacheKey,
  sampleMatchingCombinations,
} from "./combination-counter";
import { PatternFilter } from "../services/pattern-filter";
import type { CombinationFilters } from "./pattern-input";
import type { PatternFilterState } from "../types/pattern-filter.types";

const ALL_45 = Array.from({ length: 45 }, (_, i) => i + 1);

describe("combination-counter", () => {
  it("조합 공식 C(45, 6) = 8,145,060 을 정확히 계산한다", () => {
    expect(combination(45, 6)).toBe(8145060);
    expect(combination(40, 6)).toBe(3838380);
    expect(combination(5, 6)).toBe(0);
    expect(combination(6, 0)).toBe(1);
  });

  it("정규화 캐시 키는 배열 순서와 기본값 생략 여부에 무관하게 동일하다", () => {
    const k1 = normalizeCombinationCacheKey({
      fixedNumbers: [10, 3],
      excludedNumbers: [45, 1, 20],
      filters: {
        sumRange: [100, 175],
        acRange: [7, 10],
        oddEvenRatios: ["4:2", "3:3"],
        highLowRatios: ["3:3", "2:4"],
      },
    });
    const k2 = normalizeCombinationCacheKey({
      fixedNumbers: [3, 10],
      excludedNumbers: [1, 20, 45],
      filters: {
        sumRange: [100, 175],
        acRange: [7, 10],
        oddEvenRatios: ["3:3", "4:2", "3:3"],
        highLowRatios: ["2:4", "3:3"],
        consecutivePattern: "any",
        sameEndDigit: 0,
        sameSection: 0,
      },
    });
    expect(k1).toBe(k2);
  });

  it("전체 범위 기본 필터는 O(1) 단축 경로로 C(45, 6)을 즉시 반환한다", async () => {
    const count = await countMatchingCombinations([], ALL_45, {
      sumRange: [21, 255],
      acRange: [0, 10],
      oddEvenRatios: [],
      highLowRatios: [],
      consecutivePattern: "any",
      sameEndDigit: 0,
      sameSection: 0,
    });
    expect(count).toBe(8145060);
  });

  it("연속번호 없음(none) 전체 조합 수는 수학적 정확값 C(40, 6) = 3,838,380 이다", async () => {
    const started = performance.now();
    const count = await countMatchingCombinations([], ALL_45, {
      sumRange: [21, 255],
      acRange: [0, 10],
      oddEvenRatios: [],
      highLowRatios: [],
      consecutivePattern: "none",
      sameEndDigit: 0,
      sameSection: 0,
    });
    const elapsedMs = performance.now() - started;

    expect(count).toBe(3838380);
    // 이전 ~7초 동기 루프 대비 훨씬 빠른 시간 내 완료되어야 한다
    expect(elapsedMs).toBeLessThan(2000);
  });

  it("복합 필터(고정수·제외수·총합·홀짝·고저·AC·연번·끝수·구간) 결과가 PatternFilter.matchesFilter 와 100% 일치한다", async () => {
    const fixed = [7, 23];
    const excluded = [
      1, 2, 3, 4, 5, 6, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21,
      22, 24, 25, 26, 27, 28, 29, 30,
    ];
    const available = ALL_45.filter(
      (n) => !fixed.includes(n) && !excluded.includes(n),
    ); // 15개 -> C(15,4) = 1365개

    const comboFilters: CombinationFilters = {
      sumRange: [120, 195],
      acRange: [6, 10],
      oddEvenRatios: ["3:3", "4:2"],
      highLowRatios: ["4:2", "5:1"],
      consecutivePattern: "2-pair-1",
      sameEndDigit: 2,
      sameSection: 2,
    };

    const fullFilterState: PatternFilterState = {
      ...comboFilters,
      consecutivePattern: "2-pair-1",
      sameEndDigit: 2,
      sameSection: 2,
      primeCount: [0, 6],
      compositeCount: [0, 6],
      multiplesOf3: [0, 6],
      multiplesOf5: [0, 6],
      squareCount: [0, 6],
      fixedNumbers: fixed,
      excludedNumbers: excluded,
    };

    const patternFilter = new PatternFilter();
    let expected = 0;
    const n = available.length;
    for (let a = 0; a < n; a++) {
      for (let b = a + 1; b < n; b++) {
        for (let c = b + 1; c < n; c++) {
          for (let d = c + 1; d < n; d++) {
            const six = [
              ...fixed,
              available[a],
              available[b],
              available[c],
              available[d],
            ];
            if (patternFilter.matchesFilter(six, fullFilterState)) {
              expected++;
            }
          }
        }
      }
    }

    const actual = await countMatchingCombinations(
      fixed,
      available,
      comboFilters,
    );
    expect(actual).toBe(expected);
  });

  it("AbortSignal 이 이미 중단되어 있으면 즉시 null 을 반환한다", async () => {
    const controller = new AbortController();
    controller.abort();

    const result = await countMatchingCombinations(
      [],
      ALL_45,
      {
        sumRange: [100, 175],
        acRange: [7, 10],
        oddEvenRatios: ["3:3"],
        highLowRatios: ["3:3"],
      },
      { signal: controller.signal },
    );
    expect(result).toBeNull();
  });

  it("희소 필터(전체 814만 중 극소수 조합)에서도 sampleMatchingCombinations 와 PatternFilter 가 정상 생성한다", () => {
    // 1~45 에서 총합이 21~26 인 조합은 극소수:
    // 21: [1,2,3,4,5,6] (1개), 22: [1,2,3,4,5,7] (1개), ... 총 ~10여 개뿐
    const sparseFilters: PatternFilterState = {
      sumRange: [21, 27],
      oddEvenRatios: [],
      highLowRatios: [],
      acRange: [0, 10],
      consecutivePattern: "any",
      sameEndDigit: 0,
      sameSection: 0,
      primeCount: [0, 6],
      compositeCount: [0, 6],
      multiplesOf3: [0, 6],
      multiplesOf5: [0, 6],
      squareCount: [0, 6],
      fixedNumbers: [],
      excludedNumbers: [],
    };

    const sampled = sampleMatchingCombinations([], ALL_45, sparseFilters, 5);
    expect(sampled).toHaveLength(5);

    const patternFilter = new PatternFilter();
    // 기각 샘플링 한도를 100회로 극단적으로 줄여도 결정적 저수지 폴백이 5개를 찾아낸다
    const generated = patternFilter.generateFilteredCombinations(
      sparseFilters,
      5,
      100,
    );
    expect(generated).toHaveLength(5);
    const uniqueKeys = new Set(generated.map((g) => g.numbers.join(",")));
    expect(uniqueKeys.size).toBe(5);
    for (const item of generated) {
      expect(patternFilter.matchesFilter(item.numbers, sparseFilters)).toBe(
        true,
      );
    }
  });
});
