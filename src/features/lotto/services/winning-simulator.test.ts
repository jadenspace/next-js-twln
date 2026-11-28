import { describe, expect, it } from "vitest";
import { makeDraw } from "../lib/lotto-draw.fixture";
import { calculateRanking } from "../lib/calculate-ranking";
import { WinningSimulator } from "./winning-simulator";

describe("calculateRanking", () => {
  it("중복 번호 입력([8,8,8,8,8,8])은 1등이 아니라 1개 일치(낙첨)로 판정한다", () => {
    const rank = calculateRanking(
      [8, 8, 8, 8, 8, 8],
      [8, 9, 18, 35, 39, 45],
      25,
    );
    expect(rank).toBe(0);
  });

  it("5개 일치 + 보너스 일치 시 2등으로 판정한다", () => {
    const rank = calculateRanking(
      [8, 9, 18, 35, 39, 25],
      [8, 9, 18, 35, 39, 45],
      25,
    );
    expect(rank).toBe(2);
  });
});

describe("WinningSimulator", () => {
  it('Postgres "0" 문자열 당첨금 필드가 와도 2~5등 폴백 금액을 정상 적용한다', () => {
    const legacyDraw = makeDraw({
      drw_no: 10,
      drwt_no1: 1,
      drwt_no2: 2,
      drwt_no3: 3,
      drwt_no4: 4,
      drwt_no5: 10,
      drwt_no6: 20,
      bnus_no: 30,
      rnk4_win_amt: "0",
      rnk5_win_amt: "0",
    });

    const sim = new WinningSimulator([legacyDraw]);
    const res = sim.simulate([1, 2, 3, 4, 41, 42]); // 4개 일치 = 4등

    expect(res.rankCounts[4]).toBe(1);
    expect(res.totalPrize).toBe(50_000);
    expect(res.totalCost).toBe(1_000);
    expect(res.recoveryRate).toBe(5000);
    expect(res.roi).toBe(4900); // ((50000 - 1000) / 1000) * 100
  });

  it("전액 낙첨 시 순수익률(ROI)은 -100%, 원금 회수율은 0%다", () => {
    const draw = makeDraw({
      drwt_no1: 1,
      drwt_no2: 2,
      drwt_no3: 3,
      drwt_no4: 4,
      drwt_no5: 5,
      drwt_no6: 6,
    });
    const res = new WinningSimulator([draw]).simulate([11, 12, 13, 14, 15, 16]);
    expect(res.totalPrize).toBe(0);
    expect(res.recoveryRate).toBe(0);
    expect(res.roi).toBe(-100);
    expect(res.rankCounts.fail).toBe(1);
  });

  it("1등 이월 회차(first_win_amnt === '0')에서는 누적 당첨금 재원을 폴백으로 사용한다", () => {
    const rolloverDraw = makeDraw({
      drw_no: 1,
      drwt_no1: 10,
      drwt_no2: 23,
      drwt_no3: 29,
      drwt_no4: 33,
      drwt_no5: 37,
      drwt_no6: 40,
      first_win_amnt: "0",
      first_accum_amnt: "863604600",
    });
    const res = new WinningSimulator([rolloverDraw]).simulate([
      10, 23, 29, 33, 37, 40,
    ]);
    expect(res.rankCounts[1]).toBe(1);
    expect(res.totalPrize).toBe(863_604_600);
  });

  it("빈 회차 배열 입력 시 NaN 없이 0으로 안전 반환한다", () => {
    const res = new WinningSimulator([]).simulate([1, 2, 3, 4, 5, 6]);
    expect(res.totalCost).toBe(0);
    expect(res.roi).toBe(0);
    expect(res.recoveryRate).toBe(0);
  });
});
