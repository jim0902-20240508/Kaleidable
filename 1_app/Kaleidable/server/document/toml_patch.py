from document.tree_diff import item_operations, pair_keys, same
from schema.templates import ConversionError


def _tomlkit():
    try:
        import tomlkit
    except ImportError:
        raise ConversionError("寫回 TOML 需要套件 tomlkit，請執行 pip install tomlkit")
    return tomlkit


def _same_kind(old, new) -> bool:
    return (isinstance(old, dict) and isinstance(new, dict)) or (isinstance(old, list) and isinstance(new, list))


def _item(value):
    if value is None:
        raise ConversionError("TOML 不能寫入 null")
    return _tomlkit().item(value)


def _assign(container, key, before, after):
    if _same_kind(before, after) and after:
        _sync(container[key], before, after)
    else:
        container[key] = _item(after)


def _sync(container, old, new):
    if isinstance(new, dict):
        _sync_table(container, old, new)
    else:
        _sync_array(container, old, new)


def _sync_table(container, old: dict, new: dict):
    pairs = pair_keys(old, new)
    sources = [pairs[key] for key in new if key in pairs]
    if sources != [key for key in old if key in sources]:
        raise ConversionError("TOML 不支援調整鍵的順序")
    for key in [key for key in old if key not in pairs.values()]:
        del container[key]
    for new_key, old_key in pairs.items():
        if new_key != old_key:
            target = getattr(container, "value", container)
            target._replace(old_key, new_key, target.item(old_key))
    for key, value in new.items():
        if key not in pairs:
            container[key] = _item(value)
        elif not same(old[pairs[key]], value):
            _assign(container, key, old[pairs[key]], value)


def _sync_array(container, old: list, new: list):
    for tag, old_start, old_end, new_start, new_end in reversed(item_operations(old, new)):
        if tag == "equal":
            continue
        shared = min(old_end - old_start, new_end - new_start)
        for index in reversed(range(old_start + shared, old_end)):
            del container[index]
        for offset in reversed(range(shared, new_end - new_start)):
            container.insert(old_start + shared, _item(new[new_start + offset]))
        for offset in range(shared):
            _assign(container, old_start + offset, old[old_start + offset], new[new_start + offset])


def patch_toml(text: str, old: dict, new: dict) -> str:
    tomlkit = _tomlkit()
    document = tomlkit.parse(text)
    _sync(document, old, new)
    return tomlkit.dumps(document)
