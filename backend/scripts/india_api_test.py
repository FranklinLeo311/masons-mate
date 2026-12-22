"""Integration test of the India / Tamil Nadu features against a running API (dev or live).

Signs in, checks /meta carries the region settings and grades, runs every new calculator, exercises the labour register
(worker, attendance with half day and overtime, advance, wage sheet, settle) and the GST / rupee estimate text, then
archives / deactivates what it created. Prints one line per check and exits 1 on the first failure.

Usage: .venv\\Scripts\\python scripts\\india_api_test.py <email> <password> [http://localhost:8079/api]
"""
from __future__ import annotations

import datetime as dt
import sys

import httpx

FT = 304.8
SQFT = 0.09290304


def main(email: str, password: str, base: str) -> None:
    client = httpx.Client(base_url=base, timeout=60)
    token = client.post("/auth/login", json={"email": email, "password": password}).raise_for_status().json()["access_token"]
    client.headers["Authorization"] = f"Bearer {token}"
    checks = 0

    def check(label: str, condition: bool, detail: object = "") -> None:
        nonlocal checks
        checks += 1
        print(f"{'ok  ' if condition else 'FAIL'} {label} {detail if not condition else ''}")
        if not condition:
            sys.exit(1)

    def post(path: str, body: dict) -> dict:
        response = client.post(path, json=body)
        check(f"POST {path} -> {response.status_code}", response.status_code == 200, response.text[:300])
        return response.json()

    meta = client.get("/meta").raise_for_status().json()
    settings = meta["settings"]
    check("region is India / Tamil Nadu", settings.get("region.practice") == "india" and settings.get("region.state") == "Tamil Nadu", settings.get("region.practice"))
    check("currency ₹ and GST", settings.get("estimate.currency") == "₹" and settings.get("estimate.tax_label") == "GST")
    check("concrete grades in /meta", {grade["code"] for grade in meta["concrete_grades"]} >= {"M15", "M20", "M25"})
    check("Tamil Nadu bricks in catalog", any(unit["code"] == "tn-chamber" for unit in meta["unit_types"]))
    check("cement : sand mortars", "1:6" in {mortar["code"] for mortar in meta["mortar_types"]})

    wall = post("/calc/wall", {"length_mm": 20 * FT, "height_mm": 10 * FT, "wythes": 2, "unit_code": "tn-chamber"})
    check("wall gives cement bags + M-sand + helpers", [item["item_code"] for item in wall["estimate_items"]] ==
          ["tn-chamber", "portland", "masonry_sand", "mason_day", "tender_day"], [item["item_code"] for item in wall["estimate_items"]])
    concrete = post("/calc/concrete", {"shape": "slab", "length_mm": 1000, "width_mm": 1000, "thickness_mm": 1000, "waste_pct": 0, "grade": "M20"})
    check("1 m³ M20 ≈ 8 bags", abs(concrete["cement_kg"] / 50 - 8.06) < 0.1, concrete.get("cement_kg"))
    plaster = post("/calc/plaster", {"area_m2": 100})
    check("plaster 100 m² = 7 bags", plaster["cement_bags"] == 7, plaster["cement_bags"])
    tiles = post("/calc/tiles", {"length_mm": 12 * FT, "width_mm": 10 * FT, "skirting_mm": 101.6, "door_gaps_mm": 3 * FT})
    check("tiles 12 x 10 ft room", tiles["tiles"] == 37 and tiles["boxes"] == 10, (tiles["tiles"], tiles["boxes"]))
    paint = post("/calc/paint", {"length_mm": 12 * FT, "width_mm": 10 * FT, "height_mm": 10 * FT})
    check("paint litres", paint["paint_l"] > 10, paint["paint_l"])
    steel = post("/calc/steel", {"rows": [{"dia_mm": 12, "length_mm": 12000, "count": 10}]})
    check("steel 10 x 12 m of 12 mm = 106.7 kg", abs(steel["total_kg"] - 106.67) < 0.1, steel["total_kg"])
    house = post("/calc/house-cost", {"floor_area_m2": 1000 * SQFT, "floors": 2, "quality": "standard", "loan_amount": 3_000_000})
    check("house 2000 sq ft standard", abs(house["building_cost"] - 2000 * float(settings["costing.rate_standard"])) < 1, house["building_cost"])
    check("EMI worked out", house["loan"]["emi"] > 20000, house["loan"]["emi"])
    weather = post("/calc/weather", {"temp_c": 40, "rain": False})
    check("hot weather advice for Tamil Nadu", any("IS 456" in line for line in weather["after"]))

    # ---------------------------------------------------------------- estimate in rupees with GST
    estimate = post("/estimates", {"title": "India API test estimate"})
    check("new estimate in ₹ with 18% GST", estimate["currency"] == "₹" and float(estimate["tax_pct"]) == 18, (estimate["currency"], estimate["tax_pct"]))
    post(f"/estimates/{estimate['public_id']}/items", {"items": house["estimate_items"]})
    detail = client.get(f"/estimates/{estimate['public_id']}").raise_for_status().json()
    check("amount in words", (detail.get("amount_in_words") or "").startswith("Rupees") and detail["amount_in_words"].endswith("Only"), detail.get("amount_in_words"))
    text = client.get(f"/estimates/{estimate['public_id']}/text").raise_for_status().json()["text"]
    check("quote text uses lakh grouping and GST", "GST 18%" in text and "₹" in text and ",00," in text.replace(".00", ""), text[-400:])
    client.post(f"/estimates/{estimate['public_id']}/archive").raise_for_status()

    # ---------------------------------------------------------------- labour register
    today = dt.date.today()
    mason = post("/labour/workers", {"full_name": "Test Mason Murugan", "role_code": "mason", "daily_wage": 1100, "phone": "98400 00000"})
    helper = post("/labour/workers", {"full_name": "Test Helper Selvi", "role_code": "helper", "daily_wage": 750})
    day = client.put("/labour/attendance", json={"work_date": today.isoformat(), "entries": [
        {"worker_id": mason["public_id"], "status_code": "present", "ot_hours": 2},
        {"worker_id": helper["public_id"], "status_code": "half"}]}).raise_for_status().json()
    marked = {row["public_id"]: row for row in day["workers"]}
    check("attendance: overtime paid at hourly rate", float(marked[mason["public_id"]]["wage_amount"]) == 1100 + 2 * 1100 / 8,
          marked[mason["public_id"]]["wage_amount"])
    check("attendance: half day", float(marked[helper["public_id"]]["wage_amount"]) == 375)
    client.put("/labour/attendance", json={"work_date": today.isoformat(), "entries": [
        {"worker_id": helper["public_id"], "status_code": "present"}]}).raise_for_status()
    again = client.get("/labour/attendance", params={"work_date": today.isoformat()}).raise_for_status().json()
    check("re-marking overwrites the day", float({row["public_id"]: row for row in again["workers"]}[helper["public_id"]]["wage_amount"]) == 750)
    future = client.put("/labour/attendance", json={"work_date": (today + dt.timedelta(days=5)).isoformat(),
                                                    "entries": [{"worker_id": mason["public_id"], "status_code": "present"}]})
    check("future attendance refused", future.status_code == 400, future.status_code)
    advance = post("/labour/payments", {"worker_id": mason["public_id"], "pay_date": today.isoformat(), "amount": 500, "kind": "advance"})
    sheet = client.get("/labour/wages", params={"date_from": today.isoformat(), "date_to": today.isoformat()}).raise_for_status().json()
    rows = {row["worker_id"]: row for row in sheet["rows"]}
    check("wage sheet balance = earned - advance", rows[mason["public_id"]]["balance"] == 1375 - 500, rows[mason["public_id"]])
    week = client.get("/labour/wages").raise_for_status().json()
    check("default period is the wage week ending on pay day", dt.date.fromisoformat(week["date_to"]).strftime("%A") == settings.get("labour.pay_day", "Saturday"))
    ours = [mason["public_id"], helper["public_id"]]
    settled = post("/labour/wages/settle", {"date_from": today.isoformat(), "date_to": today.isoformat(), "worker_ids": ours})
    check("settle pays only the chosen workers", settled["settled_workers"] == 2 and settled["amount"] == 875 + 750, settled)
    check("after settling nothing is due to them", all(row["balance"] == 0 for row in settled["rows"] if row["worker_id"] in ours))
    payments = client.get("/labour/payments", params={"date_from": today.isoformat(), "date_to": today.isoformat()}).raise_for_status().json()
    check("payments listed", len([p for p in payments if p["worker_id"] in (mason["public_id"], helper["public_id"])]) == 3)
    dashboard = client.get("/dashboard").raise_for_status().json()
    check("dashboard shows people on site today", dashboard["on_site_today"] >= 2 and dashboard["wages_today"] >= 2125, dashboard["on_site_today"])

    # clean up: undo the payments and archive the test workers (rows are archived, never deleted)
    for payment in payments:
        if payment["worker_id"] in ours:
            client.delete(f"/labour/payments/{payment['public_id']}").raise_for_status()
    for worker_id in ours:
        client.delete(f"/labour/workers/{worker_id}").raise_for_status()
    after = client.get("/labour/workers", params={"include_inactive": True}).raise_for_status().json()
    check("archived workers are gone from the list", not any(worker["public_id"] in ours for worker in after))
    print(f"\nall {checks} checks passed")


if __name__ == "__main__":
    main(sys.argv[1], sys.argv[2], sys.argv[3] if len(sys.argv) > 3 else "http://localhost:8079/api")
