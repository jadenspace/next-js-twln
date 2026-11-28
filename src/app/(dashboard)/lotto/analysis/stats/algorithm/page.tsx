"use client";

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import {
  Brain,
  ChevronRight,
  Clock,
  Flame,
  Info,
  Link2,
  Snowflake,
} from "lucide-react";
import {
  useLatestDrawNo,
  useLottoNumberStats,
} from "@/features/lotto/hooks/use-lotto-query";
import {
  FilterValues,
  StatsFilter,
} from "@/features/lotto/components/stats-filter";
import { StatsErrorNotice } from "@/features/lotto/components/stats-error-notice";
import type { AdvancedStats } from "@/features/lotto/types";
import { LotteryBall } from "@/shared/ui/lottery-ball";
import { EmptyStateCard } from "@/shared/ui/empty-state-card";
import { ServiceUnavailableNotice } from "@/shared/components/service-unavailable-notice";
import { PageHeader } from "@/shared/ui/page-header";
import { Button } from "@/shared/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/shared/ui/card";

interface NumberFactorMetric {
  num: number;
  freq: number;
  freqZ: number;
  lag: number;
  avgCycle: number | null;
  delayGap: number | null;
  topPartner: number | null;
  topPartnerCount: number;
  affinityAvg: number;
}

function computeFactorMetrics(
  stats: AdvancedStats | null,
): NumberFactorMetric[] {
  if (!stats) return [];

  const freqs = Array.from(
    { length: 45 },
    (_, i) => stats.frequency[i + 1] ?? 0,
  );
  const meanFreq = freqs.reduce((a, b) => a + b, 0) / 45;
  const variance = freqs.reduce((acc, f) => acc + (f - meanFreq) ** 2, 0) / 45;
  const stdFreq = Math.sqrt(variance);

  // 번호별 파트너 출현 횟수 집계
  const partnerMap: Record<number, { partner: number; count: number }[]> = {};
  for (let i = 1; i <= 45; i++) partnerMap[i] = [];

  for (const [pairKey, count] of Object.entries(stats.compatibility.pairs)) {
    const parts = pairKey.split(",").map(Number);
    if (
      parts.length !== 2 ||
      !Number.isFinite(parts[0]) ||
      !Number.isFinite(parts[1])
    ) {
      continue;
    }
    const [a, b] = parts;
    if (partnerMap[a]) partnerMap[a].push({ partner: b, count });
    if (partnerMap[b]) partnerMap[b].push({ partner: a, count });
  }

  return Array.from({ length: 45 }, (_, idx) => {
    const num = idx + 1;
    const freq = stats.frequency[num] ?? 0;
    const freqZ = stdFreq > 0 ? (freq - meanFreq) / stdFreq : 0;
    const lag = stats.regression.lastCycles[num] ?? 0;
    const rawAvg = stats.regression.averageCycles[num];
    const avgCycle =
      typeof rawAvg === "number" && Number.isFinite(rawAvg) && rawAvg > 0
        ? rawAvg
        : null;
    const delayGap = avgCycle !== null ? lag - avgCycle : null;

    const sortedPartners = (partnerMap[num] ?? []).sort(
      (x, y) => y.count - x.count,
    );
    const topFive = sortedPartners.slice(0, 5);
    const affinityAvg =
      topFive.length > 0
        ? topFive.reduce((s, p) => s + p.count, 0) / topFive.length
        : 0;

    return {
      num,
      freq,
      freqZ,
      lag,
      avgCycle,
      delayGap,
      topPartner: sortedPartners[0]?.partner ?? null,
      topPartnerCount: sortedPartners[0]?.count ?? 0,
      affinityAvg,
    };
  });
}

