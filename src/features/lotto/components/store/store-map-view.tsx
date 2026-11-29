"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";
import { LottoStore } from "../../types/store.types";
import {
  loadKakaoMapsSdk,
  type KakaoCustomOverlayInstance,
  type KakaoMapInstance,
  type KakaoMapsNamespace,
} from "../../lib/kakao-map-loader";
import { Loader2, Search } from "lucide-react";

interface StoreMapViewProps {
  stores: LottoStore[];
  selectedStore: LottoStore | null;
  selectionSeq?: number;
  locateSeq?: number;
  onSelectStore: (store: LottoStore) => void;
  userLocation: { lat: number; lng: number } | null;
  /** 카카오맵 SDK 초기화 완료 콜백 (주변 판매점 실시간 검색용) */
  onSdkReady?: (kakaoMaps: KakaoMapsNamespace) => void;
  /** 지도 현재 중심 좌표로 실시간 판매점 검색 요청 */
  onSearchMapCenter?: (center: { lat: number; lng: number }) => void;
  isSearchingArea?: boolean;
}

/** 서울시청 (판매점도 내 위치도 없을 때의 기본 중심) */
const DEFAULT_CENTER = { lat: 37.5665, lng: 126.978 };

function escapeHtml(value: string): string {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

function createPinElement(
  store: LottoStore,
  isSelected: boolean,
  onClick: () => void,
): HTMLButtonElement {
  const btn = document.createElement("button");
  btn.type = "button";
  btn.setAttribute("aria-label", `${store.name} 위치 보기`);

  const isTopStore = !store.isRealtimePlace && store.firstPrizeCount >= 20;
  const isRealtime = Boolean(store.isRealtimePlace);

  const bg = isRealtime ? "#10b981" : isTopStore ? "#f59e0b" : "#ef4444";

  const label = isRealtime
    ? `📍 ${escapeHtml(store.name.length > 9 ? `${store.name.slice(0, 9)}…` : store.name)}`
    : isTopStore
      ? `👑 ${store.firstPrizeCount}회`
      : `1등 ${store.firstPrizeCount}회`;

  const ring = isSelected
    ? "box-shadow:0 0 0 3px #1d4ed8, 0 4px 12px rgba(0,0,0,0.4); transform:scale(1.1);"
    : "box-shadow:0 3px 8px rgba(0,0,0,0.32);";

  btn.style.cssText = `
    background:${bg};
    color:#ffffff;
    padding:${isTopStore ? "4px 9px" : "3px 7px"};
    border-radius:12px;
    font-weight:800;
    font-size:${isTopStore ? "11px" : "10px"};
    line-height:1.2;
    border:2px solid #ffffff;
    white-space:nowrap;
    cursor:pointer;
    transition:transform 0.15s ease;
    ${ring}
  `;
  btn.innerHTML = label;
  btn.addEventListener("click", (e) => {
    e.stopPropagation();
    onClick();
  });

  return btn;
}

function createPopupElement(
  store: LottoStore,
  onClose: () => void,
): HTMLDivElement {
  const safeName = escapeHtml(store.name);
  const safeAddr = escapeHtml(store.roadAddress || store.address);
  const safePhone = store.telephone ? escapeHtml(store.telephone) : "";

  const kakaoToUrl = `https://map.kakao.com/link/to/${encodeURIComponent(
    store.name,
  )},${store.latitude},${store.longitude}`;
  const roadviewUrl = `https://map.kakao.com/link/roadview/${store.latitude},${store.longitude}`;

  const badgesHtml = store.isRealtimePlace
    ? `<span style="background:#d1fae5; color:#065f46; font-size:11px; font-weight:700; padding:2px 6px; border-radius:4px;">카카오맵 실시간 판매점</span>`
    : `<span style="background:#fef3c7; color:#92400e; font-size:11px; font-weight:700; padding:2px 6px; border-radius:4px;">👑 1등 ${store.firstPrizeCount}회</span>${
        store.secondPrizeCount > 0
          ? `<span style="background:#f3f4f6; color:#4b5563; font-size:11px; padding:2px 6px; border-radius:4px;">2등 ${store.secondPrizeCount}회</span>`
          : ""
      }`;

  const wrap = document.createElement("div");
  wrap.style.cssText = `
    background:#ffffff;
    color:#111827;
    border:1px solid #e5e7eb;
    border-radius:12px;
    padding:10px 12px;
    min-width:210px;
    max-width:260px;
    box-shadow:0 8px 24px rgba(0,0,0,0.22);
    font-family:sans-serif;
    position:relative;
    margin-bottom:26px;
  `;

  wrap.innerHTML = `
    <div style="display:flex; align-items:flex-start; justify-content:space-between; gap:8px;">
      <h4 style="margin:0; font-size:13px; font-weight:800; color:#111827; line-height:1.3; word-break:keep-all;">${safeName}</h4>
      <button type="button" data-close="true" aria-label="팝업 닫기" style="border:none; background:transparent; color:#6b7280; font-size:16px; line-height:1; cursor:pointer; padding:0 2px;">×</button>
    </div>
    <p style="margin:4px 0 6px; font-size:11px; color:#4b5563; line-height:1.35; white-space:normal; word-break:keep-all;">${safeAddr}</p>
    ${safePhone ? `<p style="margin:0 0 6px; font-size:11px; color:#6b7280;">☎ ${safePhone}</p>` : ""}
    <div style="display:flex; flex-wrap:wrap; gap:5px; margin-bottom:8px;">
      ${badgesHtml}
    </div>
    <div style="display:flex; gap:6px;">
      <a href="${kakaoToUrl}" target="_blank" rel="noopener noreferrer" style="flex:1; text-align:center; background:#fee500; color:#191919; font-size:11px; font-weight:800; padding:6px 8px; border-radius:7px; text-decoration:none;">길찾기</a>
      <a href="${roadviewUrl}" target="_blank" rel="noopener noreferrer" style="flex:1; text-align:center; background:#f3f4f6; color:#1f2937; font-size:11px; font-weight:700; padding:6px 8px; border-radius:7px; text-decoration:none;">로드뷰</a>
    </div>
  `;

  wrap.addEventListener("click", (e) => e.stopPropagation());
  const closeBtn = wrap.querySelector<HTMLButtonElement>('[data-close="true"]');
  closeBtn?.addEventListener("click", (e) => {
    e.stopPropagation();
    onClose();
  });

  return wrap;
}

export function StoreMapView({
  stores,
  selectedStore,
  selectionSeq = 0,
  locateSeq = 0,
  onSelectStore,
  userLocation,
  onSdkReady,
  onSearchMapCenter,
  isSearchingArea = false,
}: StoreMapViewProps) {
  const mapContainerRef = useRef<HTMLDivElement>(null);
  const mapInstanceRef = useRef<KakaoMapInstance | null>(null);
  const storeOverlaysRef = useRef<KakaoCustomOverlayInstance[]>([]);
  const popupOverlayRef = useRef<KakaoCustomOverlayInstance | null>(null);
  const userOverlayRef = useRef<KakaoCustomOverlayInstance | null>(null);
  // 모바일 hidden(0x0) -> visible 전환 시 보류된 뷰 이동을 실행
  const pendingViewActionRef = useRef<(() => void) | null>(null);
  const lastHandledLocateSeqRef = useRef(0);
  const onSelectStoreRef = useRef(onSelectStore);
  const onSdkReadyRef = useRef(onSdkReady);

  useEffect(() => {
    onSelectStoreRef.current = onSelectStore;
  }, [onSelectStore]);

  useEffect(() => {
    onSdkReadyRef.current = onSdkReady;
  }, [onSdkReady]);

  const [kakaoMaps, setKakaoMaps] = useState<KakaoMapsNamespace | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);

  const runWhenVisible = useCallback((action: () => void) => {
    const el = mapContainerRef.current;
    const map = mapInstanceRef.current;
    if (!el || !map) return;

    if (el.clientWidth > 0 && el.clientHeight > 0) {
      pendingViewActionRef.current = null;
      map.relayout();
      action();
    } else {
      pendingViewActionRef.current = action;
    }
  }, []);

  const closePopup = useCallback(() => {
    if (popupOverlayRef.current) {
      popupOverlayRef.current.setMap(null);
      popupOverlayRef.current = null;
    }
  }, []);

  const openPopupForStore = useCallback(
    (maps: KakaoMapsNamespace, map: KakaoMapInstance, store: LottoStore) => {
      closePopup();
      const content = createPopupElement(store, closePopup);
      const overlay = new maps.CustomOverlay({
        position: new maps.LatLng(store.latitude, store.longitude),
        content,
        xAnchor: 0.5,
        yAnchor: 1,
        zIndex: 50,
        clickable: true,
      });
      overlay.setMap(map);
      popupOverlayRef.current = overlay;
    },
    [closePopup],
  );

  // 카카오맵 SDK 로드
  useEffect(() => {
    let cancelled = false;
    const apiKey = process.env.NEXT_PUBLIC_KAKAO_MAP_KEY ?? "";

    loadKakaoMapsSdk(apiKey)
      .then((maps) => {
        if (!cancelled) {
          setKakaoMaps(maps);
          onSdkReadyRef.current?.(maps);
        }
      })
      .catch((err: unknown) => {
        if (!cancelled) {
          setLoadError(
            err instanceof Error
              ? err.message
              : "카카오맵을 불러오지 못했습니다.",
          );
        }
      });

    return () => {
      cancelled = true;
    };
  }, []);

  // 지도 인스턴스 초기화
  useEffect(() => {
    if (!kakaoMaps || !mapContainerRef.current || mapInstanceRef.current) {
      return;
    }

    const container = mapContainerRef.current;
    const map = new kakaoMaps.Map(container, {
      center: new kakaoMaps.LatLng(DEFAULT_CENTER.lat, DEFAULT_CENTER.lng),
      level: 8,
    });

    // 일반지도 / 스카이뷰 및 확대·축소 컨트롤 추가
    map.addControl(
      new kakaoMaps.MapTypeControl(),
      kakaoMaps.ControlPosition.TOPLEFT,
    );
    map.addControl(
      new kakaoMaps.ZoomControl(),
      kakaoMaps.ControlPosition.RIGHT,
    );

    kakaoMaps.event.addListener(map, "click", () => {
      closePopup();
    });

    mapInstanceRef.current = map;

    const observer = new ResizeObserver(() => {
      if (container.clientWidth > 0 && container.clientHeight > 0) {
        map.relayout();
        if (pendingViewActionRef.current) {
          const action = pendingViewActionRef.current;
          pendingViewActionRef.current = null;
          action();
        }
      }
    });
    observer.observe(container);

    return () => {
      observer.disconnect();
      pendingViewActionRef.current = null;
      closePopup();
      storeOverlaysRef.current.forEach((ov) => ov.setMap(null));
      storeOverlaysRef.current = [];
      userOverlayRef.current?.setMap(null);
      userOverlayRef.current = null;
      mapInstanceRef.current = null;
    };
  }, [kakaoMaps, closePopup]);

  // 내 위치 마커 표시
  useEffect(() => {
    const map = mapInstanceRef.current;
    if (!kakaoMaps || !map) return;

    if (userOverlayRef.current) {
      userOverlayRef.current.setMap(null);
      userOverlayRef.current = null;
    }
    if (!userLocation) return;

    const userPinHtml = `
      <div title="현재 내 위치" style="position:relative; width:20px; height:20px; pointer-events:none;">
        <div style="position:absolute; inset:-7px; background:#3b82f6; border-radius:50%; opacity:0.3;"></div>
        <div style="position:absolute; inset:0; background:#2563eb; border-radius:50%; border:3px solid #ffffff; box-shadow:0 2px 6px rgba(0,0,0,0.35);"></div>
      </div>
    `;

    const userOverlay = new kakaoMaps.CustomOverlay({
      position: new kakaoMaps.LatLng(userLocation.lat, userLocation.lng),
      content: userPinHtml,
      xAnchor: 0.5,
      yAnchor: 0.5,
      zIndex: 40,
    });
    userOverlay.setMap(map);
    userOverlayRef.current = userOverlay;
  }, [kakaoMaps, userLocation]);

  // 판매점 마커 렌더링 및 범위 자동 조정
  useEffect(() => {
    const map = mapInstanceRef.current;
    if (!kakaoMaps || !map) return;

    storeOverlaysRef.current.forEach((ov) => ov.setMap(null));
    storeOverlaysRef.current = [];

    const selectedId = selectedStore?.id ?? null;

    stores.forEach((store) => {
      const isSelected = store.id === selectedId;
      const el = createPinElement(store, isSelected, () => {
        onSelectStoreRef.current(store);
        openPopupForStore(kakaoMaps, map, store);
      });

      const overlay = new kakaoMaps.CustomOverlay({
        position: new kakaoMaps.LatLng(store.latitude, store.longitude),
        content: el,
        xAnchor: 0.5,
        yAnchor: 0.5,
        zIndex: isSelected ? 30 : store.isRealtimePlace ? 10 : 20,
        clickable: true,
      });
      overlay.setMap(map);
      storeOverlaysRef.current.push(overlay);
    });
  }, [kakaoMaps, stores, selectedStore?.id, openPopupForStore]);

  // 필터된 판매점 목록이 바뀔 때 지도 범위 자동 맞춤
  useEffect(() => {
    const map = mapInstanceRef.current;
    if (!kakaoMaps || !map) return;
    if (stores.length === 0) return;

    if (stores.length === 1) {
      const only = stores[0];
      runWhenVisible(() => {
        map.setLevel(4);
        map.panTo(new kakaoMaps.LatLng(only.latitude, only.longitude));
      });
      return;
    }

    const bounds = new kakaoMaps.LatLngBounds();
    stores.forEach((s) =>
      bounds.extend(new kakaoMaps.LatLng(s.latitude, s.longitude)),
    );
    if (userLocation && stores.some((s) => s.isRealtimePlace)) {
      bounds.extend(new kakaoMaps.LatLng(userLocation.lat, userLocation.lng));
    }

    runWhenVisible(() => {
      map.setBounds(bounds, 56, 56, 56, 56);
    });
  }, [kakaoMaps, stores, userLocation, runWhenVisible]);

  // "내 위치 찾기" 실행 시 사용자 위치로 이동
  useEffect(() => {
    const map = mapInstanceRef.current;
    if (!kakaoMaps || !map || !userLocation) return;
    if (locateSeq === 0 || locateSeq === lastHandledLocateSeqRef.current) {
      return;
    }
    lastHandledLocateSeqRef.current = locateSeq;

    runWhenVisible(() => {
      map.setLevel(5);
      map.panTo(new kakaoMaps.LatLng(userLocation.lat, userLocation.lng));
    });
  }, [kakaoMaps, userLocation, locateSeq, runWhenVisible]);

  // 리스트/마커에서 판매점 선택 시 이동 및 팝업 오픈
  useEffect(() => {
    const map = mapInstanceRef.current;
    if (!kakaoMaps || !map || !selectedStore) return;

    runWhenVisible(() => {
      if (map.getLevel() > 4) {
        map.setLevel(3);
      }
      map.panTo(
        new kakaoMaps.LatLng(selectedStore.latitude, selectedStore.longitude),
      );
      openPopupForStore(kakaoMaps, map, selectedStore);
    });
  }, [
    kakaoMaps,
    selectedStore,
    selectionSeq,
    runWhenVisible,
    openPopupForStore,
  ]);

  const handleSearchCurrentArea = () => {
    const map = mapInstanceRef.current;
    if (!map || !onSearchMapCenter) return;
    const center = map.getCenter();
    onSearchMapCenter({ lat: center.getLat(), lng: center.getLng() });
  };

  return (
    <div className="relative w-full h-[440px] md:h-[600px] bg-muted/40 rounded-2xl overflow-hidden border shadow-sm">
      <div ref={mapContainerRef} className="absolute inset-0 z-0" />

      {(!kakaoMaps || loadError) && (
        <div className="absolute inset-0 flex flex-col items-center justify-center space-y-3 bg-background/85 z-20 px-6 text-center">
          {loadError ? (
            <p className="text-xs font-semibold text-destructive max-w-xs leading-relaxed">
              {loadError}
            </p>
          ) : (
            <>
              <Loader2 className="w-8 h-8 text-primary animate-spin" />
              <p className="text-xs font-semibold text-muted-foreground">
                카카오맵을 불러오는 중입니다...
              </p>
            </>
          )}
        </div>
      )}

      {/* 우측 상단 범례 */}
      <div className="absolute top-3 right-3 z-10 bg-background/95 backdrop-blur-md px-3 py-1.5 rounded-xl border shadow-sm text-[11px] font-medium flex flex-wrap items-center gap-2.5 pointer-events-none">
        <div className="flex items-center gap-1">
          <span className="w-2.5 h-2.5 rounded-full bg-amber-500 inline-block" />
          <span className="text-foreground">명당 (20회+)</span>
        </div>
        <div className="flex items-center gap-1">
          <span className="w-2.5 h-2.5 rounded-full bg-red-500 inline-block" />
          <span className="text-foreground">1등 명당</span>
        </div>
        <div className="flex items-center gap-1">
          <span className="w-2.5 h-2.5 rounded-full bg-emerald-500 inline-block" />
          <span className="text-foreground">주변 판매점</span>
        </div>
        {userLocation && (
          <div className="flex items-center gap-1">
            <span className="w-2.5 h-2.5 rounded-full bg-blue-600 inline-block" />
            <span className="text-foreground">내 위치</span>
          </div>
        )}
      </div>

      {/* 하단 중앙: 현 지도 위치에서 실제 판매점 재검색 */}
      {kakaoMaps && onSearchMapCenter && (
        <button
          type="button"
          onClick={handleSearchCurrentArea}
          disabled={isSearchingArea}
          className="absolute bottom-4 left-1/2 -translate-x-1/2 z-10 flex items-center gap-1.5 rounded-full bg-background/95 hover:bg-background text-foreground border shadow-md px-4 py-2 text-xs font-bold transition-all active:scale-95 disabled:opacity-60"
        >
          {isSearchingArea ? (
            <Loader2 className="w-3.5 h-3.5 animate-spin text-primary" />
          ) : (
            <Search className="w-3.5 h-3.5 text-primary" />
          )}
          현 지도에서 로또 판매점 검색
        </button>
      )}
    </div>
  );
}
