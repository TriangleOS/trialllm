import json
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[2] / "model" / "corpus"))
import build_corpus as bc  # noqa: E402
from manifest import ManifestError, load_and_check  # noqa: E402


def test_uk_public_domain_needs_every_person_dead_71_years():
    assert bc.uk_public_domain("Austen, Jane, 1775-1817", 2027)
    assert bc.uk_public_domain("Tolstoy, Leo, graf, 1828-1910; Maude, Louise, 1855-1939 [Translator]", 2027)
    assert not bc.uk_public_domain("Tolstoy, Leo, 1828-1910; Smith, Ann, 1920-1990 [Translator]", 2027)
    assert bc.uk_public_domain("Orwell, George, 1903-1950", 2027)
    assert not bc.uk_public_domain("Someone, 1900-1960", 2027)
    assert not bc.uk_public_domain("Anonymous", 2027) and not bc.uk_public_domain("", 2027)
    assert not bc.uk_public_domain("Smith, John, 1880-", 2027)
    assert bc.uk_public_domain("Homer, 751? BCE-651? BCE", 2027)


def test_gutenberg_header_footer_and_name_removed():
    raw = ("The Project Gutenberg eBook of X\nheader\n*** START OF THE PROJECT GUTENBERG EBOOK X ***\n"
           "Chapter 1\nIt was a dark night.\nThis edition by Project Gutenberg volunteers.\n"
           "*** END OF THE PROJECT GUTENBERG EBOOK X ***\nlicence")
    assert bc.strip_gutenberg(raw) == "Chapter 1\nIt was a dark night."
    assert bc.strip_gutenberg("no markers") is None


def test_archive_licences():
    ok = ["https://creativecommons.org/publicdomain/zero/1.0/", "http://creativecommons.org/licenses/by-sa/4.0/",
          "https://creativecommons.org/publicdomain/mark/1.0/"]
    bad = ["http://creativecommons.org/licenses/by-nc/4.0/", "http://creativecommons.org/licenses/by-nd/3.0/", ""]
    assert all(bc.CC_OK.search(u) for u in ok) and not any(bc.CC_OK.search(u) for u in bad)


def test_writer_manifest_and_gate(tmp_path, monkeypatch):
    w = bc.Writer(tmp_path)
    w("Some text. " * 60, "gutenberg", "T", "u", "a")
    w("Some text. " * 60, "gutenberg", "T", "u", "a")
    w("As an AI language model I " * 30, "archive.org", "T2", "u2", "b")
    w.close()
    assert w.dropped == {"duplicate": 1, "ai_wording": 1}
    assert len((tmp_path / "ATTRIBUTION.tsv").read_text().splitlines()) == 2
    m = bc.manifest(tmp_path, {}, "2027-01-01")
    (tmp_path / "m.json").write_text(json.dumps(m))
    try:
        load_and_check(tmp_path / "m.json", tmp_path / "corpus.txt")
        raise AssertionError("an unsigned manifest must be refused")
    except ManifestError as e:
        assert "approved_by" in str(e)
    m["approved_by"] = "Fabian Jean-Baptiste"
    (tmp_path / "m.json").write_text(json.dumps(m))
    assert load_and_check(tmp_path / "m.json", tmp_path / "corpus.txt")["owner"] == "Finsec Associates Limited"
