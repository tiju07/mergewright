import re


def truncate(text: str, width: int, suffix: str = "...") -> str:
    """Shorten text to at most `width` characters, ending with `suffix` when cut."""
    if len(text) <= width:
        return text
    return text[: max(width - len(suffix), 0)] + suffix


def slugify(text: str | None) -> str:
    """Lowercase, dash-separated slug. None or empty input gives an empty string."""
    if not text:
        return ""
    text = re.sub(r"[^a-z0-9]+", "-", text.lower())
    return text.strip("-")


def wrap(text: str, width: int = 80) -> list[str]:
    """Greedy word wrap into lines of at most `width` characters."""
    lines: list[str] = []
    current = ""
    for word in text.split():
        candidate = f"{current} {word}" if current else word
        if len(candidate) <= width or not current:
            current = candidate
        else:
            lines.append(current)
            current = word
    if current:
        lines.append(current)
    return lines


MINOR_WORDS = frozenset({"a", "an", "and", "of", "the", "in", "on", "or", "to"})


def title_case(text: str) -> str:
    """Title-case a heading; minor words stay lowercase except as the first word."""
    words = text.lower().split()
    return " ".join(
        w if (w in MINOR_WORDS and i > 0) else w.capitalize() for i, w in enumerate(words)
    )


def count_words(text: str) -> int:
    """Number of whitespace-separated words."""
    return len(text.split())
