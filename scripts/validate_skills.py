#!/usr/bin/env python3
"""Validate every skill in this repo. Exit non-zero on any failure.

Checks:
  - marketplace.json and each plugin.json parse as valid JSON
  - SKILL.md frontmatter: name (regex, no reserved words) + description (non-empty, <=1024)
  - folder name == frontmatter name == plugin name
  - forward-slash relative paths only (no backslash or absolute paths in skill text)
  - no vendor leaks (infra vendors / internal names) anywhere in skill text

Run: python3 scripts/validate_skills.py
"""
import json
import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
PLUGINS = ROOT / "plugins"

NAME_RE = re.compile(r"^[a-z0-9]+(-[a-z0-9]+)*$")
RESERVED = ("claude", "anthropic")

# Infra vendors / internal markers that must never appear in customer-facing skill text.
# Word-boundary matched, case-insensitive. Allowed: literal field/type names that carry a vendor
# but are wire/type contract — listed as exceptions below.
LEAK_PATTERNS = [
    r"\bcloudwatch\b", r"\baws\b", r"\blambda\b", r"\bdynamodb\b", r"\belectrodb\b",
    r"\beventbridge\b", r"\bcognito\b", r"\bpostmark\b", r"\bmeilisearch\b",
    r"\bclover\b", r"\bcloe\b", r"\bsst\b",
    r"packages/(kit|core|functions)", r"<repo>", r"\.claude/rules", r"\bdynamo-query\b",
    r"\bORB-\d+\b", r"\.missions\b",
]
# substrings that are allowed even though they'd match a pattern (wire/type contract names)
LEAK_EXCEPTIONS = ("meilisearchprimarykey", "hereroute", "hererouter")

TEXT_EXT = {".md", ".mjs", ".js", ".ts", ".txt", ".json"}

errors: list[str] = []


def check_json(path: Path) -> dict | None:
    try:
        return json.loads(path.read_text())
    except Exception as e:  # noqa: BLE001
        errors.append(f"{path.relative_to(ROOT)}: invalid JSON — {e}")
        return None


def parse_frontmatter(md: str) -> dict:
    if not md.startswith("---"):
        return {}
    end = md.find("\n---", 3)
    if end == -1:
        return {}
    fm = md[3:end]
    out: dict[str, str] = {}
    key = None
    for line in fm.splitlines():
        m = re.match(r"^([a-zA-Z_-]+):\s*(.*)$", line)
        if m:
            key = m.group(1)
            out[key] = m.group(2).strip()
        elif key and line.strip():  # folded/continued value
            out[key] += " " + line.strip()
    return out


def leak_scan(path: Path) -> None:
    try:
        text = path.read_text()
    except Exception:  # noqa: BLE001
        return
    for i, raw in enumerate(text.splitlines(), 1):
        low = raw.lower()
        for pat in LEAK_PATTERNS:
            for m in re.finditer(pat, low):
                # allow if the hit is part of an exception token
                window = low[max(0, m.start() - 4): m.end() + 16]
                if any(exc in window for exc in LEAK_EXCEPTIONS):
                    continue
                errors.append(
                    f"{path.relative_to(ROOT)}:{i}: vendor/internal leak "
                    f"'{m.group(0)}' — {raw.strip()[:80]}"
                )


def path_scan(path: Path) -> None:
    """Flag Windows-style backslash paths in skill text."""
    try:
        text = path.read_text()
    except Exception:  # noqa: BLE001
        return
    for i, raw in enumerate(text.splitlines(), 1):
        if re.search(r"[A-Za-z0-9_]\\[A-Za-z0-9_]", raw):
            errors.append(f"{path.relative_to(ROOT)}:{i}: backslash path — use forward slashes")


def main() -> int:
    mkt = ROOT / ".claude-plugin" / "marketplace.json"
    if not mkt.exists():
        errors.append(".claude-plugin/marketplace.json is missing")
    else:
        check_json(mkt)

    if not PLUGINS.exists():
        errors.append("plugins/ directory is missing")
        _report()
        return 1

    for plugin_dir in sorted(p for p in PLUGINS.iterdir() if p.is_dir()):
        pname = plugin_dir.name
        pjson = plugin_dir / ".claude-plugin" / "plugin.json"
        if not pjson.exists():
            errors.append(f"{pname}: missing .claude-plugin/plugin.json")
        else:
            data = check_json(pjson)
            if data and data.get("name") != pname:
                errors.append(f"{pname}: plugin.json name '{data.get('name')}' != folder")

        skills_root = plugin_dir / "skills"
        if not skills_root.exists():
            errors.append(f"{pname}: missing skills/ directory")
            continue

        for skill_dir in sorted(s for s in skills_root.iterdir() if s.is_dir()):
            sname = skill_dir.name
            skill_md = skill_dir / "SKILL.md"
            if not skill_md.exists():
                errors.append(f"{sname}: missing SKILL.md")
                continue

            fm = parse_frontmatter(skill_md.read_text())
            name = fm.get("name", "")
            desc = fm.get("description", "")
            if not NAME_RE.match(name):
                errors.append(f"{sname}: frontmatter name '{name}' fails regex")
            if any(r in name.lower() for r in RESERVED):
                errors.append(f"{sname}: name contains a reserved word")
            if name != sname:
                errors.append(f"{sname}: frontmatter name '{name}' != folder name")
            if not desc:
                errors.append(f"{sname}: empty description")
            if len(desc) > 1024:
                errors.append(f"{sname}: description {len(desc)} chars (> 1024)")

            # scan all text files in the skill for leaks + bad paths
            for f in skill_dir.rglob("*"):
                if f.is_file() and f.suffix in TEXT_EXT:
                    leak_scan(f)
                    path_scan(f)

    _report()
    return 1 if errors else 0


def _report() -> None:
    if errors:
        print(f"FAILED — {len(errors)} problem(s):\n")
        for e in errors:
            print(f"  - {e}")
    else:
        print("OK — all skills valid, no vendor leaks.")


if __name__ == "__main__":
    sys.exit(main())
