"""JEE Main: turn NTA's ID-based answer key into a numbered key for one shift's paper.

  ~/ibuddie-ncert/.venv/bin/python scripts/pyq/jee_key.py PAPER.pdf KEY.pdf [KEY2.pdf …] > key.json

The paper's text layer lists, for each question, "Question Number : N Question Id : Q Question
Type : MCQ" followed by its four option IDs in order. The key lists (question ID, correct option
ID). Output: {"N": [position 1-4 of the correct option]} for MCQs only; numerical (SA) questions,
dropped ones and anything not found are left out."""
import json, re, sys
import pymupdf


def paper_ids(pdf):
    text = "".join(p.get_text() for p in pymupdf.open(pdf))
    out = {}
    for m in re.finditer(r"Question Number : (\d+) Question Id : (\d+) Question Type : (\w+)", text):
        n, qid, kind = int(m.group(1)), m.group(2), m.group(3)
        if n in out or kind != "MCQ":
            continue
        rest = text[m.end(): m.end() + 600]
        opts = re.findall(r"\b(\d{6,12})\.", re.split(r"\nQuestion Number : |^Question Number : ", rest)[0])
        if len(opts) == 4:
            out[n] = {"qid": qid, "options": opts}
    return out


def key_pairs(pdfs):
    pairs = {}
    for pdf in pdfs:
        text = "".join(p.get_text() for p in pymupdf.open(pdf))
        for a, b in re.findall(r"\b(\d{7,11})\s*\n\s*(\d{1,12})\b", text):
            pairs.setdefault(a, b)
    return pairs


if __name__ == "__main__":
    paper, *keys = sys.argv[1:]
    ids, pairs = paper_ids(paper), key_pairs(keys)
    out = {}
    for n, q in ids.items():
        correct = pairs.get(q["qid"])
        if correct in q["options"]:
            out[str(n)] = [q["options"].index(correct) + 1]
    print(json.dumps(dict(sorted(out.items(), key=lambda kv: int(kv[0])))))
    print(f"{len(ids)} MCQs, {len(out)} matched to the key", file=sys.stderr)
