#!/usr/bin/env python3
"""
High-Precision Spectral, Random Matrix Theory (RMT), and Physical-Mechanical
Analysis of Akanis Technologies 'Venus' Lottery Drawing Systems.
"""

import csv
import json
import math
import os
import time
import numpy as np
from scipy import stats

import matplotlib
matplotlib.use("Agg")
import matplotlib.pyplot as plt

DATA_DIR = os.path.dirname(os.path.abspath(__file__))
PLOT_DIR = os.path.join(DATA_DIR, "plots")
os.makedirs(PLOT_DIR, exist_ok=True)

# First 30 non-trivial imaginary parts of Riemann zeta zeros: zeta(1/2 + i*gamma_n) = 0
RIEMANN_ZEROS_30 = np.array([
    14.13472514, 21.02203964, 25.01085758, 30.42487613, 32.93506159,
    37.58617816, 40.91871901, 43.32707328, 48.00515088, 49.77383248,
    52.97032148, 56.44624770, 59.34704400, 60.83177852, 65.11254405,
    67.07981053, 69.54640171, 72.06715767, 75.70469069, 77.14484007,
    79.33737502, 82.91038085, 84.73549298, 87.42527461, 88.80911121,
    92.49189927, 94.65134404, 95.87063423, 98.83119422, 101.31785101,
])

DIGIT_INK_WEIGHT = {
    "1": 0.38, "7": 0.48, "4": 0.58, "2": 0.65, "3": 0.67,
    "5": 0.68, "0": 0.75, "6": 0.78, "9": 0.78, "8": 0.88,
}


def ink_index(n: int) -> float:
    return sum(DIGIT_INK_WEIGHT[ch] for ch in str(n))


def calc_ac(nums: list[int] | np.ndarray) -> int:
    s = sorted(nums)
    diffs = set()
    for i in range(len(s)):
        for j in range(i + 1, len(s)):
            diffs.add(s[j] - s[i])
    return len(diffs) - (len(s) - 1)


