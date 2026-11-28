#!/usr/bin/env python3
"""
Collect historical lottery draw datasets for Akanis Technologies (WinTV) hardware analysis:
1. South Korea Lotto 6/45 (Donghang Lottery API - Draws #1..latest; #1-#262 Smartplay Halogen, #263+ Akanis Venus)
2. Eurojackpot 5/50 + 2/12 (Veikkaus Official API - Akanis Venus primary + Akanis Perle secondary)
3. EuroMillions 5/50 + 2/12 (EuroMillions REST API - Akanis Stresa primary + Akanis Paquerette secondary)
4. Austria Lotto 6/45 (Open Archive CSV - Non-Akanis 6/45 combinatorial control)
"""

import concurrent.futures
import csv
import datetime
import json
import os
import time
import urllib.error
import urllib.request

OUT_DIR = os.path.dirname(os.path.abspath(__file__))


def http_get_json(url: str, headers: dict | None = None, timeout: int = 15):
    req_headers = {
        "User-Agent": "Mozilla/5.0 (compatible; LottoResearchBot/1.0)",
        "Accept": "application/json",
    }
    if headers:
        req_headers.update(headers)
    req = urllib.request.Request(url, headers=req_headers)
    with urllib.request.urlopen(req, timeout=timeout) as resp:
        return json.loads(resp.read().decode("utf-8"))


def collect_korea_lotto():
    t0 = time.time()
    url = "https://www.dhlottery.co.kr/lt645/selectPstLt645Info.do?srchLtEpsd=all"
    payload = http_get_json(url, timeout=25)
    raw_list = payload.get("data", {}).get("list", [])
    draws = []
    for item in raw_list:
        epsd = int(item["ltEpsd"])
        ymd = str(item["ltRflYmd"])
        date_str = f"{ymd[:4]}-{ymd[4:6]}-{ymd[6:8]}" if len(ymd) == 8 else ymd
        nums = sorted([
            int(item["tm1WnNo"]),
            int(item["tm2WnNo"]),
            int(item["tm3WnNo"]),
            int(item["tm4WnNo"]),
            int(item["tm5WnNo"]),
            int(item["tm6WnNo"]),
        ])
        draws.append({
            "draw_no": epsd,
            "date": date_str,
            "machine": "Akanis_Venus" if epsd >= 263 else "Smartplay_Halogen",
            "numbers": nums,
            "bonus": int(item["bnsWnNo"]),
            "win_auto": int(item.get("winType1", 0)),
            "win_manual": int(item.get("winType2", 0)),
            "win_semi": int(item.get("winType3", 0)),
            "total_sales": int(item.get("wholEpsdSumNtslAmt", 0)),
        })
    draws.sort(key=lambda x: x["draw_no"])

    json_path = os.path.join(OUT_DIR, "kr_lotto_645.json")
    csv_path = os.path.join(OUT_DIR, "kr_lotto_645.csv")
    with open(json_path, "w", encoding="utf-8") as f:
        json.dump(draws, f, ensure_ascii=False, indent=2)
    with open(csv_path, "w", encoding="utf-8", newline="") as f:
        w = csv.writer(f)
        w.writerow(["draw_no", "date", "machine", "n1", "n2", "n3", "n4", "n5", "n6", "bonus"])
        for d in draws:
            w.writerow([d["draw_no"], d["date"], d["machine"], *d["numbers"], d["bonus"]])

    print(f"[KR Lotto 6/45] Saved {len(draws)} draws (#{draws[0]['draw_no']}..#{draws[-1]['draw_no']}) in {time.time()-t0:.2f}s")
    return draws


def fetch_single_ejackpot(draw_id: int):
    url = f"https://www.veikkaus.fi/api/draw-results/v1/games/EJACKPOT/draws/{draw_id}"
    headers = {"X-ESA-API-Key": "ROBOT"}
    for attempt in range(2):
        try:
            data = http_get_json(url, headers=headers, timeout=10)
            results = data.get("results") or []
            if not results:
                return None
            primary = sorted(int(x) for x in results[0].get("primary", []))
            secondary = sorted(int(x) for x in results[0].get("secondary", []))
            if len(primary) != 5:
                return None
            dt_ms = data.get("drawTime") or data.get("closeTime") or 0
            date_str = (
                datetime.datetime.fromtimestamp(dt_ms / 1000.0, tz=datetime.timezone.utc).strftime("%Y-%m-%d")
                if dt_ms
                else ""
            )
            return {
                "draw_no": int(data.get("id", draw_id)),
                "date": date_str,
                "brand_name": data.get("brandName", ""),
                "machine_primary": "Akanis_Venus",
                "machine_secondary": "Akanis_Perle",
                "numbers": primary,
                "euro_numbers": secondary,
            }
        except urllib.error.HTTPError as e:
            if e.code == 404:
                return None
            time.sleep(0.2 * (attempt + 1))
        except Exception:
            time.sleep(0.2 * (attempt + 1))
    return None


