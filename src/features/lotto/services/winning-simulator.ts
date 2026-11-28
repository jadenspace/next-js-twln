import { LottoDraw } from "../types";
import { calculateRanking } from "../lib/calculate-ranking";

export interface SimulationResult {
  totalDraws: number;
  rankCounts: {
    1: number;
    2: number;
    3: number;
    4: number;
    5: number;
    fail: number;
  };
  totalPrize: number;
  totalCost: number;
  /** 순수익률(ROI) = ((총 당첨금 - 총 투자금) / 총 투자금) * 100 */
  roi: number;
  /** 원금 회수율 = (총 당첨금 / 총 투자금) * 100 */
  recoveryRate: number;
  history: {
    drwNo: number;
    rank: number;
    prize: number;
    date: string;
  }[];
}

/**
 * Postgres BIGINT 문자열("0", null, undefined 등)을 안전하게 양수 금액으로 파싱한다.
 * 기존 `Number(draw.rnk4_win_amt || 50000)`은 `"0"`이 truthy여서 fallback을 무시하고 0원을 반환했다.
 */
function parsePositivePrize(
  raw: string | number | null | undefined,
  fallback: number,
): number {
  const parsed = Number(raw);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback;
}

export class WinningSimulator {
  private draws: LottoDraw[];

  constructor(draws: LottoDraw[]) {
    this.draws = draws;
  }

  public simulate(myNumbers: number[]): SimulationResult {
    const uniqueMyNumbers = Array.from(new Set(myNumbers)).sort(
      (a, b) => a - b,
    );
    const totalCost = this.draws.length * 1000;
    const result: SimulationResult = {
      totalDraws: this.draws.length,
      rankCounts: { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0, fail: 0 },
      totalPrize: 0,
      totalCost,
      roi: 0,
      recoveryRate: 0,
      history: [],
    };

    if (this.draws.length === 0) {
      return result;
    }

    this.draws.forEach((draw) => {
      const winNumbers = [
        draw.drwt_no1,
        draw.drwt_no2,
        draw.drwt_no3,
        draw.drwt_no4,
        draw.drwt_no5,
        draw.drwt_no6,
      ];
      const rank = calculateRanking(uniqueMyNumbers, winNumbers, draw.bnus_no);
      let prize = 0;

      if (rank === 1) {
        // 이월 회차(first_win_amnt === "0")는 해당 회차 1등 누적 당첨금 재원을 폴백으로 사용
        const poolFallback = parsePositivePrize(draw.first_accum_amnt, 0);
        prize = parsePositivePrize(draw.first_win_amnt, poolFallback);
      } else if (rank === 2) {
        prize = parsePositivePrize(draw.rnk2_win_amt, 50_000_000);
      } else if (rank === 3) {
        prize = parsePositivePrize(draw.rnk3_win_amt, 1_500_000);
      } else if (rank === 4) {
        prize = parsePositivePrize(draw.rnk4_win_amt, 50_000);
      } else if (rank === 5) {
        prize = parsePositivePrize(draw.rnk5_win_amt, 5_000);
      }

      if (rank !== 0) {
        result.rankCounts[rank]++;
        result.totalPrize += prize;
        result.history.push({
          drwNo: draw.drw_no,
          rank,
          prize,
          date: draw.drw_no_date,
        });
      } else {
        result.rankCounts.fail++;
      }
    });

    if (result.totalCost > 0) {
      result.recoveryRate = (result.totalPrize / result.totalCost) * 100;
      result.roi =
        ((result.totalPrize - result.totalCost) / result.totalCost) * 100;
    }

    result.history.sort((a, b) => a.rank - b.rank || b.drwNo - a.drwNo);

    return result;
  }
}
