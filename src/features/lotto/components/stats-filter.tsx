"use client";

import { useState } from "react";
import Link from "next/link";
import { Button } from "@/shared/ui/button";
import { Input } from "@/shared/ui/input";
import { Label } from "@/shared/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/shared/ui/select";
import { Card, CardContent } from "@/shared/ui/card";
import { Switch } from "@/shared/ui/switch";
import { Search, Loader2, Sparkles, ChevronRight } from "lucide-react";
import type { JevStatsInsight } from "../types";

export interface FilterValues {
  type: "all" | "range" | "recent";
  startDraw?: number;
  endDraw?: number;
  limit?: number;
  includeBonus?: boolean;
}

interface StatsFilterProps {
  onApply: (values: FilterValues) => void;
  isPending?: boolean;
  latestDrawNo?: number;
  isAdvanced?: boolean;
  defaultValues?: Partial<FilterValues>;
  /** 현재 페이지 필터에 정확히 대응하는 Jev AI 진단 결과 */
  jevInsight?: JevStatsInsight | null;
  /** 기본 6개 당첨번호 전용 통계(합계·간격·연속번호 등)에서 보너스 토글 숨김 */
  hideBonusToggle?: boolean;
}

export function StatsFilter({
  onApply,
  isPending,
  latestDrawNo = 1100,
  isAdvanced = false,
  defaultValues,
  jevInsight = null,
  hideBonusToggle = false,
}: StatsFilterProps) {
  const [filterType, setFilterType] = useState<FilterValues["type"]>(
    defaultValues?.type || "recent",
  );
  const [startDraw, setStartDraw] = useState<number>(
    defaultValues?.startDraw || Math.max(1, latestDrawNo - 100),
  );
  const [endDraw, setEndDraw] = useState<number>(
    defaultValues?.endDraw || latestDrawNo,
  );
  const [limit, setLimit] = useState<number>(defaultValues?.limit || 100);
  const [includeBonus, setIncludeBonus] = useState<boolean>(
    hideBonusToggle ? false : defaultValues?.includeBonus || false,
  );
  const [rangeError, setRangeError] = useState<string | null>(null);

  const handleApply = () => {
    if (filterType === "range") {
      if (!Number.isFinite(startDraw) || !Number.isFinite(endDraw)) {
        setRangeError("회차를 숫자로 입력해 주세요.");
        return;
      }
      if (startDraw < 1 || endDraw > latestDrawNo) {
        setRangeError(`회차는 1 ~ ${latestDrawNo} 사이여야 합니다.`);
        return;
      }
      if (startDraw > endDraw) {
        setRangeError("시작 회차가 종료 회차보다 클 수 없습니다.");
        return;
      }
    }

    setRangeError(null);

    onApply({
      type: filterType,
      startDraw:
        filterType === "range"
          ? startDraw
          : filterType === "all"
            ? 1
            : undefined,
      endDraw:
        filterType === "range"
          ? endDraw
          : filterType === "all"
            ? latestDrawNo
            : undefined,
      limit: filterType === "recent" ? limit : undefined,
      includeBonus: hideBonusToggle ? false : includeBonus,
    });
  };

  return (
    <Card className="mb-6 md:mb-8 border-border bg-muted/30 shadow-sm">
      <CardContent>
        {/* 모바일: 2열 그리드, 데스크톱: 가로 플렉스 */}
        <div className="grid grid-cols-2 gap-3 md:flex md:flex-row md:items-end md:gap-4">
          {/* 분석 범위 */}
          <div
            className={`space-y-1.5 md:space-y-2 md:flex-1 md:min-w-0 ${filterType === "recent" ? "col-span-1" : "col-span-2"}`}
          >
            <Label className="text-xs md:text-sm font-medium text-foreground">
              분석 범위
            </Label>
            <Select
              value={filterType}
              onValueChange={(val: FilterValues["type"]) => setFilterType(val)}
            >
              <SelectTrigger className="bg-background border-border h-9 md:h-10 text-sm">
                <SelectValue placeholder="범위 선택" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">
                  전체 회차 (1 ~ {latestDrawNo})
                </SelectItem>
                <SelectItem value="recent">최근 회차 분석</SelectItem>
                <SelectItem value="range">직접 구간 입력</SelectItem>
              </SelectContent>
            </Select>
          </div>

          {/* 최근 회차 수 */}
          {filterType === "recent" && (
            <div className="col-span-1 space-y-1.5 md:space-y-2 md:flex-1 md:min-w-0">
              <Label className="text-xs md:text-sm font-medium text-foreground">
                최근 회차 수
              </Label>
              <Select
                value={limit.toString()}
                onValueChange={(val) => setLimit(parseInt(val, 10))}
              >
                <SelectTrigger className="bg-background border-border h-9 md:h-10 text-sm">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="10">최근 10회</SelectItem>
                  <SelectItem value="20">최근 20회</SelectItem>
                  <SelectItem value="30">최근 30회</SelectItem>
                  <SelectItem value="50">최근 50회</SelectItem>
                  <SelectItem value="100">최근 100회</SelectItem>
                </SelectContent>
              </Select>
            </div>
          )}

          {/* 직접 구간 입력 */}
          {filterType === "range" && (
            <>
              <div className="col-span-1 space-y-1.5 md:space-y-2 md:flex-1 md:min-w-0">
                <Label className="text-xs md:text-sm font-medium text-foreground">
                  시작 회차
                </Label>
                <Input
                  type="number"
                  value={Number.isNaN(startDraw) ? "" : startDraw}
                  onChange={(e) => {
                    const parsed = parseInt(e.target.value, 10);
                    setStartDraw(parsed);
                  }}
                  min={1}
                  max={latestDrawNo}
                  className="bg-background border-border h-9 md:h-10 text-sm"
                />
              </div>
              <div className="col-span-1 space-y-1.5 md:space-y-2 md:flex-1 md:min-w-0">
                <Label className="text-xs md:text-sm font-medium text-foreground">
                  종료 회차
                </Label>
                <Input
                  type="number"
                  value={Number.isNaN(endDraw) ? "" : endDraw}
                  onChange={(e) => {
                    const parsed = parseInt(e.target.value, 10);
                    setEndDraw(parsed);
                  }}
                  min={1}
                  max={latestDrawNo}
                  className="bg-background border-border h-9 md:h-10 text-sm"
                />
              </div>
            </>
          )}

          {/* 보너스 번호 포함 토글 */}
          {!hideBonusToggle && (
            <div className="col-span-1 flex items-center gap-2 px-2.5 py-1.5 md:px-3 md:py-2 rounded-md border border-border bg-background/50 md:self-end h-9 md:h-10">
              <Label
                htmlFor="bonus-toggle"
                className="text-xs md:text-sm font-medium text-foreground cursor-pointer whitespace-nowrap"
              >
                보너스 포함
              </Label>
              <Switch
                id="bonus-toggle"
                checked={includeBonus}
                onCheckedChange={setIncludeBonus}
                className="data-[state=checked]:bg-foreground/80 data-[state=unchecked]:bg-muted-foreground/30 scale-90 md:scale-100"
              />
            </div>
          )}

          {/* 분석 적용 버튼 */}
          <Button
            variant="default"
            className={`${hideBonusToggle ? "col-span-2" : "col-span-1"} md:w-auto gap-1.5 md:gap-2 h-9 md:h-10 bg-foreground text-background hover:bg-foreground/90 font-medium text-sm`}
            onClick={handleApply}
            disabled={isPending}
          >
            {isPending ? (
              <Loader2 className="w-3.5 h-3.5 md:w-4 md:h-4 animate-spin" />
            ) : (
              <Search className="w-3.5 h-3.5 md:w-4 md:h-4" />
            )}
            분석 적용
          </Button>
        </div>
        {rangeError && (
          <p className="text-xs md:text-sm text-destructive mt-3">
            {rangeError}
          </p>
        )}
        <p className="text-[10px] md:text-xs text-muted-foreground mt-3 md:mt-4 leading-relaxed">
          {isAdvanced
            ? "* 심화 분석 적용 시 200P가 소모되며, 정밀 알고리즘이 가동됩니다. (50 XP 지급)"
            : "* 기본 분석은 무료로 제공되며, 최신 데이터를 기반으로 통계가 갱신됩니다."}
          {hideBonusToggle &&
            " · 이 통계는 기본 6개 당첨번호 기준으로 산출됩니다."}
        </p>

        {jevInsight && (
          <div className="mt-4 rounded-xl border border-primary/25 bg-primary/5 p-3.5 md:p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-1.5 text-xs md:text-sm font-bold text-primary">
                <Sparkles className="w-4 h-4" />
                <span>
                  Jev AI 구간 진단 ({jevInsight.analyzedDrawCount}회차 분석)
                </span>
              </div>
              <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                <span className="rounded-full bg-background border px-2 py-0.5 font-semibold text-foreground">
                  이상 징후: {jevInsight.anomaly.label} (
                  {Math.round(jevInsight.anomaly.confidence * 100)}%)
                </span>
                <span className="rounded-full bg-background border px-2 py-0.5 font-medium text-muted-foreground">
                  변동성: {jevInsight.volatility.levelLabel} (
                  {jevInsight.volatility.score}/2)
                </span>
                <span className="rounded-full bg-background border px-2 py-0.5 font-medium text-muted-foreground">
                  미출현 반등 확률:{" "}
                  {Math.round(jevInsight.meanReversionProb * 100)}%
                </span>
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5 text-xs">
              <div className="rounded-lg border bg-background/80 p-2.5 space-y-1">
                <p className="font-semibold text-foreground">
                  감지된 흐름: {jevInsight.anomaly.label}
                </p>
                <p className="text-muted-foreground leading-relaxed">
                  {jevInsight.anomaly.description}
                </p>
              </div>
              <div className="rounded-lg border bg-background/80 p-2.5 space-y-1">
                <p className="font-semibold text-primary">
                  추천 전략: {jevInsight.strategy.label} (
                  {Math.round(jevInsight.strategy.confidence * 100)}%)
                </p>
                <p className="text-muted-foreground leading-relaxed">
                  {jevInsight.strategy.description}
                </p>
              </div>
            </div>

            <div className="flex justify-end">
              <Button
                asChild
                size="sm"
                variant="outline"
                className="h-8 text-xs bg-background hover:bg-primary/10 border-primary/30 text-primary"
              >
                <Link
                  href={`/lotto/generate/manual-pattern?aiPrompt=${encodeURIComponent(
                    jevInsight.strategy.presetPrompt,
                  )}`}
                >
                  <Sparkles className="w-3.5 h-3.5 mr-1.5" />이 진단 전략으로
                  패턴 조합 생성하기
                  <ChevronRight className="w-3.5 h-3.5 ml-1" />
                </Link>
              </Button>
            </div>
          </div>
        )}
      </CardContent>
    </Card>
  );
}
