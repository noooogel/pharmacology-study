#!/usr/bin/env python3
"""Incremental chapter importer for the Pharmacology Study site.

The source bundle is restored once per build. Only chapter JSON patches are
merged; app/runtime files and browser progress storage are left untouched.
"""
from __future__ import annotations

import argparse
import hashlib
import json
import re
import shutil
import subprocess
import sys
import tarfile
import tempfile
from pathlib import Path, PurePosixPath

ROOT = Path(__file__).resolve().parents[2]
ARCHIVE = ROOT / "source" / "pharmacology-study-source.tar.xz"
PATCH_DIR = ROOT / "patches"
MANIFEST = PATCH_DIR / "manifest.json"
FORBIDDEN = {
    ".pdf", ".ppt", ".pptx", ".doc", ".docx", ".epub",
    ".mobi", ".azw", ".azw3", ".djvu", ".cbz", ".cbr",
}
RESERVED_ROOTS = {
    ".git", ".github", "patches", "source", "backups", "deploy", "incoming",
}
RESERVED_FILES = {"README.md", "CHAPTER_IMPORT.md"}
MAX_ARCHIVE_EXPANDED_BYTES = 100 * 1024 * 1024
MAX_CHAPTER_JSON_BYTES = 2 * 1024 * 1024


class ImportValidationError(Exception):
    pass


def fail(message: str) -> None:
    raise ImportValidationError(message)


def sha256_bytes(data: bytes) -> str:
    return hashlib.sha256(data).hexdigest()


def sha256_file(path: Path) -> str:
    return sha256_bytes(path.read_bytes())


def canonical_json(data: object) -> bytes:
    return json.dumps(
        data, ensure_ascii=False, sort_keys=True, separators=(",", ":")
    ).encode("utf-8")


def read_json(path: Path) -> object:
    try:
        raw = path.read_bytes()
        if len(raw) > MAX_CHAPTER_JSON_BYTES:
            fail(f"{path.relative_to(ROOT)} 超过 2 MiB，拒绝导入")
        return json.loads(raw.decode("utf-8"))
    except (UnicodeDecodeError, json.JSONDecodeError) as exc:
        fail(f"{path} 不是有效 UTF-8 JSON：{exc}")


def write_json(path: Path, data: object) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(
        json.dumps(data, ensure_ascii=False, indent=2) + "\n",
        encoding="utf-8",
    )


def nonempty(value: object) -> bool:
    return isinstance(value, str) and bool(value.strip())


def unique_ids(rows: list, label: str) -> None:
    seen = set()
    for index, row in enumerate(rows):
        if not isinstance(row, dict) or not nonempty(row.get("id")):
            fail(f"{label}[{index}] 缺少非空 id")
        item_id = row["id"]
        if item_id in seen:
            fail(f"{label} 存在重复 id：{item_id}")
        seen.add(item_id)


