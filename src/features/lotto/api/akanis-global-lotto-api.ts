import axios from "axios";
import type { LottoApiResponse, LottoResultDto } from "./lotto-api";

/**
 * Akanis Technologies (formerly WinTV / Editec) Drawing Machine Reference:
 * - South Korea Lotto 6/45 (Draw #263+): Akanis Venus (air-mix, 6/45 + 1 bonus)
 * - Eurojackpot (19 European countries): Akanis Venus (air-mix, 5/50) + Akanis Perle (2/12)
 * - EuroMillions (9 European countries): Akanis Stresa (paddle-mix, 5/50) + Akanis Paquerette (air-mix, 2/12)
 */

export interface EurojackpotDrawDto {
  id: number;
  gameName: string;
  brandName: string;
  drawTime: number;
  status: string;
  results?: Array<{
    primary: string[];
    secondary: string[];
  }>;
}

export interface LottolandEurojackpotDto {
  last: {
    nr: number;
    drawingDate: string;
    numbers: number[];
    euroNumbers: number[];
  };
}

export interface EuroMillionsDrawDto {
  id: number;
  draw_id: number;
  date: string;
  has_winner: boolean;
  numbers: string[];
  stars: string[];
}

export interface NormalizedGlobalDraw {
  jurisdiction: "KR" | "EU_EUROJACKPOT" | "EU_EUROMILLIONS";
  game: string;
  manufacturer: "Akanis Technologies" | "Smartplay International";
  machineModel: "Venus" | "Stresa" | "Halogen";
  drawNo: number;
  drawDate: string;
  poolSize: number;
  numbers: number[];
  bonusNumbers: number[];
}

const VEIKKAUS_HEADERS = {
  Accept: "application/json",
  "X-ESA-API-Key": "ROBOT",
} as const;

