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
import { Card, CardContent, CardHeader, CardTitle } from "@/shared/ui/card";
import { Timer, AlertCircle } from "lucide-react";
import { cn } from "@/shared/lib/utils";
import { LotteryBall } from "@/shared/ui/lottery-ball";
import { PageHeader } from "@/shared/ui/page-header";
import { EmptyStateCard } from "@/shared/ui/empty-state-card";
import { ServiceUnavailableNotice } from "@/shared/components/service-unavailable-notice";

export default function MissingStatsPage() {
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

  const sortedMiss = stats
    ? Object.entries(stats.missCount).sort(([, a], [, b]) => b - a)
    : [];

  return (
    <div className="max-w-5xl mx-auto py-6 md:py-10 px-4 md:px-0">
      <PageHeader
        title="미출현 번호 분석"
        description="번호별로 몇 회차째 나오지 않았는지 보여줍니다. 오래 안 나온 번호가 나올 차례인 것은 아니며, 매 회차 모든 번호의 확률은 같습니다."
      />

      {isLatestError ? (
        <ServiceUnavailableNotice onRetry={() => refetchLatest()} />
      ) : latestDrawNo ? (
        <StatsFilter
          onApply={(v) => setFilters(v)}
          isPending={isLoading && !!filters}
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
          icon={Timer}
          title="미출현 데이터 대기 중"
          description="분석 범위를 설정하고 버튼을 눌러주세요."
        />
      ) : (
        <div className="space-y-8 animate-in slide-in-from-right-10 duration-500">
          <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
            <Card className="md:col-span-4 bg-primary/5 border-primary/10">
              <CardHeader className="pb-2">
                <CardTitle className="flex items-center gap-2">
                  <AlertCircle className="w-5 h-5 text-primary" />
                  장기 미출현 주의 번호 (주기 20회 이상)
                </CardTitle>
              </CardHeader>
              <CardContent>
                <div className="flex flex-wrap gap-3">
                  {sortedMiss
                    .filter(([, count]) => count >= 20)
                    .map(([num, count]) => (
                      <div
                        key={num}
                        className="flex items-center gap-2 bg-white dark:bg-muted p-2 px-3 rounded-lg border shadow-sm"
                      >
                        <LotteryBall
                          number={parseInt(num)}
                          className="w-8 h-8 text-xs"
                        />
                        <div className="text-xs">
                          <p className="font-black text-primary">{count}회</p>
                          <p className="text-muted-foreground">미출현</p>
                        </div>
                      </div>
                    ))}
                  {sortedMiss.filter(([, count]) => count >= 20).length ===
                    0 && (
                    <p className="text-sm text-muted-foreground italic">
                      현재 장기 미출현 번호가 없습니다.
                    </p>
                  )}
                </div>
              </CardContent>
            </Card>

            <div className="md:col-span-4 grid grid-cols-2 sm:grid-cols-3 md:grid-cols-5 lg:grid-cols-9 gap-3">
              {sortedMiss.map(([num, count]) => (
                <div
                  key={num}
                  className={cn(
                    "p-3 rounded-xl border flex flex-col items-center transition-all hover:scale-105 bg-card",
                    count >= 20
                      ? "border-primary shadow-sm"
                      : count >= 10
                        ? "border-primary/30"
                        : "border-border",
                  )}
                >
                  <LotteryBall number={parseInt(num)} className="mb-2" />
                  <span className="text-xs font-bold">{count}회</span>
                  <span className="text-[10px] text-muted-foreground">
                    연속 미출현
                  </span>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
