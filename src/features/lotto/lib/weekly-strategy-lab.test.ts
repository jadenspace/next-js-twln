import { describe, expect, it } from "vitest";
import { makeDraw } from "./lotto-draw.fixture";
import {
  buildWeeklyStrategyLabData,
  evaluateNumberSet,
  getOmrCoordinates,
} from "./weekly-strategy-lab";

describe("weekly-strategy-lab", () => {
  const sampleDraws = [
    makeDraw({
      drw_no: 1249,
      drw_no_date: "2026-11-07",
      drwt_no1: 2,
      drwt_no2: 11,
      drwt_no3: 16,
      drwt_no4: 25,
      drwt_no5: 34,
      drwt_no6: 35,
      bnus_no: 14,
    }),
    makeDraw({
      drw_no: 1248,
      drw_no_date: "2026-10-31",
      drwt_no1: 16,
      drwt_no2: 18,
      drwt_no3: 27,
      drwt_no4: 36,
      drwt_no5: 38,
      drwt_no6: 42,
      bnus_no: 22,
    }),
    makeDraw({
      drw_no: 1247,
      drw_no_date: "2026-10-24",
      drwt_no1: 8,
      drwt_no2: 14,
      drwt_no3: 21,
      drwt_no4: 22,
      drwt_no5: 42,
      drwt_no6: 45,
      bnus_no: 24,
    }),
  ];

  it("calculates 7x7 OMR coordinates accurately", () => {
    const coords = getOmrCoordinates([1, 7, 8, 34, 35, 45]);
    expect(coords).toEqual([
      { num: 1, row: 1, col: 1 },
      { num: 7, row: 1, col: 7 },
      { num: 8, row: 2, col: 1 },
      { num: 34, row: 5, col: 6 },
      { num: 35, row: 5, col: 7 },
      { num: 45, row: 7, col: 3 },
    ]);
  });

  it("builds orthogonal 5-game portfolio with pairwise overlap <= 2 and balanced anti-crowd bounds", () => {
    const result = buildWeeklyStrategyLabData(sampleDraws, {
      seed: "audit-fixed-seed-2026",
    });

    expect(result.recommendedSets).toHaveLength(5);
    expect(result.referenceSets).toHaveLength(5);
    expect(result.numberProfiles).toHaveLength(45);
    expect(result.targetDrawNo).toBe(result.baseDraw.drawNo + 1);
    expect(result.portfolioDiagnostics.samplingMode).toBe("seeded");
    expect(result.portfolioDiagnostics.maxPairwiseOverlap).toBeLessThanOrEqual(
      2,
    );
    expect(result.portfolioDiagnostics.uniqueBallCount).toBeGreaterThanOrEqual(
      20,
    );
    expect(result.portfolioDiagnostics.soloAfterTaxEvKrw).toBeGreaterThan(
      result.portfolioDiagnostics.autoBaselineAfterTaxEvKrw,
    );

    for (const set of result.recommendedSets) {
      expect(set.numbers).toHaveLength(6);
      expect(new Set(set.numbers).size).toBe(6);
      expect(set.high32Count).toBeGreaterThanOrEqual(2);
      expect(set.high32Count).toBeLessThanOrEqual(4);
      expect(set.ac).toBeGreaterThanOrEqual(7);
      expect(set.maxOmrRow).toBeLessThanOrEqual(2);
      expect(set.maxOmrCol).toBeLessThanOrEqual(2);
    }
  });

  it("produces distinct non-colliding portfolios across different seeds to prevent self-crowding", () => {
    const runA = buildWeeklyStrategyLabData(sampleDraws, { seed: "admin-a" });
    const runB = buildWeeklyStrategyLabData(sampleDraws, { seed: "admin-b" });

    const sigA = runA.recommendedSets.map((s) => s.numbers.join(",")).join("|");
    const sigB = runB.recommendedSets.map((s) => s.numbers.join(",")).join("|");
    expect(sigA).not.toBe(sigB);

    const runARepeat = buildWeeklyStrategyLabData(sampleDraws, {
      seed: "admin-a",
    });
    expect(
      runARepeat.recommendedSets.map((s) => s.numbers.join(",")).join("|"),
    ).toBe(sigA);
  });

  it("applies finite-pool chi-square correction (44/39) and classifies 2nd-prize bonus matches accurately", () => {
    const data = buildWeeklyStrategyLabData(sampleDraws, { seed: "stats-1" });
    const profilesMap = new Map(data.numberProfiles.map((p) => [p.num, p]));

    // Draw #1249 winning = [2, 11, 16, 25, 34, 35], bonus = 14
    const secondPrizeEval = evaluateNumberSet({
      id: "rank2-check",
      title: "2등 판정 검증",
      subtitle: "5개 일치 + 보너스 14번 포함",
      badge: "TEST",
      numbers: [2, 11, 14, 16, 25, 34],
      drawsDesc: sampleDraws,
      profilesMap,
    });

    expect(secondPrizeEval.historicalMatches.rank2).toBe(1);
    expect(secondPrizeEval.historicalMatches.rank3).toBe(0);

    // Raw Pearson chi-square on 3 draws:
    // 2 balls appear twice (16, 42), 14 balls appear once, 29 balls appear 0 times; E = 18/45 = 0.4
    const exp = 0.4;
    const rawChi2 =
      2 * (Math.pow(2 - exp, 2) / exp) +
      14 * (Math.pow(1 - exp, 2) / exp) +
      29 * (Math.pow(0 - exp, 2) / exp);
    const expectedCorrected = Number(((rawChi2 * 44) / 39).toFixed(2));
    expect(data.strategy2Insights.chiSquareAll).toBe(expectedCorrected);
  });
});
