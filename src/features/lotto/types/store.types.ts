export interface LottoStore {
  id: string;
  name: string;
  address: string;
  roadAddress?: string;
  telephone?: string;
  latitude: number;
  longitude: number;
  /** 역대 1등 배출 횟수 (실시간 검색 판매점은 0) */
  firstPrizeCount: number;
  /** 역대 2등 배출 횟수 */
  secondPrizeCount: number;
  /** 특이사항 (예: 전국 1위 최다 배출 등) */
  badge?: string;
  /** 시/도 구분 (예: 서울, 경기, 부산 등) */
  region: string;
  /** 내 위치 기준 거리 (km) - 계산 후 주입 */
  distanceKm?: number;
  /** 최근 1등 배출 회차 또는 비고 */
  description?: string;
  /** 카카오맵 Places 실시간 검색으로 조회된 일반 판매점 여부 */
  isRealtimePlace?: boolean;
  /** 카카오맵 장소 상세 페이지 URL */
  placeUrl?: string;
}

export type StoreFilterMode = "ranking" | "nearby" | "region";

export interface StoreFilterState {
  mode: StoreFilterMode;
  radiusKm: number; // 1, 3, 5, 10, 9999(전국)
  region: string; // "전체" | "서울" | "경기" | "부산" ...
  searchKeyword: string;
}
