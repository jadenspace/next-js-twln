import { describe, expect, it } from "vitest";
import { StatisticsCalculator } from "./statistics-calculator";
import type { LottoDraw } from "../types";

function makeDraw(
  drwNo: number,
  nums: [number, number, number, number, number, number],
  bonus: number,
): LottoDraw {
  return {
    drw_no: drwNo,
    drw_no_date: `2026-01-${String(drwNo).padStart(2, "0")}`,
    tot_sell_amnt: "100000000000",
    first_win_amnt: "2000000000",
    first_przwner_co: 10,
    drwt_no1: nums[0],
    drwt_no2: nums[1],
    drwt_no3: nums[2],
    drwt_no4: nums[3],
    drwt_no5: nums[4],
    drwt_no6: nums[5],
    bnus_no: bonus,
  };
}

describe("StatisticsCalculator", () => {
  const sampleDraws: LottoDraw[] = [
    makeDraw(1, [1, 2, 3, 6, 15, 45], 20),
    makeDraw(2, [2, 5, 11, 16, 25, 44], 30),
    makeDraw(4, [2, 7, 12, 21, 31, 41], 40),
  ];

  it("nineRanges 와 endingDigit 은 출현 순서와 무관하게 전체 키를 정규 순서로 초기화한다", () => {
    // 41-45 구간 번호만 첫 번째로 나오도록 구성해도 9구간 키 순서는 1-5 ~ 41-45 유지
    const draws = [makeDraw(10, [41, 42, 43, 44, 45, 36], 37)];
    const stats = new StatisticsCalculator(draws).calculateAdvancedStats(false);

    expect(Object.keys(stats.nineRanges)).toEqual([
      "1-5",
      "6-10",
      "11-15",
      "16-20",
      "21-25",
      "26-30",
      "31-35",
      "36-40",
      "41-45",
    ]);
    expect(stats.nineRanges["41-45"]).toBe(5);
    expect(stats.nineRanges["36-40"]).toBe(1);
    expect(stats.nineRanges["1-5"]).toBe(0);
    expect(Object.keys(stats.endingDigit)).toHaveLength(10);
  });

  it("includeBonus 옵션이 compatibility 와 markov 전이 행렬에 정확히 반영된다", () => {
    const withoutBonus = new StatisticsCalculator(
      sampleDraws,
    ).calculateAdvancedStats(false);
    const withBonus = new StatisticsCalculator(
      sampleDraws,
    ).calculateAdvancedStats(true);

    // 1회차 보너스 20번과 1번의 쌍: 보너스 미포함 시 없음, 포함 시 1회
    expect(withoutBonus.compatibility.pairs["1,20"]).toBeUndefined();
    expect(withBonus.compatibility.pairs["1,20"]).toBe(1);

    // 1회차 보너스 20 -> 2회차 보너스 30 전이: 보너스 포함 시에만 기록됨
    expect(withoutBonus.markov.transitionMatrix[20]?.[30]).toBeUndefined();
    expect(withBonus.markov.transitionMatrix[20]?.[30]).toBe(1);
  });

  it("mathProperty 는 1을 소수/합성수 모두에서 제외하고, 3의 배수를 별도 집계한다", () => {
    // 1(단위수), 2(소수), 3(소수+3배수), 6(합성수+3배수), 15(합성수+3배수), 45(합성수+3배수)
    const draws = [makeDraw(1, [1, 2, 3, 6, 15, 45], 7)];
    const stats = new StatisticsCalculator(draws).calculateAdvancedStats(false);

    expect(stats.mathProperty.primes).toBe(2); // 2, 3
    expect(stats.mathProperty.composites).toBe(3); // 6, 15, 45
    expect(stats.mathProperty.multiplesOf3).toBe(4); // 3, 6, 15, 45
    // primes + composites + count(1) = 6 (총 출현 공 수)
    expect(
      stats.mathProperty.primes +
        stats.mathProperty.composites +
        stats.frequency[1],
    ).toBe(6);
  });

  it("regression 은 2회 이상 출현한 번호만 averageCycles/stdDev 를 산출하고 1회 이하 번호는 undefined 로 둔다", () => {
    const stats = new StatisticsCalculator(sampleDraws).calculateAdvancedStats(
      false,
    );

    // 번호 2: 1회, 2회, 4회 출현 -> 주기 [1, 2], 평균 1.5, 표준편차 0.5
    expect(stats.regression.averageCycles[2]).toBeCloseTo(1.5, 5);
    expect(stats.regression.stdDev[2]).toBeCloseTo(0.5, 5);
    expect(stats.regression.lastCycles[2]).toBe(0);

    // 번호 1: 1회차에 단 1회만 출현 -> 평균 주기 산출 불가(undefined)
    expect(stats.regression.averageCycles[1]).toBeUndefined();
    expect(stats.regression.stdDev[1]).toBeUndefined();
    expect(stats.regression.lastCycles[1]).toBe(3); // 4 - 1
  });
});
