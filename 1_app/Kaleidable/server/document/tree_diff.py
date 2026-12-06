from difflib import SequenceMatcher


def canonical(value, ordered: bool = True) -> str:
    if isinstance(value, dict):
        pairs = [f"{key!r}:{canonical(item, ordered)}" for key, item in value.items()]
        return "{" + ",".join(pairs if ordered else sorted(pairs)) + "}"
    if isinstance(value, list):
        return "[" + ",".join(canonical(item, ordered) for item in value) + "]"
    if isinstance(value, bool) or value is None:
        return repr(value)
    for kind in (int, float, str):
        if isinstance(value, kind):
            return f"{kind.__name__}:{kind(value)!r}"
    return f"time:{value.isoformat()}"


def same(old, new, ordered: bool = True) -> bool:
    return canonical(old, ordered) == canonical(new, ordered)


def pair_keys(old: dict, new: dict) -> dict:
    pairs = {key: key for key in new if key in old}
    old_keys = list(old)
    for position, key in enumerate(new):
        if key in old or position >= len(old_keys):
            continue
        candidate = old_keys[position]
        if candidate not in new:
            pairs[key] = candidate
    return pairs


def item_operations(old: list, new: list) -> list[tuple]:
    matcher = SequenceMatcher(a=[canonical(item) for item in old], b=[canonical(item) for item in new], autojunk=False)
    return matcher.get_opcodes()


def pair_items(old: list, new: list) -> list:
    pairs: list = [None] * len(new)
    for tag, old_start, old_end, new_start, new_end in item_operations(old, new):
        if tag in ("equal", "replace"):
            for offset in range(min(old_end - old_start, new_end - new_start)):
                pairs[new_start + offset] = old_start + offset
    return pairs
