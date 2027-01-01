"""Build a training corpus from open sources, with a manifest and attribution list. Needs internet (Kaggle).

    python build_corpus.py --out /kaggle/working/corpus

What is taken, and what is left out on purpose:
- Wikipedia (CC BY-SA 4.0): articles from the Nov 2023 dump, mostly English plus 15 major world languages. Every
  article is listed in ATTRIBUTION.tsv. Share-alike may reach the model: counsel must sign off first.
- Project Gutenberg (all languages, English first): only books whose every named author and translator died 71 or more years ago, so they are
  out of copyright in the UK, not just the US. Gutenberg's header, footer and name are removed, as its
  trademark terms require for reuse.
- archive.org: only texts uploaded before 30 Nov 2022 (before ChatGPT) that are marked public domain, CC0,
  CC BY or CC BY-SA. Uploaders sometimes mislabel, so these need a human check.
- Wayback Machine: only old copies of TriangleOS's own sites, saved as reference for staff writers. Not training
  text: other sites' pages belong to their owners, and TriangleOS's pages may be AI-generated.
- Open Library: not used. Its catalogue is CC0 but holds no text to learn from, and its lending scans are
  mostly in-copyright books.

The manifest is written with approved_by empty, so training refuses it until a person checks and signs it.
"""
from __future__ import annotations

import argparse
import csv
import datetime as dt
import gzip
import hashlib
import io
import json
import re
import sys
import time
import urllib.parse
import urllib.request
from pathlib import Path

UA = "TriangleOS-corpus/1.0 (hq@triangleos.com)"
WIKI_DUMP = "20231101"
WIKI_LANGS = {"en": 600, **{l: 40 for l in ("fr", "es", "de", "pt", "it", "nl", "ru", "pl", "tr", "ar", "hi", "zh", "ja", "ko", "id")}}  # MB each
AI_TELLS = re.compile(r"as an ai (language )?model|as a large language model|i hope this helps|certainly! here", re.I)
CC_OK = re.compile(r"creativecommons\.org/(publicdomain/(zero|mark)|licenses/by(-sa)?)/[\d.]+/?$", re.I)
OWN_SITES = ["triangleos.com"]


def get(url: str, tries: int = 3) -> bytes:
    for i in range(tries):
        try:
            with urllib.request.urlopen(urllib.request.Request(url, headers={"User-Agent": UA}), timeout=90) as r:
                return r.read()
        except Exception:
            if i == tries - 1:
                raise
            time.sleep(5 * (i + 1))
    return b""


def clean(text: str) -> str:
    text = text.replace("\r\n", "\n").replace("\r", "\n")
    text = re.sub(r"[ \t]+", " ", text)
    return re.sub(r"\n{3,}", "\n\n", text).strip()


# --- Gutenberg ----------------------------------------------------------------------------------

def death_years(authors: str) -> list[int | None]:
    """One entry per named person; None when no death year is given."""
    out = []
    for person in filter(None, (p.strip() for p in authors.split(";"))):
        if re.search(r"\bBCE?\b", person):
            out.append(0)  # died in antiquity
            continue
        m = re.search(r"(?:\d{3,4}\??|\?)\s*-\s*(\d{3,4})\??\s*(?:\[|$)", person)
        m = m or re.search(r"(?:^|,\s*)-\s*(\d{3,4})\??", person)  # "Homer, -750?" style
        out.append(int(m.group(1)) if m else None)
    return out


def uk_public_domain(authors: str, year: int) -> bool:
    years = death_years(authors)
    return bool(years) and all(y is not None and y <= year - 71 for y in years)


def strip_gutenberg(text: str) -> str | None:
    start = re.search(r"\*\*\*\s*START OF (THE|THIS) PROJECT GUTENBERG EBOOK[^\n]*\n", text, re.I)
    end = re.search(r"\*\*\*\s*END OF (THE|THIS) PROJECT GUTENBERG EBOOK", text, re.I)
    if not start or not end or end.start() <= start.end():
        return None
    body = text[start.end():end.start()]
    body = "\n".join(l for l in body.splitlines() if not re.search(r"gutenberg|pglaf", l, re.I))
    return clean(body)


