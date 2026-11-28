"use client";

import Link from "next/link";
import { AlertCircle, Coins, Lock, RefreshCw } from "lucide-react";
import { Button } from "@/shared/ui/button";
import { ServiceUnavailableNotice } from "@/shared/components/service-unavailable-notice";
import { StatsApiError } from "../hooks/use-lotto-query";

interface StatsErrorNoticeProps {
  error: Error | null;
  onRetry?: () => void;
}

/**
 * 통계 조회 오류를 HTTP 상태 코드에 맞게 안내한다.
 * 402(포인트 부족), 401/403(인증·권한), 400(범위 오류)을 일시적 서비스 장애와 분리한다.
 */
export function StatsErrorNotice({ error, onRetry }: StatsErrorNoticeProps) {
  if (error instanceof StatsApiError) {
    if (error.status === 402) {
      return (
        <div
          role="alert"
          className="flex flex-col items-center justify-center rounded-xl border border-amber-500/30 bg-amber-500/5 px-6 py-12 text-center"
        >
          <Coins className="mb-3 h-10 w-10 text-amber-500" />
          <p className="text-base font-semibold text-foreground">
            포인트가 부족합니다
          </p>
          <p className="mt-1 max-w-md text-sm text-muted-foreground">
            심화 통계 분석에는 회당 200P가 필요합니다. 포인트를 충전한 뒤 다시
            시도해 주세요.
          </p>
          <div className="mt-5 flex flex-wrap items-center justify-center gap-2">
            <Button asChild size="sm">
              <Link href="/points/charge">포인트 충전하기</Link>
            </Button>
            {onRetry && (
              <Button variant="outline" size="sm" onClick={onRetry}>
                <RefreshCw className="mr-1.5 h-3.5 w-3.5" />
                다시 시도
              </Button>
            )}
          </div>
        </div>
      );
    }

    if (error.status === 401 || error.status === 403) {
      const isAuth = error.status === 401;
      return (
        <div
          role="alert"
          className="flex flex-col items-center justify-center rounded-xl border border-border bg-muted/30 px-6 py-12 text-center"
        >
          <Lock className="mb-3 h-10 w-10 text-muted-foreground" />
          <p className="text-base font-semibold text-foreground">
            {isAuth ? "로그인이 필요합니다" : "접근 권한을 확인해 주세요"}
          </p>
          <p className="mt-1 max-w-md text-sm text-muted-foreground">
            {isAuth
              ? "심화 통계 분석은 로그인한 회원만 이용할 수 있습니다."
              : error.message ||
                "현재 계정으로는 이 기능을 이용할 수 없습니다."}
          </p>
          {isAuth && (
            <Button asChild size="sm" className="mt-5">
              <Link href="/login">로그인하러 가기</Link>
            </Button>
          )}
        </div>
      );
    }

    if (error.status === 400) {
      return (
        <div
          role="alert"
          className="flex flex-col items-center justify-center rounded-xl border border-destructive/30 bg-destructive/5 px-6 py-10 text-center"
        >
          <AlertCircle className="mb-3 h-9 w-9 text-destructive" />
          <p className="text-base font-semibold text-foreground">
            조회 조건을 확인해 주세요
          </p>
          <p className="mt-1 max-w-md text-sm text-muted-foreground">
            {error.message || "선택한 회차 범위에 통계 데이터가 없습니다."}
          </p>
        </div>
      );
    }
  }

  return <ServiceUnavailableNotice onRetry={onRetry} />;
}
