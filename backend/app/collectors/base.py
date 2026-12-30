"""Shared types for collectors. A collector returns Signals and never raises:
failures are reported in the SourceResult so one dead API never breaks the network."""
from dataclasses import dataclass, field, asdict
from typing import Awaitable, Callable

import httpx

from ..config import USER_AGENT


@dataclass
class Signal:
    title: str
    source: str
    region: str          # ISO country code or region id, e.g. "IN", "IN-TN", "GLOBAL"
    weight: float        # 0..1, normalised strength within its source
    url: str = ""
    language: str = ""
    meta: dict = field(default_factory=dict)

    def to_dict(self):
        return asdict(self)


@dataclass
class SourceResult:
    source: str
    ok: bool
    signals: list[Signal]
    error: str = ""
    needs_key: bool = False


Collector = Callable[[httpx.AsyncClient, dict], Awaitable[SourceResult]]


def client() -> httpx.AsyncClient:
    return httpx.AsyncClient(
        headers={"User-Agent": USER_AGENT, "Accept": "application/json, text/xml, */*"},
        timeout=httpx.Timeout(12.0, connect=6.0),
        follow_redirects=True,
    )


def rank_weight(i: int, n: int) -> float:
    """Position 0 of n -> 1.0, last -> ~0.1."""
    return round(1.0 - 0.9 * (i / max(n - 1, 1)), 3)
