"use client";

import React from "react";
import { StoreFilterMode, StoreFilterState } from "../../types/store.types";
import { Button } from "@/shared/ui/button";
import { Input } from "@/shared/ui/input";
import {
  Trophy,
  Navigation,
  MapPin,
  Search,
  Crosshair,
  Loader2,
  AlertTriangle,
  X,
} from "lucide-react";
import { cn } from "@/shared/lib/utils";

const REGIONS = [
  "전체",
  "서울",
  "경기",
  "부산",
  "대구",
  "인천",
  "광주",
  "대전",
  "울산",
  "세종",
  "강원",
  "충북",
  "충남",
  "전북",
  "전남",
  "경북",
  "경남",
  "제주",
];

const RADIUS_OPTIONS = [
  { label: "1km", val: 1 },
  { label: "3km", val: 3 },
  { label: "5km", val: 5 },
  { label: "10km", val: 10 },
  { label: "전국", val: 9999 },
];

interface StoreFilterBarProps {
  filter: StoreFilterState;
  onFilterChange: (newFilter: StoreFilterState) => void;
  isLocating: boolean;
  onLocateUser: () => void;
  hasUserLocation: boolean;
  /** 역·동·지명 검색 제출 콜백 */
  onSearchPlace?: (keyword: string) => void;
  isSearchingPlace?: boolean;
  /** 현재 기준 위치 라벨 (예: "신당역 2호선") */
  anchorLabel?: string | null;
  onClearAnchor?: () => void;
  /** 브라우저 Geolocation 측정 오차 반경 (미터) */
  locationAccuracyMeters?: number | null;
  /** 현 지도 화면 반경이 활성화된 경우 표시할 라벨 (예: "현 지도") */
  customRadiusLabel?: string | null;
  /** 반경 프리셋 버튼 클릭 시 (현 지도 반경 해제 등 추가 처리용) */
  onSelectRadius?: (radiusKm: number) => void;
}

