"use client";

import React, {
  useState,
  useMemo,
  useCallback,
  useEffect,
  useRef,
} from "react";
import { PageHeader } from "@/shared/ui/page-header";
import { StoreFilterBar } from "@/features/lotto/components/store/store-filter-bar";
import { StoreListCard } from "@/features/lotto/components/store/store-list-card";
import { StoreMapView } from "@/features/lotto/components/store/store-map-view";
import { TOP_LOTTO_STORES } from "@/features/lotto/lib/lotto-top-stores.data";
import { calculateHaversineDistance } from "@/features/lotto/lib/geo-distance";
import {
  searchNearbyLottoStores,
  type KakaoMapsNamespace,
} from "@/features/lotto/lib/kakao-map-loader";
import {
  LottoStore,
  StoreFilterState,
} from "@/features/lotto/types/store.types";
import { toast } from "sonner";
import { MapPin, ListFilter, Map as MapIcon, Loader2 } from "lucide-react";
import { cn } from "@/shared/lib/utils";

/**
 * 실시간 검색 판매점과 큐레이션 명당이 120m 이내로 겹치면 명당 데이터로 병합해 중복을 제거한다.
 */
function mergeCuratedAndRealtime(
  curated: LottoStore[],
  realtime: LottoStore[],
): LottoStore[] {
  const uniqueRealtime = realtime.filter((rt) => {
    return !curated.some(
      (c) =>
        calculateHaversineDistance(
          c.latitude,
          c.longitude,
          rt.latitude,
          rt.longitude,
        ) < 0.12,
    );
  });
  return [...curated, ...uniqueRealtime];
}

