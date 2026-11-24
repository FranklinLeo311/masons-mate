"""Unit conversion shared by the calculators and the estimate builder.

Take-off quantities are metric (m, m², m³, t); the price book quotes each material in its own unit_code
(ea, bag, m3, yd3, t, ton, m, ft, m2, ft2, day, hr). `to_price_unit` converts a base quantity into that unit.
"""
from __future__ import annotations

import math

MM_PER_INCH = 25.4
MM_PER_FOOT = 304.8
M2_PER_FT2 = 0.09290304
M3_PER_YD3 = 0.764554858
M3_PER_FT3 = 0.0283168466
T_PER_SHORT_TON = 0.90718474

# base dimension of each price unit and the factor from the base unit into it
PRICE_UNITS: dict[str, tuple[str, float]] = {
    "m": ("length_m", 1.0), "ft": ("length_m", 1 / 0.3048),
    "m2": ("area_m2", 1.0), "ft2": ("area_m2", 1 / M2_PER_FT2),
    "m3": ("volume_m3", 1.0), "yd3": ("volume_m3", 1 / M3_PER_YD3),
    "t": ("mass_t", 1.0), "ton": ("mass_t", 1 / T_PER_SHORT_TON),
    "ea": ("count", 1.0), "bag": ("count", 1.0), "day": ("count", 1.0), "hr": ("count", 1.0),
}


def to_price_unit(quantity: float, base_dimension: str, unit_code: str, piece_mm: float | None = None) -> float:
    """Convert `quantity` (in the SI base of `base_dimension`) into `unit_code`.

    Lengths priced by the piece (`ea` with a stock length) become whole pieces; an incompatible pair returns the
    quantity unchanged so a misconfigured price book never loses a line.
    """
    if base_dimension == "length_m" and unit_code == "ea" and piece_mm:
        return float(math.ceil(quantity / (piece_mm / 1000) - 1e-9))
    target = PRICE_UNITS.get(unit_code)
    if not target or target[0] != base_dimension:
        return quantity
    return quantity * target[1]


def feet_inches(mm: float) -> str:
    """Millimetres as feet and inches to the nearest 1/8 in: 2438.4 -> 8' 0"."""
    eighths = round(abs(mm) / MM_PER_INCH * 8)
    feet, remaining_eighths = divmod(eighths, 96)
    whole_inches, fraction_eighths = divmod(remaining_eighths, 8)
    fraction = ""
    if fraction_eighths:
        numerator, denominator = fraction_eighths, 8
        while numerator % 2 == 0:
            numerator, denominator = numerator // 2, denominator // 2
        fraction = f" {numerator}/{denominator}" if whole_inches else f"{numerator}/{denominator}"
    inches_text = f"{whole_inches if whole_inches or not fraction else ''}{fraction}".strip()
    sign = "-" if mm < 0 else ""
    return f"{sign}{feet}' {inches_text}\"" if feet else f"{sign}{inches_text}\""


def both_units(mm: float) -> str:
    """A length readable in both systems for messages: 8' 0" (2438 mm)."""
    return f"{feet_inches(mm)} ({round(mm):,} mm)"


def round_quantity(quantity: float, unit_code: str) -> float:
    """Round a quantity the way it is bought: whole for counted units, 2 decimals for measured ones."""
    if unit_code in ("ea", "bag"):
        return float(math.ceil(quantity - 1e-9))
    if unit_code in ("day", "hr"):
        return round(quantity, 1)
    return round(quantity, 2)
