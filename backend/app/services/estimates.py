"""Estimate logic: numbering, totals, loading with lines, saving lines (deactivate, never delete), appending
take-off items, remembering prices in the price book and the plain-text quote."""
from __future__ import annotations

import datetime as dt
from typing import Any

from app.common.sql import ESTIMATE_ROW_FROM, ESTIMATE_ROW_SELECT
from app.common.units import format_money, round_quantity, rupees_in_words
from app.core import db
from app.core.errors import NotFound
from app.services import catalog

LINE_COLUMNS = "id, sort_order, item_code, description, quantity, unit_code, unit_price, source"
UNIT_LABELS = {"ea": "nos", "bag": "bag", "m3": "m3", "yd3": "cu yd", "cft": "cft", "unit": "unit", "t": "t", "ton": "ton", "kg": "kg",
               "m": "m", "ft": "rft", "m2": "m2", "ft2": "sq ft", "l": "L", "day": "day", "hr": "hr", "ls": "LS"}


def compute_totals(lines: list[dict[str, Any]], markup_pct: float, tax_pct: float) -> dict[str, float]:
    """Subtotal of the lines, markup on the subtotal, tax on subtotal + markup, and the grand total (2 dp)."""
    subtotal = sum(float(line["quantity"] or 0) * float(line["unit_price"] or 0) for line in lines)
    markup = subtotal * float(markup_pct or 0) / 100
    tax = (subtotal + markup) * float(tax_pct or 0) / 100
    return {"subtotal": round(subtotal, 2), "markup": round(markup, 2), "tax": round(tax, 2), "total": round(subtotal + markup + tax, 2)}


def next_number(conn) -> str:
    """Next estimate number: setting prefix + 4-digit sequence (EST-0001, EST-0002...)."""
    prefix = str(catalog.load_context().setting("estimate.number_prefix", "EST-"))
    last = db.scalar("SELECT MAX(NULLIF(regexp_replace(SUBSTRING(estimate_number, ?, 20), '[^0-9]', '', 'g'), '')::int) FROM brisk.estimates WHERE estimate_number LIKE ?",
                     (len(prefix) + 1, f"{prefix}%"), conn)
    return f"{prefix}{(last or 0) + 1:04d}"


def estimate_id_of(public_id: str, conn=None) -> int:
    """Internal id of an active estimate, or 404."""
    estimate_id = db.scalar("SELECT id FROM brisk.estimates WHERE public_id = ? AND is_archived = 0", (public_id,), conn)
    if estimate_id is None:
        raise NotFound("Estimate")
    return estimate_id


def active_lines(estimate_id: int, conn=None) -> list[dict[str, Any]]:
    """Active lines of an estimate in order, each with its line total."""
    lines = db.query(f"SELECT {LINE_COLUMNS} FROM brisk.estimate_lines WHERE estimate_id = ? AND is_active = 1 ORDER BY sort_order, id",
                     (estimate_id,), conn)
    for line in lines:
        line["line_total"] = round(float(line["quantity"]) * float(line["unit_price"]), 2)
    return lines


def refresh_total(estimate_id: int, conn) -> None:
    """Recompute and cache the grand total on the estimate row (lists sort and sum by it)."""
    header = db.query_one("SELECT markup_pct, tax_pct FROM brisk.estimates WHERE id = ?", (estimate_id,), conn)
    total = compute_totals(active_lines(estimate_id, conn), header["markup_pct"], header["tax_pct"])["total"]
    db.execute("UPDATE brisk.estimates SET total_amount = ?, updated_at = SYSUTCDATETIME() WHERE id = ?", (total, estimate_id), conn)


def detail(public_id: str) -> dict[str, Any]:
    """Estimate header, active lines, totals and the company block from settings."""
    row = db.query_one(f"SELECT {ESTIMATE_ROW_SELECT}, e.id, e.valid_until, e.markup_pct, e.tax_pct, e.notes {ESTIMATE_ROW_FROM} "
                       "WHERE e.public_id = ? AND e.is_archived = 0", (public_id,))
    if not row:
        raise NotFound("Estimate")
    estimate_id = row.pop("id")
    row["lines"] = active_lines(estimate_id)
    row["totals"] = compute_totals(row["lines"], row["markup_pct"], row["tax_pct"])
    context = catalog.load_context()
    row["company"] = {key: str(context.setting(f"company.{key}", "") or "") for key in ("name", "phone", "email", "address", "gstin")}
    row["tax_label"] = str(context.setting("estimate.tax_label", "Tax") or "Tax")
    row["locale"] = str(context.setting("region.locale", "en-US") or "en-US")
    row["amount_in_words"] = rupees_in_words(row["totals"]["total"]) if row["currency"] in ("₹", "Rs", "Rs.", "INR") else None
    return row


def insert_lines(estimate_id: int, lines: list[dict[str, Any]], start_order: int, conn) -> None:
    """Insert lines after `start_order` (quantities rounded the way the unit is bought)."""
    rows = [(estimate_id, start_order + index, line.get("item_code"), str(line["description"])[:400],
             round_quantity(float(line["quantity"]), line["unit_code"]) if line.get("source") != "manual" else float(line["quantity"]),
             line["unit_code"], float(line["unit_price"]), line.get("source") or "manual")
            for index, line in enumerate(lines, start=1)]
    db.executemany("INSERT INTO brisk.estimate_lines (estimate_id, sort_order, item_code, description, quantity, unit_code, unit_price, source) "
                   "VALUES (?,?,?,?,?,?,?,?)", rows, conn)


