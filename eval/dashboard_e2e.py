"""Drives the real dashboard in Chrome like an operator. Needs server.py running on the demo clips.
usage: dashboard_e2e.py <screenshot dir>"""
import json, sys, time, urllib.request
from playwright.sync_api import sync_playwright
out, labels, results = sys.argv[1], json.load(open("data/wildtrack/labels.json")), []
def state(): return json.load(urllib.request.urlopen("http://127.0.0.1:8000/state"))
def check(name, ok, note=""): results.append(ok); print("PASS" if ok else "FAIL", name, note, flush=True)
def until(f, s):
    end = time.time() + s
    while time.time() < end:
        r = f(state())
        if r: return r
        time.sleep(.3)
with sync_playwright() as p:
    b = p.chromium.launch(channel="chrome"); pg = b.new_page(viewport={"width": 1500, "height": 950})
    errs = []; pg.on("pageerror", lambda e: errs.append(str(e)))
    pg.goto("http://127.0.0.1:8000"); pg.wait_for_selector("figure")
    pg.wait_for_function("[...document.querySelectorAll('.feed')].filter(i=>i.naturalWidth>0).length==4", timeout=40000)
    check("4 live views load", True); check("map drawn with 4 cameras", pg.locator("#map path").count() >= 4)
    until(lambda s: s["t"] >= 2, 30)
    t = state()["t"]; lab = labels[min(int(t * 2), 59)]
    # an operator marks someone clear: large box in C1, also seen in the other views
    def area(q): x = lab["C1"][q]; return (x[2]-x[0]) * (x[3]-x[1])
    who = max((q for q in lab["C1"] if sum(q in lab[c] for c in lab) >= 3), key=area)
    x1, y1, x2, y2 = lab["C1"][who]; r = pg.locator("#f-C1 .feed").bounding_box()
    pg.mouse.click(r["x"] + (x1+x2)/2/1920*r["width"], r["y"] + (y1+y2)/2/1080*r["height"])
    check("click on a person opens a case", bool(until(lambda s: s["cases"], 5)), f"t={t}s, person {who}")
    pg.wait_for_timeout(1500); pg.screenshot(path=f"{out}/1_marked.png")
    check("map shows where the person is", pg.locator("#map path.target").count() == 1)
    got = until(lambda s: s["cases"] and (s["cases"][0]["maybe"] or len(s["cases"][0]["trail"]) > 1), 60)
    c = state()["cases"][0]; check("mesh finds a match in another camera", bool(got), json.dumps({k: c[k] for k in ("trail", "maybe")}))
    pg.wait_for_timeout(1000); pg.screenshot(path=f"{out}/2_match.png")
    if len(c["trail"]) == 1:
        pg.get_by_role("button", name="Yes").first.click()
        check("Yes adds the sighting", bool(until(lambda s: len(s["cases"][0]["trail"]) > 1, 5)))
        pg.wait_for_timeout(1000)
    n = len(state()["cases"][0]["trail"]); bad = state()["cases"][0]["trail"][1]
    pg.screenshot(path=f"{out}/3_followed.png")
    pg.get_by_role("button", name="Wrong").first.click()
    check("Wrong rolls the case back", bool(until(lambda s: all(h["track"] != bad["track"] or h["cam"] != bad["cam"] for h in s["cases"][0]["trail"]), 5)), f"trail was {n}")
    pg.get_by_role("button", name="Close").first.click()
    check("Close ends the case", bool(until(lambda s: s["cases"][0]["status"] == "closed", 5)))
    acts = [json.loads(l)["action"] for l in open("demo/audit.log")]
    check("every action is in the audit log", {"open", "reject", "close"} <= set(acts), str(acts))
    check("no page errors", not errs, str(errs[:2])); b.close()
print(f"{sum(results)}/{len(results)} passed")
