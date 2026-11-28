/**
 * 소거법 기반 조합 수 계산 API
 * POST /api/lotto/calculate-combinations
 *
 * 필터가 있으면 Branch-and-Bound 가지치기 + 힙 할당 없는 카운터로
 * 조건 통과 조합 수를 정확하게 계산한다.
 * - 로그인 사용자만 호출 가능하며 pattern-input 으로 본문을 검증한다.
 * - 정규화된 캐시 키(LRU)로 동일 조건 재계산을 피한다.
 * - request.signal 취소 시 즉시 연산을 중단하고 주기적으로 이벤트 루프에 양보한다.
 */

import {
  combination,
  countMatchingCombinations,
  normalizeCombinationCacheKey,
} from "@/features/lotto/lib/combination-counter";
import { parseCombinationRequest } from "@/features/lotto/lib/pattern-input";
import { requireUser } from "@/shared/lib/auth/guards";
import { NextRequest, NextResponse } from "next/server";

const TOTAL_COMBINATIONS = 8145060;
const CACHE_MAX_ENTRIES = 250;

interface CalculateResponse {
  step1: {
    total: number;
    percentage: number;
  };
  step2?: {
    total: number;
    percentage: number;
    ratioFromStep1: number;
  };
}

const resultCache = new Map<string, CalculateResponse>();

function remember(key: string, value: CalculateResponse) {
  if (resultCache.has(key)) {
    resultCache.delete(key);
  } else if (resultCache.size >= CACHE_MAX_ENTRIES) {
    const oldest = resultCache.keys().next().value;
    if (oldest !== undefined) resultCache.delete(oldest);
  }
  resultCache.set(key, value);
}

export async function POST(request: NextRequest) {
  const guard = await requireUser();
  if (!guard.ok) return guard.response;

  const parsed = parseCombinationRequest(
    await request.json().catch(() => null),
  );
  if (!parsed) {
    return NextResponse.json(
      { error: "입력이 올바르지 않습니다." },
      { status: 400 },
    );
  }

  const cacheKey = normalizeCombinationCacheKey(parsed);
  const cached = resultCache.get(cacheKey);
  if (cached) {
    // LRU 갱신
    resultCache.delete(cacheKey);
    resultCache.set(cacheKey, cached);
    return NextResponse.json(cached);
  }

  try {
    const { fixedNumbers, excludedNumbers, filters } = parsed;

    const fixedSet = new Set(fixedNumbers);
    const excludedSet = new Set(excludedNumbers);

    const availableNumbers: number[] = [];
    for (let n = 1; n <= 45; n++) {
      if (!fixedSet.has(n) && !excludedSet.has(n)) {
        availableNumbers.push(n);
      }
    }

    const remainingToSelect = 6 - fixedNumbers.length;

    const step1Total = combination(availableNumbers.length, remainingToSelect);
    const step1Percentage = (step1Total / TOTAL_COMBINATIONS) * 100;

    const response: CalculateResponse = {
      step1: {
        total: step1Total,
        percentage: step1Percentage,
      },
    };

    if (filters) {
      const step2Total = await countMatchingCombinations(
        fixedNumbers,
        availableNumbers,
        filters,
        { signal: request.signal },
      );

      // 클라이언트가 슬라이더 재조작 등으로 요청을 취소한 경우
      if (step2Total === null) {
        return new NextResponse(null, { status: 499 });
      }

      response.step2 = {
        total: step2Total,
        percentage: (step2Total / TOTAL_COMBINATIONS) * 100,
        ratioFromStep1: step1Total > 0 ? step2Total / step1Total : 0,
      };
    }

    remember(cacheKey, response);
    return NextResponse.json(response);
  } catch (error) {
    console.error("Calculate combinations error:", error);
    return NextResponse.json(
      { error: "Failed to calculate combinations" },
      { status: 500 },
    );
  }
}
