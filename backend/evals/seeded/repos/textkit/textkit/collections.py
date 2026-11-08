from collections.abc import Hashable, Iterable, Sequence
from typing import TypeVar

T = TypeVar("T")
H = TypeVar("H", bound=Hashable)


def chunks(seq: Sequence[T], size: int) -> list[Sequence[T]]:
    """Split a sequence into consecutive chunks of `size`; the last chunk may be shorter."""
    if size <= 0:
        raise ValueError("size must be positive")
    return [seq[i : i + size] for i in range(0, len(seq), size)]


def dedupe(items: Iterable[H], seen: set[H] | None = None) -> list[H]:
    """Remove duplicates, keeping first occurrences in order."""
    seen = set() if seen is None else seen
    out: list[H] = []
    for item in items:
        if item not in seen:
            seen.add(item)
            out.append(item)
    return out
