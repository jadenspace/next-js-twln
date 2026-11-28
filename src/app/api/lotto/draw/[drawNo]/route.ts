import { createClient } from "@/shared/lib/supabase/server";
import {
  transformLottoData,
  type LottoDraw,
} from "@/features/lotto/api/lotto-api";
import { unexpectedErrorResponse } from "@/shared/lib/api/route-error";
import { NextRequest, NextResponse } from "next/server";

/**
 * 단건 회차 당첨 정보 조회 API (QR 당첨 확인 등 클라이언트 전용 프록시).
 *
 * 브라우저에서 dhlottery.co.kr 를 직접 호출하면 apex -> www 301 리다이렉트 시
 * CORS 헤더 누락으로 차단된다. 서버에서 Supabase lotto_draws 를 먼저 조회하고,
 * 아직 적재 전인 최신 회차는 서버-투-서버로 동행복권 API 를 조회해 반환한다.
 * 네트워크/DB 장애는 503 으로 명확히 분리해 "추첨 전"과 오인되지 않게 한다.
 */
export async function GET(
  _request: NextRequest,
  context: { params: Promise<{ drawNo: string }> },
) {
  try {
    const { drawNo: rawDrawNo } = await context.params;
    if (!/^\d+$/.test(rawDrawNo)) {
      return NextResponse.json(
        { error: "유효하지 않은 회차 번호입니다." },
        { status: 400 },
      );
    }

    const drawNo = Number(rawDrawNo);
    if (!Number.isSafeInteger(drawNo) || drawNo < 1 || drawNo > 100_000) {
      return NextResponse.json(
        { error: "회차 번호 범위를 벗어났습니다." },
        { status: 400 },
      );
    }

    // 1. Supabase lotto_draws 조회
    let dbErrorOccurred = false;
    try {
      const supabase = await createClient();
      const { data, error } = await supabase
        .from("lotto_draws")
        .select("*")
        .eq("drw_no", drawNo)
        .maybeSingle();

      if (error) {
        dbErrorOccurred = true;
        console.warn("[api/lotto/draw] DB lookup warning:", error.message);
      } else if (data) {
        return NextResponse.json(
          { status: "found", draw: data as LottoDraw },
          {
            headers: {
              "Cache-Control":
                "public, s-maxage=3600, stale-while-revalidate=86400",
            },
          },
        );
      }
    } catch (err) {
      dbErrorOccurred = true;
      console.warn("[api/lotto/draw] DB connection failed:", err);
    }

    // 2. DB 미적재 회차(방금 추첨된 최신 회차 또는 미추첨 회차) -> 서버에서 동행복권 공식 API 조회
    try {
      const url = `https://www.dhlottery.co.kr/lt645/selectPstLt645Info.do?srchLtEpsd=${drawNo}`;
      const res = await fetch(url, {
        headers: { Accept: "application/json" },
        signal: AbortSignal.timeout(8000),
      });

      if (!res.ok) {
        throw new Error(`Donghang API HTTP ${res.status}`);
      }

      const payload = (await res.json()) as {
        data?: { list?: Parameters<typeof transformLottoData>[0][] };
      };
      const item = payload?.data?.list?.[0];

      if (!item || !item.ltEpsd || item.ltEpsd === 0) {
        return NextResponse.json(
          { status: "pending", draw: null },
          {
            headers: {
              "Cache-Control":
                "public, s-maxage=60, stale-while-revalidate=300",
            },
          },
        );
      }

      const draw = transformLottoData(item);
      return NextResponse.json(
        { status: "found", draw },
        {
          headers: {
            "Cache-Control":
              "public, s-maxage=3600, stale-while-revalidate=86400",
          },
        },
      );
    } catch (apiErr) {
      // 최후 수단: 기존 lottoApi 헬퍼 재시도 불가 시 503 반환 (추첨 전으로 오인 방지)
      console.error("[api/lotto/draw] External API failed:", {
        drawNo,
        dbErrorOccurred,
        apiErr,
      });
      return NextResponse.json(
        {
          error: "당첨 정보를 불러오지 못했습니다. 잠시 후 다시 시도해주세요.",
        },
        { status: 503 },
      );
    }
  } catch (err) {
    return unexpectedErrorResponse("api/lotto/draw/[drawNo]", err);
  }
}
