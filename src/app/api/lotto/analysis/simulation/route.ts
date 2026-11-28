import { createAdminClient } from "@/shared/lib/supabase/admin";
import { createClient } from "@/shared/lib/supabase/server";
import { getKstDayStartIso } from "@/shared/lib/date-utils";
import {
  supabaseErrorResponse,
  unexpectedErrorResponse,
} from "@/shared/lib/api/route-error";
import { NextRequest, NextResponse } from "next/server";
import { WinningSimulator } from "@/features/lotto/services/winning-simulator";
import { validateLottoNumbers } from "@/features/lotto/lib/validate-lotto-numbers";
import { LottoDraw } from "@/features/lotto/types";

const MAX_INT4 = 2_147_483_647;
const SIMULATION_SELECT =
  "drw_no, drw_no_date, drwt_no1, drwt_no2, drwt_no3, drwt_no4, drwt_no5, drwt_no6, bnus_no, first_win_amnt, first_accum_amnt, rnk2_win_amt, rnk3_win_amt, rnk4_win_amt, rnk5_win_amt";

function parseOptionalDrawNo(value: unknown): number | undefined | null {
  if (value === undefined) return undefined;
  if (
    typeof value !== "number" ||
    !Number.isInteger(value) ||
    value < 1 ||
    value > MAX_INT4
  ) {
    return null;
  }
  return value;
}

export async function POST(request: NextRequest) {
  try {
    const supabase = await createClient();

    const body = await request.json().catch(() => null);
    if (!body || typeof body !== "object") {
      return NextResponse.json(
        { error: "요청 형식이 올바르지 않습니다." },
        { status: 400 },
      );
    }

    const { numbers, drawRange } = body as {
      numbers?: unknown;
      drawRange?: { startDraw?: unknown; endDraw?: unknown };
    };

    if (!validateLottoNumbers(numbers)) {
      return NextResponse.json(
        { error: "1~45 범위의 서로 다른 번호 6개를 선택해주세요." },
        { status: 400 },
      );
    }

    let startDraw: number | undefined;
    let endDraw: number | undefined;

    if (drawRange !== undefined && drawRange !== null) {
      if (typeof drawRange !== "object") {
        return NextResponse.json(
          { error: "회차 범위 형식이 올바르지 않습니다." },
          { status: 400 },
        );
      }

      const parsedStart = parseOptionalDrawNo(drawRange.startDraw);
      const parsedEnd = parseOptionalDrawNo(drawRange.endDraw);
      if (parsedStart === null || parsedEnd === null) {
        return NextResponse.json(
          { error: "회차 범위는 1 이상의 정수여야 합니다." },
          { status: 400 },
        );
      }
      if (
        parsedStart !== undefined &&
        parsedEnd !== undefined &&
        parsedStart > parsedEnd
      ) {
        return NextResponse.json(
          { error: "시작 회차는 종료 회차보다 작거나 같아야 합니다." },
          { status: 400 },
        );
      }
      startDraw = parsedStart;
      endDraw = parsedEnd;
    }

    // 사용자 정보 조회 (선택)
    const {
      data: { user },
    } = await supabase.auth.getUser().catch(() => ({ data: { user: null } }));

    // 페이지네이션으로 선택 범위 회차 조회 (필요 컬럼만 선택)
    const PAGE_SIZE = 1000;
    const allLottoData: LottoDraw[] = [];
    let offset = 0;
    let hasMore = true;

    while (hasMore) {
      let query = supabase
        .from("lotto_draws")
        .select(SIMULATION_SELECT)
        .order("drw_no", { ascending: true })
        .range(offset, offset + PAGE_SIZE - 1);

      if (startDraw !== undefined) {
        query = query.gte("drw_no", startDraw);
      }
      if (endDraw !== undefined) {
        query = query.lte("drw_no", endDraw);
      }

      const { data: pageData, error: lottoError } = await query;

      if (lottoError) {
        return supabaseErrorResponse(lottoError);
      }

      if (!pageData || pageData.length === 0) {
        hasMore = false;
      } else {
        allLottoData.push(...(pageData as LottoDraw[]));
        if (pageData.length < PAGE_SIZE) {
          hasMore = false;
        } else {
          offset += PAGE_SIZE;
        }
      }
    }

    if (allLottoData.length === 0) {
      return NextResponse.json(
        { error: "선택한 회차 범위에 데이터가 없습니다." },
        { status: 400 },
      );
    }

    const simulator = new WinningSimulator(allLottoData);
    const result = simulator.simulate(numbers);

    // 비핵심 부가 작업(이력 저장·XP 지급)은 실패해도 시뮬레이션 응답을 깨지 않도록 격리
    if (user && user.email_confirmed_at) {
      try {
        const adminSupabase = createAdminClient();
        const { data: approved } = await adminSupabase
          .from("approved_users")
          .select("is_active")
          .eq("user_id", user.id)
          .maybeSingle();

        if (!approved || approved.is_active !== false) {
          const { error: insertError } = await supabase
            .from("analysis_results")
            .insert({
              user_id: user.id,
              analysis_type: "simulation",
              input_params: { numbers, drawRange: { startDraw, endDraw } },
              result_data: result,
              points_spent: 0,
            });

          if (!insertError) {
            const { count, error: countError } = await adminSupabase
              .from("analysis_results")
              .select("*", { count: "exact", head: true })
              .eq("user_id", user.id)
              .eq("analysis_type", "simulation")
              .gte("created_at", getKstDayStartIso());

            if (!countError && count === 1) {
              await adminSupabase.rpc("add_xp", {
                user_uuid: user.id,
                xp_to_add: 20,
              });
            }
          }
        }
      } catch (sideEffectErr) {
        console.warn(
          "[api/lotto/analysis/simulation] Non-critical persistence/XP skipped:",
          sideEffectErr,
        );
      }
    }

    return NextResponse.json({ success: true, data: result });
  } catch (err) {
    return unexpectedErrorResponse("api/lotto/analysis/simulation", err);
  }
}
