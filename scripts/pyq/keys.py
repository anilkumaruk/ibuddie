"""Read official answer keys (text PDFs) into {question number: [correct option numbers 1-4]}.

  ~/ibuddie-ncert/.venv/bin/python scripts/pyq/keys.py neet KEY.pdf CODE      → JSON on stdout
  ~/ibuddie-ncert/.venv/bin/python scripts/pyq/keys.py kcet KEY.pdf           → JSON (version A1 page)

A question with more than one accepted answer keeps them all ("1,2" → [1, 2]); one that was
dropped (bonus / "All" / "*") is left out, so it never reaches students."""
import json, re, sys
import pymupdf


def pages_text(pdf):
    return [p.get_text() for p in pymupdf.open(pdf)]


def answers(token):
    t = token.strip()
    if not re.fullmatch(r"[1-4](\s*,\s*[1-4])*", t):
        return None
    return sorted({int(x) for x in re.findall(r"[1-4]", t)})


LEGEND_2023 = {"B": [1, 3], "E": [2, 4]}  # "5 DENOTES QUESTION IS DROPPED" → left out


def pairs_by_row(text):
    """2023-style table rows: | 1 | 2 | 26 | 2 | … | (number, answer) pairs on each line.
    The key's legend: B = both 1 & 3 correct, E = both 2 & 4, 5 = dropped."""
    out = {}
    for line in text.splitlines():
        cells = [c.strip() for c in line.split("|")]
        cells = [c for c in cells if c != ""]
        if len(cells) < 2 or not all(re.fullmatch(r"[0-9,\sBE]+", c) for c in cells):
            continue
        for a, b in zip(cells[0::2], cells[1::2]):
            if re.fullmatch(r"\d{1,3}", a):
                ans = LEGEND_2023.get(b) or answers(b)
                if ans:
                    out.setdefault(int(a), ans)
    return out


def pairs_in_sequence(text, limit):
    """2024-26 NTA keys: number, answer, number, answer … in order 1, 2, 3 …"""
    cells = [c.strip() for c in re.split(r"[|\n]", text) if c.strip()]
    out, expected, i = {}, None, 0
    while i < len(cells) - 1:
        c = cells[i]
        if re.fullmatch(r"\d{1,3}", c) and (expected is None and c == "1" or expected is not None and int(c) == expected):
            ans = answers(cells[i + 1])
            if ans:
                out[int(c)] = ans
            expected = int(c) + 1
            i += 2
            if expected > limit:
                break
            continue
        i += 1
    return out


def neet(pdf, code):
    """NTA NEET keys: one block per booklet code, 'Test Booklet Code : 45' (2024-26) or
    'BOOK CODE : E1' (2023)."""
    code = code.upper()
    out = {}
    for text in pages_text(pdf):
        m = re.search(r"(?:Test Booklet Code|BOOK CODE)\s*:\s*([A-Z0-9]+)", text, re.I)
        if not m or m.group(1).upper() != code:
            continue
        got = pairs_by_row(text) if re.search(r"BOOK CODE", text) else pairs_in_sequence(text, 200)
        for k, v in got.items():
            out.setdefault(k, v)
    return out


def kcet(pdf, version="A1"):
    """KEA subject keys (text PDFs): 'QP Version Code : A1', then Q NO / KEY ANSWER columns of
    1-25, 26-50, 51-60 read row by row."""
    out = {}
    for text in pages_text(pdf):
        if "Qnno" in text:
            return kcet_grid(text, version)
        m = re.search(r"Version Code\s*:\s*([A-Z0-9]+)", text, re.I)
        if not m or m.group(1).upper() != version:
            continue
        cells = [c.strip() for c in re.split(r"[|\n]", text) if c.strip()]
        # Rows look like: q, ans, q+25, ans, q+50, ans. Accept a (number, answer) pair only when
        # the number fits that pattern relative to the row's first number.
        i = 0
        while i < len(cells) - 1:
            a = cells[i]
            if re.fullmatch(r"\d{1,2}", a) and 1 <= int(a) <= 25 and answers(cells[i + 1]):
                row = int(a)
                out.setdefault(row, answers(cells[i + 1]))
                j = i + 2
                for step in (25, 50):
                    if j + 1 < len(cells) and cells[j] == str(row + step) and answers(cells[j + 1]):
                        out.setdefault(row + step, answers(cells[j + 1]))
                        j += 2
                i = j
                continue
            i += 1
    return out


VERSIONS = [f"{l}{n}" for l in "ABCD" for n in (1, 2, 3, 4)]


def kcet_grid(text, version="A1"):
    """KEA 2022-24 keys: one grid, a row per question with all 16 versions (A1 … D4).
    0 or G = grace mark, 7 = excluded, a value over 4 (e.g. 34) = several answers correct: all left
    out. G is a letter in the grid, so it must be counted as a cell too or every answer after it shifts."""
    head = text.index("D4") + 2
    values = [0 if v == "G" else int(v) for v in re.findall(r"\b(\d+|G)\b", text[head:])]
    col = VERSIONS.index(version)
    out = {}
    for q in range(60):
        if (q + 1) * 16 > len(values):
            break
        v = values[q * 16 + col]
        if 1 <= v <= 4:
            out[q + 1] = [v]
    return out


if __name__ == "__main__":
    kind, pdf, *rest = sys.argv[1:]
    data = neet(pdf, rest[0]) if kind == "neet" else kcet(pdf, *(rest or ["A1"]))
    print(json.dumps({str(k): v for k, v in sorted(data.items())}))
