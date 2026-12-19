"""Browser test of the whole loop. Needs: pip install playwright, and `npm start` running.
The two weather endpoints are stubbed, so it does not depend on the network."""
import json, pathlib, re, sys
from datetime import datetime, timedelta, timezone
from playwright.sync_api import sync_playwright, expect

URL = sys.argv[1] if len(sys.argv) > 1 else "http://localhost:8123/"
ex = json.loads((pathlib.Path(__file__).parent.parent / "data/example.json").read_text())
today = datetime.now(timezone.utc).date()  # the stubbed city is on UTC, and the page clock is fixed at 3 pm
start = today - timedelta(days=14)
days = [(start + timedelta(days=d)).isoformat() for d in range(30)]
forecast = {"utc_offset_seconds": 0, "hourly": {"time": [f"{d}T{h:02}:00" for d in days for h in range(24)], "apparent_temperature": ex["weather"]["feels"][:720]}}
cities = {"results": [{"name": "Testville", "admin1": "North", "country_code": "US", "latitude": 44.98, "longitude": -93.27}]}

with sync_playwright() as p:
    b = p.chromium.launch()
    ctx = b.new_context(viewport={"width": 1280, "height": 900}, locale="en-US", accept_downloads=True)
    page = ctx.new_page()
    errors, sent = [], []
    ctx.clock.set_fixed_time(f"{today}T15:00:00Z")
    page.on("pageerror", lambda e: errors.append(str(e)))
    page.on("request", lambda r: sent.append(r.url) if "open-meteo" in r.url else None)
    ctx.route(re.compile("geocoding-api"), lambda r: r.fulfill(json=cities, headers={"access-control-allow-origin": "*"}))
    ctx.route(re.compile("api.open-meteo.com/v1/forecast"), lambda r: r.fulfill(json=forecast, headers={"access-control-allow-origin": "*"}))
    page.goto(URL)

    # example: take the suggestion, step past it, log symptoms, undo
    page.click("#example")
    expect(page.locator("#headline")).to_contain_text("Pharmacy pickup: go Tuesday at 11")
    page.locator("[data-act=take]").first.click()
    expect(page.locator(".errand").first).to_contain_text("You are going")
    with page.expect_download() as d:
        page.locator("[data-act=ics]").first.click()
    assert "DTSTART:20261222T110000" in pathlib.Path(d.value.path()).read_text()
    page.click("#step"); page.click("#step")
    expect(page.locator("#ask")).to_contain_text("How did it go?")
    page.click("[data-log=tingle]")
    expect(page.locator("#ask")).to_contain_text("Your cold line moved")
    page.click("[data-log=undo]")
    page.click("[data-log=throat]")
    expect(page.locator("#urgent h2")).to_have_text("Call your care team now")
    page.click("[data-log=undo]")
    expect(page.locator("#urgent")).to_be_hidden()
    page.click("[data-log=breath]")
    expect(page.locator("#urgent h2")).to_have_text("Get emergency help now")
    page.click("[data-close]")
    assert page.evaluate("localStorage.getItem('warm-window-v1')") is None, "the example must not be saved"
    page.click("#leave")

    # own dates
    page.fill("#infusion", (today - timedelta(days=1)).isoformat())
    page.fill("#city", "Nowhere")
    page.click("#setup .main")
    expect(page.locator("#setupError")).to_contain_text("Choose your city")
    page.fill("#city", "Testville")
    page.locator("#cityList button", has_text="Testville").click()
    page.click("#setup .main")
    expect(page.locator("#app")).to_be_visible()
    page.fill("#ename", "<b>Post</b>")
    page.select_option("#eday", index=1)
    page.click("#add .main")
    expect(page.locator(".errand h3")).to_have_text("<b>Post</b>")
    page.click("#logOther"); page.select_option("#lday", index=0); page.select_option("#lhour", "22")
    page.locator("#ask [data-log=none]").click()
    expect(page.locator("#lerr")).to_be_visible()  # tonight at 10 pm has not happened yet
    page.select_option("#lday", index=1); page.select_option("#lhour", "12")
    page.locator("#ask [data-log=none]").click()
    expect(page.locator("#line")).to_contain_text("1 trip logged")
    page.locator(".mine summary").click(); page.click("[data-unlog='0']")
    expect(page.locator("#line")).to_contain_text("0 trips logged")
    page.reload()
    expect(page.locator(".errand h3")).to_have_text("<b>Post</b>")
    page.evaluate("window.print = () => {}"); page.click("#print")
    expect(page.locator("#sheet")).to_contain_text("Questions to ask")

    # what leaves the device
    assert all("infusion" not in u and "Post" not in u for u in sent), sent
    assert any("latitude=45&longitude=-93.3" in u for u in sent), sent
    # phone
    page.set_viewport_size({"width": 390, "height": 844})
    assert page.evaluate("document.documentElement.scrollWidth") <= 390
    assert not errors, errors
    b.close()
print("e2e: all steps passed")