def validate_chapter(data: object, entry: dict) -> None:
    chapter_id = entry["id"]
    label = entry["file"]
    if not isinstance(data, dict):
        fail(f"{label} 顶层必须是 JSON object")
    if str(data.get("id")) != chapter_id:
        fail(f"{label} 内部 id 与 manifest 不一致")
    if data.get("title") != entry.get("title"):
        fail(f"{label} title 与 manifest 不一致")
    if not nonempty(data.get("status")):
        fail(f"{label} 缺少 status")
    if not isinstance(data.get("selfStudy"), bool):
        fail(f"{label} selfStudy 必须是 boolean")

    source = data.get("source")
    if not isinstance(source, dict):
        fail(f"{label} 缺少 source 来源记录")
    for key in ("大纲", "教材", "目录", "逐页读取"):
        if not nonempty(source.get(key)):
            fail(f"{label} source 缺少“{key}”核查记录")

    required_arrays = (
        "tasks", "sections", "audit", "cards",
        "quiz", "shortQuestions", "pageAudit",
    )
    for key in required_arrays:
        if not isinstance(data.get(key), list) or not data[key]:
            fail(f"{label} 的 {key} 必须是非空数组")

    for key in ("tasks", "cards", "quiz", "shortQuestions"):
        unique_ids(data[key], f"{chapter_id}.{key}")

    for i, task in enumerate(data["tasks"]):
        if not nonempty(task.get("level")) or not nonempty(task.get("text")):
            fail(f"{label} tasks[{i}] 缺少 level/text")

    for i, section in enumerate(data["sections"]):
        if not nonempty(section.get("title")) or not nonempty(section.get("pages")):
            fail(f"{label} sections[{i}] 缺少 title/pages")
        if not isinstance(section.get("items"), list) or not section["items"]:
            fail(f"{label} sections[{i}].items 必须是非空数组")
        for j, item in enumerate(section["items"]):
            if not isinstance(item, dict) or not nonempty(item.get("title")) or not nonempty(item.get("text")):
                fail(f"{label} sections[{i}].items[{j}] 缺少 title/text")

    for i, card in enumerate(data["cards"]):
        if not nonempty(card.get("front")) or not nonempty(card.get("back")):
            fail(f"{label} cards[{i}] 缺少 front/back")

    for i, question in enumerate(data["quiz"]):
        if not nonempty(question.get("question")):
            fail(f"{label} quiz[{i}] 缺少 question")
        options = question.get("options")
        if not isinstance(options, list) or len(options) < 2 or not all(nonempty(x) for x in options):
            fail(f"{label} quiz[{i}] options 不完整")
        answer = question.get("answer")
        if isinstance(answer, int):
            if answer < 0 or answer >= len(options):
                fail(f"{label} quiz[{i}] answer 超出 options 范围")
        elif not nonempty(answer):
            fail(f"{label} quiz[{i}] 缺少 answer")
        if not nonempty(question.get("explanation")):
            fail(f"{label} quiz[{i}] 缺少 explanation")

    for i, question in enumerate(data["shortQuestions"]):
        if not nonempty(question.get("question")) or not nonempty(question.get("answer")):
            fail(f"{label} shortQuestions[{i}] 缺少 question/answer")

    printed_pages = []
    for i, page in enumerate(data["pageAudit"]):
        if not isinstance(page, dict) or not isinstance(page.get("printedPage"), int):
            fail(f"{label} pageAudit[{i}] 缺少整数 printedPage")
        if not nonempty(page.get("checked")):
            fail(f"{label} pageAudit[{i}] 缺少 checked 逐页核查内容")
        printed_pages.append(page["printedPage"])
    if len(printed_pages) != len(set(printed_pages)):
        fail(f"{label} pageAudit 存在重复印刷页码")

    page_range = source.get("印刷页", "")
    match = re.search(r"P(\d+)\s*[–—-]\s*(?:P)?(\d+)", page_range) if isinstance(page_range, str) else None
    if match:
        expected = list(range(int(match.group(1)), int(match.group(2)) + 1))
        if sorted(printed_pages) != expected:
            fail(
                f"{label} 逐页核查不完整：印刷页范围要求 "
                f"{expected[0]}–{expected[-1]}，实际记录 "
                f"{min(printed_pages)}–{max(printed_pages)}，"
                f"共 {len(printed_pages)} 页"
            )


def merge_one(entry: dict, data: object, chapters_dir: Path) -> str:
    chapter_id = entry["id"]
    operation = entry["operation"]
    target = chapters_dir / f"{chapter_id}.json"
    incoming = canonical_json(data)

    if target.exists():
        current_data = read_json(target)
        current = canonical_json(current_data)
        if current == incoming:
            return "unchanged"
        if operation == "add":
            fail(
                f"第{chapter_id}章冲突：目标章节已存在且内容不同；"
                "如确需修订，请经确认后将 operation 改为 upsert 并写明 reason"
            )
        if operation not in ("upsert", "replace"):
            fail(f"第{chapter_id}章不支持的更新操作：{operation}")
        reason = entry.get("reason")
        if not nonempty(reason):
            fail(f"第{chapter_id}章覆盖已有内容必须填写 reason")
        expected = entry.get("expectedExistingSha256")
        if expected and sha256_file(target) != expected:
            fail(f"第{chapter_id}章现有版本 SHA256 与 expectedExistingSha256 不一致")
        write_json(target, data)
        return "updated"

    if operation == "replace":
        fail(f"第{chapter_id}章要求 replace，但源版本不存在")
    write_json(target, data)
    return "added"