export default function AlgorithmStatsPage() {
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

  const stats = statsData?.data ?? null;

  const hasExplicitRange =
    filters?.startDraw !== undefined && filters?.endDraw !== undefined;
  const rangeLabel = hasExplicitRange
    ? `${filters!.startDraw}회 ~ ${filters!.endDraw}회`
    : filters?.limit
      ? `최근 ${filters.limit}회`
      : "-";
  const totalDrawsLabel = hasExplicitRange
    ? `${filters!.endDraw! - filters!.startDraw! + 1}회`
    : filters?.limit
      ? `${filters.limit}회`
      : "-";

  const metrics = useMemo(() => computeFactorMetrics(stats), [stats]);

  const hotNumbers = useMemo(
    () => [...metrics].sort((a, b) => b.freqZ - a.freqZ).slice(0, 10),
    [metrics],
  );
  const coldNumbers = useMemo(
    () => [...metrics].sort((a, b) => a.freqZ - b.freqZ).slice(0, 10),
    [metrics],
  );
  const overdueNumbers = useMemo(
    () =>
      metrics
        .filter((m) => m.delayGap !== null && m.delayGap > 0)
        .sort((a, b) => (b.delayGap ?? 0) - (a.delayGap ?? 0))
        .slice(0, 10),
    [metrics],
  );
  const affinityNumbers = useMemo(
    () =>
      [...metrics].sort((a, b) => b.affinityAvg - a.affinityAvg).slice(0, 10),
    [metrics],
  );

  return (
    <div className="container mx-auto max-w-6xl px-4 py-6 md:py-10">
      <PageHeader
        title="알고리즘 다중 지표 분석"
        description="출현 빈도 Z-score, 평균 주기 대비 지연도, 동반 출현 결속력을 한 번에 비교해 구간별 통계 성향을 진단합니다."
      />

      {isLatestError ? (
        <ServiceUnavailableNotice onRetry={() => refetchLatest()} />
      ) : latestDrawNo ? (
        <StatsFilter
          onApply={(value) => {
            setFilters(value);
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
        <div className="mb-8 h-[100px] animate-pulse rounded-lg bg-muted/20" />
      )}

      {isError ? (
        <StatsErrorNotice error={error} onRetry={() => refetch()} />
      ) : !stats || !filters ? (
        <EmptyStateCard
          icon={Brain}
          title="알고리즘 다중 지표 분석 대기 중"
          description="회차 범위를 선택하고 적용하면 빈도 Z-score, 주기 지연도, 동반 결속력 4대 지표를 산출합니다."
        />
      ) : (
        <div className="space-y-8 animate-in zoom-in-95 duration-700">
          <div className="flex items-start gap-3 rounded-2xl border border-blue-200 bg-blue-50/70 dark:border-blue-900 dark:bg-blue-950/30 px-4 py-3 text-sm text-blue-900 dark:text-blue-200 shadow-sm">
            <Info className="mt-0.5 h-4 w-4 shrink-0" />
            <p>
              아래 4대 지표(빈도 표준점수 Z-score, 주기 초과 지연도, 동반 출현
              결속력)는 선택한 과거 구간 내 분포를 다각도로 요약한 참고
              통계입니다. 매 회차 추첨은 독립 시행이며 과거 편차가 당첨 확률을
              높이지 않습니다.
            </p>
          </div>

          <Card className="border-blue-200 bg-blue-50/30 dark:border-blue-900 dark:bg-blue-950/20">
            <CardHeader>
              <CardTitle className="flex items-center gap-2 text-blue-700 dark:text-blue-300">
                <Info className="h-5 w-5" />
                현재 분석 기준
              </CardTitle>
              <CardDescription>
                아래 결과는 현재 적용한 회차 범위 기준으로 계산됩니다.
              </CardDescription>
            </CardHeader>
            <CardContent className="grid gap-3 md:grid-cols-3">
              <InfoItem label="분석 회차 범위" value={rangeLabel} />
              <InfoItem label="총 회차 수" value={totalDrawsLabel} />
              <InfoItem
                label="보너스 포함"
                value={filters.includeBonus ? "포함" : "미포함"}
              />
            </CardContent>
          </Card>

          <div className="grid grid-cols-1 gap-6 md:grid-cols-2">
            {/* 1. 핫 번호 (빈도 Z-score 상위) */}
            <Card className="border-orange-200 bg-orange-50/20 dark:border-orange-900 dark:bg-orange-950/20">
              <CardHeader>
                <CardTitle className="flex items-center gap-2 text-orange-600 dark:text-orange-400">
                  <Flame className="h-5 w-5 fill-current" />핫 번호 (빈도
                  Z-score 상위 10)
                </CardTitle>
                <CardDescription>
                  구간 평균 대비 표준편차(Z)가 가장 높은 출현 강세 번호입니다.
                </CardDescription>
              </CardHeader>
              <CardContent>
                <div className="grid grid-cols-2 gap-3 sm:grid-cols-5">
                  {hotNumbers.map((item) => (
                    <div
                      key={item.num}
                      className="flex flex-col items-center rounded-xl border border-orange-100 dark:border-orange-900 bg-background p-2.5 shadow-sm"
                    >
                      <LotteryBall number={item.num} className="mb-1.5" />
                      <span className="text-xs font-bold text-orange-600">
                        {item.freq}회
                      </span>
                      <span className="text-[10px] text-muted-foreground">
                        Z {item.freqZ >= 0 ? "+" : ""}
                        {item.freqZ.toFixed(2)}
                      </span>
                    </div>
                  ))}
                </div>
              </CardContent>
            </Card>

            {/* 2. 콜드 번호 (빈도 Z-score 하위) */}
            <Card className="border-cyan-200 bg-cyan-50/20 dark:border-cyan-900 dark:bg-cyan-950/20">
              <CardHeader>
                <CardTitle className="flex items-center gap-2 text-cyan-600 dark:text-cyan-400">
                  <Snowflake className="h-5 w-5" />
                  콜드 번호 (빈도 Z-score 하위 10)
                </CardTitle>
                <CardDescription>
                  구간 평균 대비 표준편차(Z)가 가장 낮은 저출현 번호입니다.
                </CardDescription>
              </CardHeader>
              <CardContent>
                <div className="grid grid-cols-2 gap-3 sm:grid-cols-5">
                  {coldNumbers.map((item) => (
                    <div
                      key={item.num}
                      className="flex flex-col items-center rounded-xl border border-cyan-100 dark:border-cyan-900 bg-background p-2.5 shadow-sm"
                    >
                      <LotteryBall number={item.num} className="mb-1.5" />
                      <span className="text-xs font-bold text-cyan-600">
                        {item.freq}회
                      </span>
                      <span className="text-[10px] text-muted-foreground">
                        Z {item.freqZ >= 0 ? "+" : ""}
                        {item.freqZ.toFixed(2)}
                      </span>
                    </div>
                  ))}
                </div>
              </CardContent>
            </Card>

            {/* 3. 주기 지연 상위 (평균 주기 대비 초과 미출현) */}
            <Card className="border-amber-200 bg-amber-50/20 dark:border-amber-900 dark:bg-amber-950/20">
              <CardHeader>
                <CardTitle className="flex items-center gap-2 text-amber-700 dark:text-amber-400">
                  <Clock className="h-5 w-5" />
                  주기 지연 상위 (평균 주기 초과 Top 10)
                </CardTitle>
                <CardDescription>
                  2회 이상 출현한 번호 중 현재 미출현 회차가 평균 주기를 가장
                  크게 초과한 번호입니다.
                </CardDescription>
              </CardHeader>
              <CardContent>
                {overdueNumbers.length === 0 ? (
                  <p className="text-xs text-muted-foreground py-6 text-center">
                    현재 구간에서 평균 주기를 초과한 번호가 없습니다.
                  </p>
                ) : (
                  <div className="grid grid-cols-2 gap-3 sm:grid-cols-5">
                    {overdueNumbers.map((item) => (
                      <div
                        key={item.num}
                        className="flex flex-col items-center rounded-xl border border-amber-100 dark:border-amber-900 bg-background p-2.5 shadow-sm"
                      >
                        <LotteryBall number={item.num} className="mb-1.5" />
                        <span className="text-xs font-bold text-amber-700 dark:text-amber-400">
                          +{item.delayGap?.toFixed(1)}회
                        </span>
                        <span className="text-[10px] text-muted-foreground">
                          {item.lag} / {item.avgCycle?.toFixed(1)}
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </CardContent>
            </Card>

            {/* 4. 동반 결속력 상위 */}
            <Card className="border-violet-200 bg-violet-50/20 dark:border-violet-900 dark:bg-violet-950/20">
              <CardHeader>
                <CardTitle className="flex items-center gap-2 text-violet-700 dark:text-violet-400">
                  <Link2 className="h-5 w-5" />
                  동반 결속력 상위 (Top 5 파트너 평균)
                </CardTitle>
                <CardDescription>
                  상위 5개 파트너와 함께 출현한 평균 횟수가 가장 높은 번호와
                  최강 파트너입니다.
                </CardDescription>
              </CardHeader>
              <CardContent>
                <div className="grid grid-cols-2 gap-3 sm:grid-cols-5">
                  {affinityNumbers.map((item) => (
                    <div
                      key={item.num}
                      className="flex flex-col items-center rounded-xl border border-violet-100 dark:border-violet-900 bg-background p-2.5 shadow-sm"
                    >
                      <LotteryBall number={item.num} className="mb-1.5" />
                      <span className="text-xs font-bold text-violet-700 dark:text-violet-400">
                        평균 {item.affinityAvg.toFixed(1)}회
                      </span>
                      <span className="text-[10px] text-muted-foreground">
                        {item.topPartner
                          ? `최강 ${item.topPartner}번(${item.topPartnerCount})`
                          : "-"}
                      </span>
                    </div>
                  ))}
                </div>
              </CardContent>
            </Card>

            <Card className="md:col-span-2">
              <CardHeader>
                <CardTitle className="flex items-center gap-2">
                  <Info className="h-5 w-5 text-blue-600" />
                  다음 단계
                </CardTitle>
                <CardDescription>
                  확인한 지표 흐름을 바탕으로 패턴 조합 생성기에서 고정수·제외수
                  및 세부 필터를 적용해 보세요.
                </CardDescription>
              </CardHeader>
              <CardContent>
                <div className="rounded-xl border bg-muted/20 p-4">
                  <p className="text-sm font-medium text-foreground">
                    패턴 조합 생성기로 이어서 이동
                  </p>
                  <p className="mt-2 text-xs text-muted-foreground">
                    핫·콜드·지연 번호 흐름을 실제 번호 조합 조건에 바로 연결할
                    수 있습니다.
                  </p>
                  <Button
                    asChild
                    variant="outline"
                    className="mt-3 w-full justify-between md:w-auto"
                  >
                    <Link href="/lotto/generate/manual-pattern">
                      패턴 조합 생성기로 이동
                      <ChevronRight className="h-4 w-4" />
                    </Link>
                  </Button>
                </div>
              </CardContent>
            </Card>
          </div>
        </div>
      )}
    </div>
  );
}

function InfoItem({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-xl border bg-background px-4 py-3">
      <p className="text-xs text-muted-foreground">{label}</p>
      <p className="mt-2 text-lg font-semibold">{value}</p>
    </div>
  );
}
