"""End-to-end smoke test of a running Mason's Mate (through the Vite proxy by default).

Signs in, runs every calculator, creates a job, a saved take-off, a design from the starter-home template, an estimate
filled from the design take-off, edits it, adds a custom brick, reads settings/lookups/dashboard, then archives
everything it created (nothing is deleted).
Usage:  .venv\\Scripts\\python scripts\\smoke_test.py <email> <password> [base_url=http://localhost:5175/api]
"""
from __future__ import annotations

import sys
import time

import httpx

checks: list[tuple[str, bool, str]] = []


def check(name: str, condition: bool, detail: str = "") -> None:
    """Record one pass/fail line."""
    checks.append((name, bool(condition), detail))


def main(email: str, password: str, base_url: str) -> int:
    """Run the flow and print a pass/fail table; exit code 1 when anything failed."""
    client = httpx.Client(base_url=base_url, timeout=60)
    for _ in range(60):
        try:
            if client.get("/health").status_code == 200:
                break
        except httpx.HTTPError:
            pass
        time.sleep(1)
    check("health", client.get("/health").json().get("database") == "ok")

    login = client.post("/auth/login", json={"email": email, "password": password})
    check("login", login.status_code == 200, login.text[:120])
    client.headers["Authorization"] = f"Bearer {login.json()['access_token']}"
    bad_login = client.post("/auth/login", json={"email": email, "password": "wrong-password"})
    check("login rejects a wrong password", bad_login.status_code == 401)
    me = client.get("/auth/me").json()
    check("me has admin permissions", "settings:write" in me["permissions"])
    meta = client.get("/meta").json()
    check("meta", len(meta["unit_types"]) >= 19 and "bond_pattern" in meta["lookups"], f"{len(meta['unit_types'])} units")

    def post(path: str, body: dict) -> dict:
        """POST and record the status; returns the JSON body (or {})."""
        response = client.post(path, json=body)
        check(f"POST {path}", response.status_code == 200, response.text[:200] if response.status_code != 200 else "")
        return response.json() if response.status_code == 200 else {}

    wall = post("/calc/wall", {"length_mm": 7315.2, "height_mm": 2438.4, "wythes": 1, "unit_code": "modular",
                               "openings": [{"name": "Window", "width_mm": 1219.2, "height_mm": 1219.2, "quantity": 2}]})
    check("wall: bricks", 1100 < wall.get("units_to_order", 0) < 1200, str(wall.get("units_to_order")))
    custom = post("/calc/wall", {"length_mm": 3000, "height_mm": 1000, "wythes": 1,
                                 "unit": {"length_mm": 290, "height_mm": 90, "depth_mm": 90, "joint_mm": 10, "category": "brick", "core_void_pct": 0}, "openings": []})
    check("wall: custom size", custom.get("units_to_order", 0) > 90)
    concrete = post("/calc/concrete", {"shape": "slab", "length_mm": 3657.6, "width_mm": 3048, "thickness_mm": 101.6,
                                       "rebar": {"enabled": True, "spacing_mm": 457.2, "cover_mm": 76.2}})
    check("concrete: truck", concrete.get("use_truck") is True and concrete.get("rebar_pieces", 0) > 0)
    stairs = post("/calc/concrete", {"shape": "stairs", "steps": 4, "rise_mm": 178, "run_mm": 279, "width_mm": 1219, "rebar": {"enabled": False}})
    check("concrete: stairs", stairs.get("net_m3", 0) > 0.5)
    mortar = post("/calc/mortar", {"mortar_type": "S", "batch_m3": 0.17, "temp_c": 2, "wind_kmh": 10})
    check("mortar: extra fields ignored", mortar.get("portland_bags", 0) >= 1)
    check("weather", post("/calc/weather", {"temp_c": -3, "wind_kmh": 30}).get("level") == "warn")
    coursing = post("/calc/coursing", {"unit_height_mm": 57.2, "unit_length_mm": 193.7, "joint_mm": 9.5, "target_mm": 2438.4,
                                       "sill_mm": 1016, "head_mm": 2235.2, "wall_length_mm": 5283.2})
    check("coursing: 36 courses, sill/head on course", coursing.get("best_courses") == 36 and all(abs(item["adjust_mm"]) < 1 for item in coursing.get("landmarks", [])))
    pavers = post("/calc/pavers", {"shape": "rect", "length_mm": 4876.8, "width_mm": 3657.6, "unit_code": "paver-holland",
                                   "paver_length_mm": 198, "paver_width_mm": 98, "pattern_code": "herring45", "base_mm": 101.6, "sand_mm": 25.4})
    check("pavers", pavers.get("pavers", 0) > 1000)

    project = post("/projects", {"name": "Smoke test job", "client_name": "Test Client", "status_code": "lead"})
    project_id = project["public_id"]
    takeoff = post("/takeoffs", {"project_id": project_id, "tool": "wall", "title": "Front wall",
                                 "inputs": {"length_mm": 7315.2, "height_mm": 2438.4, "wythes": 1, "unit_code": "modular", "openings": []}})
    check("takeoff reload", client.get(f"/takeoffs/{takeoff['public_id']}").json()["inputs"]["unit_code"] == "modular")

    templates = client.get("/design-templates").json()
    check("templates", len(templates) == 5, str(len(templates)))
    design = post("/designs", {"name": "Smoke test house", "project_id": project_id, "template_code": "starter-home"})
    design_id = design["public_id"]
    live = post("/designs/takeoff", {"design": design["design"]})
    check("design takeoff: no warnings on template", live.get("warnings") == [], str(live.get("warnings"))[:200])
    check("design takeoff: lintels", live.get("totals", {}).get("lintel_count") == 9)
    changed = dict(design["design"])
    changed["walls"] = changed["walls"] + [{"id": "w7", "x1": 0, "y1": 12000, "x2": 5000, "y2": 12000, "height_mm": 1000,
                                            "unit_code": "modular", "wythes": 2, "bond": "flemish", "kind": "garden"}]
    saved = client.put(f"/designs/{design_id}", json={"name": "Smoke test house", "project_id": project_id, "design": changed})
    check("design save", saved.status_code == 200 and len(saved.json()["design"]["walls"]) == 7, saved.text[:150])
    check("design list counts", any(row["public_id"] == design_id and row["unit_count"] > 7000 for row in client.get("/designs").json()))

    estimate = post("/estimates", {"title": "Smoke test quote", "project_id": project_id})
    estimate_id = estimate["public_id"]
    check("estimate defaults", estimate.get("markup_pct") == 15 and estimate.get("client_name") == "Test Client" and estimate["estimate_number"].startswith("EST-"))
    filled = post(f"/estimates/{estimate_id}/items", {"items": live["estimate_items"]})
    check("estimate items added", len(filled.get("lines", [])) == len(live["estimate_items"]) and filled["totals"]["total"] > 0,
          f"{len(filled.get('lines', []))} lines, total {filled.get('totals', {}).get('total')}")
    lines = filled["lines"]
    edited_lines = [{**line, "unit_price": 0.80} if line["item_code"] == "modular" else line for line in lines[1:]] + [
        {"description": "Scaffold hire", "quantity": 1, "unit_code": "ea", "unit_price": 350, "source": "manual"}]
    edited = client.put(f"/estimates/{estimate_id}", json={**{key: filled[key] for key in ("title", "client_name", "project_id", "estimate_date", "valid_until",
                                                                                         "currency", "markup_pct", "tax_pct", "notes")},
                                                          "status_code": "sent", "lines": edited_lines, "remember_prices": False})
    check("estimate save (remove one line, add one)", edited.status_code == 200 and len(edited.json()["lines"]) == len(lines), edited.text[:150])
    text = client.get(f"/estimates/{estimate_id}/text").json()["text"]
    check("estimate text", "TOTAL" in text and "Scaffold hire" in text)

    brick = post("/unit-types", {"name": "Smoke test brick 9 x 3", "category": "brick", "length_mm": 228, "height_mm": 76, "depth_mm": 102,
                                 "joint_mm": 10, "color_hex": "#8B3A2B", "price_each": 0.9})
    check("custom brick code", brick.get("code", "").startswith("smoke-test-brick"))
    archived_brick = client.put(f"/unit-types/{brick['id']}", json={**{key: brick[key] for key in ("name", "category", "region", "length_mm", "height_mm",
                                                                                                "depth_mm", "joint_mm", "core_void_pct", "weight_kg",
                                                                                                "color_hex", "price_each", "units_per_day", "sort_order")},
                                                                     "is_active": False})
    check("custom brick archive", archived_brick.status_code == 200 and archived_brick.json()["is_active"] is False)

    for path in ("/settings", "/lookups", "/materials", "/unit-types?include_inactive=true", "/users", "/dashboard",
                 "/projects?search=Smoke", "/estimates?status=sent", f"/projects/{project_id}"):
        response = client.get(path)
        check(f"GET {path}", response.status_code == 200, response.text[:120] if response.status_code != 200 else "")
    detail = client.get(f"/projects/{project_id}").json()
    check("project detail links", len(detail["designs"]) == 1 and len(detail["estimates"]) == 1 and len(detail["takeoffs"]) == 1)

    for path in (f"/takeoffs/{takeoff['public_id']}/archive", f"/designs/{design_id}/archive", f"/estimates/{estimate_id}/archive",
                 f"/projects/{project_id}/archive"):
        check(f"archive {path.split('/')[1]}", client.post(path).status_code == 200)

    failed = [item for item in checks if not item[1]]
    for name, passed, detail_text in checks:
        print(f"{'PASS' if passed else 'FAIL'}  {name}{'  -- ' + detail_text if detail_text and not passed else ''}")
    print(f"\n{len(checks) - len(failed)}/{len(checks)} passed")
    return 1 if failed else 0


if __name__ == "__main__":
    if len(sys.argv) < 3:
        raise SystemExit(__doc__)
    raise SystemExit(main(sys.argv[1], sys.argv[2], sys.argv[3] if len(sys.argv) > 3 else "http://localhost:5175/api"))