def run_self_tests() -> None:
    with tempfile.TemporaryDirectory(prefix="chapter-import-test-") as temp:
        folder = Path(temp)
        base = {"id": "04", "title": "baseline"}
        write_json(folder / "04.json", base)
        new = {"id": "06", "title": "new"}
        assert merge_one(
            {"id": "06", "operation": "add"}, new, folder
        ) == "added"
        assert merge_one(
            {"id": "06", "operation": "add"}, new, folder
        ) == "unchanged"
        try:
            merge_one(
                {"id": "06", "operation": "add"},
                {"id": "06", "title": "conflicting"},
                folder,
            )
        except ImportValidationError:
            pass
        else:
            fail("自测失败：add 操作未能拦截覆盖冲突")
        assert merge_one(
            {"id": "06", "operation": "upsert", "reason": "self-test"},
            {"id": "06", "title": "corrected"},
            folder,
        ) == "updated"
        try:
            merge_one(
                {"id": "07", "operation": "replace", "reason": "self-test"},
                {"id": "07", "title": "missing"},
                folder,
            )
        except ImportValidationError:
            pass
        else:
            fail("自测失败：replace 操作未能拦截缺失目标")
        assert read_json(folder / "04.json") == base
    print("Importer self-tests passed: add / idempotency / conflict / upsert / missing-replace / preserve-unpatched.")


def is_reserved(rel: PurePosixPath) -> bool:
    if not rel.parts:
        return True
    return rel.parts[0] in RESERVED_ROOTS or rel.as_posix() in RESERVED_FILES


def restore_source_bundle() -> None:
    if not ARCHIVE.is_file():
        fail(f"找不到源代码归档：{ARCHIVE.relative_to(ROOT)}")

    with tempfile.TemporaryDirectory(prefix="pharm-source-") as temp:
        staging = Path(temp)
        allowed_members = []
        expanded_size = 0
        try:
            with tarfile.open(ARCHIVE, "r:xz") as archive:
                for member in archive.getmembers():
                    rel = PurePosixPath(member.name)
                    if rel.is_absolute() or ".." in rel.parts:
                        fail(f"源码归档含不安全路径：{member.name}")
                    if member.issym() or member.islnk():
                        fail(f"源码归档含链接，拒绝提取：{member.name}")
                    if not (member.isdir() or member.isfile()):
                        fail(f"源码归档含非普通文件：{member.name}")
                    if member.isfile():
                        expanded_size += member.size
                        if PurePosixPath(member.name).suffix.lower() in FORBIDDEN:
                            fail(f"源码归档包含禁止公开的教材/课件文件：{member.name}")
                    if expanded_size > MAX_ARCHIVE_EXPANDED_BYTES:
                        fail("源码归档解压体积超过 100 MiB 安全上限")
                    if not is_reserved(rel):
                        allowed_members.append(member)
                archive.extractall(staging, members=allowed_members, filter="data")
        except (tarfile.TarError, OSError) as exc:
            fail(f"源码归档无法安全读取：{exc}")

        if not (staging / "build.py").is_file():
            fail("源码归档中缺少 build.py，拒绝继续")
        if not (staging / "chapters").is_dir():
            fail("源码归档中缺少 chapters/ 目录，拒绝继续")

        for item in sorted(staging.rglob("*")):
            rel = item.relative_to(staging)
            if is_reserved(rel):
                continue
            destination = ROOT / rel
            if item.is_dir():
                destination.mkdir(parents=True, exist_ok=True)
            elif item.is_file():
                destination.parent.mkdir(parents=True, exist_ok=True)
                shutil.copy2(item, destination)


def load_manifest() -> list[dict]:
    if not MANIFEST.is_file():
        fail("缺少 patches/manifest.json")
    manifest = read_json(MANIFEST)
    if not isinstance(manifest, dict) or manifest.get("schemaVersion") != 1:
        fail("manifest.json schemaVersion 必须为 1")
    entries = manifest.get("chapters")
    if not isinstance(entries, list) or not entries:
        fail("manifest.json 的 chapters 必须是非空数组")

    ids, files = set(), set()
    for index, entry in enumerate(entries):
        if not isinstance(entry, dict):
            fail(f"manifest.chapters[{index}] 必须是 object")
        chapter_id = entry.get("id")
        if not isinstance(chapter_id, str) or not re.fullmatch(r"\d{2}", chapter_id):
            fail(f"manifest.chapters[{index}].id 必须是两位数字字符串")
        if chapter_id in ids:
            fail(f"manifest 中第{chapter_id}章重复")
        ids.add(chapter_id)

        expected_file = f"chapter-{chapter_id}.json"
        if entry.get("file") != expected_file:
            fail(f"第{chapter_id}章文件名必须为 {expected_file}")
        if expected_file in files:
            fail(f"manifest 文件重复：{expected_file}")
        files.add(expected_file)

        if entry.get("operation") not in ("add", "upsert", "replace"):
            fail(f"第{chapter_id}章 operation 必须为 add/upsert/replace")
        if entry["operation"] in ("upsert", "replace") and not nonempty(entry.get("reason")):
            fail(f"第{chapter_id}章覆盖操作必须填写 reason")

    discovered = {p.name for p in PATCH_DIR.glob("chapter-*.json")}
    if discovered != files:
        missing = sorted(files - discovered)
        unlisted = sorted(discovered - files)
        fail(f"JSON 与 manifest 清单不一致；缺文件={missing}，未登记文件={unlisted}")
    return entries


