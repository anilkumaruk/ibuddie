"""Join a transcribed paper with its official answer key, split it by subject and tag every
question with a syllabus chapter (cheaper model, text only). Writes WORK/paper.json.

  ~/ibuddie-ncert/.venv/bin/python scripts/pyq/build.py WORK_DIR KEY.json CONFIG.json

CONFIG: {"exam": "NEET", "year": 2025, "code": "45", "label": "Set 45",
         "sections": [{"subject": "Physics", "from": 1, "to": 45}, …]}
KEY.json: {"1": [2], "40": [1, 2], …} from scripts/pyq/keys.py (or a two-read agreed key).

Left out (never shown to students): questions that need a figure, have no answer in the key
(dropped), have more than one accepted answer, or don't have exactly four options.
WORK_DIR/syllabus.json's parent must hold syllabus.json (src/data/pucSyllabus.js as JSON)."""
import json, re, sys, pathlib, time, os
import anthropic

MODEL = "claude-haiku-5-5"

# The syllabus groups Biology into NCERT units; say which chapters each holds so tags land right.
HINTS = {
    "Biology": """What each Biology unit covers (NCERT chapters):
- Diversity in Living World: The Living World, Biological Classification, Plant Kingdom, Animal Kingdom
- Structural Organisation in Animals and Plants: Morphology and Anatomy of Flowering Plants, Structural Organisation in Animals (tissues, frog/cockroach)
- Cell Structure and Function: Cell: The Unit of Life, Biomolecules (proteins, lipids, enzymes, nucleic acids), Cell Cycle and Cell Division
- Plant Physiology: Transport in Plants, Mineral Nutrition, Photosynthesis, Respiration in Plants, Plant Growth and Development (hormones like auxin)
- Human Physiology: Digestion, Breathing, Body Fluids and Circulation, Excretion, Locomotion and Movement, Neural Control, Chemical Coordination (hormones)
- Reproduction: Reproduction in Organisms, Sexual Reproduction in Flowering Plants, Human Reproduction, Reproductive Health
- Genetics and Evolution: Principles of Inheritance and Variation, Molecular Basis of Inheritance, Evolution
- Biology and Human Welfare: Human Health and Disease, Strategies for Enhancement in Food Production, Microbes in Human Welfare
- Biotechnology and Its Applications: Biotechnology Principles and Processes, Biotechnology and its Applications
- Ecology and Environment: Organisms and Populations, Ecosystem, Biodiversity and Conservation, Environmental Issues""",
}


def load_env():
    for line in pathlib.Path(".env.local").read_text().splitlines():
        m = re.match(r"^([A-Z0-9_]+)=(.*)$", line.strip())
        if m and m.group(1) not in os.environ:
            os.environ[m.group(1)] = m.group(2).strip().strip('"')


NOT_ENGLISH = re.compile(r"[\u0900-\u097F\u0C80-\u0CFF]")  # Devanagari, Kannada


def merged_questions(work):
    qs = {}
    for f in sorted((work / "pages").glob("*.json")):
        for q in json.loads(f.read_text()).get("questions", []):
            n = int(q["n"])
            if NOT_ENGLISH.search(q.get("question") or ""):
                continue  # the Kannada / Hindi copy of a bilingual page
            if n in qs and qs[n].get("complete", True) and not q.get("complete", True):
                continue
            qs[n] = q
    return qs


def tag_chapters(client, subject, chapters, items, usage):
    """items: [(n, question text)] → {n: chapter} using only names from `chapters`."""
    out = {}
    listing = "\n".join(f"- {c}" for c in chapters)
    for start in range(0, len(items), 40):
        batch = items[start:start + 40]
        text = "\n\n".join(f"[{n}] {q[:700]}" for n, q in batch)
        prompt = f"""Tag each {subject} exam question with the ONE chapter it belongs to, choosing only from this list (copy the name exactly):
{listing}
{HINTS.get(subject, "")}

Questions:
{text}

Reply with ONLY a JSON object mapping question number to chapter name, e.g. {{"12": "{chapters[0]}"}}."""
        for attempt in range(3):
            try:
                msg = client.messages.create(model=MODEL, max_tokens=4000, thinking={"type": "disabled"}, messages=[{"role": "user", "content": prompt}])
                with open(usage, "a") as f:
                    f.write(json.dumps({"in": msg.usage.input_tokens, "out": msg.usage.output_tokens, "model": MODEL, "step": "tag"}) + "\n")
                m = re.search(r"\{[\s\S]*\}", "".join(b.text for b in msg.content if b.type == "text"))
                got = json.loads(m.group(0))
                for k, v in got.items():
                    if v in chapters:
                        out[int(k)] = v
                break
            except Exception as e:  # noqa: BLE001 — retry any model / parse failure
                print(f"  tag retry {attempt + 1}: {str(e)[:100]}", file=sys.stderr)
                time.sleep(3)
    return out


def main():
    work, key_file, cfg_file = map(pathlib.Path, sys.argv[1:4])
    load_env()
    cfg = json.loads(cfg_file.read_text())
    key = {int(k): v for k, v in json.loads(key_file.read_text()).items()}
    syllabus = json.loads((work.parent / "syllabus.json").read_text())
    qs = merged_questions(work)
    client = anthropic.Anthropic()
    paper = {k: cfg[k] for k in ("exam", "year", "code", "label")}
    paper["subjects"] = {}
    skipped = {"figure": 0, "noKey": 0, "multi": 0, "options": 0, "missing": 0}
    for sec in cfg["sections"]:
        subject = sec["subject"]
        chapters = syllabus[subject]["1st"] + syllabus[subject]["2nd"]
        keep = []
        for n in range(sec["from"], sec["to"] + 1):
            q = qs.get(n)
            if not q:
                skipped["missing"] += 1
            elif q.get("figure"):
                skipped["figure"] += 1
            elif n not in key:
                skipped["noKey"] += 1
            elif len(key[n]) != 1:
                skipped["multi"] += 1
            elif len(q.get("options") or []) != 4 or not all(str(o).strip() for o in q["options"]):
                skipped["options"] += 1
            else:
                keep.append((n, q))
        items = [(n, q["question"] + " | " + " | ".join(q["options"])) for n, q in keep]
        tags = tag_chapters(client, subject, chapters, items, work / "usage.jsonl")
        for _ in range(2):  # a batch can come back empty or with names off the list; ask again
            left = [it for it in items if it[0] not in tags]
            if not left:
                break
            tags.update(tag_chapters(client, subject, chapters, left, work / "usage.jsonl"))
        prev = paper["subjects"].get(subject, [])
        paper["subjects"][subject] = prev + [{
            "n": n,
            "question": q["question"].strip(),
            "options": [str(o).strip() for o in q["options"]],
            "correctIndex": key[n][0] - 1,
            "chapter": tags.get(n),
        } for n, q in keep]
    paper["skipped"] = skipped
    (work / "paper.json").write_text(json.dumps(paper, ensure_ascii=False, indent=1))
    kept = {s: len(v) for s, v in paper["subjects"].items()}
    untagged = sum(1 for v in paper["subjects"].values() for q in v if not q["chapter"])
    print(f"{work.name}: kept {kept}, skipped {skipped}, untagged {untagged}")


if __name__ == "__main__":
    main()
