#!/usr/bin/env python3
"""
Rigorous Quantitative, Game-Theoretic (Pari-Mutuel EV), Combinatorial, and
Walk-Forward Out-of-Sample Backtest Audit of `weekly-strategy-lab.ts` across all 1,251 Korean Lotto 6/45 draws.
"""

import itertools
import json
import math
import os
import time
import urllib.request
import numpy as np
from scipy import stats

import matplotlib
matplotlib.use("Agg")
import matplotlib.pyplot as plt

OUT_DIR = "/home/kimyeonho/jadenspace/next-js-twln/data/lottery-research"
ARTIFACT_DIR = "/home/kimyeonho/.gemini/antigravity-cli/brain/23ddffde-b539-4056-91db-275ed45bde42"
os.makedirs(OUT_DIR, exist_ok=True)


def fetch_full_kr_dto():
    cache_path = os.path.join(OUT_DIR, "kr_lotto_645_full_dto.json")
    if os.path.exists(cache_path):
        with open(cache_path, encoding="utf-8") as f:
            return json.load(f)
    url = "https://www.dhlottery.co.kr/lt645/selectPstLt645Info.do?srchLtEpsd=all"
    req = urllib.request.Request(url, headers={"User-Agent": "Mozilla/5.0"})
    with urllib.request.urlopen(req, timeout=25) as resp:
        data = json.loads(resp.read().decode("utf-8"))["data"]["list"]
    data.sort(key=lambda x: int(x["ltEpsd"]))
    with open(cache_path, "w", encoding="utf-8") as f:
        json.dump(data, f, ensure_ascii=False)
    return data


def calc_ac(sorted_nums):
    diffs = set()
    for i in range(6):
        for j in range(i + 1, 6):
            diffs.add(sorted_nums[j] - sorted_nums[i])
    return len(diffs) - 5


def count_consec(sorted_nums):
    c = 0
    for i in range(5):
        if sorted_nums[i + 1] == sorted_nums[i] + 1:
            c += 1
    return c


def has_three_consec(sorted_nums):
    for i in range(4):
        if sorted_nums[i + 1] == sorted_nums[i] + 1 and sorted_nums[i + 2] == sorted_nums[i] + 2:
            return True
    return False


def max_same_section(sorted_nums):
    cnt = {}
    for n in sorted_nums:
        s = (n - 1) // 5
        cnt[s] = cnt.get(s, 0) + 1
    m = max(cnt.values())
    return m if m >= 2 else 1


def max_same_end(sorted_nums):
    cnt = {}
    for n in sorted_nums:
        e = n % 10
        cnt[e] = cnt.get(e, 0) + 1
    m = max(cnt.values())
    return m if m >= 2 else 1


def max_omr_line(sorted_nums):
    rc = {}
    cc = {}
    for n in sorted_nums:
        r = (n - 1) // 7 + 1
        c = (n - 1) % 7 + 1
        rc[r] = rc.get(r, 0) + 1
        cc[c] = cc.get(c, 0) + 1
    return max(rc.values()), max(cc.values())


def passes_hard_filters(sorted_nums, min_h32, min_consec, max_consec, min_ac, max_end=2):
    h32 = sum(1 for n in sorted_nums if n >= 32)
    if h32 < min_h32:
        return False
    s = sum(sorted_nums)
    if s < 192 or s > 224:
        return False
    consec = count_consec(sorted_nums)
    if consec < min_consec or consec > max_consec:
        return False
    if has_three_consec(sorted_nums):
        return False
    if calc_ac(sorted_nums) < min_ac:
        return False
    if max_same_section(sorted_nums) > 2:
        return False
    if max_same_end(sorted_nums) > max_end:
        return False
    mr, mc = max_omr_line(sorted_nums)
    if mr > 2 or mc > 2:
        return False
    odd = sum(1 for n in sorted_nums if n % 2 == 1)
    if odd < 2 or odd > 4:
        return False
    return True


