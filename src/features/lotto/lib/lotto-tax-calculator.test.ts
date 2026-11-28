import { describe, it, expect } from "vitest";
import {
  calculateLottoTax,
  formatKoreanCurrency,
  calculateFunFacts,
} from "./lotto-tax-calculator";

describe("calculateLottoTax", () => {
  it("건별 총 당첨금 200만 원 이하는 전액 비과세다 (과세최저한)", () => {
    const result150 = calculateLottoTax(1_500_000);
    expect(result150.totalTax).toBe(0);
    expect(result150.netPrize).toBe(1_500_000);
    expect(result150.effectiveTaxRate).toBe(0);

    const result200 = calculateLottoTax(2_000_000);
    expect(result200.totalTax).toBe(0);
    expect(result200.netPrize).toBe(2_000_000);
  });

  it("총 당첨금이 200만 원을 1원이라도 초과하면 200만 원 공제 없이 전액 과세된다", () => {
    // 2,000,500원: 과세표준 = 1,999,500원 -> 소득세 399,900원 + 지방세 39,990원 = 439,890원
    const boundary = calculateLottoTax(2_000_500);
    expect(boundary.taxFreeAmount).toBe(0);
    expect(boundary.bracket22Base).toBe(1_999_500);
    expect(boundary.totalTax).toBe(439_890);

    // 5,000만 원 (2등): 과세표준 = 49,999,000원
    // 소득세 20% = 9,999,800원, 지방소득세 10% = 999,980원 -> 총 10,999,780원
    const result = calculateLottoTax(50_000_000);
    expect(result.bracket22Base).toBe(49_999_000);
    expect(result.bracket22Tax).toBe(10_999_780);
    expect(result.bracket33Tax).toBe(0);
    expect(result.totalTax).toBe(10_999_780);
    expect(result.netPrize).toBe(50_000_000 - 10_999_780);
  });

  it("3억 초과 고액 당첨금(10억 원)은 3억 이하 22%와 3억 초과분 33%를 적용한다", () => {
    // 과세표준 = 999,999,000원
    // 22% 구간(3억 전액): 300,000,000 * 0.22 = 66,000,000원
    // 33% 구간(3억 초과): 699,999,000 * 0.30 = 209,999,700 + 지방세 20,999,970 = 230,999,670원
    // 총 세금 = 296,999,670원
    const result = calculateLottoTax(1_000_000_000);
    expect(result.bracket22Base).toBe(300_000_000);
    expect(result.bracket22Tax).toBe(66_000_000);
    expect(result.bracket33Tax).toBe(230_999_670);
    expect(result.totalTax).toBe(296_999_670);
    expect(result.netPrize).toBe(1_000_000_000 - 296_999_670);
    expect(result.effectiveTaxRate).toBeCloseTo(29.7, 1);
  });

  it("소득세·지방소득세는 국고금 관리법에 따라 각각 10원 미만 절사한다", () => {
    // 2,050,055원 -> 과세표준 2,049,055원
    // 소득세 20% = 409,811 -> 10원 미만 절사 = 409,810원
    // 지방소득세 10% = 40,981 -> 10원 미만 절사 = 40,980원
    const result = calculateLottoTax(2_050_055);
    expect(result.incomeTax).toBe(409_810);
    expect(result.localIncomeTax).toBe(40_980);
    expect(result.totalTax).toBe(450_790);
  });
});

describe("formatKoreanCurrency", () => {
  it("금액을 한국어 단위로 가독성 있게 표현한다", () => {
    expect(formatKoreanCurrency(0)).toBe("0원");
    expect(formatKoreanCurrency(5000)).toBe("5,000원");
    expect(formatKoreanCurrency(50000)).toBe("5만 원");
    expect(formatKoreanCurrency(50000000)).toBe("5,000만 원");
    expect(formatKoreanCurrency(2543210000)).toBe("25억 4,321만 원");
  });
});

describe("calculateFunFacts", () => {
  it("실수령액에 따라 적절한 비교 항목들을 계산한다", () => {
    const facts = calculateFunFacts(2000000000); // 20억
    expect(facts.length).toBeGreaterThan(0);
    const coffee = facts.find((f) => f.id === "coffee");
    expect(coffee).toBeDefined();
    expect(coffee!.quantity).toBeGreaterThan(10000);
  });
});
