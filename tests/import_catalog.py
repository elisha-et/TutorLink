"""From repository root: python3 tests/import_catalog.py [cached PDF]. Requires pdftotext."""
from collections import Counter, defaultdict
from hashlib import sha256
from pathlib import Path
import json
import re
import subprocess
import sys
import urllib.request

URL = "https://ous.howard.edu/sites/ous.howard.edu/files/2026-03/Howard__University_Undergraduate_Catalog_2025-2026.pdf"
DIGEST = "3d3850de4171570262e551db9c598c486d2147394794ac5b954f2d8501962c89"
# Degree requirements repeat headings with track-specific qualifiers.
# These spelling choices must exist verbatim in the same edition.
CHOICES = {
    "MATH 007": "Precalculus", "MATH 156": "Calculus I", "MATH 157": "Calculus II",
    "CHEM 003": "Gen Chemistry I", "CHEM 004": "Gen Chemistry II",
    "CHEM 141": "Organic Chemistry I", "CHEM 142": "Organic Chemistry II",
    "CHEM 005": "Gen Chem Lab I", "CHEM 006": "General Chem Lab II",
    "PHYS 013": "Physics for Sci & Eng I", "PHYS 014": "Physics for Sci & Eng II",
    "PHYS 023": "Physics for Sci & Eng I Lab", "PHYS 024": "Physics for Sci & Eng II Lab",
    "CSCI 100": "Introduction to Computer Science",
    "BIOL 101": "General Biology Lec/Lab", "BIOL 102": "General Biology II",
    "ECON 001": "Principles of Economics I", "ECON 002": "Principles of Economics II",
    "PSYC 050": "Intro to Psychology", "SOCI 001": "Introduction to Sociology",
    "ENGW 101": "Rhetoric, Inquiry & Crit Wrtg", "ENGW 102": "Expository Wrtg & Literacy Stu",
    "ENGW 103": "Persuasive Writing & Research", "ENGW 104": "Writing, Literacy & Discourse",
    "ENGW 105": "Reflective Writing Portfolio",
}
ALIASES = {"MATH 007": ["precalc"], "CSCI 100": ["intro cs", "cs 100"],
           "PSYC 050": ["intro psych"], "SOCI 001": ["intro sociology"]}
for prefix, numbers, terms in [
    ("MATH", [156,157,158], ["calc","calculus"]),
    ("CHEM", [3,4], ["gen chem","general chemistry","chemistry"]),
    ("CHEM", [141,142], ["orgo","organic chemistry","organic chem","ochem"]),
    ("PHYS", [13,14], ["physics for science and engineering","engineering physics"]),
    ("CSCI", [135,136], ["cs","computer science"]),
    ("BIOL", [101,102], ["bio","general biology","biology"]),
    ("ECON", [1,2], ["econ","economics","principles of economics"]),
]:
    for index, number in enumerate(numbers, 1):
        ALIASES[f"{prefix} {number:03}"] = [
            f"{term}{suffix}" for term in terms
            for suffix in ("", f" {index}", " " + ("I","II","III")[index-1])
        ]


def extract(text):
    plans, headings = text.split(" Courses\n\n Academic Reinforcement", 1)
    titles = {}
    for source in (plans, headings):
        candidates = defaultdict(Counter)
        for line in source.splitlines():
            match = re.fullmatch(r" *([A-Z]{3,5} [0-9]{3}) - ([^\t]{2,85})", line.rstrip())
            if not match:
                continue
            code, name = match.groups()
            if re.search(r"\b(?:or|with grade|minimum|credits?|required|choose|select)\b|[A-Z]{3,5} \d{3}|\s{3}|(?:,|&|-|/)$",name,re.I):
                continue
            if source is plans and ("(" in name or "BSCLS" in name):
                continue
            candidates[code][name.strip()] += 1
        for code, options in candidates.items():
            if len(options) == 1:
                titles[code] = next(iter(options))
    flat = " ".join(text.split())
    for code, name in CHOICES.items():
        if code + " - " + name not in flat:
            raise ValueError(code)
        titles[code] = name
    if len(titles) < 2000 or ALIASES.keys() - titles.keys():
        raise ValueError(ALIASES.keys() - titles.keys())
    return [dict(code=code, title=name, department=code.split()[0],
                 aliases=ALIASES.get(code, [])) for code,name in sorted(titles.items())]


if __name__ == "__main__":
    data = Path(sys.argv[1]).read_bytes() if len(sys.argv)>1 else urllib.request.urlopen(URL,timeout=60).read()
    if sha256(data).hexdigest() != DIGEST:
        raise ValueError("Catalog changed. Review sources before updating.")
    text = subprocess.check_output(["pdftotext","-layout","-","-"], input=data).decode()
    rows = extract(text)
    Path("api/courses.json").write_text("[\n"+",\n".join(json.dumps(r,ensure_ascii=False) for r in rows)+"\n]\n")
    print(len(rows), Counter(r["department"] for r in rows))
