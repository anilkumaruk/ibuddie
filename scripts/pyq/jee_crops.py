"""Transcribe a JEE Main paper one question at a time (cheaper model).

JEE Main PDFs (the online-test preview) have a text layer with a "Question Number : N ...
Question Type : MCQ" header above every question, but the question itself is a picture. Reading
whole pages, the model sometimes numbers questions wrongly (a header at the bottom of one page,
its text on the next; Hindi copies counted as the next question). So this crops each MCQ from
its header to the next header — across a page break when needed — and sends it with its number
fixed. Only the English copy is read.

  ~/ibuddie-ncert/.venv/bin/python scripts/pyq/jee_crops.py PAPER.pdf WORK_DIR [--only 1,2] [--dry]

Writes WORK_DIR/pages/qNNN.json in transcribe.py's shape, for build.py.
"""
import base64
import json
import pathlib
import re
import sys
import warnings

warnings.filterwarnings("ignore")
import pymupdf  # noqa: E402

sys.path.insert(0, str(pathlib.Path(__file__).parent))
from transcribe import MODEL, load_env, parse_json  # noqa: E402
import anthropic  # noqa: E402

MARGIN = 28  # the browser's print header/footer lines at the top and bottom of every page

PROMPT = """The image(s) show ONE multiple-choice question from the JEE Main paper (if there are two
images, the question continues from the first into the second). Ignore any "Question Number",
"Question Id", marks or "Options :" labels and the long option ID numbers in front of the options.

Output ONLY JSON, no commentary:
{"question": "…", "options": ["…", "…", "…", "…"], "figure": false}

Rules:
- options: the four answer choices in order, without the ID numbers.
- Statement / match-the-list questions: put the statements or list rows inside "question", one
  per line (use \\n), exactly as printed.
- figure: true if answering needs a diagram, graph, circuit, chemical structure drawing or any
  other picture (in the question or the options) that you can't write as text.
- Write formulas on one line: powers with superscript characters (x², 10⁻³, eⁿ), subscripts as
  plain characters (v0, ε0, H2O, CO2), real symbols (×, ÷, ±, √, π, θ, λ, μ, Δ, ∫, →, ⇌, ≤, ≥, ∈).
  Fractions as a/b with brackets when needed: (3/2)kT. Vectors as a→, unit vectors as î, ĵ, k̂.
  Never LaTeX, never ^ or _.
- Copy the text exactly; don't fix, solve or add anything."""


def headers(doc):
    """Every question header in reading order: (page, y_top, y_bottom, n, type)."""
    out = []
    for p, page in enumerate(doc):
        blocks = page.get_text("dict")["blocks"]
        lines = [ln for b in blocks for ln in b.get("lines", [])]
        for k, ln in enumerate(lines):
            text = "".join(s["text"] for s in ln["spans"])
            m = re.match(r"\s*Question Number : (\d+)", text)
            if not m:
                continue
            # the header runs over a few lines down to "Correct Marks ..." / "Wrong Marks ..."
            bottom = ln["bbox"][3]
            for nxt in lines[k + 1:k + 5]:
                t = "".join(s["text"] for s in nxt["spans"])
                if re.search(r"Marks|Mandatory|Number :|Question Type", t):
                    bottom = nxt["bbox"][3]
            whole = " ".join("".join(s["text"] for s in x["spans"]) for x in lines[k:k + 4])
            qtype = re.search(r"Question Type : (\w+)", whole)
            out.append((p, ln["bbox"][1], bottom, int(m.group(1)), qtype.group(1) if qtype else "?"))
    return out


def crops(doc, hs):
    """n → list of PNGs from the first header of n to the next header."""
    result = {}
    for i, (p, _top, bottom, n, qtype) in enumerate(hs):
        if n in result or qtype != "MCQ":
            continue  # second (Hindi) copy, or not multiple choice
        end = hs[i + 1] if i + 1 < len(hs) else (len(doc) - 1, doc[-1].rect.y1 - MARGIN, 0, 0, "")
        pngs = []
        for q in range(p, end[0] + 1):
            r = doc[q].rect
            y0 = bottom + 2 if q == p else r.y0 + MARGIN
            y1 = end[1] - 2 if q == end[0] else r.y1 - MARGIN
            if y1 - y0 > 12:
                pix = doc[q].get_pixmap(dpi=150, clip=pymupdf.Rect(r.x0, y0, r.x1, y1))
                if not pix.is_unicolor:  # skip a blank strip
                    pngs.append(pix.tobytes("png"))
        result[n] = pngs
    return result


def main():
    args = sys.argv[1:]
    if len(args) < 2:
        sys.exit(__doc__)
    pdf, out = args[0], pathlib.Path(args[1])
    only = {int(x) for x in args[args.index("--only") + 1].split(",")} if "--only" in args else None
    doc = pymupdf.open(pdf)
    todo = {n: pngs for n, pngs in crops(doc, headers(doc)).items()
            if (only is None or n in only) and not (out / "pages" / f"q{n:03d}.json").exists()}
    print(f"{pdf}: {len(todo)} questions to transcribe")
    if "--dry" in args or not todo:
        return
    load_env()
    (out / "pages").mkdir(parents=True, exist_ok=True)
    client = anthropic.Anthropic()
    for n, pngs in sorted(todo.items()):
        content = [{"type": "image", "source": {"type": "base64", "media_type": "image/png", "data": base64.b64encode(x).decode()}} for x in pngs]
        content.append({"type": "text", "text": PROMPT})
        data = None
        for attempt in range(3):
            try:
                msg = client.messages.create(model=MODEL, max_tokens=3000, thinking={"type": "disabled"},
                                             messages=[{"role": "user", "content": content}])
                with open(out / "usage.jsonl", "a") as f:
                    f.write(json.dumps({"in": msg.usage.input_tokens, "out": msg.usage.output_tokens, "model": MODEL}) + "\n")
                data = parse_json("".join(b.text for b in msg.content if b.type == "text"))
                if data:
                    break
            except (anthropic.APIStatusError, anthropic.APIConnectionError, json.JSONDecodeError) as e:
                print(f"  retry {attempt + 1}: {str(e)[:120]}", file=sys.stderr)
        if not data:
            print(f"  Q{n}: failed")
            continue
        q = {"n": n, "question": data.get("question", ""), "options": data.get("options", []), "figure": bool(data.get("figure")), "complete": True}
        (out / "pages" / f"q{n:03d}.json").write_text(json.dumps({"bookletCode": None, "questions": [q]}, ensure_ascii=False, indent=1))
        print(f"  Q{n}: {len(pngs)} image(s){' figure' if q['figure'] else ''}")


if __name__ == "__main__":
    main()
