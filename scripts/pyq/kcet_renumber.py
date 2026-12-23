"""Check and fix question numbers on transcribed KCET pages, before build.py.

KCET booklets print each page twice: English, and the same questions in Kannada on the page
next to it (English first in some years, Kannada first in others; some scans run backwards).
Reading page by page, the cheaper model sometimes gets numbers wrong (the scan cut them off),
writes an English translation of a Kannada page, or reads a see-through ghost page. So:

- the Kannada side of every pair is set aside (build.py would only ever see the English side);
- an English page's numbers stand when its Kannada twin read the same numbers;
- otherwise the twin's numbers are used when the count matches; otherwise the page is listed;
- an unconfirmed entry whose number is already confirmed elsewhere is dropped (ghost pages).

  python3 scripts/pyq/kcet_renumber.py WORK_DIR [--apply]

--apply moves the Kannada side to WORK_DIR/kannada/ and rewrites the English pages.
"""
import json
import pathlib
import re
import sys
from collections import Counter

NOT_ENGLISH = re.compile(r"[\u0900-\u097F\u0C80-\u0CFF]")
TOTAL = 60


def kannada(qs):
    return bool(qs) and sum(bool(NOT_ENGLISH.search(q.get("question") or "")) for q in qs) * 2 > len(qs)


def main():
    work = pathlib.Path(sys.argv[1])
    apply = "--apply" in sys.argv
    pages = [(f, json.loads(f.read_text())) for f in sorted((work / "pages").glob("*.json"))]
    qs_of = [d.get("questions", []) for _, d in pages]
    parity = Counter(i % 2 for i, qs in enumerate(qs_of) if kannada(qs))
    if not parity:
        sys.exit("no Kannada pages found — not a bilingual KCET paper?")
    kpar = parity.most_common(1)[0][0]
    # Which side comes first in a pair: the twin of English page i is the Kannada page next to it
    # in the same sheet. Pick the neighbour that agrees more often.
    def agree(off):
        return sum(1 for i in range(len(pages)) if i % 2 != kpar and 0 <= i + off < len(pages)
                   and qs_of[i] and [q["n"] for q in qs_of[i]] == [q["n"] for q in qs_of[i + off]])
    off = 1 if agree(1) >= agree(-1) else -1

    confirmed, pending, flags = {}, [], []
    result = {}
    for i, (f, _) in enumerate(pages):
        if i % 2 == kpar or not qs_of[i]:
            continue
        mine = [q["n"] for q in qs_of[i]]
        twin = qs_of[i + off] if 0 <= i + off < len(pages) else []
        theirs = [q["n"] for q in twin]
        if mine == theirs:
            nums, ok = mine, True
        elif theirs and len(theirs) == len(mine):
            nums, ok = theirs, True
            print(f"{f.name}: {mine} -> {theirs} (from the Kannada twin)")
        else:
            nums, ok = mine, False
        result[i] = nums
        for n in nums:
            if ok:
                confirmed[n] = f.name
            else:
                pending.append((i, n))
    for i, n in pending:
        if n in confirmed:
            result[i] = [x if x != n else None for x in result[i]]
            flags.append(f"{pages[i][0].name}: Q{n} dropped (already on {confirmed[n]}; ghost page?)")
        else:
            flags.append(f"{pages[i][0].name}: Q{n} kept unconfirmed (no twin to compare)")
    have = Counter(n for nums in result.values() for n in nums if n)
    missing = [n for n in range(1, TOTAL + 1) if n not in have]
    dups = [n for n, c in have.items() if c > 1]
    print(f"Kannada side: {'odd' if kpar else 'even'} files, twin {'after' if off == 1 else 'before'}; "
          f"{len(have)} English questions, missing {missing}, duplicates {dups}")
    for x in flags:
        print("  CHECK", x)
    if apply:
        (work / "kannada").mkdir(exist_ok=True)
        for i, (f, data) in enumerate(pages):
            if i % 2 == kpar:
                f.rename(work / "kannada" / f.name)
            elif i in result:
                data["questions"] = [dict(q, n=n) for q, n in zip(qs_of[i], result[i]) if n]
                f.write_text(json.dumps(data, ensure_ascii=False, indent=1))
    else:
        print("(dry run)")


if __name__ == "__main__":
    main()
