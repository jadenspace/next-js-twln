"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";
import type * as LeafletNS from "leaflet";
import "leaflet/dist/leaflet.css";
import { LottoStore } from "../../types/store.types";
import { Loader2 } from "lucide-react";

interface StoreMapViewProps {
  stores: LottoStore[];
  selectedStore: LottoStore | null;
  selectionSeq?: number;
  locateSeq?: number;
  onSelectStore: (store: LottoStore) => void;
  userLocation: { lat: number; lng: number } | null;
}

/** 서울시청 (판매점도 내 위치도 없을 때의 기본 중심) */
const DEFAULT_CENTER: [number, number] = [37.5665, 126.978];

const PRIMARY_TILE_URL = "https://tile.openstreetmap.org/{z}/{x}/{y}.png";
const FALLBACK_TILE_URL =
  "https://basemaps.cartocdn.com/rastertiles/voyager/{z}/{x}/{y}{r}.png";

function escapeHtml(value: string): string {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

export function StoreMapView({
  stores,
  selectedStore,
  selectionSeq = 0,
  locateSeq = 0,
  onSelectStore,
  userLocation,
}: StoreMapViewProps) {
  const mapContainerRef = useRef<HTMLDivElement>(null);
  const mapInstanceRef = useRef<LeafletNS.Map | null>(null);
  const markersLayerRef = useRef<LeafletNS.LayerGroup | null>(null);
  const markersByIdRef = useRef<Map<string, LeafletNS.Marker>>(new Map());
  const userMarkerRef = useRef<LeafletNS.Marker | null>(null);
  // 모바일에서 지도가 hidden(0x0) 상태일 때 요청된 뷰 이동을 보관했다가
  // 지도가 실제 크기를 갖는 순간 실행한다.
  const pendingViewActionRef = useRef<(() => void) | null>(null);
  const lastHandledLocateSeqRef = useRef(0);
  const onSelectStoreRef = useRef(onSelectStore);

  useEffect(() => {
    onSelectStoreRef.current = onSelectStore;
  }, [onSelectStore]);

  const [L, setL] = useState<typeof LeafletNS | null>(null);
  const [loadFailed, setLoadFailed] = useState(false);

  const runWhenVisible = useCallback((action: () => void) => {
    const el = mapContainerRef.current;
    const map = mapInstanceRef.current;
    if (!el || !map) return;

    if (el.clientWidth > 0 && el.clientHeight > 0) {
      pendingViewActionRef.current = null;
      map.invalidateSize({ animate: false });
      action();
    } else {
      pendingViewActionRef.current = action;
    }
  }, []);

  useEffect(() => {
    let cancelled = false;
    import("leaflet")
      .then((mod) => {
        if (!cancelled) {
          setL(mod.default ?? (mod as unknown as typeof LeafletNS));
        }
      })
      .catch(() => {
        if (!cancelled) setLoadFailed(true);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  // 지도 인스턴스 초기화
  useEffect(() => {
    if (!L || !mapContainerRef.current || mapInstanceRef.current) return;

    const container = mapContainerRef.current;
    const map = L.map(container, {
      center: DEFAULT_CENTER,
      zoom: 11,
      zoomControl: false,
    });

    L.control.zoom({ position: "bottomright" }).addTo(map);

    let switchedToFallback = false;
    const primaryLayer = L.tileLayer(PRIMARY_TILE_URL, {
      maxZoom: 19,
      attribution:
        '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>',
    });

    primaryLayer.on("tileerror", () => {
      if (switchedToFallback || !mapInstanceRef.current) return;
      switchedToFallback = true;
      primaryLayer.remove();
      L.tileLayer(FALLBACK_TILE_URL, {
        maxZoom: 19,
        attribution:
          '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> &copy; CARTO',
      }).addTo(map);
    });

    primaryLayer.addTo(map);

    markersLayerRef.current = L.layerGroup().addTo(map);
    mapInstanceRef.current = map;

    // 모바일 탭 전환 등 컨테이너 크기가 0 -> 양수로 바뀔 때 크기 재계산 후 보류된 이동 실행
    const observer = new ResizeObserver(() => {
      if (container.clientWidth > 0 && container.clientHeight > 0) {
        map.invalidateSize({ animate: false });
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
      markersByIdRef.current.clear();
      map.remove();
      mapInstanceRef.current = null;
      markersLayerRef.current = null;
      userMarkerRef.current = null;
    };
  }, [L]);

  // 내 위치 마커 표시
  useEffect(() => {
    const map = mapInstanceRef.current;
    if (!L || !map) return;

    if (userMarkerRef.current) {
      userMarkerRef.current.remove();
      userMarkerRef.current = null;
    }
    if (!userLocation) return;

    const userIcon = L.divIcon({
      className: "custom-user-pin",
      html: `
        <div style="position:relative; width:20px; height:20px;">
          <div style="position:absolute; inset:-6px; background:#3b82f6; border-radius:50%; opacity:0.35;"></div>
          <div style="position:absolute; inset:0; background:#3b82f6; border-radius:50%; border:3px solid white; box-shadow:0 2px 6px rgba(0,0,0,0.3);"></div>
        </div>
      `,
      iconSize: [20, 20],
      iconAnchor: [10, 10],
    });

    userMarkerRef.current = L.marker([userLocation.lat, userLocation.lng], {
      icon: userIcon,
      zIndexOffset: 1000,
    })
      .bindPopup(
        "<div style='font-size:12px; font-weight:bold;'>📍 현재 내 위치</div>",
      )
      .addTo(map);
  }, [L, userLocation]);

  // 판매점 마커 렌더링 및 필터 결과에 맞춰 지도 범위 자동 조정
  useEffect(() => {
    const layer = markersLayerRef.current;
    const map = mapInstanceRef.current;
    if (!L || !layer || !map) return;

    layer.clearLayers();
    markersByIdRef.current.clear();

    stores.forEach((store) => {
      const isTopStore = store.firstPrizeCount >= 20;

      const iconHtml = isTopStore
        ? `
          <div style="background:#f59e0b; color:white; padding:4px 8px; border-radius:12px; font-weight:900; font-size:11px; display:flex; align-items:center; gap:3px; box-shadow:0 3px 8px rgba(0,0,0,0.35); border:2px solid white; white-space:nowrap; cursor:pointer;">
            <span>👑 ${store.firstPrizeCount}회</span>
          </div>
        `
        : `
          <div style="background:#ef4444; color:white; padding:3px 6px; border-radius:10px; font-weight:bold; font-size:10px; box-shadow:0 2px 6px rgba(0,0,0,0.25); border:1.5px solid white; white-space:nowrap; cursor:pointer;">
            <span>1등 ${store.firstPrizeCount}회</span>
          </div>
        `;

      const marker = L.marker([store.latitude, store.longitude], {
        icon: L.divIcon({
          className: "custom-store-pin",
          html: iconHtml,
          iconSize: isTopStore ? [64, 26] : [54, 22],
          iconAnchor: isTopStore ? [32, 13] : [27, 11],
        }),
      });

      const safeName = escapeHtml(store.name);
      const safeAddr = escapeHtml(store.roadAddress || store.address);

      const popupHtml = `
        <div style="min-width:180px; font-family:sans-serif; padding:4px;">
          <h4 style="margin:0; font-size:14px; font-weight:bold; color:#111;">${safeName}</h4>
          <p style="margin:4px 0 8px; font-size:11px; color:#666;">${safeAddr}</p>
          <div style="display:flex; gap:6px; margin-bottom:8px;">
            <span style="background:#fef3c7; color:#92400e; font-size:11px; font-weight:bold; padding:2px 6px; border-radius:4px;">
              👑 1등 ${store.firstPrizeCount}회
            </span>
            ${store.secondPrizeCount ? `<span style="background:#f3f4f6; color:#4b5563; font-size:11px; padding:2px 6px; border-radius:4px;">2등 ${store.secondPrizeCount}회</span>` : ""}
          </div>
          <a href="https://map.kakao.com/link/to/${encodeURIComponent(store.name)},${store.latitude},${store.longitude}" target="_blank" rel="noopener noreferrer" style="display:block; text-align:center; background:#facc15; color:#78350f; font-size:11px; font-weight:bold; padding:6px; border-radius:6px; text-decoration:none;">
            카카오맵으로 길찾기 ➜
          </a>
        </div>
      `;

      marker.bindPopup(popupHtml);
      marker.on("click", () => onSelectStoreRef.current(store));
      layer.addLayer(marker);
      markersByIdRef.current.set(store.id, marker);
    });

    // 필터된 판매점 집합이 바뀌면 지도가 해당 범위를 자연스럽게 보여주도록 조정
    if (stores.length === 1) {
      const only = stores[0];
      runWhenVisible(() => {
        map.setView([only.latitude, only.longitude], 14, { animate: true });
      });
    } else if (stores.length > 1) {
      const bounds = L.latLngBounds(
        stores.map((s) => [s.latitude, s.longitude] as [number, number]),
      );
      runWhenVisible(() => {
        map.fitBounds(bounds, { padding: [40, 40], maxZoom: 13 });
      });
    }
  }, [L, stores, runWhenVisible]);

  // "내 위치 찾기" 실행 시 사용자 위치로 이동
  useEffect(() => {
    const map = mapInstanceRef.current;
    if (!L || !map || !userLocation) return;
    if (locateSeq === 0 || locateSeq === lastHandledLocateSeqRef.current) {
      return;
    }
    lastHandledLocateSeqRef.current = locateSeq;

    runWhenVisible(() => {
      map.flyTo([userLocation.lat, userLocation.lng], 13, { duration: 0.9 });
      userMarkerRef.current?.openPopup();
    });
  }, [L, userLocation, locateSeq, runWhenVisible]);

  // 리스트/마커에서 판매점 선택 시 이동 및 팝업 오픈
  useEffect(() => {
    const map = mapInstanceRef.current;
    if (!L || !map || !selectedStore) return;

    runWhenVisible(() => {
      map.flyTo([selectedStore.latitude, selectedStore.longitude], 15, {
        duration: 0.9,
      });
      markersByIdRef.current.get(selectedStore.id)?.openPopup();
    });
  }, [L, selectedStore, selectionSeq, runWhenVisible]);

  return (
    <div className="relative w-full h-[420px] md:h-[580px] bg-muted/40 rounded-2xl overflow-hidden border shadow-sm">
      <div ref={mapContainerRef} className="absolute inset-0 z-0" />

      {(!L || loadFailed) && (
        <div className="absolute inset-0 flex flex-col items-center justify-center space-y-3 bg-background/80 z-20 px-6 text-center">
          {loadFailed ? (
            <p className="text-xs font-semibold text-destructive">
              지도를 불러오지 못했습니다. 새로고침 후 다시 시도해주세요.
            </p>
          ) : (
            <>
              <Loader2 className="w-8 h-8 text-primary animate-spin" />
              <p className="text-xs font-semibold text-muted-foreground">
                지도를 불러오는 중입니다...
              </p>
            </>
          )}
        </div>
      )}

      {/* 우측 상단 범례 */}
      <div className="absolute top-3 right-3 z-10 bg-background/90 backdrop-blur-md px-3 py-1.5 rounded-xl border shadow-sm text-[11px] font-medium flex items-center gap-3 pointer-events-none">
        <div className="flex items-center gap-1">
          <span className="w-2.5 h-2.5 rounded-full bg-amber-500 inline-block" />
          <span className="text-foreground">명당 (20회+)</span>
        </div>
        <div className="flex items-center gap-1">
          <span className="w-2.5 h-2.5 rounded-full bg-red-500 inline-block" />
          <span className="text-foreground">1등 배출</span>
        </div>
        {userLocation && (
          <div className="flex items-center gap-1">
            <span className="w-2.5 h-2.5 rounded-full bg-blue-500 inline-block" />
            <span className="text-foreground">내 위치</span>
          </div>
        )}
      </div>
    </div>
  );
}
