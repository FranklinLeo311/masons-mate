"""Labour register maths: what a day of attendance earns, the wage week, and the weekly wage sheet.

Pure functions (no database) so they are testable; the /labour router loads rows and settings and calls them.
A day is present (1 day's wage), half (½) or absent (0), plus overtime hours at daily wage / hours-per-day x multiplier.
The wage week ends on the pay day from settings (Saturday on most Tamil Nadu sites).
"""
from __future__ import annotations

import datetime as dt
from typing import Any

STATUS_FACTORS = {"present": 1.0, "half": 0.5, "absent": 0.0}
WEEKDAYS = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"]


def day_wage(daily_wage: float, status: str, ot_hours: float, hours_per_day: float, ot_multiplier: float) -> float:
    """Money earned for one day: the status share of the daily wage plus overtime."""
    hourly = daily_wage / hours_per_day if hours_per_day else 0.0
    return round(daily_wage * STATUS_FACTORS.get(status, 0.0) + max(0.0, ot_hours) * hourly * ot_multiplier, 2)


def wage_week(day: dt.date, pay_day: str = "Saturday") -> tuple[dt.date, dt.date]:
    """(first, last) date of the wage week containing `day`; the week ends on the pay day."""
    pay_index = WEEKDAYS.index(pay_day) if pay_day in WEEKDAYS else 5
    end = day + dt.timedelta(days=(pay_index - day.weekday()) % 7)
    return end - dt.timedelta(days=6), end


def wage_sheet(workers: list[dict[str, Any]], attendance: list[dict[str, Any]], payments: list[dict[str, Any]]) -> dict[str, Any]:
    """Per-worker days, overtime, earnings, advances and wages paid in a period, and the balance still to pay."""
    rows = {worker["id"]: {"worker_id": worker["public_id"], "full_name": worker["full_name"], "role_code": worker["role_code"],
                           "daily_wage": float(worker["daily_wage"]), "present_days": 0.0, "half_days": 0, "absent_days": 0,
                           "days_worked": 0.0, "ot_hours": 0.0, "earned": 0.0, "advances": 0.0, "paid": 0.0, "bonus": 0.0}
            for worker in workers}
    for entry in attendance:
        row = rows.get(entry["worker_id"])
        if not row:
            continue
        status = entry["status_code"]
        row["present_days"] += 1 if status == "present" else 0
        row["half_days"] += 1 if status == "half" else 0
        row["absent_days"] += 1 if status == "absent" else 0
        row["days_worked"] += STATUS_FACTORS.get(status, 0.0)
        row["ot_hours"] += float(entry["ot_hours"] or 0)
        row["earned"] += float(entry["wage_amount"] or 0)
    for payment in payments:
        row = rows.get(payment["worker_id"])
        if not row:
            continue
        key = {"advance": "advances", "wage": "paid", "bonus": "bonus"}.get(payment["kind"], "paid")
        row[key] += float(payment["amount"])
    sheet = []
    for row in rows.values():
        row["earned"] = round(row["earned"], 2)
        row["balance"] = round(row["earned"] + row["bonus"] - row["advances"] - row["paid"], 2)
        if row["days_worked"] or row["advances"] or row["paid"] or row["bonus"]:
            sheet.append(row)
    sheet.sort(key=lambda row: row["full_name"].lower())
    totals = {key: round(sum(row[key] for row in sheet), 2) for key in ("days_worked", "ot_hours", "earned", "advances", "paid", "bonus", "balance")}
    return {"rows": sheet, "totals": totals}
