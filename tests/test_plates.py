import numpy as np
import pytest

from guardrails import plates as P


def post_of(text, conf=0.97, alt=None, length=None):
    """Synthetic slot posteriors: `text` at `conf`, rest spread (or on `alt` {slot: char})."""
    p = np.full((P.SLOTS, P.NC + 1), 1e-4)
    for i in range(P.SLOTS):
        if i < len(text):
            c = P.CHARS.index(text[i]); rest = (1 - conf)
            p[i] = rest / P.NC; p[i, P.PAD] = 1e-4; p[i, c] = conf
            if alt and i in alt:
                p[i, P.CHARS.index(alt[i])] = rest * 0.7
        else:
            p[i, P.PAD] = conf if text else 1.0
    return p / p.sum(-1, keepdims=True)


def read_of(text, conf=0.97, h=40, **kw):
    pr = post_of(text, conf, **kw)
    t, cc, c = P.decode(pr)
    return P.PlateRead(t, c, (0, 0, 100, h), pr, 0.9, h, cc)


def vote(*texts, conf=0.97, h=40):
    v = P.PlateVote()
    for t in texts:
        v.add(read_of(t, conf, h))
    return v.result()


def test_format_prior():
    assert P.format_prior("MH12AB1234") == P.PRIOR_FULL
    assert P.format_prior("22BH1234AA") == P.PRIOR_FULL
    assert P.format_prior("ZZ12AB1234") == P.PRIOR_SHAPE
    assert P.format_prior("HELLO") == 0.0


def test_prior_only_breaks_ties_not_confident_chars():
    # confident wrong-looking char must survive even though a "valid" plate is one char away
    pr = post_of("MH12AB1234", 0.97)
    pr[4, P.CHARS.index("8")] = 0.97; pr[4, P.CHARS.index("A")] = 0.01
    pr /= pr.sum(-1, keepdims=True)
    assert P.decode(pr)[0][4] == "8"
    # genuine near-tie: prior prefers the valid layout
    pr = post_of("MH12AB1234", 0.5, alt={5: "8"})
    pr[5, P.CHARS.index("B")] = 0.40; pr[5, P.CHARS.index("8")] = 0.42
    pr /= pr.sum(-1, keepdims=True)
    assert P.decode(pr)[0] == "MH12AB1234"


def test_vote_fixes_single_noisy_read():
    good, bad = read_of("MH12AB1234"), read_of("MH12AB1284", conf=0.55)
    v = P.PlateVote()
    for r in (good, good, bad, good):
        v.add(r)
    assert v.result().text == "MH12AB1234"
    assert P.PlateVote().result() is None


def test_vote_does_not_blow_up_confidence_on_correlated_reads():
    one, ten = vote("MH12AB1234"), vote(*["MH12AB1234"] * 10)
    assert ten.conf >= one.conf and ten.conf <= 1.0


def test_match_same_vs_different():
    a = vote("MH12AB1234")
    assert P.match(a, vote("MH12AB1234")) > 20
    assert P.match(a, vote("KA03CD9876")) < -10
    assert P.match(None, a) == 0.0


def test_match_single_char_difference_is_much_weaker_than_identical():
    a = vote("MH12AB1234")
    same, near = P.match(a, vote("MH12AB1234")), P.match(a, vote("MH12AB1284"))
    assert near < same - 5


def test_match_tolerates_confusions():
    a = vote("MH12AB1234", conf=0.9)
    conf_pairs = [("MH12A81234", "B8"), ("MH12AB1Z34", "2Z"), ("MH12AB1234", "")]
    assert P.match(a, vote("MH12A81234", conf=0.6)) > 0
    # confusable substitution beats a non-confusable one
    assert P.match(a, vote("MH12A81234", conf=0.9)) > P.match(a, vote("MH12AX1234", conf=0.9))


def test_blurry_agreement_is_weak_evidence():
    sharp = P.match(vote("MH12AB1234", conf=0.97), vote("MH12AB1234", conf=0.97))
    blurry = P.match(vote("MH12AB1234", conf=0.25, h=14), vote("MH12AB1234", conf=0.25, h=14))
    assert 0 < blurry < sharp / 2


def test_partial_read_matches_overlap():
    full = vote("MH12AB1234")
    part = vote("AB1234")
    other = vote("CD9876")
    assert P.match(full, part) > 5
    assert P.match(full, part) > P.match(full, other) + 10
    assert P.match(full, vote("MH12AB1234")) > P.match(full, part)


def test_missing_internal_char_still_positive():
    assert P.match(vote("MH12AB1234"), vote("MH12AB134")) > 0


def test_reader_rejects_blank_and_tiny():
    pytest.importorskip("onnxruntime")
    if not (P.DET_PATH.exists() and P.OCR_PATH.exists()):
        pytest.skip("plate weights missing")
    r = P.PlateReader()
    assert r.read(np.full((120, 200, 3), 128, np.uint8)) is None
    assert r.read(np.zeros((4, 4, 3), np.uint8)) is None
