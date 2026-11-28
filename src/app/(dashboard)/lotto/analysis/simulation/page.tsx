"use client";

import { useState, useEffect, useCallback, useRef } from "react";
import { Button } from "@/shared/ui/button";
import {
  Card,
  CardContent,
  CardHeader,
  CardTitle,
  CardDescription,
} from "@/shared/ui/card";
import { Label } from "@/shared/ui/label";
import { Input } from "@/shared/ui/input";
import { RadioGroup, RadioGroupItem } from "@/shared/ui/radio-group";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Bookmark, FolderOpen, Loader2, Calculator, X } from "lucide-react";
import { toast } from "sonner";
import { useAuth } from "@/features/auth/hooks/use-auth";
import { useLatestDrawNo } from "@/features/lotto/hooks/use-lotto-query";
import { useSavedNumbers } from "@/features/lotto/hooks/use-saved-numbers";
import { LotteryBall } from "@/shared/ui/lottery-ball";
import { PageHeader } from "@/shared/ui/page-header";
import { ServiceUnavailableNotice } from "@/shared/components/service-unavailable-notice";
import {
  ServiceUnavailableError,
  isServiceUnavailable,
} from "@/shared/lib/service-status";
import { cn } from "@/shared/lib/utils";
import { getLottoBallColor } from "@/features/lotto/lib/lotto-colors";
import { formatWon } from "@/features/lotto/lib/format-won";
import { MAX_PG_INT4 } from "@/features/lotto/lib/search-query";
import type { SimulationResult } from "@/features/lotto/services/winning-simulator";

const RANKS = [1, 2, 3, 4, 5] as const;

