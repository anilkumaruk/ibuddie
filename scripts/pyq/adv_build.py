"""Join a transcribed JEE Advanced paper (adv_crops.py) with its official answers (adv_key.py),
tag chapters (cheaper model, text only) and write WORK/paper.json for upload-pyq-questions.js.

  ~/ibuddie-ncert/.venv/bin/python scripts/pyq/adv_build.py WORK_DIR ANSWERS.json YEAR PAPER

ANSWERS.json: {"Mathematics": {"1": "B, C", "8": "105", "9": "1.15 to 1.25"}, …} as printed.

Three kinds of question come out:
  single   one correct option          → correctIndex
  multi    one or more correct options → correctIndices (type "multi"; one-answer ones stay "multi"
           so the student knows the paper said "one or more")
  numeric  a number to enter           → answer ("2.36"), accepted ("2.35 to 2.37") (type "numeric")
Left out: needs a figure, depends on something not shown, cut off, dropped / bonus, letters with
"OR" alternatives, or options that don't match the answer kind.
"""
import json
import pathlib
import re
import sys

sys.path.insert(0, str(pathlib.Path(__file__).parent))
from build import load_env, tag_chapters  # noqa: E402
import anthropic  # noqa: E402

SUBJECTS = ["Mathematics", "Physics", "Chemistry"]
LETTERS = re.compile(r"^\(?[A-D]\)?(?:\s*,?\s*(?:and\s+)?\(?[A-D]\)?)*$")


def parse_answer(raw):
    """→ ("letters", [0, 2]) | ("numeric", answer, accepted|None) | None (leave out)."""
    a = re.sub(r"\s+", " ", str(raw or "")).strip()
    if not a or re.search(r"(?i)drop|bonus|marks to all", a):
        return None
    if re.search(r"(?i)\bor\b", a) and re.search(r"[A-D]", re.sub(r"(?i)\bor\b", "", a)) and not re.search(r"\d", a):
        return None  # "A or B": more than one accepted answer
    compact = a.replace(" ", "")
    if LETTERS.match(a) or re.fullmatch(r"[A-D]{1,4}", compact):
        return ("letters", sorted({"ABCD".index(c) for c in re.findall(r"[A-D]", a)}))
    a = a.replace("[", "").replace("]", "")
    m = re.fullmatch(r"(-?[\d.]+) \((-?[\d.]+) (?:to|-) (-?[\d.]+)\)", a)
    if m:
        lo, hi = m.group(2), m.group(3)
        return ("numeric", m.group(1), None if lo == hi else f"{lo} to {hi}")
    m = re.fullmatch(r"(?i)(-?[\d.]+) (?:to|-) (-?[\d.]+)", a)
    if m:
        lo, hi = m.group(1), m.group(2)
        return ("numeric", lo if lo == hi else f"{lo} to {hi}", None)
    if re.fullmatch(r"-?[\d.]+", a):
        return ("numeric", a, None)
    if re.fullmatch(r"(?i)[-\d. to\[\]]+( or [-\d. to\[\]]+)+", a):
        return ("numeric", re.sub(r"(?i) or ", " or ", a), None)
    return None


def main():
    work, ans_file = pathlib.Path(sys.argv[1]), pathlib.Path(sys.argv[2])
    year, paper_no = int(sys.argv[3]), int(sys.argv[4])
    answers = json.loads(ans_file.read_text())
    load_env()
    client = anthropic.Anthropic()
    syllabus = json.loads((work.parent / "syllabus.json").read_text())
    out = {"exam": "JEE", "year": year, "code": f"AP{paper_no}", "label": f"Advanced · Paper {paper_no}", "subjects": {}}
    skipped = {}

    def skip(why):
        skipped[why] = skipped.get(why, 0) + 1

    for subject in SUBJECTS:
        keep = []
        for f in sorted((work / "q").glob(f"{SUBJECTS.index(subject)}_*.json")):
            q = json.loads(f.read_text())
            n = q["n"]
            parsed = parse_answer(answers.get(subject, {}).get(str(n)))
            opts = [str(o).strip() for o in q.get("options") or []]
            if q.get("figure"):
                skip("figure")
            elif q.get("context"):
                skip("context")
            elif q.get("cutOff") or not q.get("question", "").strip():
                skip("cutOff")
            elif parsed is None:
                skip("noKey")
            elif parsed[0] == "letters":
                if len(opts) != 4 or not all(opts):
                    skip("options")
                    continue
                section_multi = any(len(p[1]) > 1 for k, v in answers.get(subject, {}).items()
                                    if (p := parse_answer(v)) and p[0] == "letters" and same_section(work, subject, k, n))
                rec = {"n": n, "question": q["question"].strip(), "options": opts}
                if len(parsed[1]) > 1 or section_multi:
                    rec.update(type="multi", correctIndices=parsed[1])
                else:
                    rec["correctIndex"] = parsed[1][0]
                keep.append(rec)
            else:
                if opts:
                    skip("options")
                    continue
                rec = {"n": n, "question": q["question"].strip(), "options": [], "type": "numeric", "answer": parsed[1]}
                if parsed[2]:
                    rec["accepted"] = parsed[2]
                keep.append(rec)
        chapters = syllabus[subject]["1st"] + syllabus[subject]["2nd"]
        items = [(r["n"], r["question"] + (" | " + " | ".join(r["options"]) if r["options"] else "")) for r in keep]
        tags = tag_chapters(client, subject, chapters, items, work / "usage.jsonl")
        for _ in range(2):
            left = [it for it in items if it[0] not in tags]
            if not left:
                break
            tags.update(tag_chapters(client, subject, chapters, left, work / "usage.jsonl"))
        for r in keep:
            r["chapter"] = tags.get(r["n"])
        out["subjects"][subject] = keep
    out["skipped"] = skipped
    (work / "paper.json").write_text(json.dumps(out, ensure_ascii=False, indent=1))
    kinds = {s: {k: sum(1 for r in v if r.get("type", "single") == k) for k in ("single", "multi", "numeric")} for s, v in out["subjects"].items()}
    print(f"{work.name}: kept {kinds}, skipped {skipped}, untagged {sum(1 for v in out['subjects'].values() for r in v if not r['chapter'])}")


SECTIONS = {}


def same_section(work, subject, a, b):
    """Whether questions a and b sit in the same SECTION (WORK/sections.json, written by
    adv_crops.py): a one-answer question in a "one or more correct" section is still multi."""
    if work not in SECTIONS:
        f = work / "sections.json"
        SECTIONS[work] = json.loads(f.read_text()) if f.exists() else {}
    sec = SECTIONS[work].get(subject, {})
    return sec.get(str(a)) is not None and sec.get(str(a)) == sec.get(str(b))


if __name__ == "__main__":
    main()
