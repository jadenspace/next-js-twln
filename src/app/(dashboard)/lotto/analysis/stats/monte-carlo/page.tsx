"use client";

import { useState, useEffect, useRef } from "react";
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
import { Button } from "@/shared/ui/button";
import { Play, Zap, Info, Loader2 } from "lucide-react";
import { cn } from "@/shared/lib/utils";
import { LotteryBall } from "@/shared/ui/lottery-ball";
import { PageHeader } from "@/shared/ui/page-header";
import { EmptyStateCard } from "@/shared/ui/empty-state-card";
import { ServiceUnavailableNotice } from "@/shared/components/service-unavailable-notice";

type SimulationModel = "frequency" | "markov" | "uniform";

const TOTAL_TRIALS = 10000;
const CHUNK_SIZE = 2000;
const UNIFORM_EXPECTED_HITS = (TOTAL_TRIALS * 6) / 45; // 1333.33회

const MODEL_META: Record<
  SimulationModel,
  { label: string; description: string }
> = {
  frequency: {
    label: "출현 빈도 가중",
    description: "선택 구간의 과거 출현 빈도에 비례하는 확률 분포로 추첨",
  },
  markov: {
    label: "마르코프 전이 가중",
    description: "직전 회차 출현 번호들의 전이 행렬 가중치를 합산해 추첨",
  },
  uniform: {
    label: "균등 기준선 (1/45)",
    description: "실제 로또와 동일한 완전 균등 무작위 추첨 (비교 대조군)",
  },
};

function buildWeightArray(
  stats: AdvancedStats,
  model: SimulationModel,
): number[] {
  const weights = new Array<number>(45).fill(0);

  if (model === "uniform") {
    return weights.fill(1);
  }

  if (model === "markov") {
    // 최근 출현 번호(missCount === 0)에서 다음 회차로 이어진 전이 빈도를 합산
    const seedNumbers = Object.entries(stats.missCount)
      .filter(([, miss]) => miss === 0)
      .map(([num]) => Number(num));

    let totalMarkovWeight = 0;
    for (const seed of seedNumbers) {
      const row = stats.markov.transitionMatrix[seed];
      if (!row) continue;
      for (let i = 1; i <= 45; i++) {
        const w = row[i] || 0;
        weights[i - 1] += w;
        totalMarkovWeight += w;
      }
    }

    // 전이 표본이 부족하면(예: 단일 회차 조회) 빈도 가중치로 자연 폴백
    if (totalMarkovWeight > 0) {
      // 모든 번호가 0이 되지 않도록 최소 라플라스 스무딩(+0.25) 적용
      return weights.map((w) => w + 0.25);
    }
  }

  for (let i = 1; i <= 45; i++) {
    weights[i - 1] = stats.frequency[i] || 0;
  }
  return weights;
}