export const akanisGlobalLottoApi = {
  /**
   * Fetch all South Korean Lotto 6/45 historical draws in a single bulk call.
   * Draws #1-#262 used Smartplay Halogen; Draws #263+ use Akanis Venus.
   */
  async fetchAllKoreanLottoDraws(): Promise<NormalizedGlobalDraw[]> {
    const url =
      "https://www.dhlottery.co.kr/lt645/selectPstLt645Info.do?srchLtEpsd=all";
    const response = await axios.get<LottoApiResponse>(url, { timeout: 25000 });
    const list: LottoResultDto[] = response.data?.data?.list ?? [];

    return list
      .filter((item) => item.ltEpsd > 0)
      .map((item) => {
        const ymd = item.ltRflYmd;
        const drawDate =
          ymd.length === 8
            ? `${ymd.slice(0, 4)}-${ymd.slice(4, 6)}-${ymd.slice(6, 8)}`
            : ymd;
        const isVenus = item.ltEpsd >= 263;
        return {
          jurisdiction: "KR" as const,
          game: "Lotto 6/45",
          manufacturer: isVenus
            ? ("Akanis Technologies" as const)
            : ("Smartplay International" as const),
          machineModel: isVenus ? ("Venus" as const) : ("Halogen" as const),
          drawNo: item.ltEpsd,
          drawDate,
          poolSize: 45,
          numbers: [
            item.tm1WnNo,
            item.tm2WnNo,
            item.tm3WnNo,
            item.tm4WnNo,
            item.tm5WnNo,
            item.tm6WnNo,
          ].sort((a, b) => a - b),
          bonusNumbers: [item.bnsWnNo],
        };
      })
      .sort((a, b) => a.drawNo - b.drawNo);
  },

  /**
   * Fetch Eurojackpot draw by sequential draw ID from Veikkaus official REST API.
   * Primary 5/50 numbers use the Akanis Technologies Venus machine.
   */
  async fetchEurojackpotDrawById(
    drawId: number,
  ): Promise<NormalizedGlobalDraw | null> {
    const url = `https://www.veikkaus.fi/api/draw-results/v1/games/EJACKPOT/draws/${drawId}`;
    const response = await axios.get<EurojackpotDrawDto>(url, {
      headers: VEIKKAUS_HEADERS,
      timeout: 10000,
    });
    const result = response.data?.results?.[0];
    if (!result || !result.primary?.length) {
      return null;
    }

    const drawDate = new Date(response.data.drawTime)
      .toISOString()
      .slice(0, 10);

    return {
      jurisdiction: "EU_EUROJACKPOT",
      game: "Eurojackpot 5/50",
      manufacturer: "Akanis Technologies",
      machineModel: "Venus",
      drawNo: response.data.id,
      drawDate,
      poolSize: 50,
      numbers: result.primary.map(Number).sort((a, b) => a - b),
      bonusNumbers: (result.secondary ?? []).map(Number).sort((a, b) => a - b),
    };
  },

  /**
   * Fetch Eurojackpot draws for an ISO week (e.g. "2026-W48") from Veikkaus official REST API.
   */
  async fetchEurojackpotDrawsByWeek(
    isoWeek: string,
  ): Promise<NormalizedGlobalDraw[]> {
    const url = `https://www.veikkaus.fi/api/draw-results/v1/games/EJACKPOT/draws/by-week/${encodeURIComponent(isoWeek)}`;
    const response = await axios.get<EurojackpotDrawDto[]>(url, {
      headers: VEIKKAUS_HEADERS,
      timeout: 10000,
    });

    return (response.data ?? [])
      .filter((d) => Boolean(d.results?.[0]?.primary?.length))
      .map((d) => {
        const res = d.results![0];
        return {
          jurisdiction: "EU_EUROJACKPOT" as const,
          game: "Eurojackpot 5/50",
          manufacturer: "Akanis Technologies" as const,
          machineModel: "Venus" as const,
          drawNo: d.id,
          drawDate: new Date(d.drawTime).toISOString().slice(0, 10),
          poolSize: 50,
          numbers: res.primary.map(Number).sort((a, b) => a - b),
          bonusNumbers: (res.secondary ?? []).map(Number).sort((a, b) => a - b),
        };
      });
  },

  /**
   * Fetch latest Eurojackpot draw from Lottoland public REST endpoint (fallback mirror).
   */
  async fetchLatestEurojackpotMirror(): Promise<NormalizedGlobalDraw> {
    const url = "https://www.lottoland.com/api/drawings/euroJackpot";
    const response = await axios.get<LottolandEurojackpotDto>(url, {
      timeout: 10000,
    });
    const last = response.data.last;
    return {
      jurisdiction: "EU_EUROJACKPOT",
      game: "Eurojackpot 5/50",
      manufacturer: "Akanis Technologies",
      machineModel: "Venus",
      drawNo: last.nr,
      drawDate: last.drawingDate,
      poolSize: 50,
      numbers: [...last.numbers].sort((a, b) => a - b),
      bonusNumbers: [...last.euroNumbers].sort((a, b) => a - b),
    };
  },

  /**
   * Fetch all historical EuroMillions draws (Akanis Stresa 5/50 + Paquerette 2/12).
   */
  async fetchAllEuroMillionsDraws(): Promise<NormalizedGlobalDraw[]> {
    const url = "https://euromillions.api.pedromealha.dev/v1/draws";
    const response = await axios.get<EuroMillionsDrawDto[]>(url, {
      timeout: 25000,
    });

    return (response.data ?? []).map((item) => ({
      jurisdiction: "EU_EUROMILLIONS" as const,
      game: "EuroMillions 5/50",
      manufacturer: "Akanis Technologies" as const,
      machineModel: "Stresa" as const,
      drawNo: item.id,
      drawDate: item.date,
      poolSize: 50,
      numbers: item.numbers.map(Number).sort((a, b) => a - b),
      bonusNumbers: item.stars.map(Number).sort((a, b) => a - b),
    }));
  },
};
