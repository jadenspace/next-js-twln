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
  searchPlaceLocation,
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
    radiusKm: 3,
    region: "전체",
    searchKeyword: "",
  });

  const [userLocation, setUserLocation] = useState<{
    lat: number;
    lng: number;
  } | null>(null);
  const [locationAccuracyMeters, setLocationAccuracyMeters] = useState<
    number | null
  >(null);
  const [searchAnchor, setSearchAnchor] = useState<{
    lat: number;
    lng: number;
    label: string;
    showOnMap?: boolean;
  } | null>(null);
  const [viewportRadiusKm, setViewportRadiusKm] = useState<number | null>(null);
  const [isLocating, setIsLocating] = useState(false);
  const [isSearchingPlace, setIsSearchingPlace] = useState(false);
  const [locateSeq, setLocateSeq] = useState(0);
  const [fitBoundsSeq, setFitBoundsSeq] = useState(0);
  const [searchTriggerSeq, setSearchTriggerSeq] = useState(0);
  const [selectedStore, setSelectedStore] = useState<LottoStore | null>(null);
  const [selectionSeq, setSelectionSeq] = useState(0);
  const [mobileView, setMobileView] = useState<"list" | "map">("list");

  // 카카오맵 SDK & 실시간 주변 판매점 상태
  const kakaoMapsRef = useRef<KakaoMapsNamespace | null>(null);
  const searchReqIdRef = useRef(0);
  const nextSearchNotifyRef = useRef<{ notify: boolean; label?: string }>({
    notify: false,
  });
  const [sdkReady, setSdkReady] = useState(false);
  const [realtimeStores, setRealtimeStores] = useState<LottoStore[]>([]);
  const [isSearchingArea, setIsSearchingArea] = useState(false);

  const activeOrigin = searchAnchor ?? userLocation;
  const effectiveRadiusKm = viewportRadiusKm ?? filter.radiusKm;

  const handleSdkReady = useCallback((maps: KakaoMapsNamespace) => {
    kakaoMapsRef.current = maps;
    setSdkReady(true);
  }, []);

  const runNearbySearch = useCallback(
    async (
      center: { lat: number; lng: number },
      radiusKm: number,
      notify = false,
      label?: string,
    ) => {
      const maps = kakaoMapsRef.current;
      if (!maps) return;

      const reqId = ++searchReqIdRef.current;
      setIsSearchingArea(true);
      try {
        const radiusMeters = radiusKm >= 9999 ? 20000 : radiusKm * 1000;
        const found = await searchNearbyLottoStores(
          maps,
          center,
          radiusMeters,
          "로또",
        );
        if (reqId !== searchReqIdRef.current) return;

        setRealtimeStores(found);
        if (notify) {
          const prefix = label ? `${label} 주변 ` : "주변 ";
          if (found.length > 0) {
            toast.success(
              `${prefix}실제 복권 판매점 ${found.length}곳을 찾았습니다.`,
            );
          } else {
            toast.info(
              `${prefix}반경 내 검색된 판매점이 없습니다. 지도를 축소하거나 반경을 넓혀보세요.`,
            );
          }
        }
      } finally {
        if (reqId === searchReqIdRef.current) {
          setIsSearchingArea(false);
        }
      }
    },
    [],
  );

  // "내 주변 판매점" 모드에서 기준 좌표·반경·명시 재검색 트리거 시 단일 경로로 카카오 Places 조회
  useEffect(() => {
    if (!sdkReady || filter.mode !== "nearby" || !activeOrigin) return;
    const { notify, label } = nextSearchNotifyRef.current;
    nextSearchNotifyRef.current = { notify: false };
    void runNearbySearch(activeOrigin, effectiveRadiusKm, notify, label);
  }, [
    sdkReady,
    filter.mode,
    effectiveRadiusKm,
    activeOrigin,
    searchTriggerSeq,
    runNearbySearch,
  ]);

  // 필터 변경 (전국 순위·지역 전환 시에만 지도 전체 범위 자동 맞춤, 주변 반경 선택 시 현 지도 반경 해제)
  const handleFilterChange = useCallback(
    (nextFilter: StoreFilterState) => {
      const switchedToCuratedMode =
        nextFilter.mode !== filter.mode && nextFilter.mode !== "nearby";
      const changedRegion =
        nextFilter.mode === "region" && nextFilter.region !== filter.region;

      if (switchedToCuratedMode || changedRegion) {
        setFitBoundsSeq((n) => n + 1);
      }
      if (nextFilter.mode !== "nearby") {
        setViewportRadiusKm(null);
      }
      setFilter(nextFilter);
    },
    [filter.mode, filter.region],
  );

  // 반경 프리셋 버튼 클릭 시 "현 지도 반경" 모드를 해제하고 선택한 반경으로 재조회
  const handleSelectRadius = useCallback((radiusKm: number) => {
    setViewportRadiusKm(null);
    nextSearchNotifyRef.current = { notify: false };
    setFilter((prev) => ({ ...prev, radiusKm }));
    setSearchTriggerSeq((n) => n + 1);
  }, []);

  // 지도 하단 "현 지도에서 로또 판매점 검색" 클릭 시 사용자가 맞춘 위치/줌을 그대로 유지한 채 화면 반경으로 검색
  const handleSearchMapCenter = useCallback(
    (center: { lat: number; lng: number }, visibleRadiusKm?: number) => {
      const nextViewportRadius =
        visibleRadiusKm && Number.isFinite(visibleRadiusKm)
          ? Number(visibleRadiusKm.toFixed(2))
          : null;

      nextSearchNotifyRef.current = { notify: true, label: "현 지도" };
      setViewportRadiusKm(nextViewportRadius);
      setSearchAnchor({
        lat: center.lat,
        lng: center.lng,
        label: "현 지도 중심",
        showOnMap: false,
      });
      setSelectedStore(null);
      setFilter((prev) => ({
        ...prev,
        mode: "nearby",
        region: "전체",
        searchKeyword: "",
      }));
      setSearchTriggerSeq((n) => n + 1);
    },
    [],
  );

  // 검색창 제출 ("신당역", "강남역", "스파" 등): 명당 이름 일치 우선 -> 없으면 카카오 장소 검색 이동
  const handleSearchPlace = useCallback(async (rawKeyword: string) => {
    const keyword = rawKeyword.trim();
    if (!keyword) return;

    const kwLower = keyword.toLowerCase();
    const matchedCurated = TOP_LOTTO_STORES.find((s) =>
      s.name.toLowerCase().includes(kwLower),
    );
    if (matchedCurated) {
      setSelectedStore(matchedCurated);
      setSelectionSeq((n) => n + 1);
      toast.success(`${matchedCurated.name} 위치로 이동했습니다.`);
      return;
    }

    const maps = kakaoMapsRef.current;
    if (!maps) {
      toast.error("카카오맵이 아직 준비 중입니다. 잠시 후 다시 시도해주세요.");
      return;
    }

    setIsSearchingPlace(true);
    try {
      const place = await searchPlaceLocation(maps, keyword);
      if (!place) {
        toast.error(
          `'${keyword}' 위치를 찾지 못했습니다. 역 이름이나 동 이름으로 다시 검색해보세요.`,
        );
        return;
      }

      nextSearchNotifyRef.current = { notify: true, label: place.label };
      setViewportRadiusKm(null);
      setSearchAnchor({ ...place, showOnMap: true });
      setSelectedStore(null);
      setLocateSeq((n) => n + 1);
      setFilter((prev) => ({
        ...prev,
        mode: "nearby",
        region: "전체",
        searchKeyword: "",
      }));
      setSearchTriggerSeq((n) => n + 1);
    } finally {
      setIsSearchingPlace(false);
    }
  }, []);

  // 내 GPS 위치 가져오기 (maximumAge: 0 으로 오래된 캐시 방지 + 정확도 오차 안내)
  const locateUser = useCallback(() => {
    if (!navigator.geolocation) {
      toast.error("브라우저가 위치 정보를 지원하지 않습니다.");
      return;
    }

    setIsLocating(true);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        const accuracy = Number.isFinite(pos.coords.accuracy)
          ? Math.round(pos.coords.accuracy)
          : null;
        nextSearchNotifyRef.current = { notify: false };
        setViewportRadiusKm(null);
        setSearchAnchor(null);
        setUserLocation({
          lat: pos.coords.latitude,
          lng: pos.coords.longitude,
        });
        setLocationAccuracyMeters(accuracy);
        setSelectedStore(null);
        setLocateSeq((n) => n + 1);
        setFilter((prev) => ({
          ...prev,
          mode: "nearby",
          region: "전체",
          searchKeyword: "",
        }));
        setSearchTriggerSeq((n) => n + 1);
        setIsLocating(false);

        if (accuracy !== null && accuracy >= 500) {
          const accText =
            accuracy >= 1000
              ? `${(accuracy / 1000).toFixed(1)}km`
              : `${accuracy}m`;
          toast.warning(
            `PC/IP 기반 추정 위치라 오차가 약 ±${accText}입니다. 상단 검색창에 '신당역'처럼 역·동 이름을 입력하면 정확히 찾을 수 있습니다.`,
          );
        } else {
          toast.success(
            accuracy
              ? `현재 위치가 확인되었습니다. (오차 ±${accuracy}m)`
              : "현재 위치가 확인되었습니다.",
          );
        }
      },
      (err) => {
        setIsLocating(false);
        let msg = "위치 정보를 가져올 수 없습니다.";
        if (err.code === err.PERMISSION_DENIED) {
          msg =
            "위치 정보 권한이 거부되었습니다. 상단 검색창에 역·동 이름을 직접 입력해 검색할 수 있습니다.";
        }
        toast.error(msg);
      },
      { enableHighAccuracy: true, timeout: 10000, maximumAge: 0 },
    );
  }, []);

  // 큐레이션 명당 24곳에 기준 좌표(검색 장소 또는 내 위치) 기준 거리 주입
  const curatedWithDistance: LottoStore[] = useMemo(() => {
    return TOP_LOTTO_STORES.map((store) => {
      const distanceKm = activeOrigin
        ? calculateHaversineDistance(
            activeOrigin.lat,
            activeOrigin.lng,
            store.latitude,
            store.longitude,
          )
        : undefined;
      return { ...store, distanceKm };
    });
  }, [activeOrigin]);

  // 필터링 및 정렬 로직
  const filteredStores = useMemo(() => {
    const baseList =
      filter.mode === "nearby"
        ? mergeCuratedAndRealtime(
            curatedWithDistance.filter((s) => {
              if (
                activeOrigin &&
                effectiveRadiusKm < 9999 &&
                s.distanceKm !== undefined
              ) {
                return s.distanceKm <= effectiveRadiusKm;
              }
              return realtimeStores.length === 0 || effectiveRadiusKm >= 9999;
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
  }, [
    curatedWithDistance,
    realtimeStores,
    filter,
    activeOrigin,
    effectiveRadiusKm,
  ]);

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
        description="카카오맵 기반으로 정밀 검증된 전국 17개 시·도 1등 명당 24곳과 역·동·내 주변 실제 로또 판매점을 실시간으로 확인하세요."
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
            onFilterChange={handleFilterChange}
            isLocating={isLocating}
            onLocateUser={locateUser}
            hasUserLocation={!!userLocation}
            onSearchPlace={handleSearchPlace}
            isSearchingPlace={isSearchingPlace}
            anchorLabel={searchAnchor?.label ?? null}
            onClearAnchor={() => {
              setSearchAnchor(null);
              setViewportRadiusKm(null);
              setRealtimeStores([]);
            }}
            locationAccuracyMeters={locationAccuracyMeters}
            customRadiusLabel={
              viewportRadiusKm !== null
                ? `현 지도 (~${
                    viewportRadiusKm < 1
                      ? `${Math.round(viewportRadiusKm * 1000)}m`
                      : `${viewportRadiusKm.toFixed(1)}km`
                  })`
                : null
            }
            onSelectRadius={handleSelectRadius}
          />

          <div className="flex justify-between items-center px-1 text-xs text-muted-foreground">
            <span className="font-semibold text-foreground flex items-center gap-1.5">
              총{" "}
              <strong className="text-primary">{filteredStores.length}</strong>
              곳의 판매점
              {(isSearchingArea || isSearchingPlace) && (
                <Loader2 className="w-3 h-3 animate-spin text-primary" />
              )}
            </span>
            <span>
              {filter.mode === "nearby"
                ? searchAnchor
                  ? `${searchAnchor.label} 기준 거리순`
                  : userLocation || realtimeStores.length > 0
                    ? "거리순 (카카오맵 실시간 반영)"
                    : "역·동 검색 또는 내 위치 허용 필요"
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
                  상단 검색창에 &ldquo;신당역&rdquo;처럼 역·동 이름을 입력 후{" "}
                  <strong>검색</strong> 버튼을 누르거나 지도 하단의 재검색
                  버튼을 이용해보세요.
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
            fitBoundsSeq={fitBoundsSeq}
            onSelectStore={handleSelectStoreFromMap}
            userLocation={userLocation}
            searchAnchor={searchAnchor}
            onSdkReady={handleSdkReady}
            onSearchMapCenter={handleSearchMapCenter}
            isSearchingArea={isSearchingArea}
          />
        </div>
      </div>
    </div>
  );
}