export default function MonteCarloStatsPage() {
  const [filters, setFilters] = useState<FilterValues | null>(null);
  const [hasRequested, setHasRequested] = useState(false);
  const [model, setModel] = useState<SimulationModel>("frequency");
  const [simResults, setSimResults] = useState<Record<number, number> | null>(
    null,
  );
  const [isSimulating, setIsSimulating] = useState(false);
  const [progress, setProgress] = useState(0);
  const [simulationError, setSimulationError] = useState<string | null>(null);
  const rafIdRef = useRef<number | null>(null);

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

  useEffect(() => {
    setSimResults(null);
    setSimulationError(null);
    setProgress(0);
  }, [filters, model]);

  useEffect(() => {
    return () => {
      if (rafIdRef.current !== null) {
        cancelAnimationFrame(rafIdRef.current);
      }
    };
  }, []);

  const stats = statsData?.data || null;

  const runSimulation = () => {
    if (!stats) return;
    if (rafIdRef.current !== null) {
      cancelAnimationFrame(rafIdRef.current);
    }

    const weights = buildWeightArray(stats, model);
    const cumulativeWeights: number[] = [];
    let runningTotal = 0;
    let drawableCount = 0;
    for (let i = 0; i < 45; i++) {
      if (weights[i] > 0) drawableCount++;
      runningTotal += weights[i];
      cumulativeWeights.push(runningTotal);
    }

    if (runningTotal <= 0 || drawableCount < 6) {
      setSimulationError(
        "선택한 구간에 시뮬레이션할 당첨 데이터가 충분하지 않습니다. 분석 범위를 넓혀 주세요.",
      );
      setIsSimulating(false);
      return;
    }

    setSimulationError(null);
    setIsSimulating(true);
    setProgress(0);

    const results: Record<number, number> = {};
    for (let i = 1; i <= 45; i++) results[i] = 0;

    const pickNumber = () => {
      const target = Math.random() * runningTotal;
      // 이진 탐색으로 O(log 45) 선택
      let lo = 0;
      let hi = 44;
      while (lo < hi) {
        const mid = (lo + hi) >>> 1;
        if (target < cumulativeWeights[mid]) {
          hi = mid;
        } else {
          lo = mid + 1;
        }
      }
      return lo + 1;
    };

    let completed = 0;

    // 인위적 1초 지연 없이 requestAnimationFrame 청크로 부드럽게 연산
    const runChunk = () => {
      const end = Math.min(completed + CHUNK_SIZE, TOTAL_TRIALS);
      for (let t = completed; t < end; t++) {
        const selected = new Set<number>();
        while (selected.size < 6) {
          selected.add(pickNumber());
        }
        selected.forEach((n) => results[n]++);
      }
      completed = end;
      setProgress(Math.round((completed / TOTAL_TRIALS) * 100));

      if (completed < TOTAL_TRIALS) {
        rafIdRef.current = requestAnimationFrame(runChunk);
      } else {
        rafIdRef.current = null;
        setSimResults(results);
        setIsSimulating(false);
      }
    };

    rafIdRef.current = requestAnimationFrame(runChunk);
  };

  const sortedResults = simResults
    ? Object.entries(simResults)
        .sort(([, a], [, b]) => b - a)
        .slice(0, 10)
    : [];

  return (
    <div className="container mx-auto py-6 md:py-10 px-4 max-w-6xl">
      <PageHeader
        title="몬테카를로 시뮬레이션"
        description="출현 빈도, 마르코프 전이 행렬, 균등 기준선(1/45) 중 원하는 확률 모형으로 10,000회 가상 추첨을 수행해 분포 차이를 비교합니다."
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
          icon={Zap}
          title="시뮬레이션 데이터 대기 중"
          description="시뮬레이션의 기초가 될 통계 학습 데이터를 먼저 불러와주세요."
        />
      ) : (
        <div className="space-y-8 animate-in fade-in duration-700">
          <Card className="bg-amber-50/20 dark:bg-amber-950/20 border-amber-200 dark:border-amber-800">
            <CardHeader className="flex flex-col md:flex-row md:items-center md:justify-between gap-4">
              <div>
                <CardTitle className="text-amber-700 dark:text-amber-400 text-base md:text-lg">
                  추첨 시뮬레이터 가동
                </CardTitle>
                <CardDescription className="text-xs md:text-sm">
                  학습된{" "}
                  {Object.values(stats.frequency)
                    .reduce((a, b) => a + b, 0)
                    .toLocaleString()}
                  개의 당첨 데이터를 기반으로 선택한 모형에 따라 10,000회
                  시뮬레이션을 수행합니다.
                </CardDescription>
              </div>
              <Button
                size="default"
                className="w-full md:w-auto bg-amber-600 hover:bg-amber-700 gap-2 shadow-lg transition-all font-bold text-sm md:text-base"
                onClick={runSimulation}
                disabled={isSimulating}
              >
                {isSimulating ? (
                  <>
                    <Loader2 className="w-4 h-4 md:w-5 md:h-5 animate-spin" />
                    연산 중 ({progress}%)
                  </>
                ) : (
                  <>
                    <Play className="w-4 h-4 md:w-5 md:h-5 fill-current" />
                    10,000회 시뮬레이션 시작
                  </>
                )}
              </Button>
            </CardHeader>
            <CardContent className="space-y-5">
              {/* 모형 선택 탭 */}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                {(Object.keys(MODEL_META) as SimulationModel[]).map((key) => (
                  <button
                    key={key}
                    type="button"
                    disabled={isSimulating}
                    onClick={() => setModel(key)}
                    className={cn(
                      "rounded-xl border p-3 text-left transition-all",
                      model === key
                        ? "border-amber-500 bg-amber-500/10 ring-1 ring-amber-500"
                        : "border-border bg-background/70 hover:bg-background",
                    )}
                  >
                    <p className="text-xs font-bold text-foreground">
                      {MODEL_META[key].label}
                    </p>
                    <p className="mt-1 text-[11px] text-muted-foreground leading-snug">
                      {MODEL_META[key].description}
                    </p>
                  </button>
                ))}
              </div>

              {simulationError && (
                <p className="rounded-md border border-destructive/40 bg-destructive/10 px-3 py-2 text-xs md:text-sm text-destructive">
                  {simulationError}
                </p>
              )}

              {simResults ? (
                <div className="space-y-6 animate-in zoom-in-95 duration-500">
                  <div className="grid grid-cols-2 md:grid-cols-5 gap-4">
                    {sortedResults.slice(0, 5).map(([num, count], idx) => {
                      const diffPct =
                        ((count - UNIFORM_EXPECTED_HITS) /
                          UNIFORM_EXPECTED_HITS) *
                        100;
                      return (
                        <div
                          key={num}
                          className="p-4 bg-background rounded-2xl border-2 border-amber-100 dark:border-amber-900 flex flex-col items-center shadow-sm"
                        >
                          <span className="text-xs font-black text-amber-500 mb-2">
                            RANK #{idx + 1}
                          </span>
                          <LotteryBall
                            number={parseInt(num, 10)}
                            className="w-12 h-12 text-base mb-3"
                          />
                          <span className="text-lg font-black text-amber-600">
                            {count.toLocaleString()}회
                          </span>
                          <span className="text-[10px] text-muted-foreground">
                            균등 기대(1,333) 대비 {diffPct >= 0 ? "+" : ""}
                            {diffPct.toFixed(1)}%
                          </span>
                        </div>
                      );
                    })}
                  </div>
                  <div className="p-4 bg-amber-100/50 dark:bg-amber-950/40 rounded-xl flex items-start gap-4">
                    <Zap className="w-6 h-6 text-amber-600 shrink-0 mt-1" />
                    <div>
                      <h4 className="font-bold text-amber-900 dark:text-amber-200">
                        {MODEL_META[model].label} 상위 6개 번호
                      </h4>
                      <p className="text-sm text-amber-800/80 dark:text-amber-300/80 mb-3">
                        10,000번의 가상 추첨에서 가장 많이 등장한 상위 6개
                        번호입니다. (실제 로또 1등 확률은 모든 조합이 동일하게
                        1/8,145,060입니다.)
                      </p>
                      <div className="flex flex-wrap gap-2">
                        {sortedResults.slice(0, 6).map(([num]) => (
                          <LotteryBall key={num} number={parseInt(num, 10)} />
                        ))}
                      </div>
                    </div>
                  </div>
                </div>
              ) : (
                <div className="flex flex-col items-center justify-center py-10 opacity-60 border-2 border-dashed rounded-2xl">
                  <Play className="w-8 h-8 mb-2" />
                  <p className="text-sm">
                    모형을 선택하고 버튼을 눌러 시뮬레이션을 시작하세요.
                  </p>
                </div>
              )}
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2">
                <Info className="w-5 h-5 text-amber-600" />
                몬테카를로 방법이란?
              </CardTitle>
            </CardHeader>
            <CardContent className="text-sm leading-relaxed space-y-4">
              <p>
                <b>몬테카를로 시뮬레이션</b>은 난수를 이용해 확률 모형의 결과
                분포를 수치적으로 탐색하는 기법입니다. 여기서는 과거 출현 빈도
                가중치, 마르코프 전이 가중치, 그리고 실제 로또와 동일한 균등
                기준선(1/45)을 직접 비교해 볼 수 있습니다.
              </p>
              <div className="p-4 bg-muted rounded-xl text-xs">
                시뮬레이션 결과는 입력한 가중치 분포를 충실히 반영할 뿐이며,
                실제 로또 추첨은 매 회차가 독립 시행이므로 과거 빈도나 전이
                가중치가 다음 회차의 당첨 확률을 바꾸지 않습니다.
              </div>
            </CardContent>
          </Card>
        </div>
      )}
    </div>
  );
}
