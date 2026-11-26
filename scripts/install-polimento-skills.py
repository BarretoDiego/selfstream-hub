#!/usr/bin/env python3
"""Disponibiliza as skills de polimento da Suite aos agentes do usuário atual."""

import argparse
import os
import sys
from pathlib import Path


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--check", action="store_true", help="confere os links sem escrever")
    args = parser.parse_args()

    source = Path(__file__).resolve().parents[1] / ".agents" / "skills"
    profiles = sorted(source.glob("selfstream-polimento-*"))
    skills = [source / "selfstream-polimento", source / "selfstream-conselho", *profiles]
    if not profiles or any(not (path / "SKILL.md").is_file() for path in skills):
        parser.exit(1, f"Pack incompleto em {source}\n")

    user_home = Path.home()
    claude_home = Path(os.environ.get("CLAUDE_CONFIG_DIR") or user_home / ".claude").expanduser()
    catalogs = {
        "Codex, OpenCode e Gemini CLI": user_home / ".agents" / "skills",
        "Claude Code": claude_home / "skills",
        "Antigravity": user_home / ".gemini" / "config" / "skills",
    }

    pending = []
    unavailable = False
    for provider, catalog in catalogs.items():
        for skill in skills:
            target = catalog / skill.name
            if target.is_symlink() and target.resolve() == skill.resolve():
                continue
            if target.exists() or target.is_symlink():
                print(f"O caminho já está ocupado ({provider}): {target}", file=sys.stderr)
                unavailable = True
            else:
                pending.append((provider, target, skill))

    if args.check:
        for provider, target, _ in pending:
            print(f"Link ausente ({provider}): {target}", file=sys.stderr)
    if unavailable or (args.check and pending):
        return 1

    for _, target, skill in pending:
        target.parent.mkdir(parents=True, exist_ok=True)
        target.symlink_to(skill, target_is_directory=True)

    for provider, catalog in catalogs.items():
        print(f"{len(skills)} skills em {catalog} ({provider})")
    return 0


if __name__ == "__main__":
    sys.exit(main())
