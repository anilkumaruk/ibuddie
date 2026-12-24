"""Transcribe a JEE Advanced paper one question at a time (cheaper model).

The English paper has a text layer with a "Q.N" label at the left of every question (numbers
restart at 1 in Mathematics, Physics and Chemistry). This crops each question from its label to
the next label / SECTION heading / printed "Answer" line — across a page break when needed — and
sends it with its number fixed. A page with no text layer (a few in 2022) is sent whole and the
model reports the numbers printed on it.

  ~/ibuddie-ncert/.venv/bin/python scripts/pyq/adv_crops.py PAPER.pdf WORK_DIR [--dry] [--only S:N,…]

Writes WORK_DIR/q/{subject}_{NN}.json ({n, subject, question, options, figure, context, cutOff}) and
usage.jsonl. Answers are NOT asked for: they come from the official key (adv_key.py).
"""
import base64
import json
import pathlib
import sys
import warnings

warnings.filterwarnings("ignore")
import pymupdf  # noqa: E402

sys.path.insert(0, str(pathlib.Path(__file__).parent))
from adv_layout import SUBJECTS, events, sections  # noqa: E402
from transcribe import MODEL, load_env, parse_json  # noqa: E402
import anthropic  # noqa: E402

TOP, BOTTOM = 52, 40  # the running header ("JEE (Advanced) 2025 Paper 1") and page-number footer

RULES = """Output ONLY JSON, no commentary:
{"questions": [{"n": 7, "question": "…", "options": ["…", "…", "…", "…"], "figure": false, "context": false, "cutOff": false}]}

Rules:
- n is the question number printed next to "Q.".
- options: the four answer choices (A)–(D) in order, WITHOUT their labels. A question with no
  options (the answer is a number to enter) gets "options": [].
- Match-the-list questions: put List-I and List-II inside "question", one row per line (use \\n),
  exactly as printed; the four options are the four codes like "P → 1; Q → 3; R → 2; S → 4".
- figure: true if answering needs a diagram, graph, circuit, chemical structure drawing or any
  other picture (in the question or the options) that you can't write as text.
- context: true if the question depends on something NOT in the image(s) — a passage, compound,
  figure, list or definition given elsewhere in the paper.
- cutOff: true if the question or its options look cut off (text or options missing at the edge).
- Write formulas on one line: powers with superscript characters (x², 10⁻³, eⁿ), subscripts as
  plain characters (v0, ε0, H2O, CO2), real symbols (×, ÷, ±, √, π, θ, λ, μ, Δ, ∫, Σ, →, ⇌, ≤, ≥, ∈).
  Fractions as a/b with brackets when needed: (3/2)kT. Vectors as a→, unit vectors as î, ĵ, k̂.
  Never LaTeX, never ^ or _.
- Copy the text exactly; don't fix, solve or add anything. Leave out section instructions,
  marking schemes, page headers and footers, and any printed answer."""

ONE = ("The image(s) show ONE question (Q.{n}) from a JEE Advanced paper; when there are several images it continues "
       "from one into the next.{para}\n\n") + RULES
PARA = " The first image is the PARAGRAPH (passage) the question is based on: copy the passage at the start of \"question\", then the question."
PAGE = ("The image is one page of a JEE Advanced paper. Transcribe every question whose \"Q.\" label is on this page. "
        "Skip text at the top that only continues a question from the previous page.\n\n") + RULES


def crop(doc, start, end):
    """PNGs from (page, y) to (page, y), skipping running headers/footers and blank strips."""
    pngs = []
    for q in range(start[0], end[0] + 1):
        r = doc[q].rect
        y0 = start[1] if q == start[0] else r.y0 + TOP
        yb = end[1] if q == end[0] else r.y1 - BOTTOM
        if yb - y0 > 12:
            pix = doc[q].get_pixmap(dpi=150, clip=pymupdf.Rect(r.x0, y0, r.x1, yb))
            if not pix.is_unicolor:
                pngs.append(pix.tobytes("png"))
    return pngs


def segments(doc):
    """[(subject or None, n or None, [png, …], page, has_paragraph)] — n None = a whole unreadable page."""
    ev = events(doc)
    out = []
    passage = None  # PNGs of the current paragraph, until the next SECTION / PARAGRAPH / subject
    for i, (p, _y0, y1, kind, value, subject) in enumerate(ev):
        if kind == "image":
            out.append((None, None, [doc[p].get_pixmap(dpi=170).tobytes("png")], p, False))
            continue
        if kind == "section":
            passage = None
        if kind == "para":
            q_next = next((e for e in ev[i + 1:] if e[3] == "q"), None)
            passage = crop(doc, (p, _y0 - 3), (q_next[0], q_next[1] - 2)) if q_next else None
            continue
        if kind != "q":
            continue
        if out and out[-1][0] is not None and out[-1][0] != subject:
            passage = None
        nxt = next((e for e in ev[i + 1:] if e[3] in ("q", "section", "answer", "image", "para")), None)
        if nxt and nxt[3] == "q" and nxt[5] != subject:
            nxt = None  # never run into the next subject: stop at the end of its first page before
            end_page = next(e[0] for e in ev[i + 1:] if e[3] == "q" and e[5] != subject)
            end = (max(p, end_page - 1), doc[max(p, end_page - 1)].rect.y1 - BOTTOM)
        else:
            end = (nxt[0], nxt[1] - 2) if nxt else (len(doc) - 1, doc[-1].rect.y1 - BOTTOM)
        pngs = crop(doc, (p, _y0 - 3), end)[:3]
        out.append((subject, value, ((passage or [])[:2] + pngs), p, bool(passage)))
    return out