def gutenberg(cap_mb: int, year: int, max_books: int, out, log) -> dict:
    cat = get("https://www.gutenberg.org/cache/epub/feeds/pg_catalog.csv").decode("utf-8")
    rows = [r for r in csv.DictReader(io.StringIO(cat))
            if r["Type"] == "Text" and uk_public_domain(r["Authors"], year)]
    rows.sort(key=lambda r: r["Language"] != "en")  # English first, then the rest
    log(f"gutenberg: {len(rows)} books out of copyright in the UK")
    n = size = 0
    for r in rows[:max_books]:
        try:
            body = strip_gutenberg(get(f"https://www.gutenberg.org/cache/epub/{r['Text#']}/pg{r['Text#']}.txt").decode("utf-8", "replace"))
        except Exception:
            continue
        time.sleep(2)  # Gutenberg asks for gentle, spaced downloads
        if not body or len(body) < 5000:
            continue
        out(body, "gutenberg", r["Title"], f"https://www.gutenberg.org/ebooks/{r['Text#']}", r["Authors"])
        n += 1; size += len(body)
        if size > cap_mb * 2**20:
            break
    return {"books": n, "bytes": size}


# --- Wikipedia ----------------------------------------------------------------------------------

def wikipedia(langs: dict, out, log) -> dict:
    from datasets import load_dataset
    got = {}
    for lang, cap in langs.items():
        size = n = 0
        for a in load_dataset("wikimedia/wikipedia", f"{WIKI_DUMP}.{lang}", split="train", streaming=True):
            text = clean(a["text"])
            if len(text) < 500:
                continue
            out(text, f"wikipedia-{lang}", a["title"], a["url"], "Wikipedia contributors")
            n += 1; size += len(text.encode())
            if size > cap * 2**20:
                break
        got[lang] = n
        log(f"wikipedia {lang}: {n} articles")
    return got


# --- archive.org ---------------------------------------------------------------------------------

def archive_org(cap_mb: int, max_items: int, out, log) -> dict:
    q = ("mediatype:texts AND addeddate:[1990-01-01 TO 2022-11-30] AND "
         "licenseurl:(*creativecommons.org/publicdomain* OR *creativecommons.org/licenses/by/* OR *creativecommons.org/licenses/by-sa/*)")
    url = "https://archive.org/advancedsearch.php?" + urllib.parse.urlencode(
        {"q": q, "fl[]": ["identifier", "title", "licenseurl", "creator"], "rows": max_items, "output": "json"}, doseq=True)
    docs = json.loads(get(url))["response"]["docs"]
    n = size = 0
    for d in docs:
        lic = d.get("licenseurl") or ""
        if not CC_OK.search(lic.strip()):
            continue  # NC, ND and other licences are left out
        try:
            text = clean(get(f"https://archive.org/download/{d['identifier']}/{d['identifier']}_djvu.txt").decode("utf-8", "replace"))
        except Exception:
            continue
        time.sleep(1)
        if len(text) < 3000:
            continue
        out(text, "archive.org", str(d.get("title", d["identifier"])), f"https://archive.org/details/{d['identifier']}",
            f"{d.get('creator', 'unknown')} ({lic})")
        n += 1; size += len(text)
        if size > cap_mb * 2**20:
            break
    log(f"archive.org: {n} texts")
    return {"texts": n}


# --- Wayback (reference only) -------------------------------------------------------------------

def wayback(dest: Path, log) -> int:
    dest.mkdir(parents=True, exist_ok=True)
    n = 0
    for site in OWN_SITES:
        cdx = "https://web.archive.org/cdx/search/cdx?" + urllib.parse.urlencode(
            {"url": site, "matchType": "domain", "output": "json", "filter": ["statuscode:200", "mimetype:text/html"],
             "collapse": "urlkey", "fl": "timestamp,original", "limit": 300}, doseq=True)
        for ts, original in json.loads(get(cdx) or b"[]")[1:]:
            try:
                html = get(f"https://web.archive.org/web/{ts}id_/{original}").decode("utf-8", "replace")
            except Exception:
                continue
            time.sleep(1)
            text = clean(re.sub(r"<[^>]+>", " ", re.sub(r"(?is)<(script|style).*?</\1>", " ", html)))
            name = re.sub(r"[^A-Za-z0-9.-]+", "_", f"{ts}_{original}")[:150]
            (dest / f"{name}.txt").write_text(f"{original}\nsaved {ts}\n\n{text}\n", encoding="utf-8")
            n += 1
    log(f"wayback: {n} old pages of {', '.join(OWN_SITES)} saved for reference")
    return n


