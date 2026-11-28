"use client";

import { useState, useEffect } from "react";
import {
  useLatestDrawNo,
  useLottoNumberStats,
} from "@/features/lotto/hooks/use-lotto-query";
import {
  StatsFilter,
  FilterValues,
} from "@/features/lotto/components/stats-filter";
import { StatsErrorNotice } from "@/features/lotto/components/stats-error-notice";
import {
  Card,
  CardContent,
  CardHeader,
  CardTitle,
  CardDescription,
} from "@/shared/ui/card";
import { Binary, Layers } from "lucide-react";
import { LotteryBall } from "@/shared/ui/lottery-ball";
import { PageHeader } from "@/shared/ui/page-header";
import { EmptyStateCard } from "@/shared/ui/empty-state-card";
import { ServiceUnavailableNotice } from "@/shared/components/service-unavailable-notice";

export default function ConsecutiveStatsPage() {
  const [filters, setFilters] = useState<FilterValues | null>(null);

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
  } = useLottoNumberStats(filters || undefined);
  const stats = statsData?.data || null;

  const topPairs = stats
    ? Object.entries(stats.consecutiveOccurrences.pairs)
        .sort(([, a], [, b]) => b - a)
        .slice(0, 10)
    : [];

  return (
    <div className="max-w-5xl mx-auto py-6 md:py-10 px-4 md:px-0">
      <PageHeader
        title="연속번호 출현 분석"
        description="역대 당첨 번호에 연속된 숫자가 얼마나 자주 포함됐는지 살펴봅니다."
      />

      {isLatestError ? (
        <ServiceUnavailableNotice onRetry={() => refetchLatest()} />
      ) : latestDrawNo ? (
        <StatsFilter
          onApply={(v) => setFilters(v)}
          isPending={isLoading && !!filters}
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
          icon={Binary}
          title="연번 데이터 대기 중"
          description="분석 범위를 설정하고 버튼을 눌러주세요."
        />
      ) : (
        <div className="space-y-6 md:space-y-8">
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4 md:gap-6">
            <Card className="md:col-span-1 bg-primary/5 border-primary/10">
              <CardHeader className="pb-2 md:pb-4">
                <CardTitle className="text-base md:text-lg">
                  전체 연번 발생
                </CardTitle>
                <CardDescription className="text-xs md:text-sm">
                  검색된 회차 내 총 발생 횟수
                </CardDescription>
              </CardHeader>
              <CardContent className="flex flex-col items-center">
                <div className="text-4xl md:text-6xl font-black text-primary mb-2">
                  {stats.consecutiveOccurrences.total}
                </div>
                <p className="text-xs md:text-sm font-bold text-muted-foreground/60">
                  Total Pairs
                </p>
              </CardContent>
            </Card>

            <Card className="md:col-span-2">
              <CardHeader className="pb-2 md:pb-4">
                <CardTitle className="text-base md:text-lg">
                  자주 등장하는 연번 쌍 (Top 10)
                </CardTitle>
                <CardDescription className="text-xs md:text-sm">
                  어떤 인접한 두 숫자가 가장 많이 같이 나왔을까요?
                </CardDescription>
              </CardHeader>
              <CardContent>
                <div className="grid grid-cols-2 sm:grid-cols-5 md:flex md:flex-wrap gap-2 md:gap-4">
                  {topPairs.map(([pair, count]) => (
                    <div
                      key={pair}
                      className="flex items-center justify-between sm:flex-col sm:justify-start p-2.5 md:p-3 bg-card rounded-lg md:rounded-xl border md:min-w-[80px]"
                    >
                      <div className="flex gap-1 md:gap-1 sm:mb-2">
                        {pair.split(",").map((n) => (
                          <LotteryBall
                            key={n}
                            number={parseInt(n)}
                            className="w-7 h-7 md:w-8 md:h-8 text-xs md:text-xs"
                          />
                        ))}
                      </div>
                      <span className="text-xs md:text-xs font-black">
                        {count}회
                      </span>
                    </div>
                  ))}
                </div>
              </CardContent>
            </Card>

            <Card className="md:col-span-3">
              <CardHeader className="pb-2 md:pb-4">
                <CardTitle className="flex items-center gap-2 text-base md:text-lg">
                  <Layers className="w-4 h-4 md:w-5 md:h-5" />
                  최근 회차별 연번 포함 개수
                </CardTitle>
              </CardHeader>
              <CardContent>
                <div className="grid grid-cols-2 sm:grid-cols-4 md:flex md:flex-wrap gap-2 md:gap-2">
                  {Object.entries(stats.consecutiveOccurrences.byDraw)
                    .sort(([a], [b]) => parseInt(b) - parseInt(a))
                    .slice(0, 20)
                    .map(([draw, count]) => (
                      <div
                        key={draw}
                        className="flex items-center justify-between px-3 py-2 md:px-3 md:py-1.5 rounded-lg md:rounded-full bg-primary/5 border text-xs md:text-xs"
                      >
                        <span className="font-bold text-muted-foreground">
                          {draw}회
                        </span>
                        <span className="font-black text-primary">
                          {count}개
                        </span>
                      </div>
                    ))}
                </div>
              </CardContent>
            </Card>
          </div>
        </div>
      )}
    </div>
  );
}