def collect_eurojackpot(max_id: int = 1030):
    t0 = time.time()
    draws = []
    with concurrent.futures.ThreadPoolExecutor(max_workers=25) as ex:
        futures = {ex.submit(fetch_single_ejackpot, i): i for i in range(1, max_id + 1)}
        for fut in concurrent.futures.as_completed(futures):
            res = fut.result()
            if res is not None:
                draws.append(res)

    draws.sort(key=lambda x: x["draw_no"])
    json_path = os.path.join(OUT_DIR, "eurojackpot_venus_550.json")
    csv_path = os.path.join(OUT_DIR, "eurojackpot_venus_550.csv")
    with open(json_path, "w", encoding="utf-8") as f:
        json.dump(draws, f, ensure_ascii=False, indent=2)
    with open(csv_path, "w", encoding="utf-8", newline="") as f:
        w = csv.writer(f)
        w.writerow(["draw_no", "date", "machine_primary", "n1", "n2", "n3", "n4", "n5", "e1", "e2"])
        for d in draws:
            e1 = d["euro_numbers"][0] if len(d["euro_numbers"]) > 0 else ""
            e2 = d["euro_numbers"][1] if len(d["euro_numbers"]) > 1 else ""
            w.writerow([d["draw_no"], d["date"], d["machine_primary"], *d["numbers"], e1, e2])

    print(f"[Eurojackpot Venus] Saved {len(draws)} draws (#{draws[0]['draw_no']}..#{draws[-1]['draw_no']}) in {time.time()-t0:.2f}s")
    return draws


def collect_euromillions():
    t0 = time.time()
    url = "https://euromillions.api.pedromealha.dev/v1/draws"
    raw = http_get_json(url, timeout=25)
    draws = []
    for item in raw:
        nums = sorted(int(x) for x in item.get("numbers", []))
        stars = sorted(int(x) for x in item.get("stars", []))
        if len(nums) == 5:
            draws.append({
                "draw_no": int(item.get("id", 0)),
                "draw_id": int(item.get("draw_id", 0)),
                "date": item.get("date", ""),
                "machine_primary": "Akanis_Stresa",
                "machine_secondary": "Akanis_Paquerette",
                "numbers": nums,
                "stars": stars,
            })
    draws.sort(key=lambda x: (x["date"], x["draw_no"]))

    json_path = os.path.join(OUT_DIR, "euromillions_akanis_550.json")
    csv_path = os.path.join(OUT_DIR, "euromillions_akanis_550.csv")
    with open(json_path, "w", encoding="utf-8") as f:
        json.dump(draws, f, ensure_ascii=False, indent=2)
    with open(csv_path, "w", encoding="utf-8", newline="") as f:
        w = csv.writer(f)
        w.writerow(["draw_no", "date", "machine_primary", "n1", "n2", "n3", "n4", "n5", "s1", "s2"])
        for d in draws:
            s1 = d["stars"][0] if len(d["stars"]) > 0 else ""
            s2 = d["stars"][1] if len(d["stars"]) > 1 else ""
            w.writerow([d["draw_no"], d["date"], d["machine_primary"], *d["numbers"], s1, s2])

    print(f"[EuroMillions Akanis] Saved {len(draws)} draws ({draws[0]['date']}..{draws[-1]['date']}) in {time.time()-t0:.2f}s")
    return draws


def collect_austria_control():
    t0 = time.time()
    url = "https://raw.githubusercontent.com/daowa89/lottery-archive/main/at/lotto_6aus45/results.csv"
    req = urllib.request.Request(url, headers={"User-Agent": "Mozilla/5.0"})
    with urllib.request.urlopen(req, timeout=15) as resp:
        text = resp.read().decode("utf-8")
    csv_path = os.path.join(OUT_DIR, "at_lotto_645_control.csv")
    with open(csv_path, "w", encoding="utf-8") as f:
        f.write(text)
    lines = [ln for ln in text.splitlines() if ln.strip()]
    print(f"[Austria 6/45 Control] Saved {len(lines)-1} draws in {time.time()-t0:.2f}s")


if __name__ == "__main__":
    os.makedirs(OUT_DIR, exist_ok=True)
    collect_korea_lotto()
    collect_eurojackpot()
    collect_euromillions()
    collect_austria_control()