export default function SimulationPage() {
  const queryClient = useQueryClient();
  const { isAuthenticated } = useAuth();
  const [selectedNumbers, setSelectedNumbers] = useState<number[]>([]);
  const [result, setResult] = useState<SimulationResult | null>(null);
  const [serviceUnavailable, setServiceUnavailable] = useState(false);
  const [rangeType, setRangeType] = useState<"all" | "custom">("all");
  const [startDraw, setStartDraw] = useState<string>("");
  const [endDraw, setEndDraw] = useState<string>("");
  const [showSavedPicker, setShowSavedPicker] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const didInitCustomRangeRef = useRef(false);

  const { data: latestDrawNo } = useLatestDrawNo();
  const {
    data: savedNumbers,
    isLoading: isSavedLoading,
    isError: isSavedError,
  } = useSavedNumbers(isAuthenticated && showSavedPicker);

  useEffect(() => {
    if (
      rangeType === "custom" &&
      !didInitCustomRangeRef.current &&
      latestDrawNo &&
      latestDrawNo > 0
    ) {
      didInitCustomRangeRef.current = true;
      setStartDraw((prev) => prev || "1");
      setEndDraw((prev) => prev || latestDrawNo.toString());
    }
  }, [rangeType, latestDrawNo]);

  const handleNumberToggle = useCallback((num: number) => {
    setSelectedNumbers((prev) => {
      if (prev.includes(num)) {
        return prev.filter((n) => n !== num);
      }
      if (prev.length >= 6) {
        toast.error("6개 번호만 선택할 수 있습니다.");
        return prev;
      }
      return [...prev, num].sort((a, b) => a - b);
    });
  }, []);

  const handleClearAll = useCallback(() => {
    setSelectedNumbers([]);
  }, []);

  const handleSaveNumbers = useCallback(async () => {
    if (selectedNumbers.length !== 6) {
      toast.error("6개 번호를 모두 선택한 뒤 저장해 주세요.");
      return;
    }
    if (!isAuthenticated) {
      toast.error("로그인 후 번호를 저장할 수 있습니다.");
      return;
    }

    setIsSaving(true);
    try {
      const sorted = [...selectedNumbers].sort((a, b) => a - b);
      const res = await fetch("/api/lotto/saved-numbers", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          numbers: sorted,
          source: "simulation",
        }),
      });
      if (res.status === 401 || res.status === 403) {
        toast.error("로그인이 필요합니다.");
        return;
      }
      if (!res.ok) {
        const errBody = (await res.json().catch(() => ({}))) as {
          error?: string;
        };
        throw new Error(errBody.error || "번호 저장에 실패했습니다.");
      }
      await queryClient.invalidateQueries({
        queryKey: ["lotto", "saved-numbers"],
      });
      toast.success("마이페이지에 번호를 저장했습니다.", {
        description: sorted.join(", "),
      });
    } catch (err: unknown) {
      toast.error(
        err instanceof Error ? err.message : "번호 저장에 실패했습니다.",
      );
    } finally {
      setIsSaving(false);
    }
  }, [selectedNumbers, isAuthenticated, queryClient]);

  const mutation = useMutation({
    mutationFn: async (): Promise<{ data: SimulationResult }> => {
      if (selectedNumbers.length !== 6) {
        throw new Error("6개 번호를 선택해주세요.");
      }

      let drawRange: { startDraw?: number; endDraw?: number } | undefined;
      if (rangeType === "custom") {
        const start = startDraw ? parseInt(startDraw, 10) : undefined;
        const end = endDraw ? parseInt(endDraw, 10) : undefined;

        if (start !== undefined && end !== undefined) {
          if (start < 1 || end < 1) {
            throw new Error("회차는 1 이상이어야 합니다.");
          }
          if (start > MAX_PG_INT4 || end > MAX_PG_INT4) {
            throw new Error("회차 입력 값이 허용 범위를 초과했습니다.");
          }
          if (start > end) {
            throw new Error("시작 회차는 종료 회차보다 작거나 같아야 합니다.");
          }
          drawRange = { startDraw: start, endDraw: end };
        } else if (start !== undefined || end !== undefined) {
          throw new Error("시작 회차와 종료 회차를 모두 입력해주세요.");
        }
      }

      const res = await fetch("/api/lotto/analysis/simulation", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          numbers: selectedNumbers,
          drawRange,
        }),
      });

      if (res.status === 503) {
        throw new ServiceUnavailableError();
      }

      const payload = (await res.json().catch(() => null)) as {
        data?: SimulationResult;
        error?: string;
      } | null;

      if (!res.ok || !payload?.data) {
        throw new Error(
          payload?.error || "시뮬레이션 처리 중 오류가 발생했습니다.",
        );
      }
      return { data: payload.data };
    },
    onSuccess: (payload) => {
      setServiceUnavailable(false);
      setResult(payload.data);
      toast.success("시뮬레이션 완료!");
    },
    onError: (err) => {
      if (err instanceof ServiceUnavailableError || isServiceUnavailable(err)) {
        setServiceUnavailable(true);
        return;
      }
      toast.error(err instanceof Error ? err.message : "시뮬레이션 실패");
    },
  });

  return (
    <div className="max-w-5xl mx-auto py-6 md:py-10 px-4">
      <PageHeader
        title="당첨 시뮬레이션"
        description="선택하신 번호로 과거 회차에 매주 1,000원씩 응모했다면? 세전 기준 순수익률(ROI)과 당첨 내역을 시뮬레이션합니다."
      />

      {serviceUnavailable && (
        <div className="mb-6">
          <ServiceUnavailableNotice onRetry={() => mutation.mutate()} />
        </div>
      )}

      <Card className="mb-6 md:mb-8">
        <CardHeader className="pb-4 md:pb-6">
          <CardTitle className="text-base md:text-lg">번호 선택</CardTitle>
          <CardDescription className="text-xs md:text-sm">
            시뮬레이션 할 6개 번호를 클릭해서 선택해주세요.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <div className="md:max-w-[70%] md:mx-auto">
            <div className="grid grid-cols-9 md:grid-cols-10 gap-1.5 md:gap-2">
              {Array.from({ length: 45 }, (_, i) => i + 1).map((num) => {
                const isSelected = selectedNumbers.includes(num);
                return (
                  <button
                    key={num}
                    type="button"
                    aria-pressed={isSelected}
                    aria-label={`${num}번 ${isSelected ? "선택 해제" : "선택"}`}
                    onClick={() => handleNumberToggle(num)}
                    className={cn(
                      "aspect-square rounded-full flex items-center justify-center text-xs md:text-sm font-semibold transition-all",
                      isSelected
                        ? "text-white shadow-md ring-2 ring-offset-1 ring-primary"
                        : "bg-muted/50 text-foreground hover:bg-muted",
                    )}
                    style={
                      isSelected
                        ? { backgroundColor: getLottoBallColor(num) }
                        : undefined
                    }
                  >
                    {num}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="mt-8 mb-4">
            <div className="flex flex-wrap items-center justify-between gap-2 mb-2 min-h-7">
              <span className="text-sm font-medium text-muted-foreground">
                선택된 번호 ({selectedNumbers.length}/6)
              </span>
              <div className="flex flex-wrap items-center gap-1.5">
                {isAuthenticated && (
                  <>
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={() => setShowSavedPicker((v) => !v)}
                      className="h-7 text-xs gap-1"
                    >
                      <FolderOpen className="w-3.5 h-3.5" />
                      {showSavedPicker
                        ? "저장 목록 닫기"
                        : "저장한 번호 불러오기"}
                    </Button>
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={handleSaveNumbers}
                      disabled={selectedNumbers.length !== 6 || isSaving}
                      className="h-7 text-xs gap-1"
                    >
                      {isSaving ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : (
                        <Bookmark className="w-3.5 h-3.5" />
                      )}
                      번호 저장
                    </Button>
                  </>
                )}
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={handleClearAll}
                  className={cn(
                    "h-7 text-xs text-muted-foreground hover:text-foreground transition-opacity",
                    selectedNumbers.length === 0
                      ? "opacity-0 pointer-events-none"
                      : "opacity-100",
                  )}
                >
                  <X className="w-3 h-3 mr-1" />
                  전체 해제
                </Button>
              </div>
            </div>
            <div className="flex gap-2 min-h-[64px] p-3 bg-muted/30 rounded-lg items-center">
              {selectedNumbers.length === 0 ? (
                <span className="text-sm text-muted-foreground w-full text-center py-2">
                  위에서 번호를 선택하거나 저장한 번호를 불러와주세요
                </span>
              ) : (
                <div className="flex flex-wrap gap-2">
                  {selectedNumbers.map((num) => (
                    <button
                      key={num}
                      type="button"
                      onClick={() => handleNumberToggle(num)}
                      className="w-10 h-10 rounded-full flex items-center justify-center text-white font-bold text-sm shadow-md hover:opacity-80 transition-opacity"
                      style={{ backgroundColor: getLottoBallColor(num) }}
                    >
                      {num}
                    </button>
                  ))}
                </div>
              )}
            </div>

            {isAuthenticated && showSavedPicker && (
              <div className="mt-3 rounded-lg border bg-background p-3 space-y-2">
                <p className="text-xs font-medium text-muted-foreground">
                  저장된 번호에서 선택
                </p>
                {isSavedLoading ? (
                  <div className="py-4 flex justify-center">
                    <Loader2 className="w-4 h-4 animate-spin text-primary" />
                  </div>
                ) : isSavedError ? (
                  <p className="text-xs text-destructive">
                    저장된 번호를 불러오지 못했습니다.
                  </p>
                ) : !savedNumbers || savedNumbers.length === 0 ? (
                  <p className="text-xs text-muted-foreground">
                    저장된 번호가 없습니다. 번호를 선택한 뒤 &ldquo;번호
                    저장&rdquo;을 눌러 보관해 보세요.
                  </p>
                ) : (
                  <ul className="grid gap-2 max-h-48 overflow-y-auto pr-1">
                    {savedNumbers.map((item) => (
                      <li key={item.id}>
                        <button
                          type="button"
                          onClick={() => {
                            setSelectedNumbers(
                              [...item.numbers].sort((a, b) => a - b),
                            );
                            setShowSavedPicker(false);
                          }}
                          className="w-full flex flex-wrap items-center justify-between gap-2 rounded-md border px-2.5 py-2 hover:bg-muted transition-colors"
                        >
                          <span className="flex flex-wrap gap-1">
                            {item.numbers.map((n) => (
                              <LotteryBall key={n} number={n} size="sm" />
                            ))}
                          </span>
                          <span className="text-[11px] text-muted-foreground shrink-0">
                            {item.source === "simulation"
                              ? "시뮬레이션"
                              : "패턴 생성기"}
                          </span>
                        </button>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            )}
          </div>

          <div className="mt-6 md:mt-8 space-y-3 md:space-y-4">
            <div>
              <Label className="text-sm md:text-base font-semibold mb-2 md:mb-3 block">
                회차 범위 선택
              </Label>
              <RadioGroup
                value={rangeType}
                onValueChange={(value) =>
                  setRangeType(value as "all" | "custom")
                }
                className="flex gap-4 md:gap-6"
              >
                <div className="flex items-center space-x-2">
                  <RadioGroupItem value="all" id="all" />
                  <Label
                    htmlFor="all"
                    className="cursor-pointer text-sm md:text-base"
                  >
                    전체 회차
                  </Label>
                </div>
                <div className="flex items-center space-x-2">
                  <RadioGroupItem value="custom" id="custom" />
                  <Label
                    htmlFor="custom"
                    className="cursor-pointer text-sm md:text-base"
                  >
                    범위 지정
                  </Label>
                </div>
              </RadioGroup>
            </div>

            {rangeType === "custom" && (
              <div className="grid grid-cols-2 gap-3 md:flex md:items-center md:gap-4 p-3 md:p-4 bg-muted/30 rounded-lg">
                <div className="space-y-1.5">
                  <Label
                    htmlFor="startDraw"
                    className="text-xs md:text-sm text-muted-foreground"
                  >
                    시작 회차
                  </Label>
                  <Input
                    id="startDraw"
                    type="text"
                    inputMode="numeric"
                    value={startDraw}
                    onChange={(e) => {
                      const digits = e.target.value.replace(/[^0-9]/g, "");
                      setStartDraw(digits);
                    }}
                    className="h-9 md:h-10 md:w-28 text-sm"
                    placeholder="1"
                  />
                </div>
                <div className="space-y-1.5">
                  <Label
                    htmlFor="endDraw"
                    className="text-xs md:text-sm text-muted-foreground"
                  >
                    종료 회차
                  </Label>
                  <Input
                    id="endDraw"
                    type="text"
                    inputMode="numeric"
                    value={endDraw}
                    onChange={(e) => {
                      const digits = e.target.value.replace(/[^0-9]/g, "");
                      setEndDraw(digits);
                    }}
                    className="h-9 md:h-10 md:w-28 text-sm"
                    placeholder={latestDrawNo?.toString() || "최신 회차"}
                  />
                </div>
              </div>
            )}
          </div>

          <div className="mt-6 md:mt-8">
            <Button
              size="lg"
              className="w-full md:w-auto md:mx-auto md:flex h-11 md:h-12 text-sm md:text-base"
              onClick={() => mutation.mutate()}
              disabled={
                mutation.isPending ||
                selectedNumbers.length !== 6 ||
                (rangeType === "custom" && (!startDraw || !endDraw))
              }
            >
              {mutation.isPending ? (
                <Loader2 className="animate-spin mr-2 w-4 h-4 md:w-5 md:h-5" />
              ) : (
                <Calculator className="mr-2 w-4 h-4 md:w-5 md:h-5" />
              )}
              시뮬레이션 시작
            </Button>
          </div>
        </CardContent>
      </Card>

      {result && (
        <div className="space-y-2.5 md:space-y-6">
          <Card>
            <CardContent className="px-4 md:px-6 pt-5">
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 md:gap-6 text-center">
                <div className="space-y-0.5 md:space-y-1">
                  <p className="text-xs md:text-sm text-muted-foreground">
                    총 투자금 (1,000원/회)
                  </p>
                  <p className="text-lg md:text-2xl font-bold break-keep">
                    {formatWon(result.totalCost)}
                  </p>
                  <p className="text-xs text-muted-foreground">
                    총 {result.totalDraws.toLocaleString()}회차 (낙첨{" "}
                    {result.rankCounts.fail.toLocaleString()}회)
                  </p>
                </div>
                <div className="space-y-0.5 md:space-y-1">
                  <p className="text-xs md:text-sm text-muted-foreground">
                    총 당첨금 (세전 기준)
                  </p>
                  <p className="text-lg md:text-2xl font-bold text-blue-600 break-keep">
                    {formatWon(result.totalPrize)}
                  </p>
                  <p className="text-xs text-muted-foreground">
                    원금 회수율 {result.recoveryRate.toFixed(1)}%
                  </p>
                </div>
                <div className="space-y-0.5 md:space-y-1">
                  <p className="text-xs md:text-sm text-muted-foreground">
                    순수익률 (ROI)
                  </p>
                  <p
                    className={cn(
                      "text-lg md:text-2xl font-bold",
                      result.roi >= 0 ? "text-red-500" : "text-blue-500",
                    )}
                  >
                    {result.roi >= 0 ? "+" : ""}
                    {result.roi.toFixed(1)}%
                  </p>
                  <p className="text-xs text-muted-foreground">
                    (당첨금 - 투자금) ÷ 투자금
                  </p>
                </div>
              </div>
            </CardContent>
          </Card>

          <Card>
            <CardContent className="px-4 md:px-6 pt-5">
              <p className="text-sm font-medium text-muted-foreground mb-2 md:mb-4">
                당첨 내역
              </p>
              <div className="flex justify-between md:grid md:grid-cols-5 gap-2 md:gap-4">
                {RANKS.map((rank) => (
                  <div
                    key={rank}
                    className="flex-1 p-2 md:p-4 bg-secondary/20 rounded-lg text-center"
                  >
                    <div className="text-sm md:text-lg font-bold">{rank}등</div>
                    <div className="text-xs md:text-base text-primary font-medium">
                      {result.rankCounts[rank]}회
                    </div>
                  </div>
                ))}
              </div>
            </CardContent>
          </Card>

          <Card>
            <CardContent className="px-4 md:px-6 pt-5">
              <p className="text-sm font-medium text-muted-foreground mb-2 md:mb-4">
                주요 당첨 기록 ({result.history.length}건)
              </p>
              {result.history.length === 0 ? (
                <div className="py-8 text-center text-sm text-muted-foreground">
                  선택한 회차 범위에서 5등 이상 당첨 기록이 없습니다.
                </div>
              ) : (
                <div className="max-h-60 md:max-h-96 overflow-auto">
                  <table className="w-full text-sm">
                    <thead className="sticky top-0 bg-card">
                      <tr className="border-b">
                        <th className="py-1.5 md:py-2 text-left">회차</th>
                        <th className="py-1.5 md:py-2 text-left hidden md:table-cell">
                          날짜
                        </th>
                        <th className="py-1.5 md:py-2 text-center">등수</th>
                        <th className="py-1.5 md:py-2 text-right">당첨금</th>
                      </tr>
                    </thead>
                    <tbody>
                      {result.history.map((record) => (
                        <tr
                          key={`${record.drwNo}-${record.rank}`}
                          className="border-b last:border-0 hover:bg-muted/50"
                        >
                          <td className="py-1.5 md:py-2">{record.drwNo}회</td>
                          <td className="py-1.5 md:py-2 hidden md:table-cell">
                            {record.date}
                          </td>
                          <td className="py-1.5 md:py-2 text-center font-bold">
                            {record.rank}등
                          </td>
                          <td className="py-1.5 md:py-2 text-right font-medium">
                            {formatWon(record.prize)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </CardContent>
          </Card>
        </div>
      )}
    </div>
  );
}
