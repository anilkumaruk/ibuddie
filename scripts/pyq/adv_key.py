"""Read the official JEE Advanced answers.

  text   PDF OUT.json   answers printed in the text layer ("Answer: B, C" under each question in
                        the 2023/2024 keys, "Answer Q4: C" in the 2025/2026 English papers)
  vision PDF OUT.json [--pages 1-9]
                        a scanned key (2022) or answers the text layer misses (2023 numerical
                        answers): each page is read by the cheaper model

OUT.json: {"P1": {"Mathematics": {"1": "B, C", "2": "0.50 (0.49 to 0.51)"}}} for vision (the page
header says Paper 1 / 2); {"Mathematics": {...}} for text. Answers are copied as printed;
adv_build.py turns them into option indexes / numerical answers.
"""
import base64
import json
import pathlib
import sys
import warnings

warnings.filterwarnings("ignore")
import pymupdf  # noqa: E402

sys.path.insert(0, str(pathlib.Path(__file__).parent))
from adv_layout import SUBJECTS, events  # noqa: E402
from transcribe import MODEL, load_env, parse_json  # noqa: E402

PROMPT = """This is one page of the official JEE Advanced answer key: the question paper with the
correct answer printed under / next to each question (often in green, e.g. "Answer: B, C", or a
number written in the blank with "Range (0.49 - 0.51)").

Output ONLY JSON, no commentary:
{"paper": 1, "subject": "Mathematics", "answers": [{"n": 10, "answer": "B, C"}, {"n": 4, "answer": "0.50", "range": "0.49 to 0.51"}]}

- paper: 1 or 2 from the page header; subject: Mathematics, Physics or Chemistry (from the page
  heading, or from what the questions are about).
- One entry for every question whose "Q." label is on this page, with its printed number n.
- answer: exactly as printed — option letters joined by ", " or the number. If the key says the
  question was dropped / bonus / marks to all, write "DROPPED". If two answers are accepted as
  alternatives ("A or B", "0.5 OR 0.75"), keep the word "OR" between them.
- range: the accepted range when one is printed, as "low to high"; otherwise leave it out.
- Copy what is printed; never solve the question yourself."""


def text_answers(pdf):
    out, cur = {}, None
    for _p, _y0, _y1, kind, value, subject in events(pymupdf.open(pdf)):
        if kind == "q":
            cur = (SUBJECTS[subject], value)
        elif kind == "answer" and cur:
            out.setdefault(cur[0], {}).setdefault(str(cur[1]), value)
    return out


def vision_answers(pdf, pages, out_file):
    import anthropic
    load_env()
    client = anthropic.Anthropic()
    doc = pymupdf.open(pdf)
    result = json.loads(out_file.read_text()) if out_file.exists() else {}
    seen = set(result.pop("_pages", []))
    for i in pages:
        if i in seen:
            continue
        png = doc[i].get_pixmap(dpi=170).tobytes("png")
        data = None
        for attempt in range(3):
            try:
                msg = client.messages.create(model=MODEL, max_tokens=2000, thinking={"type": "disabled"}, messages=[{"role": "user", "content": [
                    {"type": "image", "source": {"type": "base64", "media_type": "image/png", "data": base64.b64encode(png).decode()}},
                    {"type": "text", "text": PROMPT}]}])
                with open(out_file.with_suffix(".usage.jsonl"), "a") as f:
                    f.write(json.dumps({"in": msg.usage.input_tokens, "out": msg.usage.output_tokens, "model": MODEL}) + "\n")
                data = parse_json("".join(b.text for b in msg.content if b.type == "text"))
                if data and isinstance(data.get("answers"), list):
                    break
            except Exception as e:  # noqa: BLE001 — retry any model / parse failure
                print(f"  retry {attempt + 1}: {str(e)[:120]}", file=sys.stderr)
        if not data:
            print(f"  page {i + 1}: failed")
            continue
        by = result.setdefault(f"P{data.get('paper')}", {}).setdefault(str(data.get("subject")), {})
        for a in data["answers"]:
            ans = str(a.get("answer", "")).strip()
            if a.get("range"):
                ans += f" ({a['range']})"
            by.setdefault(str(a.get("n")), ans)
        seen.add(i)
        print(f"  page {i + 1}: P{data.get('paper')} {data.get('subject')} {[a.get('n') for a in data['answers']]}")
        out_file.write_text(json.dumps({**result, "_pages": sorted(seen)}, indent=1))
    return result


def main():
    args = sys.argv[1:]
    if len(args) < 3:
        sys.exit(__doc__)
    mode, pdf, out = args[0], args[1], pathlib.Path(args[2])
    if mode == "text":
        out.write_text(json.dumps(text_answers(pdf), indent=1))
    else:
        n = len(pymupdf.open(pdf))
        pages = range(n)
        if "--pages" in args:
            a, b = args[args.index("--pages") + 1].split("-")
            pages = range(int(a) - 1, int(b))
        vision_answers(pdf, pages, out)
    print(out.read_text()[:300])


if __name__ == "__main__":
    main()
