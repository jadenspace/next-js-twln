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
import { Grid, BarChart } from "lucide-react";
import { cn } from "@/shared/lib/utils";
import { PageHeader } from "@/shared/ui/page-header";
import { EmptyStateCard } from "@/shared/ui/empty-state-card";
import { ServiceUnavailableNotice } from "@/shared/components/service-unavailable-notice";

const NINE_RANGE_KEYS = Array.from(
  { length: 9 },
  (_, i) => `${i * 5 + 1}-${(i + 1) * 5}`,
);

export default function NineRangesStatsPage() {
  const [filters, setFilters] = useState<FilterValues | null>(null);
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

  const nineRanges = stats ? stats.nineRanges : {};
  const maxFreq = stats
    ? Math.max(0, ...NINE_RANGE_KEYS.map((key) => nineRanges[key] ?? 0))
    : 0;

  return (
    <div className="container mx-auto py-6 md:py-10 px-4 max-w-6xl">
      <PageHeader
        title="9구간 상세 분포 통계"
        description="45개 번호를 5개 단위의 9개 구간으로 나누어 더욱 정밀하게 데이터 흐름을 추적합니다."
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
          icon={Grid}
          title="9구간 데이터 대기 중"
          description="상세한 구간별 분포를 분석하려면 필터를 적용해 주세요."
        />
      ) : (
        <div className="space-y-8 animate-in fade-in duration-700">
          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2">
                <BarChart className="w-5 h-5 text-emerald-600" />
                9구간별 출현 비중
              </CardTitle>
            </CardHeader>
            <CardContent className="px-3 md:px-6">
              <div className="grid grid-cols-3 md:grid-cols-5 lg:grid-cols-9 gap-2 md:gap-4">
                {NINE_RANGE_KEYS.map((key) => {
                  const freq = nineRanges[key] ?? 0;
                  const ratio = maxFreq > 0 ? (freq / maxFreq) * 100 : 0;
                  const isMax = maxFreq > 0 && freq === maxFreq;
                  return (
                    <div key={key} className="flex flex-col items-center">
                      <div className="w-full aspect-[2/3] md:aspect-[1/2] bg-muted rounded-lg md:rounded-xl relative overflow-hidden mb-1.5 md:mb-3">
                        <div
                          className={cn(
                            "absolute bottom-0 w-full transition-all duration-1000",
                            isMax ? "bg-emerald-600" : "bg-emerald-400",
                          )}
                          style={{ height: `${ratio}%` }}
                        />
                        <div className="absolute inset-0 flex items-center justify-center font-black text-[10px] md:text-xs text-background mix-blend-difference">
                          {freq}회
                        </div>
                      </div>
                      <span className="text-[10px] md:text-xs font-bold text-muted-foreground">
                        {key}
                      </span>
                    </div>
                  );
                })}
              </div>
            </CardContent>
          </Card>

          <Card className="bg-emerald-50/20 border-emerald-100 dark:bg-emerald-950/20 dark:border-emerald-900">
            <CardContent className="pt-4 md:pt-6 px-4 md:px-6">
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4 md:gap-8 items-center">
                <div className="space-y-2 md:space-y-4">
                  <h4 className="text-base md:text-xl font-bold text-emerald-800 dark:text-emerald-300">
                    분석 인사이트
                  </h4>
                  <p className="text-xs md:text-sm text-emerald-700/80 dark:text-emerald-200/80 leading-relaxed">
                    일반적인 5구간(10단위) 분석보다 세밀한 9구간(각 5개 번호
                    동일 크기) 분석으로 선택한 기간의 번호대별 분포 편차를
                    확인할 수 있습니다. 각 구간은 모두 5개 번호로 구성되어 있어
                    이론적 기대 비중은 동일(11.1%)하며, 과거 분포는 다음 회차의
                    당첨 확률에 영향을 주지 않습니다.
                  </p>
                </div>
                <div className="flex justify-center">
                  <div className="grid grid-cols-3 gap-1.5 md:gap-2">
                    {NINE_RANGE_KEYS.map((key, idx) => {
                      const freq = nineRanges[key] ?? 0;
                      const isMax = maxFreq > 0 && freq === maxFreq;
                      return (
                        <div
                          key={key}
                          title={`${idx + 1}구 (${key}): ${freq}회`}
                          className={cn(
                            "w-12 h-12 md:w-14 md:h-14 rounded-lg border-2 flex flex-col items-center justify-center font-bold text-xs",
                            isMax
                              ? "bg-emerald-600 border-emerald-600 text-white"
                              : "border-emerald-200 dark:border-emerald-800 text-emerald-700 dark:text-emerald-300",
                          )}
                        >
                          <span>{idx + 1}구</span>
                          <span className="text-[9px] font-normal opacity-80">
                            {key}
                          </span>
                        </div>
                      );
                    })}
                  </div>
                </div>
              </div>
            </CardContent>
          </Card>
        </div>
      )}
    </div>
  );
}
