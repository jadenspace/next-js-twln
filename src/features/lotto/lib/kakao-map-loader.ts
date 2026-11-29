import type { LottoStore } from "../types/store.types";
import { calculateHaversineDistance } from "./geo-distance";

export interface KakaoLatLng {
  getLat(): number;
  getLng(): number;
}

export interface KakaoLatLngBounds {
  extend(latlng: KakaoLatLng): void;
  getSouthWest(): KakaoLatLng;
  getNorthEast(): KakaoLatLng;
}

export interface KakaoMapInstance {
  setCenter(latlng: KakaoLatLng): void;
  panTo(latlng: KakaoLatLng): void;
  setLevel(level: number, options?: { animate?: boolean }): void;
  getLevel(): number;
  getCenter(): KakaoLatLng;
  getBounds(): KakaoLatLngBounds;
  setBounds(
    bounds: KakaoLatLngBounds,
    paddingTop?: number,
    paddingRight?: number,
    paddingBottom?: number,
    paddingLeft?: number,
  ): void;
  relayout(): void;
  addControl(control: unknown, position: number): void;
}

export interface KakaoCustomOverlayInstance {
  setMap(map: KakaoMapInstance | null): void;
  setPosition(latlng: KakaoLatLng): void;
  setZIndex(zIndex: number): void;
}

export interface KakaoPlaceDocument {
  id: string;
  place_name: string;
  category_name: string;
  phone: string;
  address_name: string;
  road_address_name: string;
  x: string; // longitude
  y: string; // latitude
  place_url: string;
  distance?: string; // meters
}

export interface KakaoPlacesService {
  keywordSearch(
    keyword: string,
    callback: (result: KakaoPlaceDocument[], status: string) => void,
    options?: {
      location?: KakaoLatLng;
      radius?: number;
      sort?: string;
      size?: number;
      page?: number;
    },
  ): void;
}

export interface KakaoMapsNamespace {
  load(callback: () => void): void;
  LatLng: new (lat: number, lng: number) => KakaoLatLng;
  LatLngBounds: new () => KakaoLatLngBounds;
  Map: new (
    container: HTMLElement,
    options: { center: KakaoLatLng; level: number },
  ) => KakaoMapInstance;
  CustomOverlay: new (options: {
    position: KakaoLatLng;
    content: string | HTMLElement;
    xAnchor?: number;
    yAnchor?: number;
    zIndex?: number;
    clickable?: boolean;
  }) => KakaoCustomOverlayInstance;
  MapTypeControl: new () => unknown;
  ZoomControl: new () => unknown;
  ControlPosition: {
    TOPRIGHT: number;
    RIGHT: number;
    BOTTOMRIGHT: number;
    TOPLEFT: number;
  };
  event: {
    addListener(target: unknown, type: string, handler: () => void): void;
  };
  services: {
    Places: new () => KakaoPlacesService;
    Status: {
      OK: string;
      ZERO_RESULT: string;
      ERROR: string;
    };
    SortBy: {
      DISTANCE: string;
      ACCURACY: string;
    };
  };
}

declare global {
  interface Window {
    kakao?: {
      maps?: KakaoMapsNamespace;
    };
  }
}

let sdkLoadPromise: Promise<KakaoMapsNamespace> | null = null;

/**
 * 카카오맵 Web JS SDK (services 라이브러리 포함) 싱글톤 동적 로더.
 */
export function loadKakaoMapsSdk(appKey: string): Promise<KakaoMapsNamespace> {
  if (typeof window === "undefined") {
    return Promise.reject(
      new Error("브라우저 환경에서만 지도를 불러올 수 있습니다."),
    );
  }

  if (!appKey.trim()) {
    return Promise.reject(
      new Error(
        "카카오맵 API 키(NEXT_PUBLIC_KAKAO_MAP_KEY)가 설정되지 않았습니다.",
      ),
    );
  }

  if (window.kakao?.maps?.Map && window.kakao?.maps?.services) {
    return Promise.resolve(window.kakao.maps);
  }

  if (sdkLoadPromise) {
    return sdkLoadPromise;
  }

  sdkLoadPromise = new Promise<KakaoMapsNamespace>((resolve, reject) => {
    const existing = document.querySelector<HTMLScriptElement>(
      'script[data-kakao-maps-sdk="true"]',
    );

    const finalizeLoad = () => {
      if (!window.kakao?.maps) {
        sdkLoadPromise = null;
        reject(new Error("카카오맵 SDK 초기화에 실패했습니다."));
        return;
      }
      window.kakao.maps.load(() => {
        if (window.kakao?.maps?.Map) {
          resolve(window.kakao.maps);
        } else {
          sdkLoadPromise = null;
          reject(new Error("카카오맵 객체를 불러오지 못했습니다."));
        }
      });
    };

    const timeoutId = window.setTimeout(() => {
      sdkLoadPromise = null;
      reject(new Error("카카오맵 SDK 로드 시간이 초과되었습니다."));
    }, 10000);

    const onSuccess = () => {
      window.clearTimeout(timeoutId);
      finalizeLoad();
    };

    const onError = () => {
      window.clearTimeout(timeoutId);
      sdkLoadPromise = null;
      reject(
        new Error(
          "카카오맵 스크립트를 불러오지 못했습니다. 도메인 등록 또는 광고 차단기를 확인해주세요.",
        ),
      );
    };

    if (existing) {
      if (window.kakao?.maps) {
        onSuccess();
      } else {
        existing.addEventListener("load", onSuccess, { once: true });
        existing.addEventListener("error", onError, { once: true });
      }
      return;
    }

    const script = document.createElement("script");
    script.dataset.kakaoMapsSdk = "true";
    script.async = true;
    script.src = `https://dapi.kakao.com/v2/maps/sdk.js?appkey=${encodeURIComponent(
      appKey.trim(),
    )}&libraries=services&autoload=false`;
    script.addEventListener("load", onSuccess, { once: true });
    script.addEventListener("error", onError, { once: true });
    document.head.appendChild(script);
  });

  return sdkLoadPromise;
}

