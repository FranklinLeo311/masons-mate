"""Stateless calculators (/calc/*): every request is computed fresh from the current catalog and settings."""
from __future__ import annotations

from fastapi import APIRouter

from app.api.deps import User
from app.services import catalog, masonry_calc
from app.services.calc_models import ConcreteCalcIn, CoursingCalcIn, MortarCalcIn, PaversCalcIn, WallCalcIn, WeatherIn

router = APIRouter(prefix="/calc", tags=["calculators"])


@router.post("/wall")
def calc_wall(body: WallCalcIn, _: User) -> dict:
    """Brick/block wall take-off."""
    return masonry_calc.wall(body, catalog.load_context())


@router.post("/concrete")
def calc_concrete(body: ConcreteCalcIn, _: User) -> dict:
    """Concrete volume, bags, ready-mix and rebar."""
    return masonry_calc.concrete(body, catalog.load_context())


@router.post("/mortar")
def calc_mortar(body: MortarCalcIn, _: User) -> dict:
    """Mortar batch proportions in volumes and bags."""
    return masonry_calc.mortar_batch(body, catalog.load_context())


@router.post("/weather")
def calc_weather(body: WeatherIn, _: User) -> dict:
    """Cold/hot-weather laying guidance."""
    return masonry_calc.weather(body)


@router.post("/coursing")
def calc_coursing(body: CoursingCalcIn, _: User) -> dict:
    """Coursing, landmarks, bond along the wall and the story pole."""
    return masonry_calc.coursing(body)


@router.post("/pavers")
def calc_pavers(body: PaversCalcIn, _: User) -> dict:
    """Paver patio take-off."""
    return masonry_calc.pavers(body, catalog.load_context())