def import_patches(entries: list[dict]) -> tuple[dict[str, str], dict[str, str]]:
    chapters_dir = ROOT / "chapters"
    if not chapters_dir.is_dir():
        fail("恢复源码后缺少 chapters/ 目录")

    baseline_hashes = {
        path.name: sha256_file(path)
        for path in chapters_dir.glob("*.json")
        if path.is_file()
    }
    results = {}
    for entry in entries:
        patch_path = PATCH_DIR / entry["file"]
        if not patch_path.is_file():
            fail(f"缺少章节文件：{patch_path.relative_to(ROOT)}")
        data = read_json(patch_path)
        validate_chapter(data, entry)
        results[entry["id"]] = merge_one(entry, data, chapters_dir)

    patched_files = {f"{chapter_id}.json" for chapter_id in results}
    preserved = {}
    for filename, digest in baseline_hashes.items():
        if filename not in patched_files:
            current = chapters_dir / filename
            if not current.is_file() or sha256_file(current) != digest:
                fail(f"未登记章节被意外修改：chapters/{filename}")
            preserved[filename] = digest

    if "04.json" not in baseline_hashes:
        fail("源代码基线缺少第四章，不能保证保留已上线内容")
    if not (chapters_dir / "04.json").is_file():
        fail("第四章在合并后丢失")
    if not (chapters_dir / "05.json").is_file():
        fail("第五章在合并后丢失")
    return results, preserved


def build_site() -> str:
    build_script = ROOT / "build.py"
    if not build_script.is_file():
        fail("缺少 build.py")
    result = subprocess.run(
        [sys.executable, "build.py"],
        cwd=ROOT,
        check=False,
        capture_output=True,
        text=True,
    )
    if result.stdout:
        print(result.stdout, end="")
    if result.stderr:
        print(result.stderr, file=sys.stderr, end="")
    if result.returncode != 0:
        fail(f"build.py 失败，退出码 {result.returncode}")
    output = ROOT / "index.html"
    if not output.is_file() or output.stat().st_size < 5000:
        fail("构建后 index.html 缺失或体积异常")
    html = output.read_text(encoding="utf-8")
    if "DecompressionStream" in html and "const chunks=" in html:
        fail("index.html 仍是源码加载占位页，未生成最终网站")
    return html


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("--self-test", action="store_true", help="只运行导入器冲突处理自测")
    args = parser.parse_args()
    run_self_tests()
    if args.self_test:
        return 0

    entries = load_manifest()
    restore_source_bundle()
    override = ROOT / "overrides" / "template.html"
    if override.is_file():
        if sha256_file(ROOT / "template.html") != "a552a280d65574ff2936ee55d01f029982920bc376af531c57840d3f9db8c1d9":
            fail("模板基线 SHA256 不匹配，拒绝覆盖")
        if sha256_file(override) != "d6ff6dcdf2e27c5ddf4b75a29c92b01104ecfa91f81f441e629bca27ba9f8564":
            fail("视觉模板 SHA256 不匹配，拒绝构建")
        shutil.copy2(override, ROOT / "template.html")
    results, preserved = import_patches(entries)
    html = build_site()
    graph_dir = ROOT / "star-map"
    for name in ("index.html", "graph-data.js", "syllabus-layout.js", "star-map.js"):
        expected = graph_dir / name
        if not expected.is_file():
            fail(f"星图资源缺失：{name}")
        if "libfile_" in expected.read_text(encoding="utf-8"):
            fail("星图资源含私有文件引用")
    print("  star map: required assets present; private source IDs excluded")

    print("Incremental import summary:")
    for chapter_id, result in sorted(results.items()):
        print(f"  chapter {chapter_id}: {result}")
    print(f"  preserved baseline chapter files: {len(preserved)}")
    print(f"  built index.html: {len(html.encode('utf-8'))} bytes")
    print("  browser progress: chapter data unchanged except approved patches; progress storage logic is preserved")
    print("  source boundary: original textbook/courseware files are excluded and forbidden in the source archive")
    return 0


if __name__ == "__main__":
    try:
        raise SystemExit(main())
    except ImportValidationError as exc:
        print(f"IMPORT VALIDATION FAILED: {exc}", file=sys.stderr)
        raise SystemExit(1)