def dfa_hurst(series: np.ndarray) -> float:
    """Detrended Fluctuation Analysis (DFA-1) scaling exponent H."""
    x = np.asarray(series, dtype=float)
    n = len(x)
    if n < 64:
        return float("nan")
    y = np.cumsum(x - np.mean(x))
    scales = np.unique(np.logspace(np.log10(8), np.log10(n // 4), 14).astype(int))
    flucts = []
    valid_scales = []
    for s in scales:
        n_seg = n // s
        if n_seg < 2:
            continue
        rms = []
        t = np.arange(s, dtype=float)
        for v in range(n_seg):
            seg = y[v * s:(v + 1) * s]
            coef = np.polyfit(t, seg, 1)
            trend = coef[0] * t + coef[1]
            rms.append(np.mean((seg - trend) ** 2))
        f_s = np.sqrt(np.mean(rms))
        if f_s > 0:
            valid_scales.append(s)
            flucts.append(f_s)
    slope, _ = np.polyfit(np.log(valid_scales), np.log(flucts), 1)
    return float(slope)


def adjacent_gap_ratios(draws_arr: np.ndarray) -> np.ndarray:
    """Compute RMT Oganesyan-Huse gap ratio r_tilde = min(g_i, g_{i+1}) / max(g_i, g_{i+1})."""
    sorted_draws = np.sort(draws_arr, axis=1)
    gaps = np.diff(sorted_draws, axis=1).astype(float)  # shape (T, k-1)
    g1 = gaps[:, :-1]
    g2 = gaps[:, 1:]
    ratios = np.minimum(g1, g2) / np.maximum(g1, g2)
    return ratios.ravel()


def covariance_rmt_spectrum(draws_arr: np.ndarray, V: int, k: int, rng: np.random.Generator, n_mc: int = 1500):
    """
    Sample covariance spectrum on the (V-1)-dimensional zero-sum subspace
    (accounting for exact sum_i X_{t,i} = k constraint).
    Compare largest eigenvalue lambda_max and bulk gap ratio <r_tilde> against finite-pool MC.
    """
    T = draws_arr.shape[0]
    X = np.zeros((T, V), dtype=float)
    rows = np.repeat(np.arange(T), k)
    cols = draws_arr.ravel() - 1
    X[rows, cols] = 1.0

    p = k / V
    # Theoretical covariance of hypergeometric indicator vector:
    # Cov(X_i, X_j) = p*(1-p) if i==j else -p*(k-1)/(V-1) ... wait: p*(k/V) -> exact:
    # E[X_i]=k/V, E[X_i X_j] = k(k-1)/(V(V-1))
    # Therefore eigenvalue on orthogonal complement of 1-vector is sigma2_orth = k*(V-k)/(V*(V-1))
    sigma2_orth = (k * (V - k)) / (V * (V - 1))

    Xc = X - p
    cov = (Xc.T @ Xc) / T
    evals = np.linalg.eigvalsh(cov)
    # Drop the single structural zero eigenvalue along (1,1,...,1)
    evals_nz = np.sort(evals[1:]) / sigma2_orth

    emp_max = float(evals_nz[-1])
    emp_min = float(evals_nz[0])
    gaps = np.diff(evals_nz)
    valid = np.maximum(gaps[:-1], gaps[1:]) > 1e-12
    emp_bulk_r = float(np.mean(np.minimum(gaps[:-1][valid], gaps[1:][valid]) / np.maximum(gaps[:-1][valid], gaps[1:][valid])))

    # Marchenko-Pastur asymptotic edges for gamma = (V-1)/T
    gamma = (V - 1) / T
    mp_plus = (1.0 + math.sqrt(gamma)) ** 2
    mp_minus = (1.0 - math.sqrt(gamma)) ** 2 if gamma < 1 else 0.0

    # Exact Monte Carlo null for finite-pool without-replacement draws
    mc_max = np.empty(n_mc)
    mc_bulk_r = np.empty(n_mc)
    for m in range(n_mc):
        # Fast vectorized generation of T draws of k from V without replacement
        u_rand = rng.random((T, V))
        idx = np.argpartition(u_rand, k, axis=1)[:, :k]
        Xm = np.zeros((T, V), dtype=float)
        Xm[rows, idx.ravel()] = 1.0
        Xmc = Xm - p
        cov_m = (Xmc.T @ Xmc) / T
        ev_m = np.sort(np.linalg.eigvalsh(cov_m)[1:]) / sigma2_orth
        mc_max[m] = ev_m[-1]
        gm = np.diff(ev_m)
        vm = np.maximum(gm[:-1], gm[1:]) > 1e-12
        mc_bulk_r[m] = np.mean(np.minimum(gm[:-1][vm], gm[1:][vm]) / np.maximum(gm[:-1][vm], gm[1:][vm]))

    p_val_max = float((np.sum(mc_max >= emp_max) + 1) / (n_mc + 1))
    return {
        "T": T,
        "V_eff": V - 1,
        "mp_theoretical_upper": round(mp_plus, 4),
        "mp_theoretical_lower": round(mp_minus, 4),
        "empirical_lambda_max": round(emp_max, 4),
        "empirical_lambda_min": round(emp_min, 4),
        "mc_lambda_max_mean": round(float(np.mean(mc_max)), 4),
        "mc_lambda_max_95pct": round(float(np.percentile(mc_max, 95)), 4),
        "lambda_max_pvalue": round(p_val_max, 4),
        "empirical_bulk_gap_ratio": round(emp_bulk_r, 4),
        "mc_bulk_gap_ratio_mean": round(float(np.mean(mc_bulk_r)), 4),
        "goe_reference": 0.5307,
        "gue_riemann_reference": 0.5996,
        "poisson_reference": 0.3863,
        "evals_nz": evals_nz.tolist(),
    }


def fisher_g_periodogram_test(series: np.ndarray):
    """Exact Fisher's g-test for hidden periodicity in draw sum / mean time series."""
    x = np.asarray(series, dtype=float) - np.mean(series)
    n = len(x)
    fft_vals = np.fft.rfft(x)[1:]  # exclude DC
    freqs = np.fft.rfftfreq(n)[1:]
    if n % 2 == 0:
        fft_vals = fft_vals[:-1]
        freqs = freqs[:-1]
    power = np.abs(fft_vals) ** 2
    m = len(power)
    idx_max = int(np.argmax(power))
    g_stat = float(power[idx_max] / np.sum(power))
    peak_freq = float(freqs[idx_max])
    peak_period = round(1.0 / peak_freq, 2) if peak_freq > 0 else None

    # Exact Fisher p-value: sum_{j=1}^{floor(1/g)} (-1)^{j-1} C(m, j) (1 - j*g)^{m-1}
    p_val = 0.0
    max_j = min(m, int(math.floor(1.0 / g_stat)))
    for j in range(1, max_j + 1):
        # Use log-space to avoid overflow
        term_base = 1.0 - j * g_stat
        if term_base <= 0:
            continue
        log_comb = math.lgamma(m + 1) - math.lgamma(j + 1) - math.lgamma(m - j + 1)
        log_term = log_comb + (m - 1) * math.log(term_base)
        if log_term > -700:
            p_val += ((-1) ** (j - 1)) * math.exp(log_term)
    p_val = float(min(max(p_val, 0.0), 1.0))

    # Also inspect known physical/operational periods: ~4 draws (monthly machine swap), ~13 (quarterly), ~52 (annual humidity)
    target_periods = [4.0, 13.0, 26.0, 52.18]
    specific_powers = {}
    mean_power = float(np.mean(power))
    for tp in target_periods:
        tf = 1.0 / tp
        ci = int(np.argmin(np.abs(freqs - tf)))
        specific_powers[f"period_{tp}d"] = round(float(power[ci] / mean_power), 3)

    return {
        "fisher_g": round(g_stat, 5),
        "fisher_pvalue": round(p_val, 4),
        "dominant_period_draws": peak_period,
        "normalized_power_at_operational_cycles": specific_powers,
        "freqs": freqs,
        "norm_power": power / mean_power,
    }


def riemann_zeta_spectral_probe(draws_arr: np.ndarray, V: int, k: int, rng: np.random.Generator, n_mc: int = 2000):
    """
    Evaluate oscillatory log-coordinate character sums at the first 30 Riemann zeta zeros gamma_m:
    Z(gamma_m) = | sum_{t,j} (u_{t,j}^{-i*gamma_m} - mu_0(gamma_m)) | / sqrt(T*k)
    Tests multi-scale logarithmic clustering undetectable by linear Fourier modes.
    """
    T = draws_arr.shape[0]
    grid = (np.arange(1, V + 1) - 0.5) / V  # exact discrete support
    log_grid = np.log(grid)  # shape (V,)

    counts = np.bincount(draws_arr.ravel() - 1, minlength=V).astype(float)
    expected = T * (k / V)
    delta = counts - expected  # shape (V,)

    # Character vector for each gamma_m: exp(-i * gamma_m * log(u_n))
    phases = np.exp(-1j * np.outer(RIEMANN_ZEROS_30, log_grid))  # (30, V)
    emp_amps = np.abs(phases @ delta) / math.sqrt(T * k)
    emp_max_z = float(np.max(emp_amps))
    emp_max_idx = int(np.argmax(emp_amps))

    # Exact Monte Carlo null for supremum over 30 zeta frequencies
    mc_sup = np.empty(n_mc)
    for m in range(n_mc):
        u_rand = rng.random((T, V))
        idx = np.argpartition(u_rand, k, axis=1)[:, :k]
        cnt_m = np.bincount(idx.ravel(), minlength=V).astype(float) - expected
        amps_m = np.abs(phases @ cnt_m) / math.sqrt(T * k)
        mc_sup[m] = np.max(amps_m)

    p_sup = float((np.sum(mc_sup >= emp_max_z) + 1) / (n_mc + 1))
    return {
        "sup_zeta_amplitude": round(emp_max_z, 4),
        "dominant_riemann_zero_gamma": round(float(RIEMANN_ZEROS_30[emp_max_idx]), 4),
        "mc_sup_95pct": round(float(np.percentile(mc_sup, 95)), 4),
        "sup_pvalue": round(p_sup, 4),
        "amplitudes": emp_amps.tolist(),
    }


def analyze_cohort(name: str, draws_arr: np.ndarray, V: int, k: int, rng: np.random.Generator):
    T = draws_arr.shape[0]
    flat = draws_arr.ravel()
    counts = np.bincount(flat - 1, minlength=V)
    expected_count = T * k / V

    # 1. Chi-square uniformity & Shannon entropy deficit
    # Note: because k balls are drawn without replacement per draw, exact variance of count_i is T*(k/V)*(1 - k/V),
    # and exact Pearson dispersion stat scaled by (V-1)/(V-k) follows Chi2(V-1)!
    #Wait: let's check! Sum_i (C_i - T*p)^2 / (T*p):
    # Var(C_i) = T * (k/V) * (1 - k/V). Sum_{i=1}^V Var(C_i) = T*k*(1 - k/V).
    # Standard multinomial has Sum_i Var = T*k*(1 - 1/V).
    # So exact finite-pool chi-square statistic is:
    # Q_exact = ((V - 1) / (V - k)) * sum((counts - expected)^2 / expected) ~ Chi2(df = V - 1)!
    raw_pearson = float(np.sum((counts - expected_count) ** 2 / expected_count))
    exact_chi2 = raw_pearson * ((V - 1.0) / (V - k))
    chi2_p = float(stats.chi2.sf(exact_chi2, df=V - 1))

    probs = counts / np.sum(counts)
    h_emp = -float(np.sum(probs * np.log2(np.maximum(probs, 1e-15))))
    h_max = math.log2(V)
    entropy_deficit_bits = h_max - h_emp

    # Top/bottom balls
    ball_z = (counts - expected_count) / math.sqrt(T * (k / V) * (1.0 - k / V))
    top3_idx = np.argsort(counts)[::-1][:3]
    bot3_idx = np.argsort(counts)[:3]

    # 2. Physical Ink-Mass & Ball-Number Regression
    balls = np.arange(1, V + 1)
    inks = np.array([ink_index(b) for b in balls])
    r_ink, p_ink = stats.pearsonr(inks, counts)
    rho_num, p_num = stats.spearmanr(balls, counts)

    # Single-digit (1..9) vs two-digit (10..V) proportion test
    c_1digit = int(np.sum(counts[:9]))
    c_2digit = int(np.sum(counts[9:]))
    exp_1digit_share = 9.0 / V
    obs_1digit_share = c_1digit / (T * k)
    # Exact variance of # of 1-digit balls per draw (Hypergeometric(V, 9, k)):
    var_1d_per_draw = k * (9.0 / V) * ((V - 9.0) / V) * ((V - k) / (V - 1.0))
    z_1d_vs_2d = (c_1digit - T * k * exp_1digit_share) / math.sqrt(T * var_1d_per_draw)
    p_1d_vs_2d = float(2.0 * stats.norm.sf(abs(z_1d_vs_2d)))

    # 3. Intra-draw RMT Gap Ratio <r_tilde> vs Exact Hypergeometric Null
    emp_r_vals = adjacent_gap_ratios(draws_arr)
    emp_r_mean = float(np.mean(emp_r_vals))
    # Generate 20,000 null draws to get exact theoretical hypergeometric mean & SE
    u_null = rng.random((30000, V))
    null_draws = np.argpartition(u_null, k, axis=1)[:, :k] + 1
    null_r_vals = adjacent_gap_ratios(null_draws)
    null_r_mean = float(np.mean(null_r_vals))
    # Per-draw mean gap ratio to compute valid standard error across T draws
    emp_r_per_draw = emp_r_vals.reshape(T, k - 2).mean(axis=1)
    null_r_per_draw = null_r_vals.reshape(30000, k - 2).mean(axis=1)
    null_sd_per_draw = float(np.std(null_r_per_draw, ddof=1))
    z_gap_ratio = (emp_r_mean - null_r_mean) / (null_sd_per_draw / math.sqrt(T))
    p_gap_ratio = float(2.0 * stats.norm.sf(abs(z_gap_ratio)))

    # 4. Covariance Matrix RMT Spectrum (Marchenko-Pastur & Bulk Spacing)
    rmt_cov = covariance_rmt_spectrum(draws_arr, V, k, rng, n_mc=1500)

    # 5. Riemann Zeta Oscillatory Probe & Fourier Periodogram
    zeta_probe = riemann_zeta_spectral_probe(draws_arr, V, k, rng, n_mc=1500)
    draw_sums = np.sum(draws_arr, axis=1)
    periodogram = fisher_g_periodogram_test(draw_sums)

    # 6. Serial Memory: Previous-Draw Overlap & Hurst Exponent
    overlaps = []
    for t in range(1, T):
        overlaps.append(len(set(draws_arr[t]).intersection(set(draws_arr[t - 1]))))
    overlaps = np.array(overlaps)
    # Exact Hypergeometric(M=V, n=k, N=k) probabilities for overlap m=0..3+
    obs_ov = np.array([np.sum(overlaps == 0), np.sum(overlaps == 1), np.sum(overlaps == 2), np.sum(overlaps >= 3)])
    p_ov = np.array([
        stats.hypergeom.pmf(0, V, k, k),
        stats.hypergeom.pmf(1, V, k, k),
        stats.hypergeom.pmf(2, V, k, k),
        1.0 - stats.hypergeom.cdf(2, V, k, k),
    ])
    exp_ov = (T - 1) * p_ov
    ov_chi2 = float(np.sum((obs_ov - exp_ov) ** 2 / exp_ov))
    ov_p = float(stats.chi2.sf(ov_chi2, df=3))

    lag1_r, lag1_p = stats.pearsonr(draw_sums[:-1], draw_sums[1:])
    hurst_sum = dfa_hurst(draw_sums)
    ac_vals = np.array([calc_ac(row) for row in draws_arr])
    hurst_ac = dfa_hurst(ac_vals)

    # Normalized 10-decile chamber density u = (n - 0.5)/V for cross-country comparison
    u_coords = (flat - 0.5) / V
    decile_hist, _ = np.histogram(u_coords, bins=np.linspace(0.0, 1.0, 11))
    # Expected hits per decile given discrete support points in each decile!
    grid_u = (balls - 0.5) / V
    balls_per_decile, _ = np.histogram(grid_u, bins=np.linspace(0.0, 1.0, 11))
    exp_per_decile = T * k * (balls_per_decile / V)
    decile_rel_dev = ((decile_hist - exp_per_decile) / exp_per_decile).tolist()

    # Bound on maximum deterministic per-ball bias (95% upper confidence bound on TVD / max |p_i - 1/V|)
    max_rel_dev = float(np.max(np.abs(counts - expected_count) / expected_count))

    return {
        "name": name,
        "T": T,
        "V": V,
        "k": k,
        "uniformity": {
            "exact_finite_pool_chi2": round(exact_chi2, 3),
            "df": V - 1,
            "pvalue": round(chi2_p, 4),
            "entropy_bits": round(h_emp, 6),
            "max_entropy_bits": round(h_max, 6),
            "entropy_deficit_bits": round(entropy_deficit_bits, 6),
            "max_ball_relative_deviation_pct": round(max_rel_dev * 100, 2),
            "hottest_3_balls": [
                {"ball": int(idx + 1), "count": int(counts[idx]), "z": round(float(ball_z[idx]), 2)}
                for idx in top3_idx
            ],
            "coldest_3_balls": [
                {"ball": int(idx + 1), "count": int(counts[idx]), "z": round(float(ball_z[idx]), 2)}
                for idx in bot3_idx
            ],
        },
        "physical_ink_aerodynamics": {
            "ink_mass_pearson_r": round(float(r_ink), 4),
            "ink_mass_pvalue": round(float(p_ink), 4),
            "ball_index_spearman_rho": round(float(rho_num), 4),
            "ball_index_pvalue": round(float(p_num), 4),
            "one_vs_two_digit_z": round(float(z_1d_vs_2d), 4),
            "one_vs_two_digit_pvalue": round(p_1d_vs_2d, 4),
            "obs_1digit_share": round(obs_1digit_share, 5),
            "exp_1digit_share": round(exp_1digit_share, 5),
        },
        "rmt_intra_draw_spacing": {
            "empirical_gap_ratio": round(emp_r_mean, 5),
            "hypergeom_null_gap_ratio": round(null_r_mean, 5),
            "z_vs_hypergeom": round(float(z_gap_ratio), 4),
            "pvalue_vs_hypergeom": round(p_gap_ratio, 4),
            "gue_reference": 0.5996,
            "poisson_reference": 0.3863,
        },
        "rmt_covariance_spectrum": {k_: v_ for k_, v_ in rmt_cov.items() if k_ != "evals_nz"},
        "rmt_evals_nz": rmt_cov["evals_nz"],
        "riemann_zeta_probe": {k_: v_ for k_, v_ in zeta_probe.items() if k_ != "amplitudes"},
        "riemann_zeta_amplitudes": zeta_probe["amplitudes"],
        "fourier_periodicity": {
            k_: v_ for k_, v_ in periodogram.items() if k_ not in ("freqs", "norm_power")
        },
        "fourier_raw": (periodogram["freqs"], periodogram["norm_power"]),
        "serial_memory": {
            "overlap_mean": round(float(np.mean(overlaps)), 4),
            "overlap_expected": round(float(k * k / V), 4),
            "overlap_chi2": round(ov_chi2, 4),
            "overlap_pvalue": round(ov_p, 4),
            "sum_lag1_r": round(float(lag1_r), 4),
            "sum_lag1_pvalue": round(float(lag1_p), 4),
            "dfa_hurst_sum": round(hurst_sum, 4),
            "dfa_hurst_ac": round(hurst_ac, 4),
        },
        "sum_stats": {
            "mean": round(float(np.mean(draw_sums)), 3),
            "theoretical_mean": round(k * (V + 1) / 2.0, 3),
            "sd": round(float(np.std(draw_sums, ddof=1)), 3),
            "theoretical_sd": round(math.sqrt(k * (V - k) * (V + 1) / 12.0), 3),
        },
        "counts": counts.tolist(),
        "decile_rel_dev": decile_rel_dev,
        "emp_r_vals": emp_r_vals,
        "null_r_vals": null_r_vals,
        "draw_sums": draw_sums,
    }


def main():
    t0 = time.time()
    rng = np.random.default_rng(20261128)

    with open(os.path.join(DATA_DIR, "kr_lotto_645.json"), encoding="utf-8") as f:
        kr_all = json.load(f)
    with open(os.path.join(DATA_DIR, "eurojackpot_venus_550.json"), encoding="utf-8") as f:
        ej_all = json.load(f)
    with open(os.path.join(DATA_DIR, "euromillions_akanis_550.json"), encoding="utf-8") as f:
        em_all = json.load(f)

    at_rows = []
    with open(os.path.join(DATA_DIR, "at_lotto_645_control.csv"), encoding="utf-8") as f:
        r = csv.DictReader(f)
        for row in r:
            nums = sorted(int(row[f"n{i}"]) for i in range(1, 7))
            at_rows.append(nums)

    kr_halogen_arr = np.array([d["numbers"] for d in kr_all if d["draw_no"] <= 262], dtype=int)
    kr_venus_arr = np.array([d["numbers"] for d in kr_all if d["draw_no"] >= 263], dtype=int)
    kr_full_arr = np.array([d["numbers"] for d in kr_all], dtype=int)
    ej_venus_arr = np.array([d["numbers"] for d in ej_all], dtype=int)
    em_stresa_arr = np.array([d["numbers"] for d in em_all], dtype=int)
    at_ctrl_arr = np.array(at_rows, dtype=int)

    cohorts = [
        ("KR_Venus_645", kr_venus_arr, 45, 6),
        ("KR_Halogen_645", kr_halogen_arr, 45, 6),
        ("KR_All_645", kr_full_arr, 45, 6),
        ("EU_Eurojackpot_Venus_550", ej_venus_arr, 50, 5),
        ("EU_EuroMillions_Stresa_550", em_stresa_arr, 50, 5),
        ("AT_Control_645", at_ctrl_arr, 45, 6),
    ]

    results = {}
    for name, arr, V, k in cohorts:
        print(f"Analyzing {name} (T={len(arr)}, {k}/{V})...")
        results[name] = analyze_cohort(name, arr, V, k, rng)

    # Regime comparison inside Korea: Halogen (#1-262) vs Venus (#263-1251)
    # And inside Korea Venus: Nanum (#263-835) vs Donghang (#836-1251)
    ks_sum_hv = stats.ks_2samp(results["KR_Halogen_645"]["draw_sums"], results["KR_Venus_645"]["draw_sums"])
    t_sum_hv = stats.ttest_ind(results["KR_Halogen_645"]["draw_sums"], results["KR_Venus_645"]["draw_sums"], equal_var=False)
    lev_hv = stats.levene(results["KR_Halogen_645"]["draw_sums"], results["KR_Venus_645"]["draw_sums"])

    # 2x45 contingency homogeneity test: Did ball distribution shift between Halogen and Venus?
    cnt_hal = np.array(results["KR_Halogen_645"]["counts"])
    cnt_ven = np.array(results["KR_Venus_645"]["counts"])
    chi2_homog_hv, p_homog_hv, _, _ = stats.chi2_contingency(np.vstack([cnt_hal, cnt_ven]))

    # Cross-country Venus Hardware Coherence (Decile relative deviations on u in (0,1))
    dec_kr_v = np.array(results["KR_Venus_645"]["decile_rel_dev"])
    dec_ej_v = np.array(results["EU_Eurojackpot_Venus_550"]["decile_rel_dev"])
    dec_em_s = np.array(results["EU_EuroMillions_Stresa_550"]["decile_rel_dev"])
    dec_at_c = np.array(results["AT_Control_645"]["decile_rel_dev"])
    dec_kr_h = np.array(results["KR_Halogen_645"]["decile_rel_dev"])

    r_krv_ejv, p_krv_ejv = stats.pearsonr(dec_kr_v, dec_ej_v)
    r_krv_ems, p_krv_ems = stats.pearsonr(dec_kr_v, dec_em_s)
    r_ejv_ems, p_ejv_ems = stats.pearsonr(dec_ej_v, dec_em_s)
    r_krv_atc, p_krv_atc = stats.pearsonr(dec_kr_v, dec_at_c)
    r_krv_krh, p_krv_krh = stats.pearsonr(dec_kr_v, dec_kr_h)

    # Exact 6/45 ball-by-ball correlation: KR_Venus vs AT_Control_645 and KR_Venus vs KR_Halogen
    r_ball_krv_atc, p_ball_krv_atc = stats.pearsonr(results["KR_Venus_645"]["counts"], results["AT_Control_645"]["counts"])
    r_ball_krv_krh, p_ball_krv_krh = stats.pearsonr(results["KR_Venus_645"]["counts"], results["KR_Halogen_645"]["counts"])
    # Exact 5/50 ball-by-ball correlation: EU_Eurojackpot_Venus vs EU_EuroMillions_Stresa
    r_ball_ejv_ems, p_ball_ejv_ems = stats.pearsonr(results["EU_Eurojackpot_Venus_550"]["counts"], results["EU_EuroMillions_Stresa_550"]["counts"])

    cross_comparisons = {
        "kr_halogen_vs_venus_regime": {
            "sum_welch_t": round(float(t_sum_hv.statistic), 4),
            "sum_welch_p": round(float(t_sum_hv.pvalue), 4),
            "sum_ks_stat": round(float(ks_sum_hv.statistic), 4),
            "sum_ks_p": round(float(ks_sum_hv.pvalue), 4),
            "sum_levene_p": round(float(lev_hv.pvalue), 4),
            "ball_45_homogeneity_chi2": round(float(chi2_homog_hv), 3),
            "ball_45_homogeneity_p": round(float(p_homog_hv), 4),
        },
        "cross_machine_decile_correlations": {
            "KR_Venus_vs_EU_Eurojackpot_Venus": {"r": round(float(r_krv_ejv), 4), "p": round(float(p_krv_ejv), 4)},
            "KR_Venus_vs_EU_EuroMillions_Stresa": {"r": round(float(r_krv_ems), 4), "p": round(float(p_krv_ems), 4)},
            "EU_Venus_vs_EU_Stresa_50ball_exact": {"r": round(float(r_ball_ejv_ems), 4), "p": round(float(p_ball_ejv_ems), 4)},
            "KR_Venus_vs_AT_Control_45ball_exact": {"r": round(float(r_ball_krv_atc), 4), "p": round(float(p_ball_krv_atc), 4)},
            "KR_Venus_vs_KR_Halogen_45ball_exact": {"r": round(float(r_ball_krv_krh), 4), "p": round(float(p_ball_krv_krh), 4)},
        },
    }

    # Generate 3 high-resolution diagnostic figures
    plt.rcParams.update({"font.size": 10, "axes.titlesize": 11, "figure.dpi": 160})

    # Figure 1: RMT Spacing Distribution & Covariance Eigenvalue Spectrum (KR Venus + EU Venus)
    fig, axes = plt.subplots(1, 2, figsize=(12.5, 4.8))
    bins_r = np.linspace(0, 1, 26)
    axes[0].hist(results["KR_Venus_645"]["null_r_vals"], bins=bins_r, density=True, alpha=0.35, color="#64748b", label="Exact 6/45 Hypergeometric Null")
    axes[0].hist(results["KR_Venus_645"]["emp_r_vals"], bins=bins_r, density=True, histtype="step", lw=2.2, color="#2563eb", label=f"KR Venus (#263-1251, <r>={results['KR_Venus_645']['rmt_intra_draw_spacing']['empirical_gap_ratio']:.4f})")
    axes[0].hist(results["EU_Eurojackpot_Venus_550"]["emp_r_vals"], bins=bins_r, density=True, histtype="step", lw=2.0, linestyle="--", color="#dc2626", label=f"EU Venus Eurojackpot (<r>={results['EU_Eurojackpot_Venus_550']['rmt_intra_draw_spacing']['empirical_gap_ratio']:.4f})")
    r_grid = np.linspace(0.001, 1.0, 200)
    # Continuous Poisson P(r) = 2/(1+r)^2; Wigner-like GUE surmise P_GUE(r) = (81*sqrt(3)/(2*pi)) * (r+r^2)^2 / (1+r+r^2)^4
    p_poi = 2.0 / (1.0 + r_grid) ** 2
    p_gue = (2.0 * 81.0 * math.sqrt(3.0) / (4.0 * math.pi)) * ((r_grid + r_grid**2) ** 2) / ((1.0 + r_grid + r_grid**2) ** 4)
    axes[0].plot(r_grid, p_gue, color="#16a34a", lw=1.6, linestyle=":", label="RMT GUE / Riemann Zero Surmise")
    axes[0].plot(r_grid, p_poi, color="#9333ea", lw=1.4, linestyle="-.", label="Continuous Poisson (2/(1+r)^2)")
    axes[0].set_title("A. Intra-Draw Gap Ratio Distribution P(r~)")
    axes[0].set_xlabel("Adjacent Gap Ratio r~ = min(g_i, g_{i+1}) / max(g_i, g_{i+1})")
    axes[0].set_ylabel("Probability Density")
    axes[0].legend(fontsize=8, loc="upper left")
    axes[0].grid(alpha=0.25)

    # Panel B: Marchenko-Pastur Sample Covariance Eigenvalues
    ev_kr = np.array(results["KR_Venus_645"]["rmt_evals_nz"])
    ev_ej = np.array(results["EU_Eurojackpot_Venus_550"]["rmt_evals_nz"])
    axes[1].hist(ev_kr, bins=14, density=True, alpha=0.55, color="#2563eb", edgecolor="white", label="KR Venus (44 non-zero modes)")
    axes[1].hist(ev_ej, bins=14, density=True, alpha=0.45, color="#dc2626", edgecolor="white", label="EU Venus (49 non-zero modes)")
    gamma_kr = 44.0 / results["KR_Venus_645"]["T"]
    lam_minus = (1.0 - math.sqrt(gamma_kr)) ** 2
    lam_plus = (1.0 + math.sqrt(gamma_kr)) ** 2
    lam_grid = np.linspace(lam_minus, lam_plus, 300)
    mp_pdf = np.sqrt(np.maximum((lam_plus - lam_grid) * (lam_grid - lam_minus), 0.0)) / (2.0 * math.pi * gamma_kr * lam_grid)
    axes[1].plot(lam_grid, mp_pdf, color="#0f172a", lw=2.2, label="Marchenko-Pastur Law (KR Venus)")
    axes[1].axvline(results["KR_Venus_645"]["rmt_covariance_spectrum"]["mc_lambda_max_95pct"], color="#2563eb", ls="--", lw=1.4, label="95% Tracy-Widom Finite-Pool Threshold")
    axes[1].set_title("B. Sample Covariance Eigenvalue Bulk vs Marchenko-Pastur")
    axes[1].set_xlabel("Normalized Eigenvalue lambda")
    axes[1].set_ylabel("Spectral Density")
    axes[1].legend(fontsize=8)
    axes[1].grid(alpha=0.25)
    fig.tight_layout()
    fig.savefig(os.path.join(PLOT_DIR, "fig1_rmt_spectral_diagnostics.png"))
    plt.close(fig)

    # Figure 2: Cross-Country Normalized Chamber Density & Physical Ink-Mass Scatter
    fig, axes = plt.subplots(1, 2, figsize=(12.5, 4.8))
    dec_x = np.arange(1, 11)
    w = 0.22
    axes[0].bar(dec_x - 1.5*w, dec_kr_v * 100, width=w, color="#2563eb", label="KR Venus (6/45, N=989)")
    axes[0].bar(dec_x - 0.5*w, dec_ej_v * 100, width=w, color="#dc2626", label=f"EU Venus (5/50, N={results['EU_Eurojackpot_Venus_550']['T']})")
    axes[0].bar(dec_x + 0.5*w, dec_em_s * 100, width=w, color="#f59e0b", label=f"EU Stresa (5/50, N={results['EU_EuroMillions_Stresa_550']['T']})")
    axes[0].bar(dec_x + 1.5*w, dec_at_c * 100, width=w, color="#64748b", label=f"AT Control (6/45, N={results['AT_Control_645']['T']})")
    axes[0].axhline(0, color="#0f172a", lw=1.0)
    axes[0].set_xticks(dec_x)
    axes[0].set_xticklabels([f"D{i}" for i in dec_x])
    axes[0].set_title(f"A. Normalized Chamber Coordinate Density (r_Venus={r_krv_ejv:.2f}, p={p_krv_ejv:.2f})")
    axes[0].set_xlabel("Normalized Ball Decile u = (n - 0.5)/V")
    axes[0].set_ylabel("Relative Frequency Deviation (%)")
    axes[0].legend(fontsize=8)
    axes[0].grid(axis="y", alpha=0.25)

    # Panel B: Ink Mass Index vs Relative Frequency in KR Venus & EU Venus
    kr_balls = np.arange(1, 46)
    kr_inks = np.array([ink_index(b) for b in kr_balls])
    kr_rel = (np.array(results["KR_Venus_645"]["counts"]) / (results["KR_Venus_645"]["T"] * 6 / 45.0) - 1.0) * 100
    ej_balls = np.arange(1, 51)
    ej_inks = np.array([ink_index(b) for b in ej_balls])
    ej_rel = (np.array(results["EU_Eurojackpot_Venus_550"]["counts"]) / (results["EU_Eurojackpot_Venus_550"]["T"] * 5 / 50.0) - 1.0) * 100

    axes[1].scatter(kr_inks, kr_rel, color="#2563eb", alpha=0.75, s=36, label=f"KR Venus (r={results['KR_Venus_645']['physical_ink_aerodynamics']['ink_mass_pearson_r']:.3f}, p={results['KR_Venus_645']['physical_ink_aerodynamics']['ink_mass_pvalue']:.2f})")
    axes[1].scatter(ej_inks, ej_rel, color="#dc2626", marker="^", alpha=0.75, s=36, label=f"EU Venus (r={results['EU_Eurojackpot_Venus_550']['physical_ink_aerodynamics']['ink_mass_pearson_r']:.3f}, p={results['EU_Eurojackpot_Venus_550']['physical_ink_aerodynamics']['ink_mass_pvalue']:.2f})")
    z_line = np.linspace(0.35, 1.80, 100)
    m_kr, b_kr = np.polyfit(kr_inks, kr_rel, 1)
    m_ej, b_ej = np.polyfit(ej_inks, ej_rel, 1)
    axes[1].plot(z_line, m_kr * z_line + b_kr, color="#2563eb", lw=1.5, ls="--")
    axes[1].plot(z_line, m_ej * z_line + b_ej, color="#dc2626", lw=1.5, ls=":")
    axes[1].axhline(0, color="#0f172a", lw=1.0)
    axes[1].set_title("B. Ball Ink-Mass Index vs Aerodynamic Extraction Bias")
    axes[1].set_xlabel("Digital Pigment Stroke-Area Index I(n)")
    axes[1].set_ylabel("Relative Extraction Deviation (%)")
    axes[1].legend(fontsize=8)
    axes[1].grid(alpha=0.25)
    fig.tight_layout()
    fig.savefig(os.path.join(PLOT_DIR, "fig2_cross_venus_ink_aerodynamics.png"))
    plt.close(fig)

    # Figure 3: Riemann Zeta-Zero Oscillatory Spectrum & Korea Regime Time Series (#1..1251)
    fig, axes = plt.subplots(1, 2, figsize=(12.5, 4.8))
    axes[0].plot(RIEMANN_ZEROS_30, results["KR_Venus_645"]["riemann_zeta_amplitudes"], "o-", color="#2563eb", lw=1.8, ms=4.5, label="KR Venus |Z(gamma_m)|")
    axes[0].plot(RIEMANN_ZEROS_30, results["EU_Eurojackpot_Venus_550"]["riemann_zeta_amplitudes"], "s--", color="#dc2626", lw=1.6, ms=4.5, label="EU Venus |Z(gamma_m)|")
    axes[0].axhline(results["KR_Venus_645"]["riemann_zeta_probe"]["mc_sup_95pct"], color="#0f172a", ls=":", lw=1.6, label="95% Family-Wise Supremum Bound")
    axes[0].set_title("A. Logarithmic Harmonic Spectrum at First 30 Riemann Zeta Zeros")
    axes[0].set_xlabel("Imaginary Part gamma_m of Zeta Zero (zeta(1/2 + i*gamma_m) = 0)")
    axes[0].set_ylabel("Normalized Amplitude |Z(gamma_m)|")
    axes[0].legend(fontsize=8)
    axes[0].grid(alpha=0.25)

    # Panel B: Rolling 50-draw sum & regime boundary at Draw #263 (Halogen -> Venus)
    kr_sums_all = results["KR_All_645"]["draw_sums"]
    draws_x = np.arange(1, len(kr_sums_all) + 1)
    win = 40
    rolling_mean = np.convolve(kr_sums_all, np.ones(win) / win, mode="valid")
    se_band = results["KR_All_645"]["sum_stats"]["theoretical_sd"] / math.sqrt(win)
    axes[1].plot(draws_x[win - 1:], rolling_mean, color="#1e40af", lw=1.7, label="40-Draw Moving Average Sum")
    axes[1].axhline(138.0, color="#0f172a", lw=1.2, label="Theoretical Mean (138.0)")
    axes[1].axhspan(138.0 - 1.96 * se_band, 138.0 + 1.96 * se_band, color="#94a3b8", alpha=0.25, label="95% White-Noise Confidence Band")
    axes[1].axvline(263, color="#dc2626", lw=2.0, ls="--", label="Draw #263: Halogen -> Akanis Venus")
    axes[1].axvline(836, color="#16a34a", lw=1.5, ls=":", label="Draw #836: Donghang Operator Start")
    axes[1].set_title("B. Korea Lotto 6/45 Draw Sum Trajectory (#1-#1251)")
    axes[1].set_xlabel("Draw Number")
    axes[1].set_ylabel("6-Ball Sum")
    axes[1].legend(fontsize=8, loc="lower right")
    axes[1].grid(alpha=0.25)
    fig.tight_layout()
    fig.savefig(os.path.join(PLOT_DIR, "fig3_zeta_probe_and_regime_history.png"))
    plt.close(fig)

    # Strip heavy arrays before saving JSON summary
    clean_results = {}
    for k_name, val in results.items():
        clean_results[k_name] = {
            subk: subv
            for subk, subv in val.items()
            if subk not in ("emp_r_vals", "null_r_vals", "draw_sums", "fourier_raw", "rmt_evals_nz", "riemann_zeta_amplitudes")
        }

    summary = {
        "generated_at": time.strftime("%Y-%m-%dT%H:%M:%S%z"),
        "elapsed_seconds": round(time.time() - t0, 2),
        "cohorts": clean_results,
        "cross_comparisons": cross_comparisons,
    }
    out_json = os.path.join(DATA_DIR, "analysis_results_summary.json")
    with open(out_json, "w", encoding="utf-8") as f:
        json.dump(summary, f, indent=2, ensure_ascii=False)
    print(f"Analysis complete in {summary['elapsed_seconds']}s -> {out_json}")


if __name__ == "__main__":
    main()
