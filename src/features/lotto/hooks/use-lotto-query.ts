import { useQuery, useQueryClient } from "@tanstack/react-query";
import { lottoApi } from "../api/lotto-api";
import { BasicStats } from "../types";
import { FilterValues } from "../components/stats-filter";
import { ServiceUnavailableError } from "@/shared/lib/service-status";

export class StatsApiError extends Error {
  public readonly status: number;

  constructor(status: number, message: string) {
    super(message);
    this.name = "StatsApiError";
    this.status = status;
  }
}

// 1. 최신 회차 조회 (1시간 캐시)
export const useLottoLatest = () => {
  return useQuery({
    queryKey: ["lotto", "latest"],
    queryFn: () => lottoApi.getLatestDraw(),
    staleTime: 1000 * 60 * 60, // 1시간
  });
};

// 1-2. 최신 회차 번호 조회 (30분 캐시, 실패 시 재시도 UI 연동 가능)
export const useLatestDrawNo = () => {
  return useQuery({
    queryKey: ["lotto", "latest-draw-no"],
    queryFn: () => lottoApi.getLatestDrawNo(),
    staleTime: 1000 * 60 * 30,
    retry: 1,
  });
};

// 2. 특정 회차 조회 (무한 캐시)
export const useLottoDraw = (drawNo: number) => {
  return useQuery({
    queryKey: ["lotto", "draw", drawNo],
    queryFn: async () => {
      const data = await lottoApi.fetchLottoDraw(drawNo);
      return data;
    },
    enabled: !!drawNo && drawNo > 0,
    staleTime: (query) => {
      return query.state.data ? Infinity : 0;
    },
  });
};

// 3. 번호별 통계 조회 (무한 캐시 - 과거 회차 데이터는 변하지 않음)
//
// - filters 가 아직 초기화되지 않은 상태(undefined)에서는 호출하지 않아
//   기본 통계 5개 탭 진입 시 발생하던 2중 호출(Double-Fetch)을 방지한다.
// - 심화 분석(200P)은 options.enabled(사용자 명시 요청)와 retry: false 를 유지하고,
//   성공 시 헤더 포인트 잔액 쿼리를 즉시 무효화해 잔액을 동기화한다.
export const useLottoNumberStats = <T = BasicStats>(
  filters?: FilterValues,
  extraParams?: Record<string, unknown>,
  options?: { enabled?: boolean },
) => {
  const queryClient = useQueryClient();

  return useQuery<{ data: T }, Error>({
    queryKey: ["lotto", "stats", "numbers", filters, extraParams],
    enabled: (options?.enabled ?? true) && filters !== undefined,
    retry: false,
    queryFn: async () => {
      const res = await fetch("/api/lotto/analysis/stats", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...(filters || {}), ...extraParams }),
      });
      if (!res.ok) {
        if (res.status === 503) throw new ServiceUnavailableError();
        const err = (await res.json().catch(() => ({ error: null }))) as {
          error?: string | null;
        };
        const fallbackMsg =
          res.status === 402
            ? "포인트가 부족합니다."
            : res.status === 401
              ? "로그인이 필요합니다."
              : res.status === 403
                ? "이용 권한이 없습니다."
                : "분석에 실패했습니다.";
        throw new StatsApiError(res.status, err.error || fallbackMsg);
      }

      const json = (await res.json()) as { data: T };

      if (extraParams?.style === "advanced") {
        void queryClient.invalidateQueries({ queryKey: ["userPoints"] });
        void queryClient.invalidateQueries({ queryKey: ["pointTransactions"] });
      }

      return json;
    },
    staleTime: (query) => {
      return query.state.data ? Infinity : 0;
    },
  });
};