export function StoreFilterBar({
  filter,
  onFilterChange,
  isLocating,
  onLocateUser,
  hasUserLocation,
  onSearchPlace,
  isSearchingPlace = false,
  anchorLabel = null,
  onClearAnchor,
  locationAccuracyMeters = null,
  customRadiusLabel = null,
  onSelectRadius,
}: StoreFilterBarProps) {
  const setMode = (mode: StoreFilterMode) => {
    onFilterChange({
      ...filter,
      mode,
      // 지역 모드를 벗어날 때 숨겨진 지역 필터가 남지 않도록 초기화
      region: mode === "region" ? filter.region : "전체",
    });
  };

  const setRegion = (region: string) => {
    onFilterChange({ ...filter, region });
  };

  const setRadius = (radiusKm: number) => {
    if (onSelectRadius) {
      onSelectRadius(radiusKm);
      return;
    }
    onFilterChange({ ...filter, radiusKm });
  };

  const setSearchKeyword = (searchKeyword: string) => {
    onFilterChange({ ...filter, searchKeyword });
  };

  const handleSearchSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (filter.searchKeyword.trim() && onSearchPlace) {
      onSearchPlace(filter.searchKeyword.trim());
    }
  };

  const isLowAccuracyGps =
    !anchorLabel &&
    locationAccuracyMeters !== null &&
    locationAccuracyMeters >= 500;

  return (
    <div className="bg-card border rounded-2xl p-4 shadow-sm space-y-3.5">
      {/* 1. 모드 탭 셀렉터 */}
      <div className="flex p-1 bg-muted/60 rounded-xl border">
        <button
          type="button"
          onClick={() => setMode("ranking")}
          className={cn(
            "flex-1 flex items-center justify-center gap-1.5 py-2 text-xs md:text-sm font-semibold rounded-lg transition-all",
            filter.mode === "ranking"
              ? "bg-background text-foreground shadow-sm"
              : "text-muted-foreground hover:text-foreground",
          )}
        >
          <Trophy className="w-3.5 h-3.5 text-amber-500" />
          전국 1등 순위
        </button>

        <button
          type="button"
          onClick={() => {
            setMode("nearby");
            if (!hasUserLocation && !anchorLabel) {
              onLocateUser();
            }
          }}
          className={cn(
            "flex-1 flex items-center justify-center gap-1.5 py-2 text-xs md:text-sm font-semibold rounded-lg transition-all",
            filter.mode === "nearby"
              ? "bg-background text-foreground shadow-sm"
              : "text-muted-foreground hover:text-foreground",
          )}
        >
          <Navigation className="w-3.5 h-3.5 text-primary" />내 주변 판매점
        </button>

        <button
          type="button"
          onClick={() => setMode("region")}
          className={cn(
            "flex-1 flex items-center justify-center gap-1.5 py-2 text-xs md:text-sm font-semibold rounded-lg transition-all",
            filter.mode === "region"
              ? "bg-background text-foreground shadow-sm"
              : "text-muted-foreground hover:text-foreground",
          )}
        >
          <MapPin className="w-3.5 h-3.5 text-emerald-500" />
          지역별 검색
        </button>
      </div>

      {/* 2. 장소·역·판매점 검색창 & 내 위치 버튼 */}
      <form onSubmit={handleSearchSubmit} className="flex gap-2">
        <div className="relative flex-1 min-w-0">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" />
          <Input
            placeholder="역·동·판매점 검색 (예: 신당역, 강남역, 스파)"
            value={filter.searchKeyword}
            onChange={(e) => setSearchKeyword(e.target.value)}
            className="pl-9 h-10 text-xs"
          />
        </div>

        <Button
          type="submit"
          size="sm"
          disabled={isSearchingPlace || !filter.searchKeyword.trim()}
          className="h-10 px-3 text-xs shrink-0"
        >
          {isSearchingPlace ? (
            <Loader2 className="w-4 h-4 animate-spin" />
          ) : (
            "검색"
          )}
        </Button>

        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={onLocateUser}
          disabled={isLocating}
          className="h-10 px-3 gap-1 text-xs shrink-0"
          title="현재 내 위치로 이동"
        >
          {isLocating ? (
            <Loader2 className="w-4 h-4 animate-spin text-primary" />
          ) : (
            <Crosshair className="w-4 h-4 text-primary" />
          )}
          <span className="hidden sm:inline">내 위치</span>
        </Button>
      </form>

      {/* 기준 장소 배지 (예: 신당역 검색 시) */}
      {anchorLabel && (
        <div className="flex items-center justify-between gap-2 rounded-lg border border-primary/25 bg-primary/5 px-3 py-1.5 text-xs">
          <span className="font-medium text-foreground truncate">
            📍 기준 위치:{" "}
            <strong className="text-primary">{anchorLabel}</strong> 주변
          </span>
          {onClearAnchor && (
            <button
              type="button"
              onClick={onClearAnchor}
              className="text-muted-foreground hover:text-foreground shrink-0"
              aria-label="기준 위치 해제"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
      )}

      {/* PC IP 기반 위치 오차 안내 */}
      {isLowAccuracyGps && (
        <div className="flex items-start gap-2 rounded-lg border border-amber-300/70 bg-amber-50/70 dark:bg-amber-950/30 dark:border-amber-800 px-3 py-2 text-[11px] text-amber-900 dark:text-amber-200 leading-relaxed">
          <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5 text-amber-600" />
          <span>
            PC/네트워크 기반 추정 위치라 오차가 약{" "}
            <strong>
              ±
              {locationAccuracyMeters >= 1000
                ? `${(locationAccuracyMeters / 1000).toFixed(1)}km`
                : `${locationAccuracyMeters}m`}
            </strong>{" "}
            입니다. 정확한 위치는 위 검색창에 <strong>역·동 이름</strong>(예:
            신당역)을 입력해 검색하세요.
          </span>
        </div>
      )}

      {/* 3. 모드별 서브 필터 (반경 or 시도) */}
      {filter.mode === "nearby" && (
        <div className="flex items-center gap-1.5 overflow-x-auto pb-1 text-xs">
          <span className="text-muted-foreground text-[11px] font-semibold shrink-0 mr-1">
            반경:
          </span>
          {customRadiusLabel && (
            <span className="inline-flex items-center h-7 px-2.5 rounded-full text-xs font-semibold bg-primary text-primary-foreground shrink-0">
              {customRadiusLabel}
            </span>
          )}
          {RADIUS_OPTIONS.map((opt) => (
            <Button
              key={opt.val}
              type="button"
              size="sm"
              variant={
                !customRadiusLabel && filter.radiusKm === opt.val
                  ? "default"
                  : "secondary"
              }
              onClick={() => setRadius(opt.val)}
              className="h-7 text-xs px-2.5 rounded-full shrink-0"
            >
              {opt.label}
            </Button>
          ))}
        </div>
      )}

      {filter.mode === "region" && (
        <div className="flex items-center gap-1.5 overflow-x-auto pb-1 text-xs">
          <span className="text-muted-foreground text-[11px] font-semibold shrink-0 mr-1">
            시·도:
          </span>
          {REGIONS.map((reg) => (
            <Button
              key={reg}
              type="button"
              size="sm"
              variant={filter.region === reg ? "default" : "outline"}
              onClick={() => setRegion(reg)}
              className="h-7 text-xs px-2.5 rounded-full shrink-0"
            >
              {reg}
            </Button>
          ))}
        </div>
      )}
    </div>
  );
}
