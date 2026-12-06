from dataclasses import replace
from difflib import SequenceMatcher

from schema.parse import Column, Table
from schema.templates import ConversionError

COLUMN_ATTRIBUTES = ("type", "options", "description")


def _names(table: Table) -> list[str]:
    return [column.name for column in table.columns]


def _records(table: Table) -> list[dict]:
    names = _names(table)
    return [{name: (row[index] if index < len(row) else '') for index, name in enumerate(names)} for row in table.rows]


def _renames(before: list[str], after: list[str]) -> dict:
    return {old: new for old, new in zip(before, after) if old != new and old not in after and new not in before}


def _merged_columns(base: Table, before: Table, after: Table, renames: dict) -> list[tuple[str | None, Column]]:
    known = {column.name: column for column in base.columns}
    earlier = {renames.get(column.name, column.name): column for column in before.columns}
    kept = {renames.get(name, name) for name in _names(before)}
    removed = kept - set(_names(after))
    merged: dict[str, tuple[str | None, Column]] = {}
    for column in base.columns:
        name = renames.get(column.name, column.name)
        if name not in removed:
            merged[name] = (column.name, replace(column, name=name))
    for column in after.columns:
        previous = earlier.get(column.name)
        if column.name not in merged:
            source = column.name if column.name in known else None
            merged[column.name] = (source, known.get(column.name, column))
        if previous is None:
            continue
        changed = {name: getattr(column, name) for name in COLUMN_ATTRIBUTES if getattr(column, name) != getattr(previous, name)}
        if changed:
            source, current = merged[column.name]
            merged[column.name] = (source, replace(current, **changed))
    shared = [name for name in _names(after) if name in earlier]
    if shared == [name for name in (renames.get(item, item) for item in _names(before)) if name in shared]:
        order = list(merged)
        for position, column in enumerate(after.columns):
            if column.name not in kept and merged[column.name][0] is None:
                order.remove(column.name)
                order.insert(position, column.name)
    else:
        order = _names(after) + [name for name in merged if name not in _names(after)]
    return [merged[name] for name in order]


def _similarity(first: dict, second: dict) -> int:
    return sum(1 for name, value in first.items() if value and second.get(name) == value)


def _pair_rows(before: list[dict], after: list[dict]) -> list:
    keys = lambda records: [tuple(record.values()) for record in records]
    pairs: list = [None] * len(after)
    used: set[int] = set()
    matcher = SequenceMatcher(a=keys(before), b=keys(after), autojunk=False)
    for old, new, size in matcher.get_matching_blocks():
        for offset in range(size):
            pairs[new + offset] = old + offset
            used.add(old + offset)
    spare: dict = {}
    for index, key in enumerate(keys(before)):
        if index not in used:
            spare.setdefault(key, []).append(index)
    for index, key in enumerate(keys(after)):
        if pairs[index] is None and spare.get(key):
            pairs[index] = spare[key].pop(0)
            used.add(pairs[index])
    for tag, old_start, old_end, new_start, new_end in matcher.get_opcodes():
        if tag != "replace":
            continue
        for index in range(new_start, new_end):
            if pairs[index] is not None:
                continue
            candidates = [old for old in range(old_start, old_end) if old not in used]
            if not candidates:
                continue
            best = max(candidates, key=lambda old: _similarity(before[old], after[index]))
            if _similarity(before[best], after[index]) > 0 or old_end - old_start == new_end - new_start:
                pairs[index] = best
                used.add(best)
    return pairs


def apply_delta(base: Table, before: Table, after: Table) -> Table:
    if len(base.rows) != len(before.rows):
        raise ConversionError("這個視圖無法和原檔逐排對應")
    names = _names(after)
    duplicates = sorted({name for name in names if names.count(name) > 1})
    if duplicates:
        raise ConversionError("欄名重複：" + "、".join(duplicates))
    renames = _renames(_names(before), names)
    columns = _merged_columns(base, before, after, renames)
    originals = _records(base)
    earlier = [{renames.get(name, name): value for name, value in record.items()} for record in _records(before)]
    later = _records(after)
    pairs = _pair_rows([{name: record.get(name, '') for name in names} for record in earlier], later)
    rows = []
    for record, index in zip(later, pairs):
        row = []
        for source, column in columns:
            if index is None:
                row.append(record.get(column.name, ''))
                continue
            changed = column.name in record and record[column.name] != earlier[index].get(column.name, '')
            row.append(record[column.name] if changed or source is None else originals[index].get(source, ''))
        rows.append(row)
    return Table([column for _, column in columns], rows)


def same_content(first: Table, second: Table, columns_too: bool) -> bool:
    if columns_too and first.columns != second.columns:
        return False
    names = dict.fromkeys(_names(first) + _names(second))
    filled = lambda table: [tuple(record.get(name, '') for name in names) for record in _records(table)]
    return filled(first) == filled(second)
