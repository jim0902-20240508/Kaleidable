from dataclasses import dataclass, field

from schema.parse import Column, Table


class ConversionError(ValueError):
    pass


@dataclass
class Template:
    columns: list[Column]
    required: list[str]
    optional: list[str] = field(default_factory=list)

    def require(self, table: Table) -> None:
        names = {column.name for column in table.columns}
        missing = [name for name in self.required if name not in names]
        if missing:
            raise ConversionError("缺少欄：" + "、".join(missing))

    def mismatch(self, table: Table) -> tuple[list[str], list[str]]:
        names = [column.name for column in table.columns]
        expected = [column.name for column in self.columns]
        missing = [name for name in expected if name not in names and name not in self.optional]
        extra = [name for name in names if name not in expected]
        return missing, extra

    def matches(self, table: Table) -> bool:
        return self.mismatch(table) == ([], [])

    def require_exact(self, table: Table) -> None:
        missing, extra = self.mismatch(table)
        problems = ([f"缺少：{'、'.join(missing)}"] if missing else []) + ([f"多出：{'、'.join(extra)}"] if extra else [])
        if problems:
            raise ConversionError("欄與術語模板不符（" + "；".join(problems) + "）")


TERM_TEMPLATE = Template(
    [
        Column("section", "category"),
        Column("term", "category"),
        Column("abbr"),
        Column("original"),
        Column("definition", "longtext"),
        Column("example", "longtext"),
        Column("url", "url"),
    ],
    ["term"],
    ["abbr", "original", "url"],
)

PLAIN_TEMPLATE = Template(
    [
        Column("section", "category"),
        Column("content", "longtext"),
    ],
    ["section", "content"],
)

SETTINGS_TEMPLATE = Template(
    [
        Column("path", "category"),
        Column("value"),
        Column("type", "select", ["text", "number", "toggle", "color"]),
        Column("unit"),
        Column("description", "longtext"),
    ],
    ["path", "value"],
)


def is_settings_table(table: Table) -> bool:
    names = [column.name for column in table.columns]
    return bool(names) and names[0] == SETTINGS_TEMPLATE.columns[0].name and all(name in names for name in SETTINGS_TEMPLATE.required)


def detect_template(table: Table) -> str:
    if is_settings_table(table):
        return "settings"
    if TERM_TEMPLATE.matches(table):
        return "term"
    if PLAIN_TEMPLATE.matches(table):
        return "plain"
    return ""
