"""Unit conversion shared by the calculators and the estimate builder.

Take-off quantities are metric (m, m², m³, t); the price book quotes each material in its own unit_code
(ea, bag, m3, yd3, cft, unit, t, ton, kg, m, ft, m2, ft2, l, day, hr, ls). `to_price_unit` converts a base quantity into
that unit. A "unit" is the Tamil Nadu lorry measure of sand / jelly: 100 cubic feet.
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
    "cft": ("volume_m3", 1 / M3_PER_FT3), "unit": ("volume_m3", 1 / (100 * M3_PER_FT3)),
    "t": ("mass_t", 1.0), "ton": ("mass_t", 1 / T_PER_SHORT_TON), "kg": ("mass_t", 1000.0),
    "ea": ("count", 1.0), "bag": ("count", 1.0), "day": ("count", 1.0), "hr": ("count", 1.0),
    "l": ("count", 1.0), "ls": ("count", 1.0),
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


def price_dimension(unit_code: str) -> str | None:
    """Base dimension a price unit measures (volume_m3, mass_t, ...), None when unknown."""
    entry = PRICE_UNITS.get(unit_code)
    return entry[0] if entry else None


def round_quantity(quantity: float, unit_code: str) -> float:
    """Round a quantity the way it is bought: whole for counted units, 2 decimals for measured ones."""
    if unit_code in ("ea", "bag", "l", "kg"):
        return float(math.ceil(quantity - 1e-9))
    if unit_code in ("day", "hr"):
        return round(quantity, 1)
    return round(quantity, 2)


# ---------------------------------------------------------------------------------------------------- money
def group_digits(whole: int, locale: str = "en-IN") -> str:
    """Thousands grouping: 1,23,45,678 for en-IN (lakh / crore), 12,345,678 otherwise."""
    text = str(abs(whole))
    if locale == "en-IN" and len(text) > 3:
        head, tail = text[:-3], text[-3:]
        pairs = []
        while len(head) > 2:
            pairs.insert(0, head[-2:])
            head = head[:-2]
        text = ",".join(([head] if head else []) + pairs + [tail])
    elif len(text) > 3:
        text = f"{abs(whole):,}"
    return ("-" if whole < 0 else "") + text


def format_money(amount: float, currency: str = "₹", locale: str = "en-IN", decimals: int = 2) -> str:
    """₹1,23,456.50 (en-IN) or $123,456.50."""
    rounded = round(float(amount or 0), decimals)
    whole = int(abs(rounded))
    fraction = f"{abs(rounded) - whole:.{decimals}f}"[1:] if decimals else ""
    return f"{'-' if rounded < 0 else ''}{currency}{group_digits(whole, locale)}{fraction}"


_ONES = ["", "One", "Two", "Three", "Four", "Five", "Six", "Seven", "Eight", "Nine", "Ten", "Eleven", "Twelve", "Thirteen",
         "Fourteen", "Fifteen", "Sixteen", "Seventeen", "Eighteen", "Nineteen"]
_TENS = ["", "", "Twenty", "Thirty", "Forty", "Fifty", "Sixty", "Seventy", "Eighty", "Ninety"]


def _below_thousand(number: int) -> str:
    """Words for 0-999."""
    words = []
    if number >= 100:
        words.append(f"{_ONES[number // 100]} Hundred")
        number %= 100
    if number >= 20:
        words.append(_TENS[number // 10] + (f" {_ONES[number % 10]}" if number % 10 else ""))
    elif number:
        words.append(_ONES[number])
    return " ".join(words)


def indian_words(number: int) -> str:
    """Whole number in the Indian system: 1,25,000 -> 'One Lakh Twenty Five Thousand'."""
    if number == 0:
        return "Zero"
    parts = []
    for size, name in ((10_000_000, "Crore"), (100_000, "Lakh"), (1000, "Thousand")):
        if number >= size:
            count = number // size
            parts.append(f"{indian_words(count) if count >= 100 else _below_thousand(count)} {name}")
            number %= size
    if number:
        parts.append(_below_thousand(number))
    return " ".join(parts)


def rupees_in_words(amount: float) -> str:
    """'Rupees One Lakh Twenty Five Thousand and Fifty Paise Only'."""
    rounded = round(abs(float(amount or 0)), 2)
    rupees, paise = int(rounded), int(round((rounded - int(rounded)) * 100))
    text = f"Rupees {indian_words(rupees)}"
    if paise:
        text += f" and {_below_thousand(paise)} Paise"
    return text + " Only"