# --- assembly -----------------------------------------------------------------------------------

class Writer:
    def __init__(self, out: Path):
        self.f = (out / "corpus.txt").open("w", encoding="utf-8")
        self.att = (out / "ATTRIBUTION.tsv").open("w", encoding="utf-8")
        self.att.write("source\ttitle\turl\tauthors or licence\n")
        self.seen: set[str] = set()
        self.dropped = {"duplicate": 0, "ai_wording": 0}

    def __call__(self, text, source, title, url, who):
        h = hashlib.sha256(text[:20000].encode()).hexdigest()
        if h in self.seen:
            self.dropped["duplicate"] += 1; return
        if AI_TELLS.search(text):
            self.dropped["ai_wording"] += 1; return
        self.seen.add(h)
        self.f.write(text + "\n\n")
        self.att.write("\t".join(str(x).replace("\t", " ").replace("\n", " ") for x in (source, title, url, who)) + "\n")

    def close(self):
        self.f.close(); self.att.close()


def manifest(out: Path, stats: dict, today: str) -> dict:
    sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
    from manifest import sha256_file
    return {
        "corpus_sha256": sha256_file(out / "corpus.txt"),
        "owner": "Finsec Associates Limited",
        "approved_by": "",  # a person fills this in after checking: training refuses it until then
        "approved_on": today,
        "built_by": "model/corpus/build_corpus.py",
        "stats": stats,
        "sources": [
            {"name": f"Wikipedia {WIKI_DUMP} dump ({', '.join(WIKI_LANGS)})", "rights_basis": "open_licence",
             "evidence": "CC BY-SA 4.0. Every article listed in ATTRIBUTION.tsv. Counsel to confirm share-alike does not reach the weights.",
             "contains_personal_data": True,
             "personal_data_basis": "Published encyclopaedia text about public figures; to be confirmed by counsel (UK GDPR legitimate interests)."},
            {"name": "Project Gutenberg texts by authors who died 71+ years ago", "rights_basis": "public_domain",
             "evidence": "Out of copyright in the UK (life + 70). Gutenberg name, header, footer and licence removed.",
             "contains_personal_data": False},
            {"name": "archive.org texts marked public domain, CC0, CC BY or CC BY-SA, added before 30 Nov 2022",
             "rights_basis": "open_licence", "evidence": "Licence per item in ATTRIBUTION.tsv. Uploader labels: check a sample.",
             "contains_personal_data": False},
        ],
    }


def main(argv=None):
    p = argparse.ArgumentParser()
    p.add_argument("--out", required=True)
    p.add_argument("--gutenberg-mb", type=int, default=400)
    p.add_argument("--gutenberg-books", type=int, default=1500)
    p.add_argument("--archive-mb", type=int, default=30)
    p.add_argument("--archive-items", type=int, default=300)
    p.add_argument("--skip", default="", help="comma list: wikipedia,gutenberg,archive,wayback")
    a = p.parse_args(argv)
    out = Path(a.out); out.mkdir(parents=True, exist_ok=True)
    today = dt.date.today()
    log = lambda s: print(s, flush=True)
    w, stats, skip = Writer(out), {}, set(a.skip.split(","))
    steps = [("wikipedia", lambda: wikipedia(WIKI_LANGS, w, log)),
             ("gutenberg", lambda: gutenberg(a.gutenberg_mb, today.year, a.gutenberg_books, w, log)),
             ("archive", lambda: archive_org(a.archive_mb, a.archive_items, w, log)),
             ("wayback", lambda: wayback(out / "reference-wayback", log))]
    for name, run in steps:
        if name in skip:
            continue
        try:
            stats[name] = run()
        except Exception as e:  # one source failing shouldn't lose the others
            stats[name] = f"failed: {type(e).__name__}: {e}"[:200]
            log(f"{name} failed: {e}")
    w.close()
    stats["dropped"] = w.dropped
    (out / "corpus-manifest.json").write_text(json.dumps(manifest(out, stats, today.isoformat()), indent=1))
    log(json.dumps(stats))


if __name__ == "__main__":
    main()
