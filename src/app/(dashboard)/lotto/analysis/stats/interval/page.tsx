"use client";

import { useState, useEffect } from "react";
import { AdvancedStats } from "@/features/lotto/types";
import {
  useLatestDrawNo,
  useLottoNumberStats,
} from "@/features/lotto/hooks/use-lotto-query";
import {
  StatsFilter,
  FilterValues,
} from "@/features/lotto/components/stats-filter";
import { StatsErrorNotice } from "@/features/lotto/components/stats-error-notice";
import { Card, CardContent, CardHeader, CardTitle } from "@/shared/ui/card";
import { Ruler, ArrowRightLeft, Info } from "lucide-react";
import { cn } from "@/shared/lib/utils";
import { PageHeader } from "@/shared/ui/page-header";
import { EmptyStateCard } from "@/shared/ui/empty-state-card";
import { ServiceUnavailableNotice } from "@/shared/components/service-unavailable-notice";

export default function IntervalStatsPage() {
  const [filters, setFilters] = useState<FilterValues | null>(null);
  // 심화 분석은 1회당 200P가 차감되므로, 사용자가 직접 "분석 적용"을
  // 누르기 전에는 요청하지 않는다.
  const [hasRequested, setHasRequested] = useState(false);

  const {
    data: latestDrawNo,
    isError: isLatestError,
    refetch: refetchLatest,
  } = useLatestDrawNo();

  useEffect(() => {
    if (latestDrawNo && !filters) {
      setFilters({
        type: "all",
        startDraw: 1,
        endDraw: latestDrawNo,
        includeBonus: false,
      });
    }
  }, [latestDrawNo, filters]);

  const {
    data: statsData,
    isLoading,
    isError,
    error,
    refetch,
  } = useLottoNumberStats<AdvancedStats>(
    filters || undefined,
    { style: "advanced" },
    { enabled: hasRequested },
  );
  const stats = statsData?.data || null;

  const avgGaps = stats ? stats.interval.averageGaps : [0, 0, 0, 0, 0];

  return (
    <div className="container mx-auto py-6 md:py-10 px-4 max-w-6xl">
      <PageHeader
        title="번호 간격 분석 (Gap)"
        description="당첨 번호들 사이의 거리(간격)를 분석하여 번호 배열의 패턴을 파악합니다."
      />

      {isLatestError ? (
        <ServiceUnavailableNotice onRetry={() => refetchLatest()} />
      ) : latestDrawNo ? (
        <StatsFilter
          onApply={(v) => {
            setFilters(v);
            setHasRequested(true);
          }}
          isPending={isLoading && !!filters}
          isAdvanced
          hideBonusToggle
          latestDrawNo={latestDrawNo}
          jevInsight={stats?.jevInsight}
          defaultValues={{
            type: "all",
            startDraw: 1,
            endDraw: latestDrawNo,
            includeBonus: false,
          }}
        />
      ) : (
        <div className="h-[100px] bg-muted/20 animate-pulse rounded-lg mb-8" />
      )}

      {isError ? (
        <StatsErrorNotice error={error} onRetry={() => refetch()} />
      ) : !stats ? (
        <EmptyStateCard
          icon={Ruler}
          title="간격 데이터 분석 대기 중"
          description="번호 사이의 밀도와 간격을 분석하려면 시작해 주세요."
        />
      ) : (
        <div className="space-y-8 animate-in slide-in-from-left-10 duration-700">
          <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-5 gap-2 md:gap-4">
            {avgGaps.map((gap, i) => (
              <Card key={i} className="bg-slate-50 border-slate-200">
                <CardHeader className="py-2 md:py-4 px-3 md:px-6">
                  <span className="text-[9px] md:text-[10px] font-black text-slate-400 uppercase">
                    {i + 1}번째-{i + 2}번째
                  </span>
                  <CardTitle className="text-lg md:text-2xl text-slate-700">
                    평균 {gap.toFixed(1)}
                  </CardTitle>
                </CardHeader>
                <CardContent className="px-3 md:px-6 pb-3 md:pb-6">
                  <div className="flex items-center gap-0.5 md:gap-1.5 h-1">
                    {Array.from({ length: 15 }, (_, j) => (
                      <div
                        key={j}
                        className={cn(
                          "flex-1 h-full rounded-full transition-all duration-1000",
                          j < gap ? "bg-slate-500" : "bg-slate-200",
                        )}
                      />
                    ))}
                  </div>
                </CardContent>
              </Card>
            ))}
          </div>

          <Card>
            <CardHeader className="pb-2 md:pb-6">
              <CardTitle className="flex items-center gap-2 text-base md:text-lg">
                <ArrowRightLeft className="w-4 h-4 md:w-5 md:h-5 text-slate-600" />
                최근 15회차 간격 변화 추이
              </CardTitle>
            </CardHeader>
            <CardContent className="px-2 md:px-6">
              <div className="space-y-1.5 md:space-y-2 overflow-x-auto">
                {Object.entries(stats.interval.drawGaps)
                  .sort(([a], [b]) => parseInt(b) - parseInt(a))
                  .slice(0, 15)
                  .map(([draw, gaps]) => (
                    <div
                      key={draw}
                      className="flex items-center gap-2 md:gap-4 min-w-[400px] md:min-w-[600px] p-1.5 md:p-2 hover:bg-muted/50 rounded-lg"
                    >
                      <span className="text-[10px] md:text-xs font-bold w-10 md:w-12 text-slate-500">
                        {draw}회
                      </span>
                      <div className="flex-1 flex gap-0.5 md:gap-1">
                        {gaps.map((g, gi) => (
                          <div
                            key={gi}
                            className="bg-slate-200 rounded flex items-center justify-center text-[9px] md:text-[10px] font-bold text-slate-600 transition-all border border-slate-300 shadow-sm"
                            style={{
                              width: `${(g / 45) * 100}%`,
                              minWidth: "16px",
                              height: "20px",
                            }}
                          >
                            {g}
                          </div>
                        ))}
                      </div>
                    </div>
                  ))}
              </div>
            </CardContent>
          </Card>

          <Card className="bg-slate-900 text-white">
            <CardHeader className="pb-2 md:pb-6">
              <CardTitle className="flex items-center gap-2 text-base md:text-lg">
                <Info className="w-4 h-4 md:w-5 md:h-5 text-slate-400" />
                간격 통계 활용법
              </CardTitle>
            </CardHeader>
            <CardContent className="text-xs md:text-sm text-slate-300 space-y-3 md:space-y-4">
              <p>
                <b>간격(Gap)</b>은 번호가 얼마나 골고루 퍼져 있는지를 수치화한
                것입니다. 모든 간격의 합은 `최댓값 - 최솟값`과 같습니다. 이번
                회차의 간격이 평균보다 좁았다고 해서 다음 회차가 넓어지지는
                않습니다. 각 회차는 서로 독립이며, 이 값은 지나간 추첨의 모양을
                설명할 뿐입니다.
              </p>
              <div className="p-3 md:p-4 bg-slate-800 rounded-lg md:rounded-xl text-[10px] md:text-xs border border-slate-700">
                로또 6/45에서의 <b>황금 간격</b>은 각 번호 사이가 약 <b>7~8</b>{" "}
                정도 차이가 나는 것입니다. 연속번호(간격 1)가 포함되더라도
                전체적인 균형을 이 간격 통계로 체크하세요.
              </div>
            </CardContent>
          </Card>
        </div>
      )}
    </div>
  );
}