def precompute_valid_archetypes():
    """Precompute exact feasible lists + bitmasks on {13..45} for O(1) subset filtering."""
    arch = {1: [], 2: [], 3: [], 4: [], 5: [], "any": 0}
    for comb in itertools.combinations(range(13, 46), 6):
        s = sum(comb)
        if s < 192 or s > 224:
            continue
        h32 = sum(1 for n in comb if n >= 32)
        if h32 < 4:
            continue
        odd = sum(1 for n in comb if n % 2 == 1)
        if odd < 2 or odd > 4:
            continue
        if has_three_consec(comb):
            continue
        consec = count_consec(comb)
        if consec < 1 or consec > 2:
            continue
        if max_same_section(comb) > 2:
            continue
        end_m = max_same_end(comb)
        if end_m > 2:
            continue
        mr, mc = max_omr_line(comb)
        if mr > 2 or mc > 2:
            continue
        ac = calc_ac(comb)
        if ac < 7:
            continue

        mask = 0
        for n in comb:
            mask |= 1 << n
        odd3 = 1 if odd == 3 else 0
        arch["any"] += 1
        if h32 >= 4 and consec == 1 and ac >= 7:
            arch[1].append((comb, mask, odd3, ac))
        if comb[0] >= 23 and h32 >= 5 and consec == 2 and ac >= 7:
            arch[2].append((comb, mask, odd3, ac))
        if h32 >= 4 and consec == 1 and ac >= 8:
            arch[3].append((comb, mask, odd3, ac))
        if h32 >= 5 and consec == 1 and ac >= 9 and end_m <= 1:
            arch[4].append((comb, mask, odd3, ac))
        if h32 >= 5 and consec == 2 and ac >= 8:
            arch[5].append((comb, mask, odd3, ac))
    return arch