def append_items(public_id: str, items: list[dict[str, Any]]) -> None:
    """Add take-off items to the end of an estimate."""
    with db.connection() as conn:
        estimate_id = estimate_id_of(public_id, conn)
        last_order = db.scalar("SELECT COALESCE(MAX(sort_order), 0) FROM brisk.estimate_lines WHERE estimate_id = ? AND is_active = 1", (estimate_id,), conn)
        insert_lines(estimate_id, items, int(last_order), conn)
        refresh_total(estimate_id, conn)


def save_lines(estimate_id: int, lines: list[dict[str, Any]], conn) -> None:
    """Make the estimate's active lines equal `lines`: update kept ids, insert new ones, deactivate the rest."""
    existing_ids = {row["id"] for row in db.query("SELECT id FROM brisk.estimate_lines WHERE estimate_id = ? AND is_active = 1", (estimate_id,), conn)}
    kept_ids: set[int] = set()
    for order, line in enumerate(lines, start=1):
        line_id = line.get("id")
        if line_id in existing_ids:
            kept_ids.add(line_id)
            db.execute("UPDATE brisk.estimate_lines SET sort_order = ?, item_code = ?, description = ?, quantity = ?, unit_code = ?, unit_price = ?, source = ? "
                       "WHERE id = ?", (order, line.get("item_code"), str(line["description"])[:400], float(line["quantity"]), line["unit_code"],
                                        float(line["unit_price"]), line.get("source") or "manual", line_id), conn)
        else:
            insert_lines(estimate_id, [{**line, "source": line.get("source") or "manual"}], order - 1, conn)
    for removed_id in existing_ids - kept_ids:
        db.execute("UPDATE brisk.estimate_lines SET is_active = 0 WHERE id = ?", (removed_id,), conn)


def remember_prices(lines: list[dict[str, Any]], conn) -> int:
    """Copy typed prices of catalog/price-book lines back to the price book; returns how many changed."""
    changed = 0
    for line in lines:
        code = line.get("item_code")
        if not code:
            continue
        if line["unit_code"] == "ea":
            changed += db.execute("UPDATE brisk.unit_types SET price_each = ?, updated_at = SYSUTCDATETIME() WHERE code = ? AND price_each <> ?",
                                  (line["unit_price"], code, line["unit_price"]), conn)
        changed += db.execute("UPDATE brisk.materials SET price = ?, updated_at = SYSUTCDATETIME() WHERE code = ? AND unit_code = ? AND price <> ?",
                              (line["unit_price"], code, line["unit_code"], line["unit_price"]), conn)
    if changed:
        catalog.invalidate()
    return changed


def plain_text(estimate: dict[str, Any]) -> str:
    """The estimate as fixed-width text for e-mail or messaging apps."""
    currency = estimate["currency"]
    locale = estimate.get("locale") or "en-US"
    money = lambda amount: format_money(amount, currency, locale)  # noqa: E731
    company = estimate["company"]
    lines = [company["name"] or "Estimate"]
    lines += [part for part in (company["address"], " · ".join(filter(None, (company["phone"], company["email"])))) if part]
    if company.get("gstin"):
        lines.append(f"GSTIN: {company['gstin']}")
    lines += ["", f"ESTIMATE {estimate['estimate_number']} — {estimate['title']}"]
    if estimate.get("client_name"):
        lines.append(f"Client: {estimate['client_name']}")
    if estimate.get("project_name"):
        lines.append(f"Job: {estimate['project_name']}")
    lines.append(f"Date: {show_date(estimate['estimate_date'])}" + (f"   Valid until: {show_date(estimate['valid_until'])}" if estimate.get("valid_until") else ""))
    lines += ["", f"{'Qty':>9}  {'Unit':<6} {'Description':<40} {'Price':>11} {'Total':>12}", "-" * 82]
    for line in estimate["lines"]:
        quantity = float(line["quantity"])
        lines.append(f"{quantity:>9,.2f}  {UNIT_LABELS.get(line['unit_code'], line['unit_code']):<6} {str(line['description'])[:40]:<40} "
                     f"{money(float(line['unit_price'])):>11} {money(line['line_total']):>12}")
    totals = estimate["totals"]
    lines += ["-" * 82, f"{'Subtotal':>68} {money(totals['subtotal']):>13}",
              f"{'Overhead & profit ' + format(float(estimate['markup_pct']), 'g') + '%':>68} {money(totals['markup']):>13}"]
    if float(estimate["tax_pct"] or 0):
        lines.append(f"{estimate.get('tax_label', 'Tax') + ' ' + format(float(estimate['tax_pct']), 'g') + '%':>68} {money(totals['tax']):>13}")
    lines.append(f"{'TOTAL':>68} {money(totals['total']):>13}")
    if estimate.get("amount_in_words"):
        lines.append(f"({estimate['amount_in_words']})")
    if estimate.get("notes"):
        lines += ["", estimate["notes"]]
    return "\n".join(lines)


def show_date(value) -> str:
    """A date in the region.date_format setting (DD-MM-YYYY for India)."""
    text = str(value)[:10]
    try:
        day = dt.date.fromisoformat(text)
    except ValueError:
        return text
    pattern = str(catalog.load_context().setting("region.date_format", "YYYY-MM-DD"))
    return pattern.replace("YYYY", f"{day.year:04d}").replace("MM", f"{day.month:02d}").replace("DD", f"{day.day:02d}")


def default_valid_until() -> dt.date:
    """Today plus the estimate.valid_days setting."""
    return dt.date.today() + dt.timedelta(days=int(catalog.load_context().number("estimate.valid_days", 30)))
