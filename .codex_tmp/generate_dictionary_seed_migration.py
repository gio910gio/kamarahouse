from __future__ import annotations

import json
from pathlib import Path


SOURCE_PATH = Path(".codex_tmp/dictionary_source_from_order_form.json")
OUTPUT_PATH = Path("supabase/migrations/20260603130000_seed_order_form_dictionary.sql")


def sql_quote(value):
    if value is None or value == "":
        return "null"

    return "'" + str(value).replace("'", "''") + "'"


def main():
    data = json.loads(SOURCE_PATH.read_text(encoding="utf-8"))
    items = data["items"]

    lines = [
        "-- Seed dictionary code groups from ORDER FORM  - F- PD -03A-02.xlsx.",
        "-- Source sheet: მზა პრდქ. მონაცემები.",
        "",
        "with source_rows (group_key, code, name, description, sort_order) as (",
        "  values",
    ]

    value_lines = []
    for index, item in enumerate(items, 1):
        sort_order = index * 10
        value_lines.append(
            "    ("
            f"{sql_quote(item['group_key'])}, "
            f"{sql_quote(item['code'])}, "
            f"{sql_quote(item['name'])}, "
            f"{sql_quote(item.get('description', ''))}, "
            f"{sort_order}"
            ")"
        )

    lines.append(",\n".join(value_lines))
    lines.extend(
        [
            ")",
            "insert into public.dictionary_items (group_key, code, name, description, sort_order, is_active)",
            "select group_key, code, name, description, sort_order, true",
            "from source_rows",
            "on conflict (group_key, code) do update",
            "set name = excluded.name,",
            "    description = excluded.description,",
            "    sort_order = excluded.sort_order,",
            "    is_active = true,",
            "    updated_at = now();",
            "",
            "-- Hide the old generic unit placeholders so the code directory uses the Excel-backed format list.",
            "update public.dictionary_items",
            "set is_active = false, updated_at = now()",
            "where group_key = 'unit'",
            "  and code in ('sqm', 'cbm', 'piece', 'linear_m', 'ton');",
            "",
        ]
    )

    OUTPUT_PATH.write_text("\n".join(lines), encoding="utf-8")
    print(
        json.dumps(
            {
                "output": str(OUTPUT_PATH),
                "rows": len(items),
                "counts": data["counts"],
            },
            ensure_ascii=False,
            indent=2,
        )
    )


if __name__ == "__main__":
    main()