const REGION_PREFIX_MAP: [string, string][] = [
  ["서울", "서울"],
  ["경기", "경기"],
  ["인천", "인천"],
  ["부산", "부산"],
  ["대구", "대구"],
  ["광주", "광주"],
  ["대전", "대전"],
  ["울산", "울산"],
  ["세종", "세종"],
  ["강원", "강원"],
  ["충북", "충북"],
  ["충청북", "충북"],
  ["충남", "충남"],
  ["충청남", "충남"],
  ["전북", "전북"],
  ["전라북", "전북"],
  ["전남", "전남"],
  ["전라남", "전남"],
  ["경북", "경북"],
  ["경상북", "경북"],
  ["경남", "경남"],
  ["경상남", "경남"],
  ["제주", "제주"],
];

function extractRegionFromAddress(address: string): string {
  for (const [prefix, normalized] of REGION_PREFIX_MAP) {
    if (address.startsWith(prefix) || address.includes(prefix)) {
      return normalized;
    }
  }
  return "기타";
}

/**
 * 카카오맵 Places API 로 역·동·지명·주소의 대표 좌표를 조회한다.
 * (PC 브라우저 IP 기반 위치 추정 오차를 보완하기 위한 기준 위치 설정용)
 */
export function searchPlaceLocation(
  kakaoMaps: KakaoMapsNamespace,
  query: string,
): Promise<{ lat: number; lng: number; label: string } | null> {
  return new Promise((resolve) => {
    const trimmed = query.trim();
    if (!trimmed || !kakaoMaps.services?.Places) {
      resolve(null);
      return;
    }

    const places = new kakaoMaps.services.Places();
    places.keywordSearch(
      trimmed,
      (docs, status) => {
        if (
          status !== kakaoMaps.services.Status.OK ||
          !Array.isArray(docs) ||
          docs.length === 0
        ) {
          resolve(null);
          return;
        }
        const top = docs[0];
        const lat = Number(top.y);
        const lng = Number(top.x);
        if (!Number.isFinite(lat) || !Number.isFinite(lng)) {
          resolve(null);
          return;
        }
        resolve({
          lat,
          lng,
          label: top.place_name || trimmed,
        });
      },
      { size: 1 },
    );
  });
}

/**
 * 카카오맵 Places API 로 지정 좌표 주변의 실제 복권 판매점을 조회한다.
 */
export function searchNearbyLottoStores(
  kakaoMaps: KakaoMapsNamespace,
  center: { lat: number; lng: number },
  radiusMeters: number = 5000,
  keyword: string = "로또",
): Promise<LottoStore[]> {
  return new Promise((resolve) => {
    if (!kakaoMaps.services?.Places) {
      resolve([]);
      return;
    }

    const places = new kakaoMaps.services.Places();
    const clampedRadius = Math.min(
      20000,
      Math.max(500, Math.round(radiusMeters)),
    );
    const location = new kakaoMaps.LatLng(center.lat, center.lng);

    places.keywordSearch(
      keyword.trim() || "로또",
      (docs, status) => {
        if (status !== kakaoMaps.services.Status.OK || !Array.isArray(docs)) {
          resolve([]);
          return;
        }

        const mapped: LottoStore[] = docs
          .map((doc): LottoStore | null => {
            const lat = Number(doc.y);
            const lng = Number(doc.x);
            if (!Number.isFinite(lat) || !Number.isFinite(lng)) return null;

            const addr = doc.road_address_name || doc.address_name;
            const distanceKm =
              doc.distance && Number.isFinite(Number(doc.distance))
                ? Number(doc.distance) / 1000
                : calculateHaversineDistance(center.lat, center.lng, lat, lng);

            return {
              id: `kakao-${doc.id}`,
              name: doc.place_name,
              address: doc.address_name || addr,
              roadAddress: doc.road_address_name || undefined,
              telephone: doc.phone || undefined,
              latitude: lat,
              longitude: lng,
              firstPrizeCount: 0,
              secondPrizeCount: 0,
              region: extractRegionFromAddress(addr),
              distanceKm,
              isRealtimePlace: true,
              placeUrl: doc.place_url || undefined,
            };
          })
          .filter((item): item is LottoStore => item !== null);

        resolve(mapped);
      },
      {
        location,
        radius: clampedRadius,
        sort: kakaoMaps.services.SortBy.DISTANCE,
        size: 15,
      },
    );
  });
}
