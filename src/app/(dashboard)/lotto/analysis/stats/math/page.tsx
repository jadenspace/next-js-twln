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
import { Calculator, PieChart, Info, HelpCircle } from "lucide-react";
import { PageHeader } from "@/shared/ui/page-header";
import { EmptyStateCard } from "@/shared/ui/empty-state-card";
import { ServiceUnavailableNotice } from "@/shared/components/service-unavailable-notice";

// 1~45 중 소수 14개(31.1%), 3의 배수 15개(33.3%), 합성수 30개(66.7%), 1은 1개(2.2%)
const THEORETICAL_PRIME_PCT = (14 / 45) * 100;
const THEORETICAL_MULT3_PCT = (15 / 45) * 100;
const THEORETICAL_COMPOSITE_PCT = (30 / 45) * 100;

export default function MathPropertyStatsPage() {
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

  // 전체 출현 공 수(1 포함)를 분모로 삼아 3의 배수 중복 집계를 방지한다.
  const totalBalls = stats
    ? Object.values(stats.frequency).reduce((sum, count) => sum + count, 0)
    : 0;
  const numberOneCount = stats ? stats.frequency[1] || 0 : 0;
  const primePercent =
    stats && totalBalls > 0
      ? (stats.mathProperty.primes / totalBalls) * 100
      : 0;
  const mult3Percent =
    stats && totalBalls > 0
      ? (stats.mathProperty.multiplesOf3 / totalBalls) * 100
      : 0;
  const compositePercent =
    stats && totalBalls > 0
      ? (stats.mathProperty.composites / totalBalls) * 100
      : 0;

  return (
    <div className="container mx-auto py-6 md:py-10 px-4 max-w-6xl">
      <PageHeader
        title="수학적 성질 분석"
        description="소수(Prime), 합성수, 3의 배수 등 번호가 가진 수학적 특징과 이론 비중 대비 실제 출현율을 비교합니다."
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
          icon={Calculator}
          title="수학 통계 데이터 대기 중"
          description="알고리즘 기반의 수치 데이터를 보려면 분석을 눌러주세요."
        />
      ) : (
        <div className="space-y-8 animate-in fade-in duration-700">
          <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
            <Card className="bg-cyan-50/20 border-cyan-100 dark:bg-cyan-950/20 dark:border-cyan-900">
              <CardHeader className="pb-2">
                <CardTitle className="text-cyan-700 dark:text-cyan-300 flex items-center gap-2">
                  <HelpCircle className="w-5 h-5" />
                  소수(Prime Number) 비중
                </CardTitle>
                <CardDescription>
                  1과 자기 자신만으로 나누어지는 수 (14개)
                </CardDescription>
              </CardHeader>
              <CardContent className="flex flex-col items-center py-6">
                <div className="text-5xl md:text-6xl font-black text-cyan-600 mb-2">
                  {primePercent.toFixed(1)}%
                </div>
                <p className="text-sm font-bold text-foreground">
                  {stats.mathProperty.primes.toLocaleString()}회 /{" "}
                  {totalBalls.toLocaleString()}개
                </p>
                <p className="text-xs text-muted-foreground mt-1">
                  이론 비중 {THEORETICAL_PRIME_PCT.toFixed(1)}% (14/45)
                </p>
              </CardContent>
            </Card>

            <Card className="bg-blue-50/20 border-blue-100 dark:bg-blue-950/20 dark:border-blue-900">
              <CardHeader className="pb-2">
                <CardTitle className="text-blue-700 dark:text-blue-300 flex items-center gap-2">
                  <PieChart className="w-5 h-5" />
                  3의 배수 비중 (별도 지표)
                </CardTitle>
                <CardDescription>
                  3, 6, 9... 등 3으로 나누어지는 수 (15개 · 소수/합성수와 중복)
                </CardDescription>
              </CardHeader>
              <CardContent className="flex flex-col items-center py-6">
                <div className="text-5xl md:text-6xl font-black text-blue-600 mb-2">
                  {mult3Percent.toFixed(1)}%
                </div>
                <p className="text-sm font-bold text-foreground">
                  {stats.mathProperty.multiplesOf3.toLocaleString()}회 /{" "}
                  {totalBalls.toLocaleString()}개
                </p>
                <p className="text-xs text-muted-foreground mt-1">
                  이론 비중 {THEORETICAL_MULT3_PCT.toFixed(1)}% (15/45)
                </p>
              </CardContent>
            </Card>

            <Card className="bg-slate-50 border-slate-200 dark:bg-slate-900/40 dark:border-slate-800">
              <CardHeader className="pb-2">
                <CardTitle className="text-slate-700 dark:text-slate-200">
                  합성수 비중
                </CardTitle>
                <CardDescription>
                  약수가 3개 이상인 수 (30개 · 1 제외)
                </CardDescription>
              </CardHeader>
              <CardContent className="flex flex-col items-center py-6">
                <div className="text-5xl md:text-6xl font-black text-slate-600 dark:text-slate-300 mb-2">
                  {compositePercent.toFixed(1)}%
                </div>
                <p className="text-sm font-bold text-foreground">
                  {stats.mathProperty.composites.toLocaleString()}회 /{" "}
                  {totalBalls.toLocaleString()}개
                </p>
                <p className="text-xs text-muted-foreground mt-1">
                  이론 비중 {THEORETICAL_COMPOSITE_PCT.toFixed(1)}% (30/45)
                </p>
              </CardContent>
            </Card>

            <Card className="md:col-span-3">
              <CardHeader>
                <CardTitle>수학적 균형 가이드</CardTitle>
              </CardHeader>
              <CardContent>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-8">
                  <div className="space-y-3">
                    <p className="text-sm leading-relaxed">
                      1~45 번호는 <b>소수 14개(31.1%)</b>,{" "}
                      <b>합성수 30개(66.7%)</b>, 그리고 소수도 합성수도 아닌{" "}
                      <b>단위수 1(2.2%, 현재 구간 {numberOneCount}회 출현)</b>로
                      완전 분할됩니다. 6개 당첨번호 기준 평균 소수 개수는 약
                      1.87개입니다.
                    </p>
                    <div className="flex items-start gap-3 p-4 bg-muted/50 rounded-xl">
                      <Info className="w-5 h-5 text-cyan-600 shrink-0" />
                      <p className="text-xs text-muted-foreground">
                        소수(14개): 2, 3, 5, 7, 11, 13, 17, 19, 23, 29, 31, 37,
                        41, 43
                      </p>
                    </div>
                  </div>
                  <div className="space-y-3">
                    <p className="text-sm leading-relaxed">
                      <b>3의 배수(15개)</b>는 소수(3) 및 합성수(6, 9, 12...)와
                      겹치는 독립 성질이므로 전체 출현 공 수(
                      {totalBalls.toLocaleString()}개) 대비 비율로 별도
                      산출합니다. 과거 수학적 분포 편차는 참고 지표이며 다음
                      회차 확률을 변경하지 않습니다.
                    </p>
                  </div>
                </div>
              </CardContent>
            </Card>
          </div>
        </div>
      )}
    </div>
  );
}