export default function LottoStoresPage() {
  const [filter, setFilter] = useState<StoreFilterState>({
    mode: "ranking",
    radiusKm: 5,
    region: "전체",
    searchKeyword: "",
  });

  const [userLocation, setUserLocation] = useState<{
    lat: number;
    lng: number;
  } | null>(null);
  const [isLocating, setIsLocating] = useState(false);
  const [locateSeq, setLocateSeq] = useState(0);
  const [selectedStore, setSelectedStore] = useState<LottoStore | null>(null);
  const [selectionSeq, setSelectionSeq] = useState(0);
  const [mobileView, setMobileView] = useState<"list" | "map">("list");

  // 카카오맵 SDK & 실시간 주변 판매점 상태
  const kakaoMapsRef = useRef<KakaoMapsNamespace | null>(null);
  const [sdkReady, setSdkReady] = useState(false);
  const [realtimeStores, setRealtimeStores] = useState<LottoStore[]>([]);
  const [isSearchingArea, setIsSearchingArea] = useState(false);

  const handleSdkReady = useCallback((maps: KakaoMapsNamespace) => {
    kakaoMapsRef.current = maps;
    setSdkReady(true);
  }, []);

  const runNearbySearch = useCallback(
    async (
      center: { lat: number; lng: number },
      radiusKm: number,
      notify = false,
    ) => {
      const maps = kakaoMapsRef.current;
      if (!maps) return;

      setIsSearchingArea(true);
      try {
        const radiusMeters = radiusKm >= 9999 ? 20000 : radiusKm * 1000;
        const found = await searchNearbyLottoStores(
          maps,
          center,
          radiusMeters,
          "로또",
        );
        setRealtimeStores(found);
        if (notify) {
          if (found.length > 0) {
            toast.success(
              `주변 실제 복권 판매점 ${found.length}곳을 찾았습니다.`,
            );
          } else {
            toast.info(
              "현재 반경 내 검색된 판매점이 없습니다. 반경을 넓혀보세요.",
            );
          }
        }
      } finally {
        setIsSearchingArea(false);
      }
    },
    [],
  );

  // "내 주변 판매점" 모드에서 위치 또는 반경이 바뀌면 카카오 Places 자동 조회
  useEffect(() => {
    if (!sdkReady || filter.mode !== "nearby" || !userLocation) return;
    void runNearbySearch(userLocation, filter.radiusKm, false);
  }, [sdkReady, filter.mode, filter.radiusKm, userLocation, runNearbySearch]);

  // 지도 하단 "현 지도에서 로또 판매점 검색" 클릭 시 해당 중심 기준으로 실시간 검색
  const handleSearchMapCenter = useCallback(
    (center: { lat: number; lng: number }) => {
      setFilter((prev) => ({
        ...prev,
        mode: "nearby",
        region: "전체",
      }));
      void runNearbySearch(center, Math.min(filter.radiusKm, 10), true);
    },
    [filter.radiusKm, runNearbySearch],
  );

  // 내 GPS 위치 가져오기 (사용자 버튼 클릭 또는 주변 탭 진입 시에만 요청)
  const locateUser = useCallback(() => {
    if (!navigator.geolocation) {
      toast.error("브라우저가 위치 정보를 지원하지 않습니다.");
      return;
    }

    setIsLocating(true);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setUserLocation({
          lat: pos.coords.latitude,
          lng: pos.coords.longitude,
        });
        setLocateSeq((n) => n + 1);
        setIsLocating(false);
        toast.success("현재 위치가 확인되었습니다.");
      },
      (err) => {
        setIsLocating(false);
        let msg = "위치 정보를 가져올 수 없습니다.";
        if (err.code === err.PERMISSION_DENIED) {
          msg =
            "위치 정보 권한이 거부되었습니다. 브라우저 설정에서 권한을 허용해주세요.";
        }
        toast.error(msg);
      },
      { enableHighAccuracy: true, timeout: 10000 },
    );
  }, []);

  // 큐레이션 명당 24곳에 내 위치 기준 거리 주입
  const curatedWithDistance: LottoStore[] = useMemo(() => {
    return TOP_LOTTO_STORES.map((store) => {
      const distanceKm = userLocation
        ? calculateHaversineDistance(
            userLocation.lat,
            userLocation.lng,
            store.latitude,
            store.longitude,
          )
        : undefined;
      return { ...store, distanceKm };
    });
  }, [userLocation]);

  // 필터링 및 정렬 로직
  const filteredStores = useMemo(() => {
    const baseList =
      filter.mode === "nearby"
        ? mergeCuratedAndRealtime(
            curatedWithDistance.filter((s) => {
              if (
                userLocation &&
                filter.radiusKm < 9999 &&
                s.distanceKm !== undefined
              ) {
                return s.distanceKm <= filter.radiusKm;
              }
              // 지도 중심 재검색 시에는 실시간 결과만 우선 표시
              return realtimeStores.length === 0 || filter.radiusKm >= 9999;
            }),
            realtimeStores,
          )
        : curatedWithDistance;

    return baseList
      .filter((store) => {
        if (filter.searchKeyword.trim()) {
          const kw = filter.searchKeyword.trim().toLowerCase();
          const matchName = store.name.toLowerCase().includes(kw);
          const matchAddr = store.address.toLowerCase().includes(kw);
          const matchRoad = store.roadAddress?.toLowerCase().includes(kw);
          if (!matchName && !matchAddr && !matchRoad) return false;
        }

        if (
          filter.mode === "region" &&
          filter.region !== "전체" &&
          store.region !== filter.region
        ) {
          return false;
        }

        return true;
      })
      .sort((a, b) => {
        if (filter.mode === "nearby") {
          const distA = a.distanceKm ?? 99999;
          const distB = b.distanceKm ?? 99999;
          return distA - distB;
        }
        return b.firstPrizeCount - a.firstPrizeCount;
      });
  }, [curatedWithDistance, realtimeStores, filter, userLocation]);

  const handleSelectStoreFromList = useCallback((store: LottoStore) => {
    setSelectedStore(store);
    setSelectionSeq((n) => n + 1);
    if (typeof window !== "undefined" && window.innerWidth < 1024) {
      setMobileView("map");
    }
  }, []);

  const handleSelectStoreFromMap = useCallback((store: LottoStore) => {
    setSelectedStore(store);
  }, []);

  return (
    <div className="py-6 md:py-10 max-w-7xl mx-auto px-4 space-y-6">
      <PageHeader
        title="로또 판매점 & 전국 1등 명당 지도"
        description="카카오맵 기반으로 정밀 검증된 전국 17개 시·도 1등 명당 24곳과 내 주변 실제 로또 판매점을 실시간으로 확인하세요."
      />

      {/* 모바일 지도 / 목록 토글 탭 */}
      <div className="flex lg:hidden bg-muted/60 p-1 rounded-xl border">
        <button
          type="button"
          onClick={() => setMobileView("list")}
          className={cn(
            "flex-1 py-2 text-xs font-bold rounded-lg flex items-center justify-center gap-1.5 transition-all",
            mobileView === "list"
              ? "bg-background text-foreground shadow-sm"
              : "text-muted-foreground",
          )}
        >
          <ListFilter className="w-3.5 h-3.5" />
          목록 보기 ({filteredStores.length}개)
        </button>
        <button
          type="button"
          onClick={() => setMobileView("map")}
          className={cn(
            "flex-1 py-2 text-xs font-bold rounded-lg flex items-center justify-center gap-1.5 transition-all",
            mobileView === "map"
              ? "bg-background text-foreground shadow-sm"
              : "text-muted-foreground",
          )}
        >
          <MapIcon className="w-3.5 h-3.5" />
          지도 보기
        </button>
      </div>

      {/* 메인 콘텐츠 그리드 (스플릿 뷰) */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* 좌측 컬럼: 필터 및 판매점 리스트 (5 cols) */}
        <div
          className={cn(
            "lg:col-span-5 space-y-4",
            mobileView === "map" ? "hidden lg:block" : "block",
          )}
        >
          <StoreFilterBar
            filter={filter}
            onFilterChange={setFilter}
            isLocating={isLocating}
            onLocateUser={locateUser}
            hasUserLocation={!!userLocation}
          />

          <div className="flex justify-between items-center px-1 text-xs text-muted-foreground">
            <span className="font-semibold text-foreground flex items-center gap-1.5">
              총{" "}
              <strong className="text-primary">{filteredStores.length}</strong>
              곳의 판매점
              {isSearchingArea && (
                <Loader2 className="w-3 h-3 animate-spin text-primary" />
              )}
            </span>
            <span>
              {filter.mode === "nearby"
                ? userLocation || realtimeStores.length > 0
                  ? "거리순 (카카오맵 실시간 반영)"
                  : "위치 권한 허용 또는 지도 재검색 필요"
                : "1등 배출 실적순"}
            </span>
          </div>

          {/* 판매점 카드 리스트 */}
          <div className="space-y-3 max-h-[620px] overflow-y-auto pr-1">
            {filteredStores.length === 0 ? (
              <div className="p-8 text-center border rounded-2xl bg-card space-y-2">
                <MapPin className="w-8 h-8 text-muted-foreground mx-auto opacity-50" />
                <h4 className="font-bold text-sm text-foreground">
                  조건에 맞는 판매점이 없습니다
                </h4>
                <p className="text-xs text-muted-foreground">
                  반경을 넓히거나 지도 하단의 &ldquo;현 지도에서 로또 판매점
                  검색&rdquo; 버튼을 눌러 주변 판매점을 조회해보세요.
                </p>
              </div>
            ) : (
              filteredStores.map((store, idx) => (
                <StoreListCard
                  key={store.id}
                  store={store}
                  rank={
                    filter.mode === "ranking" && !store.isRealtimePlace
                      ? idx + 1
                      : undefined
                  }
                  isSelected={selectedStore?.id === store.id}
                  onSelect={handleSelectStoreFromList}
                />
              ))
            )}
          </div>
        </div>

        {/* 우측 컬럼: 스티키 카카오맵 (7 cols, 전역 헤더 h-16 아래 배치) */}
        <div
          className={cn(
            "lg:col-span-7 lg:sticky lg:top-20",
            mobileView === "list" ? "hidden lg:block" : "block",
          )}
        >
          <StoreMapView
            stores={filteredStores}
            selectedStore={selectedStore}
            selectionSeq={selectionSeq}
            locateSeq={locateSeq}
            onSelectStore={handleSelectStoreFromMap}
            userLocation={userLocation}
            onSdkReady={handleSdkReady}
            onSearchMapCenter={handleSearchMapCenter}
            isSearchingArea={isSearchingArea}
          />
        </div>
      </div>
    </div>
  );
}