def generate_weekly_5_sets_fast(draws_desc_nums, arch):
    """Exact 1-to-1 equivalent of `generateDynamicWeeklySets` using bitmask subset check."""
    total_draws = len(draws_desc_nums)
    latest_nums = draws_desc_nums[0]
    prev2_nums = draws_desc_nums[1]
    latest_set = set(latest_nums)
    prev2_set = set(prev2_nums)

    freq_all = [0] * 46
    freq_120 = [0] * 46
    freq_30 = [0] * 46
    miss_count = [total_draws] * 46

    for idx, nums in enumerate(draws_desc_nums):
        for n in nums:
            freq_all[n] += 1
            if idx < 120:
                freq_120[n] += 1
            if idx < 30:
                freq_30[n] += 1
            if miss_count[n] == total_draws:
                miss_count[n] = idx

    high_prev1 = [n for n in latest_nums if n >= 32]
    mid_prev1 = [n for n in latest_nums if 16 <= n <= 31]
    carry_primary = (
        high_prev1[0] if high_prev1 else (mid_prev1[-1] if mid_prev1 else latest_nums[-1])
    )
    carry_secondary = (
        high_prev1[1] if len(high_prev1) > 1 else (high_prev1[0] if high_prev1 else latest_nums[-2])
    )

    all_high = sorted(
        range(32, 46),
        key=lambda n: -(freq_120[n] * 2 + freq_30[n] * 3 + freq_all[n] * 0.2),
    )
    all_mid_non_bday = sorted(
        range(13, 32),
        key=lambda n: -(freq_120[n] * 2 + freq_30[n] * 3 - miss_count[n] * 0.5),
    )
    overdue_high = sorted(
        [n for n in range(32, 46) if miss_count[n] >= 8],
        key=lambda n: -miss_count[n],
    )
    overdue_mid = sorted(
        [n for n in range(13, 32) if miss_count[n] >= 10],
        key=lambda n: -miss_count[n],
    )

    def to_mask(seq):
        m = 0
        for x in seq:
            if 13 <= x <= 45:
                m |= 1 << x
        return m

    base_pool = all_high + overdue_high + overdue_mid[:5] + all_mid_non_bday[:8]
    used = set()
    fallback_count = 0

    # Precompute per-ball weights for each archetype to make scoring O(6) arithmetic
    w1 = [freq_all[n] * 0.25 + freq_120[n] * 1.2 + freq_30[n] * 1.5 + (18.0 if miss_count[n] >= 12 else 0.0) for n in range(46)]
    w2 = [freq_120[n] * 1.5 + freq_30[n] * 2.0 + (15.0 if miss_count[n] >= 10 else 0.0) for n in range(46)]
    w3 = [miss_count[n] * 2.2 + freq_all[n] * 0.15 for n in range(46)]
    w4 = [freq_all[n] * 0.3 + miss_count[n] * 0.8 for n in range(46)]
    w5 = [freq_30[n] * 6.0 + freq_120[n] * 1.0 for n in range(46)]

    def pick_best(arch_id, pool_mask, scorer):
        nonlocal fallback_count
        best_nums = None
        best_sc = -1e18
        for comb, cmask, odd3, ac in arch[arch_id]:
            if (cmask & pool_mask) != cmask:
                continue
            if comb in used:
                continue
            sc = scorer(comb, cmask, odd3, ac)
            if sc > best_sc:
                best_sc = sc
                best_nums = comb
        if best_nums is None:
            fallback_count += 1
            best_nums = (18, 29, 34, 38, 39, 45)
        used.add(best_nums)
        return best_nums

    m_cp = 1 << carry_primary
    m_cs = 1 << carry_secondary
    m_lat = to_mask(latest_set)
    m_pr2 = to_mask(prev2_set)

    # Set 1
    pm1 = to_mask([carry_primary] + base_pool)
    s1 = pick_best(
        1, pm1,
        lambda c, cm, odd3, ac: (
            (50.0 if (cm & m_cp) else 0.0)
            + (30.0 if (cm & m_lat).bit_count() == 1 else 0.0)
            + (25.0 if 1 <= (cm & m_pr2).bit_count() <= 2 else 0.0)
            + w1[c[0]] + w1[c[1]] + w1[c[2]] + w1[c[3]] + w1[c[4]] + w1[c[5]]
            + (15.0 if odd3 else 0.0)
        ),
    )

    # Set 2
    hot120_mid = next((n for n in all_mid_non_bday if n >= 23), 27)
    m_h120 = 1 << hot120_mid
    pm2 = to_mask([hot120_mid, carry_primary] + [n for n in base_pool if n >= 23])
    s2 = pick_best(
        2, pm2,
        lambda c, cm, odd3, ac: (
            (45.0 if (cm & m_h120) else 0.0)
            + (35.0 if (cm & m_cp) else 0.0)
            + w2[c[0]] + w2[c[1]] + w2[c[2]] + w2[c[3]] + w2[c[4]] + w2[c[5]]
        ),
    )

    # Set 3
    top_ov1 = overdue_mid[0] if len(overdue_mid) > 0 else 17
    top_ov2 = overdue_mid[1] if len(overdue_mid) > 1 else 30
    m_ov1 = 1 << top_ov1
    m_ov2 = 1 << top_ov2
    pm3 = to_mask([top_ov1, top_ov2, carry_secondary] + base_pool)
    s3 = pick_best(
        3, pm3,
        lambda c, cm, odd3, ac: (
            (45.0 if (cm & m_ov1) else 0.0)
            + (40.0 if (cm & m_ov2) else 0.0)
            + (40.0 if (cm & m_cs) else 0.0)
            + w3[c[0]] + w3[c[1]] + w3[c[2]] + w3[c[3]] + w3[c[4]] + w3[c[5]]
            + (15.0 if odd3 else 0.0)
        ),
    )

    # Set 4
    pm4 = to_mask([carry_primary, 18, 45] + base_pool)
    s4 = pick_best(
        4, pm4,
        lambda c, cm, odd3, ac: (
            (35.0 if (cm & m_cp) else 0.0)
            + ac * 15.0
            + w4[c[0]] + w4[c[1]] + w4[c[2]] + w4[c[3]] + w4[c[4]] + w4[c[5]]
        ),
    )

    # Set 5
    hot30_leader = sorted(range(13, 29), key=lambda n: (-freq_30[n], -freq_120[n]))[0]
    m_h30 = 1 << hot30_leader
    pm5 = to_mask([hot30_leader, carry_primary, carry_secondary] + base_pool)
    s5 = pick_best(
        5, pm5,
        lambda c, cm, odd3, ac: (
            (45.0 if (cm & m_h30) else 0.0)
            + (35.0 if (cm & m_cp) else 0.0)
            + w5[c[0]] + w5[c[1]] + w5[c[2]] + w5[c[3]] + w5[c[4]] + w5[c[5]]
            + (15.0 if odd3 else 0.0)
        ),
    )

    return [s1, s2, s3, s4, s5], fallback_count, {
        "freq_30": freq_30,
        "freq_120": freq_120,
        "miss_count": miss_count,
        "latest_nums": latest_nums,
    }


def korean_after_tax_prize(gross_krw: float) -> float:
    """Korean Lottery Tax Law (2023+): <=2M tax-free; 2M..300M taxed at 22%; >300M taxed at 33% on excess."""
    if gross_krw <= 2_000_000:
        return gross_krw
    if gross_krw <= 300_000_000:
        return gross_krw * 0.78
    # Tax on first 300M (above 0, standard statutory formula: 300M * 22% + (gross - 300M) * 33%)
    tax = 300_000_000 * 0.22 + (gross_krw - 300_000_000) * 0.33
    return gross_krw - tax