def call(client, pngs, prompt, out):
    content = [{"type": "image", "source": {"type": "base64", "media_type": "image/png", "data": base64.b64encode(x).decode()}} for x in pngs]
    content.append({"type": "text", "text": prompt})
    for attempt in range(3):
        try:
            msg = client.messages.create(model=MODEL, max_tokens=4000, thinking={"type": "disabled"},
                                         messages=[{"role": "user", "content": content}])
            with open(out / "usage.jsonl", "a") as f:
                f.write(json.dumps({"in": msg.usage.input_tokens, "out": msg.usage.output_tokens, "model": MODEL}) + "\n")
            data = parse_json("".join(b.text for b in msg.content if b.type == "text"))
            if data and isinstance(data.get("questions"), list):
                return data["questions"]
        except (anthropic.APIStatusError, anthropic.APIConnectionError, json.JSONDecodeError) as e:
            print(f"  retry {attempt + 1}: {str(e)[:120]}", file=sys.stderr)
    return None


def save(out, subject, q):
    n = int(q["n"])
    rec = {"n": n, "subject": SUBJECTS[subject], "question": q.get("question", ""), "options": q.get("options") or [],
           "figure": bool(q.get("figure")), "context": bool(q.get("context")), "cutOff": bool(q.get("cutOff"))}
    (out / "q" / f"{subject}_{n:02d}.json").write_text(json.dumps(rec, ensure_ascii=False, indent=1))


def main():
    args = sys.argv[1:]
    if len(args) < 2:
        sys.exit(__doc__)
    pdf, out = args[0], pathlib.Path(args[1])
    only = set(args[args.index("--only") + 1].split(",")) if "--only" in args else None
    doc = pymupdf.open(pdf)
    segs = segments(doc)
    (out / "q").mkdir(parents=True, exist_ok=True)
    (out / "sections.json").write_text(json.dumps(sections(doc)))  # for adv_build.py
    done = lambda s, n: (out / "q" / f"{s}_{n:02d}.json").exists()  # noqa: E731
    todo = [s for s in segs if (s[1] is None and not (out / "q" / f"page{s[3]:02d}.done").exists())
            or (s[1] is not None and not done(s[0], s[1]) and (only is None or f"{s[0]}:{s[1]}" in only))]
    if only is not None:
        todo = [s for s in todo if s[1] is not None]
    print(f"{pdf}: {len(segs)} segments, {len(todo)} to transcribe "
          f"({sum(1 for s in todo if s[1] is None)} whole pages, {sum(len(s[2]) for s in todo)} images)")
    if "--dry" in args or not todo:
        return
    load_env()
    client = anthropic.Anthropic()
    for subject, n, pngs, page, has_para in todo:
        if n is None:
            qs = call(client, pngs, PAGE, out)
            if qs is None:
                print(f"  page {page + 1}: failed")
                continue
            # A whole page belongs to the subject of the numbered questions around it: the one
            # before if its numbers carry on, else the next (a new subject starts at Q.1).
            before = [s for s in segs if s[1] is not None and s[3] <= page]
            after = [s for s in segs if s[1] is not None and s[3] > page]
            for q in qs:
                try:
                    qn = int(q["n"])
                except (KeyError, TypeError, ValueError):
                    continue
                subj = before[-1][0] if before and qn > before[-1][1] else (after[0][0] if after else 2)
                if not done(subj, qn):
                    save(out, subj, q)
            (out / "q" / f"page{page:02d}.done").write_text(json.dumps([q.get("n") for q in qs]))
            print(f"  page {page + 1}: {[q.get('n') for q in qs]}")
            continue
        qs = call(client, pngs, ONE.replace("{n}", str(n)).replace("{para}", PARA if has_para else ""), out)
        if not qs:
            print(f"  {SUBJECTS[subject]} Q{n}: failed")
            continue
        q = next((x for x in qs if str(x.get("n")) == str(n)), qs[0])
        q["n"] = n
        save(out, subject, q)
        print(f"  {SUBJECTS[subject][:4]} Q{n}: {len(pngs)} img{' figure' if q.get('figure') else ''}{' CUT' if q.get('cutOff') else ''}")


if __name__ == "__main__":
    main()
