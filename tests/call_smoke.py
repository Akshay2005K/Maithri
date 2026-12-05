"""Run with Python Playwright and Chrome. Use a dedicated, voice-unlocked demo pair.
Set MAITHRI_URL and MAITHRI_{CALLER,RECIPIENT}_{EMAIL,PASSWORD,NAME}.
Names are the profile display names. Keep both demo accounts closed elsewhere.
"""
import os
import re
from playwright.sync_api import TimeoutError as BrowserTimeout
from playwright.sync_api import expect, sync_playwright


def presence(response):
    return response.url.endswith("/api/calls/presence") and response.status == 200


def sign_in(context, role):
    page = context.new_page()
    page.goto(os.environ["MAITHRI_URL"])
    page.get_by_placeholder("you@example.com").fill(os.environ[f"MAITHRI_{role}_EMAIL"])
    page.get_by_placeholder("At least 6 characters").fill(os.environ[f"MAITHRI_{role}_PASSWORD"])
    observed = {}

    def record(response):
        if "/auth/v1/token?" in response.url:
            observed["login"] = response.status
        elif response.url.endswith("/api/calls/presence"):
            observed["presence"] = response.status

    page.on("response", record)
    try:
        with page.expect_response(lambda r: r.url.endswith("/api/calls/presence")
                                  or ("/auth/v1/token?" in r.url and r.status >= 400)) as event:
            page.get_by_role("button", name="Sign in", exact=True).click()
    except BrowserTimeout:
        alerts = page.locator('form [role="alert"]:visible').all_text_contents()
        detail = " ".join(alerts) or (
            "Login succeeded but no presence response arrived. Check the deployed "
            "NEXT_PUBLIC_LIVEKIT_URL and the browser network log."
            if observed.get("login") == 200 else
            "No completed password login was observed. Check the form and network connection."
        )
        raise RuntimeError(f"{role}: {detail}") from None
    finally:
        page.remove_listener("response", record)
    response = event.value
    if not presence(response):
        try:
            body = response.json()
        except ValueError:
            body = {}
        detail = (body.get("message") or body.get("error_description") or body.get("msg")
                  or body.get("error_code") or body.get("code") or body.get("error"))
        step = "Sign-in" if "/auth/v1/token?" in response.url else "Online status"
        raise RuntimeError(f"{role}: {step} returned HTTP {response.status}. {detail or ''}")
    with page.expect_response(lambda r: r.url.endswith("/api/location")
                              and r.request.method == "POST") as location_event:
        page.get_by_role("button", name="Enable location", exact=True).click()
    location_response = location_event.value
    if not location_response.ok:
        try:
            detail = location_response.json().get("error", "")
        except ValueError:
            detail = location_response.status_text
        raise RuntimeError(
            f"{role}: Location verification returned HTTP {location_response.status}. {detail}"
        )
    return page


def run(browser):
    location_options = {
        "geolocation": {"latitude": 12.97, "longitude": 77.59},
        "permissions": ["geolocation"],
    }
    caller = sign_in(browser.new_context(**location_options), "CALLER")
    recipient_context = browser.new_context(**location_options)
    recipient = sign_in(recipient_context, "RECIPIENT")
    caller_name = os.environ["MAITHRI_CALLER_NAME"]
    recipient_name = os.environ["MAITHRI_RECIPIENT_NAME"]
    expect(recipient.get_by_role("heading", name="Today's curated picks")).to_be_visible()
    caller.get_by_role("button", name=re.compile(r"^Inbox")).click()
    card = caller.locator("article").filter(has_text=recipient_name)
    expect(card, f"Expected the seeded conversation with {recipient_name} in Inbox").to_be_visible()
    card.get_by_role("button", name="Open chat", exact=True).click()
    draft = caller.get_by_placeholder("Write at least four words...")
    draft.fill("Hello there friend")
    caller.get_by_role("button", name="Send message", exact=True).click()
    warning = caller.get_by_text(re.compile(r"^Write at least 4 words"))
    expect(warning).to_be_visible()
    draft.fill("Hello there my friend")
    expect(warning).to_be_hidden()
    draft.clear()
    voice = caller.get_by_role("button", name="Voice call", exact=True)
    # Conversation history loads after the chat controls appear.
    expect(caller.get_by_text(re.compile(r"^Level [23] \(")).first).to_be_attached(timeout=20000)
    try:
        with caller.expect_response(lambda r: r.url.endswith("/api/calls")) as started:
            voice.click()
    except BrowserTimeout:
        raise RuntimeError("CALLER: No call-start response after clicking Voice call.") from None
    response = started.value
    if not response.ok:
        try:
            reason = response.json().get("error", "")
        except ValueError:
            reason = response.status_text
        raise RuntimeError(f"CALLER: Call start returned HTTP {response.status}. {reason}")
    assert response.status == 201
    call_id = response.json()["call"]["id"]
    assert response.headers["location"] == f"/api/calls/{call_id}"
    prompt = recipient.get_by_role("region", name="Maithri call")
    expect(prompt).to_contain_text("Incoming voice call", timeout=20000)
    expect(prompt).to_contain_text(caller_name.split()[0])
    prompt.get_by_role("button", name="Decline").click()
    expect(prompt).to_be_hidden()
    expect(caller.get_by_text(f"{recipient_name.split()[0]} declined the call.", exact=True)).to_be_visible()
    url = recipient.url
    # Leave the app while keeping the browser session for the return visit.
    # The unload request returns 204, and Chrome may detach the page before
    # reporting its response. Either way, its last heartbeat expires after 35s.
    recipient.goto("about:blank")
    caller.wait_for_timeout(40000)
    with caller.expect_response(presence, timeout=20000):
        caller.bring_to_front()
    with caller.expect_response(lambda r: r.url.endswith("/api/calls")) as attempt:
        voice.click()
    assert attempt.value.status == 409
    assert "Both people need to be online" in attempt.value.json()["error"]
    with recipient.expect_response(presence) as reopened:
        recipient.goto(url)
    assert reopened.value.json()["call"] is None
    expect(recipient.get_by_role("region", name="Maithri call")).to_be_hidden()


if __name__ == "__main__":
    with sync_playwright() as playwright:
        channel = None if os.getenv("MAITHRI_PLAYWRIGHT_CHROMIUM") == "1" else "chrome"
        with playwright.chromium.launch(channel=channel) as browser:
            run(browser)
    print("Incoming call, decline and offline checks passed.")

