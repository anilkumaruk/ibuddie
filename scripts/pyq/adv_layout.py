"""Where things sit in a JEE Advanced PDF (question paper, or the official key that is the paper
with answers printed under each question). Shared by adv_crops.py and adv_key.py.

events(doc) → every marker in reading order: (page, y_top, y_bottom, kind, value, subject)
  kind "q"       value = printed question number (numbers restart at 1 in each subject)
  kind "section" value = the heading text ("SECTION 2 (Maximum Marks: 24)")
  kind "answer"  value = the answer text after "Answer:" / "Answer Q4:"
  kind "para"    a "PARAGRAPH" heading: the passage runs to the next question
  kind "image"   a page with (almost) no text layer: read it whole
subject is 0, 1, 2 = Mathematics, Physics, Chemistry — the order in every paper 2022–2026.
"""
import re

SUBJECTS = ["Mathematics", "Physics", "Chemistry"]


def _lines(page):
    out = []
    for b in page.get_text("dict")["blocks"]:
        for ln in b.get("lines", []):
            t = "".join(s["text"] for s in ln["spans"]).strip()
            if t:
                out.append((ln["bbox"][1], ln["bbox"][3], ln["bbox"][0], t))
    return out


def events(doc):
    ev = []
    for p, page in enumerate(doc):
        words = sorted(page.get_text("words"), key=lambda w: (round(w[1]), w[0]))
        if len(words) < 25:
            ev.append((p, page.rect.y0, page.rect.y1, "image", None))
            continue
        for i, w in enumerate(words):
            m = re.fullmatch(r"Q\.?(\d{1,2})\.?", w[4])
            if not m and w[4] in ("Q.", "Q") and i + 1 < len(words) and abs(words[i + 1][1] - w[1]) < 3:
                m = re.fullmatch(r"(\d{1,2})\.?", words[i + 1][4])
            if m and w[0] < 90:
                ev.append((p, w[1], w[3], "q", int(m.group(1))))
        for y0, y1, x0, t in _lines(page):
            if re.match(r"[“\"]?PARAGRAPH\b", t):
                ev.append((p, y0, y1, "para", t))
            if re.match(r"SECTION\s+\d", t):
                ev.append((p, y0, y1, "section", t))
            m = re.match(r"(?i)answer(?:\s*Q\s*\d+)?\s*:\s*(.+)", t)
            if m:
                ev.append((p, y0, y1, "answer", m.group(1).strip()))
    ev.sort(key=lambda e: (e[0], e[1]))
    # Subjects: question numbers restart at 1 (or a low number after an unreadable page).
    out, subject, last = [], 0, 0
    for e in ev:
        if e[3] == "q":
            if last and e[4] < last and e[4] <= 5:
                subject += 1
            last = e[4]
        out.append((*e, min(subject, 2)))
    return out


def sections(doc):
    """{subject name: {question number: SECTION number}} — which section each question sits in."""
    out, sec = {}, 0
    for _p, _y0, _y1, kind, value, subject in events(doc):
        if kind == "section":
            m = re.match(r"SECTION\s+(\d+)", value)
            sec = int(m.group(1)) if m else sec
        elif kind == "q":
            out.setdefault(SUBJECTS[subject], {}).setdefault(str(value), sec)
    return out