def main():
    t0 = time.time()
    raw_dtos = fetch_full_kr_dto()
    n_draws = len(raw_dtos)
    print(f"Loaded {n_draws} full KR Lotto DTOs.")

    # 1. Exact Combinatorial Space Audit
    arch = precompute_valid_archetypes()
    subspace = {
        "total_645_combinations": math.comb(45, 6),
        "pool_13_to_45_combinations": math.comb(33, 6),
        "any_hard_filter_valid": arch["any"],
        "any_hard_filter_share_pct": round(arch["any"] / math.comb(45, 6) * 100, 4),
        "archetype_1_feasible": len(arch[1]),
        "archetype_2_feasible": len(arch[2]),
        "archetype_3_feasible": len(arch[3]),
        "archetype_4_feasible": len(arch[4]),
        "archetype_5_feasible": len(arch[5]),
    }
    print("Subspace audit:", subspace)

    # 2. Check how many real historical draws in #1..1251 satisfied passes_hard_filters!
    draws_asc = []
    for item in raw_dtos:
        nums = tuple(sorted(int(item[f"tm{i}WnNo"]) for i in range(1, 7)))
        draws_asc.append({
            "draw_no": int(item["ltEpsd"]),
            "nums": nums,
            "bonus": int(item["bnsWnNo"]),
            "w1": int(item.get("rnk1WnNope", 0)),
            "p1": int(item.get("rnk1WnAmt", 0)),
            "sum_p1": int(item.get("rnk1SumWnAmt", 0)),
            "p2": int(item.get("rnk2WnAmt", 0)),
            "p3": int(item.get("rnk3WnAmt", 0)),
            "w_auto": int(item.get("winType1", 0)),
            "w_man": int(item.get("winType2", 0)),
            "w_semi": int(item.get("winType3", 0)),
            "sales": int(item.get("wholEpsdSumNtslAmt", 0)),
        })

    real_draws_in_subspace = [
        d for d in draws_asc if all(n >= 13 for n in d["nums"]) and passes_hard_filters(d["nums"], 4, 1, 2, 7, 2)
    ]

    # 3. Walk-Forward Out-of-Sample Backtest (Predict Draw t+1 using Draws 1..t, for t = 120 .. n_draws-1)
    start_idx = 120  # Draw #121 through #1251 -> 1,131 out-of-sample weeks = 5,655 tickets!
    match_counts = [0] * 7
    prize_tiers = {"rank1": 0, "rank2": 0, "rank3": 0, "rank4": 0, "rank5": 0, "none": 0}
    per_set_matches = [[] for _ in range(5)]
    unique_balls_per_week = []
    pairwise_max_overlap_per_week = []
    pairwise_mean_overlap_per_week = []
    total_fallbacks = 0
    hardcoded_18_count = 0
    hardcoded_45_count = 0

    # Also test individual Strategy 2 factor predictive power out-of-sample (Draws #121..#1251):
    hot30_hits, hot30_opps = 0, 0
    hot120_hits, hot120_opps = 0, 0
    overdue12_hits, overdue12_opps = 0, 0
    prev1_hits, prev1_opps = 0, 0
    gross_winnings = 0

    set_unique_histories = [set() for _ in range(5)]

    for t in range(start_idx, n_draws):
        history_desc = [draws_asc[j]["nums"] for j in range(t - 1, -1, -1)]
        target = draws_asc[t]
        target_set = set(target["nums"])
        sets_5, fb, fac = generate_weekly_5_sets_fast(history_desc, arch)
        total_fallbacks += fb
        for s_i in range(5):
            set_unique_histories[s_i].add(sets_5[s_i])

        # Factor OOS accuracy
        for n in range(1, 46):
            in_target = 1 if n in target_set else 0
            if fac["freq_30"][n] >= 6:
                hot30_opps += 1
                hot30_hits += in_target
            if fac["freq_120"][n] >= 19:
                hot120_opps += 1
                hot120_hits += in_target
            if fac["miss_count"][n] >= 12:
                overdue12_opps += 1
                overdue12_hits += in_target
            if n in fac["latest_nums"]:
                prev1_opps += 1
                prev1_hits += in_target

        # Portfolio cannibalization metrics
        union_balls = set()
        for s in sets_5:
            union_balls.update(s)
        unique_balls_per_week.append(len(union_balls))
        if 18 in sets_5[3]:
            hardcoded_18_count += 1
        if 45 in sets_5[3]:
            hardcoded_45_count += 1

        overlaps_10 = []
        for i in range(5):
            for j in range(i + 1, 5):
                overlaps_10.append(len(set(sets_5[i]).intersection(sets_5[j])))
        pairwise_max_overlap_per_week.append(max(overlaps_10))
        pairwise_mean_overlap_per_week.append(float(np.mean(overlaps_10)))

        # Evaluate ticket hits against Draw t+1
        for s_idx, comb in enumerate(sets_5):
            m = len(target_set.intersection(comb))
            match_counts[m] += 1
            per_set_matches[s_idx].append(m)
            if m == 6:
                prize_tiers["rank1"] += 1
                p1_est = target["p1"] if target["p1"] > 0 else 2_500_000_000
                gross_winnings += p1_est
            elif m == 5 and target["bonus"] in comb:
                prize_tiers["rank2"] += 1
                gross_winnings += target["p2"] if target["p2"] > 0 else 55_000_000
            elif m == 5:
                prize_tiers["rank3"] += 1
                gross_winnings += target["p3"] if target["p3"] > 0 else 1_500_000
            elif m == 4:
                prize_tiers["rank4"] += 1
                gross_winnings += 50_000
            elif m == 3:
                prize_tiers["rank5"] += 1
                gross_winnings += 5_000
            else:
                prize_tiers["none"] += 1

    n_weeks_oos = n_draws - start_idx
    n_tickets_oos = n_weeks_oos * 5
    total_cost_krw = n_tickets_oos * 1000

    # Theoretical hypergeometric probabilities for 6/45
    p_m = [stats.hypergeom.pmf(m, 45, 6, 6) for m in range(7)]
    exp_matches_per_ticket = 6 * 6 / 45.0  # 0.8000
    obs_matches_per_ticket = sum(m * match_counts[m] for m in range(7)) / n_tickets_oos

    # Compare 5-set unique ball coverage vs 5 independent random Quick-Pick tickets
    rng = np.random.default_rng(42)
    rand_uniques = []
    rand_pair_ov = []
    for _ in range(5000):
        r5 = [set(rng.choice(45, size=6, replace=False)) for _ in range(5)]
        rand_uniques.append(len(set().union(*r5)))
        ovs = [len(r5[i].intersection(r5[j])) for i in range(5) for j in range(i + 1, 5)]
        rand_pair_ov.append(np.mean(ovs))

    # 4. Game-Theoretic Pari-Mutuel EV Analysis on Recent 300 Modern Draws (#952..#1251)
    modern = [d for d in draws_asc[-300:] if d["sales"] > 0 and (d["w_auto"] + d["w_man"] + d["w_semi"]) > 0]
    mean_sales = float(np.mean([d["sales"] for d in modern]))
    mean_tickets_sold = mean_sales / 1000.0
    mean_j1_pool = float(np.mean([d["sum_p1"] for d in modern if d["sum_p1"] > 0]))
    total_w_mod = sum(d["w1"] for d in modern)
    auto_share_mod = sum(d["w_auto"] for d in modern) / total_w_mod
    man_share_mod = sum(d["w_man"] for d in modern) / total_w_mod
    semi_share_mod = sum(d["w_semi"] for d in modern) / total_w_mod

    # Implied lambda_auto & mean lambda_manual+semi per combination:
    # Since Auto tickets are uniformly distributed across C(45,6) = 8,145,060 combinations,
    # E[W_auto | any winning combo] = N_auto_tickets / 8,145,060!
    lambda_auto = float(np.mean([d["w_auto"] for d in modern]))
    lambda_man_avg = float(np.mean([d["w_man"] + d["w_semi"] for d in modern]))

    # Regression of manual winners vs high32_count & sum (normalized per 100B KRW sales!)
    norm_man_by_h32 = {}
    for h in [0, 1, 2, 3, 4]:
        sub = [d for d in modern if (sum(1 for x in d["nums"] if x >= 32) >= 4 if h == 4 else sum(1 for x in d["nums"] if x >= 32) == h)]
        if sub:
            # Normalize w_man to 115B KRW sales equivalent
            norm_m = [d["w_man"] * (115e9 / d["sales"]) for d in sub]
            norm_a = [d["w_auto"] * (115e9 / d["sales"]) for d in sub]
            norm_j1_share = [
                (d["sum_p1"] * (115e9 / d["sales"])) / max(1, d["w1"]) for d in sub if d["sum_p1"] > 0
            ]
            norm_man_by_h32[f"h32_{h if h < 4 else '4plus'}"] = {
                "n_draws": len(sub),
                "mean_norm_manual_winners": round(float(np.mean(norm_m)), 2),
                "median_norm_manual_winners": round(float(np.median(norm_m)), 2),
                "mean_norm_auto_winners": round(float(np.mean(norm_a)), 2),
                "sales_adjusted_1st_prize_eok": round(float(np.mean(norm_j1_share)) / 1e8, 2),
            }

    # Exact Poisson-Pari-Mutuel Expected Value per 1,000 KRW ticket as a function of lambda_manual (+ k co-copiers!)
    p_win1 = 1.0 / 8_145_060
    p_win2 = 6.0 / 8_145_060
    p_win3 = (6 * 38 * 5) / 2  # wait: exact C(6,5)*C(38,1) = 6 * 38 = 228! (excluding bonus ball!)
    p_win3_prob = 228.0 / 8_145_060
    p_win4_prob = (math.comb(6, 4) * math.comb(39, 2)) / 8_145_060  # 15 * 741 = 11,115 / 8,145,060
    p_win5_prob = (math.comb(6, 3) * math.comb(39, 3)) / 8_145_060  # 20 * 9139 = 182,780 / 8,145,060

    mean_p2 = float(np.mean([d["p2"] for d in modern if d["p2"] > 0]))
    mean_p3 = float(np.mean([d["p3"] for d in modern if d["p3"] > 0]))
    ev_lower_gross = (
        p_win2 * mean_p2
        + p_win3_prob * mean_p3
        + p_win4_prob * 50_000
        + p_win5_prob * 5_000
    )
    ev_lower_net = (
        p_win2 * korean_after_tax_prize(mean_p2)
        + p_win3_prob * korean_after_tax_prize(mean_p3)
        + p_win4_prob * 50_000
        + p_win5_prob * 5_000
    )

    def calc_ticket_ev(lam_total_others: float, deterministic_copiers: int = 0):
        # Other random/independent winners ~ Poisson(lam_total_others), plus `deterministic_copiers` people copying the same admin pick!
        ks = np.arange(0, 60)
        pk = stats.poisson.pmf(ks, lam_total_others)
        denom = 1 + deterministic_copiers + ks
        gross_shares = mean_j1_pool / denom
        net_shares = np.array([korean_after_tax_prize(g) for g in gross_shares])
        exp_p1_gross = float(np.sum(pk * gross_shares))
        exp_p1_net = float(np.sum(pk * net_shares))
        return {
            "expected_1st_prize_if_hit_eok_gross": round(exp_p1_gross / 1e8, 2),
            "expected_1st_prize_if_hit_eok_net": round(exp_p1_net / 1e8, 2),
            "ev_1st_tier_krw_gross": round(p_win1 * exp_p1_gross, 2),
            "ev_total_ticket_krw_gross": round(p_win1 * exp_p1_gross + ev_lower_gross, 2),
            "ev_total_ticket_krw_after_tax": round(p_win1 * exp_p1_net + ev_lower_net, 2),
            "net_roi_after_tax_pct": round(((p_win1 * exp_p1_net + ev_lower_net) / 1000.0 - 1.0) * 100, 2),
        }

    ev_table = {
        "crowded_birthday_manual_lam18": calc_ticket_ev(lambda_auto + 18.0, 0),
        "average_auto_quick_pick": calc_ticket_ev(lambda_auto + lambda_man_avg, 0),
        "strategy1_ideal_zero_manual_solo": calc_ticket_ev(lambda_auto + 0.5, 0),
        "strategy1_shared_with_3_copiers": calc_ticket_ev(lambda_auto + 0.5, 3),
        "strategy1_shared_with_10_copiers": calc_ticket_ev(lambda_auto + 0.5, 10),
        "strategy1_shared_with_30_copiers": calc_ticket_ev(lambda_auto + 0.5, 30),
    }

    # Generate High-Impact Diagnostic Figure for Strategy Evaluation
    plt.rcParams.update({"font.size": 10, "axes.titlesize": 11, "figure.dpi": 160})
    fig, axes = plt.subplots(1, 3, figsize=(15.5, 4.8))

    # Panel A: Out-of-sample Factor Hit Rates vs Theoretical Baseline (6/45 = 13.333%)
    factors = ["Baseline\n(6/45)", "Prev-1\nCarryover", "Hot-30\n(>=6 hits)", "Hot-120\n(>=19 hits)", "Overdue\n(>=12 wks)"]
    rates = [
        100 * 6.0 / 45.0,
        100 * prev1_hits / prev1_opps,
        100 * hot30_hits / hot30_opps,
        100 * hot120_hits / hot120_opps,
        100 * overdue12_hits / overdue12_opps,
    ]
    ses = [
        0.0,
        100 * math.sqrt((6 / 45) * (39 / 45) / prev1_opps),
        100 * math.sqrt((6 / 45) * (39 / 45) / hot30_opps),
        100 * math.sqrt((6 / 45) * (39 / 45) / hot120_opps),
        100 * math.sqrt((6 / 45) * (39 / 45) / overdue12_opps),
    ]
    colors_a = ["#475569", "#2563eb", "#dc2626", "#f59e0b", "#0891b2"]
    axes[0].bar(factors, rates, yerr=[1.96 * s for s in ses], capsize=4, color=colors_a, alpha=0.85)
    axes[0].axhline(13.3333, color="#0f172a", ls="--", lw=1.5, label="Exact Uniform 13.33%")
    axes[0].set_ylim(10.0, 16.5)
    axes[0].set_title("A. Strategy 2 Factor OOS Hit Rate (#121-#1251)")
    axes[0].set_ylabel("Next-Draw Extraction Rate (%)")
    axes[0].legend(fontsize=8)
    axes[0].grid(axis="y", alpha=0.25)

    # Panel B: Pari-Mutuel Ticket EV (Gross vs After-Tax) & Self-Crowding Decay
    copier_grid = np.arange(0, 26)
    ev_gross_curve = [calc_ticket_ev(lambda_auto + 0.5, int(c))["ev_total_ticket_krw_gross"] for c in copier_grid]
    ev_net_curve = [calc_ticket_ev(lambda_auto + 0.5, int(c))["ev_total_ticket_krw_after_tax"] for c in copier_grid]
    auto_gross = ev_table["average_auto_quick_pick"]["ev_total_ticket_krw_gross"]
    auto_net = ev_table["average_auto_quick_pick"]["ev_total_ticket_krw_after_tax"]

    axes[1].plot(copier_grid, ev_gross_curve, "o-", color="#16a34a", lw=2.0, ms=4, label="Strategy 1 Gross EV (KRW)")
    axes[1].plot(copier_grid, ev_net_curve, "s-", color="#2563eb", lw=2.0, ms=4, label="Strategy 1 After-Tax EV (KRW)")
    axes[1].axhline(auto_gross, color="#16a34a", ls="--", lw=1.3, label=f"Quick-Pick Gross EV ({auto_gross:.0f} KRW)")
    axes[1].axhline(auto_net, color="#2563eb", ls=":", lw=1.3, label=f"Quick-Pick After-Tax EV ({auto_net:.0f} KRW)")
    axes[1].axhline(1000, color="#dc2626", lw=1.5, label="Ticket Cost (1,000 KRW Break-Even)")
    axes[1].set_title("B. Ticket Expected Value vs Co-Copiers")
    axes[1].set_xlabel("Additional Co-Players Copying Deterministic Set")
    axes[1].set_ylabel("Expected Value per 1,000 KRW Ticket")
    axes[1].legend(fontsize=7.5, loc="center right")
    axes[1].grid(alpha=0.25)

    # Panel C: Portfolio Coverage Cannibalization (Unique Balls in 5 Weekly Sets)
    bins_u = np.arange(11.5, 31.5, 1.0)
    axes[2].hist(unique_balls_per_week, bins=bins_u, density=True, alpha=0.75, color="#dc2626", label=f"Admin Strategy 5 Sets (mean={np.mean(unique_balls_per_week):.1f} balls)")
    axes[2].hist(rand_uniques, bins=bins_u, density=True, alpha=0.55, color="#475569", label=f"5 Independent Sets (mean={np.mean(rand_uniques):.1f} balls)")
    axes[2].set_title("C. 5-Game Portfolio Ball Coverage")
    axes[2].set_xlabel("Distinct Numbers Covered Across 5 Sets (Max 30)")
    axes[2].set_ylabel("Density")
    axes[2].legend(fontsize=8)
    axes[2].grid(alpha=0.25)

    fig.tight_layout()
    plot_path = os.path.join(ARTIFACT_DIR, "fig4_admin_strategy_audit.png")
    fig.savefig(plot_path)
    plt.close(fig)

    summary = {
        "elapsed_sec": round(time.time() - t0, 2),
        "subspace_audit": subspace,
        "historical_draws_satisfying_hard_filters": {
            "count": len(real_draws_in_subspace),
            "total_draws": n_draws,
            "observed_pct": round(len(real_draws_in_subspace) / n_draws * 100, 3),
            "draw_numbers": [d["draw_no"] for d in real_draws_in_subspace],
        },
        "oos_walk_forward_backtest": {
            "draws_tested": n_weeks_oos,
            "tickets_tested": n_tickets_oos,
            "total_cost_krw": total_cost_krw,
            "gross_winnings_krw": gross_winnings,
            "realized_roi_pct": round((gross_winnings / total_cost_krw - 1.0) * 100, 2),
            "obs_mean_matches_per_ticket": round(obs_matches_per_ticket, 4),
            "exp_mean_matches_per_ticket": round(exp_matches_per_ticket, 4),
            "match_distribution_obs": {str(m): match_counts[m] for m in range(7)},
            "match_distribution_exp": {str(m): round(n_tickets_oos * p_m[m], 1) for m in range(7)},
            "prize_tiers": prize_tiers,
            "per_set_mean_matches": [round(float(np.mean(x)), 4) for x in per_set_matches],
            "per_set_distinct_combos_over_1131_weeks": [len(s) for s in set_unique_histories],
            "fallback_count": total_fallbacks,
            "set4_contains_hardcoded_18_pct": round(hardcoded_18_count / n_weeks_oos * 100, 2),
            "set4_contains_hardcoded_45_pct": round(hardcoded_45_count / n_weeks_oos * 100, 2),
            "portfolio_mean_unique_balls": round(float(np.mean(unique_balls_per_week)), 2),
            "random_5sets_mean_unique_balls": round(float(np.mean(rand_uniques)), 2),
            "portfolio_mean_pairwise_overlap": round(float(np.mean(pairwise_mean_overlap_per_week)), 3),
            "random_5sets_mean_pairwise_overlap": round(float(np.mean(rand_pair_ov)), 3),
            "portfolio_max_pairwise_overlap_ge4_weeks_pct": round(
                sum(1 for x in pairwise_max_overlap_per_week if x >= 4) / n_weeks_oos * 100, 2
            ),
        },
        "oos_factor_predictive_power": {
            "baseline_pct": 13.333,
            "prev1_carryover": {
                "hits": prev1_hits, "opps": prev1_opps,
                "rate_pct": round(prev1_hits / prev1_opps * 100, 3),
                "z": round((prev1_hits - prev1_opps * (6 / 45)) / math.sqrt(prev1_opps * (6 / 45) * (39 / 45)), 3),
            },
            "hot30_ge6": {
                "hits": hot30_hits, "opps": hot30_opps,
                "rate_pct": round(hot30_hits / hot30_opps * 100, 3),
                "z": round((hot30_hits - hot30_opps * (6 / 45)) / math.sqrt(hot30_opps * (6 / 45) * (39 / 45)), 3),
            },
            "hot120_ge19": {
                "hits": hot120_hits, "opps": hot120_opps,
                "rate_pct": round(hot120_hits / hot120_opps * 100, 3),
                "z": round((hot120_hits - hot120_opps * (6 / 45)) / math.sqrt(hot120_opps * (6 / 45) * (39 / 45)), 3),
            },
            "overdue_ge12": {
                "hits": overdue12_hits, "opps": overdue12_opps,
                "rate_pct": round(overdue12_hits / overdue12_opps * 100, 3),
                "z": round((overdue12_hits - overdue12_opps * (6 / 45)) / math.sqrt(overdue12_hits * 0 + overdue12_opps * (6 / 45) * (39 / 45)), 3),
            },
        },
        "modern_300_pari_mutuel_model": {
            "mean_sales_eok": round(mean_sales / 1e8, 2),
            "mean_tickets_millions": round(mean_tickets_sold / 1e6, 2),
            "mean_1st_pool_eok": round(mean_j1_pool / 1e8, 2),
            "lambda_auto_per_combo": round(lambda_auto, 2),
            "lambda_manual_plus_semi_avg": round(lambda_man_avg, 2),
            "auto_winner_share_pct": round(auto_share_mod * 100, 2),
            "manual_winner_share_pct": round(man_share_mod * 100, 2),
            "semi_winner_share_pct": round(semi_share_mod * 100, 2),
            "sales_normalized_by_high32": norm_man_by_h32,
            "ev_per_1000_krw_scenarios": ev_table,
            "lower_tiers_2_to_5_ev_gross_krw": round(ev_lower_gross, 2),
            "lower_tiers_2_to_5_ev_net_krw": round(ev_lower_net, 2),
        },
    }

    out_json = os.path.join(OUT_DIR, "admin_strategy_audit_summary.json")
    with open(out_json, "w", encoding="utf-8") as f:
        json.dump(summary, f, indent=2, ensure_ascii=False)
    print(json.dumps(summary, indent=2, ensure_ascii=False))


if __name__ == "__main__":
    main()
