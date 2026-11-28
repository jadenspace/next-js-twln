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
import {
  Card,
  CardContent,
  CardHeader,
  CardTitle,
  CardDescription,
} from "@/shared/ui/card";
import { Hash, BarChart3, Info } from "lucide-react";
import { cn } from "@/shared/lib/utils";
import { PageHeader } from "@/shared/ui/page-header";
import { EmptyStateCard } from "@/shared/ui/empty-state-card";
import { ServiceUnavailableNotice } from "@/shared/components/service-unavailable-notice";

// 1~45 중 끝수 1~5는 각 5개 번호, 끝수 0·6~9는 각 4개 번호가 존재한다.
function getDigitPoolSize(digit: number): number {
  return digit >= 1 && digit <= 5 ? 5 : 4;
}

export default function EndingDigitStatsPage() {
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

  const endingDigits = stats ? stats.endingDigit : {};
  const totalHits = Object.values(endingDigits).reduce(
    (sum, v) => sum + (v || 0),
    0,
  );

  // 번호 개수(5개 vs 4개) 차이를 보정한 공정 비교 지표 산출
  const digitRows = Array.from({ length: 10 }, (_, digit) => {
    const freq = endingDigits[digit] || 0;
    const poolSize = getDigitPoolSize(digit);
    const expected = totalHits * (poolSize / 45);
    const perNumberAvg = freq / poolSize;
    const deviationPct =
      expected > 0 ? ((freq - expected) / expected) * 100 : 0;
    return { digit, freq, poolSize, expected, perNumberAvg, deviationPct };
  });

  const maxPerNumberAvg =
    digitRows.length > 0
      ? Math.max(0, ...digitRows.map((row) => row.perNumberAvg))
      : 0;

  const topByNormalized =
    totalHits > 0
      ? [...digitRows].sort((a, b) => b.deviationPct - a.deviationPct)[0]
      : null;

  const topByRaw =
    totalHits > 0 ? [...digitRows].sort((a, b) => b.freq - a.freq)[0] : null;

  return (
    <div className="container mx-auto py-6 md:py-10 px-4 max-w-6xl">
      <PageHeader
        title="끝수 분석 통계"
        description="당첨 번호의 일의 자리(0~9) 분포를 번호 개수(4개 vs 5개) 차이까지 보정해 공정하게 비교합니다."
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
          icon={Hash}
          title="끝수 데이터 대기 중"
          description="일의 자리 패턴을 분석하려면 버튼을 눌러주세요."
        />
      ) : (
        <div className="space-y-8 animate-in slide-in-from-bottom-10 duration-700">
          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2">
                <BarChart3 className="w-5 h-5 text-emerald-600" />
                끝수별 출현 빈도 및 번호당 평균 (0~9)
              </CardTitle>
              <CardDescription>
                막대 높이는 1~5(5개 번호)와 0·6~9(4개 번호)의 구조적 차이를
                보정한 <b>번호당 평균 출현 횟수</b> 기준이며, 상단에 총 출현
                횟수와 기대 대비 편차(%)를 함께 표기합니다.
              </CardDescription>
            </CardHeader>
            <CardContent className="px-3 md:px-6">
              <div className="h-[260px] md:h-[310px] w-full flex items-end gap-1 md:gap-3 pt-8 md:pt-10">
                {digitRows.map((row) => {
                  const height =
                    maxPerNumberAvg > 0
                      ? (row.perNumberAvg / maxPerNumberAvg) * 100
                      : 0;
                  const isTopNormalized =
                    topByNormalized !== null &&
                    row.digit === topByNormalized.digit;
                  return (
                    <div
                      key={row.digit}
                      className="flex-1 min-w-0 flex flex-col items-center group relative h-full justify-end"
                      title={`끝수 ${row.digit} (${row.poolSize}개 번호): 총 ${row.freq}회 · 번호당 ${row.perNumberAvg.toFixed(1)}회 · 기대치 대비 ${row.deviationPct >= 0 ? "+" : ""}${row.deviationPct.toFixed(1)}%`}
                    >
                      <span className="text-[10px] md:text-xs font-bold text-emerald-600">
                        {row.freq}
                      </span>
                      <span
                        className={cn(
                          "text-[9px] mb-1 font-medium",
                          row.deviationPct >= 0
                            ? "text-rose-500"
                            : "text-sky-500",
                        )}
                      >
                        {row.deviationPct >= 0 ? "+" : ""}
                        {row.deviationPct.toFixed(1)}%
                      </span>
                      <div
                        className={cn(
                          "w-full rounded-t-md md:rounded-t-lg transition-all duration-700 bg-emerald-400 group-hover:bg-emerald-500 shadow-sm",
                          isTopNormalized && "bg-emerald-600 shadow-lg",
                        )}
                        style={{ height: `${height}%` }}
                      />
                      <div className="w-full text-center py-1.5 md:py-2 bg-muted/30 rounded-b-md md:rounded-b-lg mt-0.5 md:mt-1 font-black text-xs md:text-sm">
                        {row.digit}
                        <span className="block text-[9px] font-normal text-muted-foreground">
                          ({row.poolSize}개)
                        </span>
                      </div>
                    </div>
                  );
                })}
              </div>
            </CardContent>
          </Card>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
            <Card>
              <CardHeader>
                <CardTitle>공정 비교 가이드</CardTitle>
              </CardHeader>
              <CardContent className="space-y-4 text-sm">
                <p>
                  로또 1~45에서 끝수 <b>1~5는 각 5개 번호</b>(예: 1, 11, 21, 31,
                  41)가 속하지만 끝수 <b>0·6~9는 각 4개 번호</b>(예: 10, 20, 30,
                  40)뿐입니다. 단순 합계만 비교하면 1~5 끝수가 구조적으로 25% 더
                  많이 나올 수밖에 없습니다.
                </p>
                <div className="p-4 bg-muted rounded-xl flex gap-3">
                  <Info className="w-5 h-5 text-primary shrink-0" />
                  <p className="text-xs leading-relaxed">
                    위 차트는 각 끝수에 속한 번호 개수로 나눈{" "}
                    <b>기대 대비 편차(%)</b>를 기준으로 강세 끝수를 표시합니다.
                    모든 추첨은 독립 시행이므로 과거 편차는 참고용으로만 활용해
                    주세요.
                  </p>
                </div>
              </CardContent>
            </Card>

            <Card className="bg-emerald-50/30 border-emerald-100 dark:bg-emerald-950/20 dark:border-emerald-900">
              <CardHeader>
                <CardTitle className="text-emerald-800 dark:text-emerald-300">
                  최빈 끝수 리포트
                </CardTitle>
              </CardHeader>
              <CardContent className="space-y-3">
                <div className="flex items-center justify-between p-4 bg-background rounded-2xl border border-emerald-100 dark:border-emerald-900 shadow-sm">
                  <div>
                    <span className="text-[10px] font-bold text-muted-foreground uppercase">
                      기대치 대비 최강 끝수 (보정 기준)
                    </span>
                    <h4 className="text-3xl md:text-4xl font-black text-emerald-600">
                      {topByNormalized ? `끝수 ${topByNormalized.digit}` : "-"}
                    </h4>
                  </div>
                  <div className="text-right">
                    <span className="text-[10px] font-bold text-muted-foreground uppercase">
                      기대 대비 편차
                    </span>
                    <h4 className="text-2xl md:text-3xl font-black text-emerald-600">
                      {topByNormalized
                        ? `${topByNormalized.deviationPct >= 0 ? "+" : ""}${topByNormalized.deviationPct.toFixed(1)}%`
                        : "-"}
                    </h4>
                    {topByNormalized && (
                      <p className="text-[11px] text-muted-foreground">
                        총 {topByNormalized.freq}회 (번호당{" "}
                        {topByNormalized.perNumberAvg.toFixed(1)}회)
                      </p>
                    )}
                  </div>
                </div>
                {topByRaw && (
                  <p className="text-xs text-muted-foreground px-1">
                    단순 누적 최다 끝수: <b>끝수 {topByRaw.digit}</b> (
                    {topByRaw.freq}회, 포함 번호 {topByRaw.poolSize}개)
                  </p>
                )}
              </CardContent>
            </Card>
          </div>
        </div>
      )}
    </div>
  );
}
