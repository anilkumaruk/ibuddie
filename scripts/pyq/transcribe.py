"""Transcribe a scanned past paper into questions, one page at a time (cheaper model).

Usage (from the repo root, with the NCERT venv that has anthropic + pymupdf):
  ~/ibuddie-ncert/.venv/bin/python scripts/pyq/transcribe.py PDF OUT_DIR [--pages 1-5] [--halves] [--dry]

--halves reads the left and right columns of each page separately (for a page where a whole
column was missed); the two results are merged into the page's file.

Writes OUT_DIR/pages/NNN.json (one per page, skipped if already there, so a re-run only redoes
missing pages) and OUT_DIR/usage.jsonl (tokens per call, for the cost). Answers are NOT asked
for: they come from the official answer key (scripts/pyq/build.py)."""
import base64, json, os, re, sys, time, pathlib
import anthropic, pymupdf

MODEL = "claude-haiku-5-5"
PROMPT = """This is one page of a printed Indian entrance-exam question paper (NEET, JEE Main or KCET).
Transcribe every multiple-choice question that STARTS on this page. If the paper is bilingual,
transcribe only the English text.

Output ONLY JSON, no commentary, in this shape:
{"bookletCode": "the test booklet / version code printed on the page, or null",
 "questions": [{"n": 12, "question": "…", "options": ["…", "…", "…", "…"], "figure": false, "complete": true}]}

Rules:
- n is the question number printed on the paper.
- options: the four answer choices in order, WITHOUT their labels (1), (2), (A), (a) etc.
- Statement / assertion-reason / match-the-following questions: put the statements, lists or
  table rows inside "question", one per line (use \\n), exactly as printed.
- figure: true if answering needs a diagram, graph, circuit, chemical structure drawing or any
  other picture (in the question or the options) that you can't write as text.
- complete: false if the question or its options continue onto the next page (cut off at the
  bottom of this page).
- Ignore a question that is only the continuation of one from the previous page.
- Write formulas on one line: powers with superscript characters (x², 10⁻³, eⁿ), subscripts as
  plain characters (v0, ε0, H2O, CO2), real symbols (×, ÷, ±, √, π, θ, λ, μ, Δ, ∫, →, ⇌, ≤, ≥).
  Fractions as a/b with brackets when needed: (3/2)kT. Never LaTeX, never ^ or _.
- Copy the text exactly; don't fix, solve or add anything. No page headers, footers or
  instructions to candidates.
- If the page has no questions (cover, instructions, rough work), return {"bookletCode": …, "questions": []}."""


def load_env():
    for line in pathlib.Path(".env.local").read_text().splitlines():
        m = re.match(r"^([A-Z0-9_]+)=(.*)$", line.strip())
        if m and m.group(1) not in os.environ:
            os.environ[m.group(1)] = m.group(2).strip().strip('"')


def render(doc, i, dpi=150, half=None):
    page = doc[i]
    clip = None
    if half:
        r = page.rect
        mid = (r.x0 + r.x1) / 2
        clip = pymupdf.Rect(r.x0, r.y0, mid + 6, r.y1) if half == "left" else pymupdf.Rect(mid - 6, r.y0, r.x1, r.y1)
    return page.get_pixmap(dpi=dpi if not half else 200, clip=clip).tobytes("png")


def parse_json(text):
    m = re.search(r"\{[\s\S]*\}", text)
    return json.loads(m.group(0)) if m else None


def transcribe(client, png, usage_file):
    for attempt in range(4):
        try:
            msg = client.messages.create(
                model=MODEL,
                max_tokens=8000,
                thinking={"type": "disabled"},
                messages=[{"role": "user", "content": [
                    {"type": "image", "source": {"type": "base64", "media_type": "image/png", "data": base64.b64encode(png).decode()}},
                    {"type": "text", "text": PROMPT},
                ]}],
            )
            with open(usage_file, "a") as f:
                f.write(json.dumps({"in": msg.usage.input_tokens, "out": msg.usage.output_tokens, "model": MODEL}) + "\n")
            text = "".join(b.text for b in msg.content if b.type == "text")
            data = parse_json(text)
            if data is not None:
                return data
        except (anthropic.APIStatusError, anthropic.APIConnectionError, json.JSONDecodeError) as e:
            print(f"  retry {attempt + 1}: {str(e)[:120]}", file=sys.stderr)
        time.sleep(3 * (attempt + 1))
    raise RuntimeError("page failed 4 times")


def main():
    args = sys.argv[1:]
    if len(args) < 2:
        sys.exit(__doc__)
    pdf, out = args[0], pathlib.Path(args[1])
    pages = None
    if "--pages" in args:
        a, b = args[args.index("--pages") + 1].split("-")
        pages = range(int(a) - 1, int(b))
    load_env()
    doc = pymupdf.open(pdf)
    todo = [i for i in (pages or range(len(doc))) if not (out / "pages" / f"{i + 1:03d}.json").exists()]
    print(f"{pdf}: {len(doc)} pages, {len(todo)} to transcribe")
    if "--dry" in args or not todo:
        return
    (out / "pages").mkdir(parents=True, exist_ok=True)
    client = anthropic.Anthropic()
    for i in todo:
        if "--halves" in args:
            parts = [transcribe(client, render(doc, i, half=h), out / "usage.jsonl") for h in ("left", "right")]
            data = {"bookletCode": parts[0].get("bookletCode") or parts[1].get("bookletCode"), "questions": parts[0].get("questions", []) + parts[1].get("questions", [])}
        else:
            data = transcribe(client, render(doc, i), out / "usage.jsonl")
        (out / "pages" / f"{i + 1:03d}.json").write_text(json.dumps(data, ensure_ascii=False, indent=1))
        print(f"  page {i + 1}: {len(data.get('questions', []))} questions")


if __name__ == "__main__":
    main()
