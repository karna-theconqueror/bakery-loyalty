"""Generate the printable 'How to Get Every Token' setup guide PDF."""

import os
from reportlab.lib import colors
from reportlab.lib.enums import TA_LEFT
from reportlab.lib.pagesizes import A4
from reportlab.lib.styles import ParagraphStyle, getSampleStyleSheet
from reportlab.lib.units import mm
from reportlab.platypus import (
    BaseDocTemplate,
    Frame,
    KeepTogether,
    PageBreak,
    PageTemplate,
    Paragraph,
    Preformatted,
    Spacer,
    Table,
    TableStyle,
)

HERE = os.path.dirname(os.path.abspath(__file__))
OUTPUT = os.path.join(os.path.dirname(HERE), "How-to-Get-Every-Token.pdf")

CREAM = colors.HexColor("#FBF6EE")
SOFT = colors.HexColor("#F4EADE")
INK = colors.HexColor("#3B2418")
MUTED = colors.HexColor("#6E5748")
ACCENT = colors.HexColor("#B85C38")
BORDER = colors.HexColor("#E3D3C2")
CODE_BG = colors.HexColor("#F3EBE1")

styles = getSampleStyleSheet()
S = {
    "title": ParagraphStyle("t", parent=styles["Title"], fontName="Times-Bold", fontSize=24,
                            leading=28, textColor=INK, spaceAfter=4, alignment=TA_LEFT),
    "subtitle": ParagraphStyle("st", parent=styles["Normal"], fontName="Helvetica", fontSize=11,
                               leading=15, textColor=MUTED, spaceAfter=10),
    "h1": ParagraphStyle("h1", parent=styles["Heading1"], fontName="Times-Bold", fontSize=15,
                         leading=19, textColor=ACCENT, spaceBefore=14, spaceAfter=6),
    "h2": ParagraphStyle("h2", parent=styles["Heading2"], fontName="Helvetica-Bold", fontSize=11,
                         leading=15, textColor=INK, spaceBefore=9, spaceAfter=4),
    "body": ParagraphStyle("b", parent=styles["Normal"], fontName="Helvetica", fontSize=9.5,
                           leading=13.5, textColor=INK, spaceAfter=5),
    "small": ParagraphStyle("sm", parent=styles["Normal"], fontName="Helvetica", fontSize=8.3,
                            leading=11.5, textColor=MUTED, spaceAfter=4),
    "bullet": ParagraphStyle("bu", parent=styles["Normal"], fontName="Helvetica", fontSize=9.5,
                             leading=13.5, textColor=INK, leftIndent=12, bulletIndent=2, spaceAfter=3),
    "cell": ParagraphStyle("ce", parent=styles["Normal"], fontName="Helvetica", fontSize=8.2,
                           leading=11, textColor=INK),
    "cellb": ParagraphStyle("ceb", parent=styles["Normal"], fontName="Helvetica-Bold", fontSize=8.2,
                            leading=11, textColor=INK),
    "cellkey": ParagraphStyle("cek", parent=styles["Normal"], fontName="Courier", fontSize=7.4,
                              leading=10.5, textColor=INK),
    "code": ParagraphStyle("co", parent=styles["Code"], fontName="Courier", fontSize=8.2,
                           leading=11.5, textColor=INK, backColor=CODE_BG,
                           borderPadding=6, leftIndent=4, rightIndent=4, spaceBefore=3, spaceAfter=7),
    "note": ParagraphStyle("no", parent=styles["Normal"], fontName="Helvetica", fontSize=9,
                           leading=13, textColor=INK, backColor=SOFT, borderPadding=8,
                           leftIndent=2, rightIndent=2, spaceBefore=4, spaceAfter=8),
}


def P(text, style="body"):
    return Paragraph(text, S[style])


def bullets(items):
    out = []
    for item in items:
        if item.startswith("&nbsp;&nbsp;-"):
            out.append(Paragraph(f"&nbsp;&nbsp;&nbsp;&nbsp;{item}", S["bullet"]))
        else:
            out.append(Paragraph(f"&bull;&nbsp; {item}", S["bullet"]))
    return out


def code(text):
    return Preformatted(text, S["code"])


def note(text):
    return Paragraph(text, S["note"])


def section_header(canvas, doc):
    canvas.saveState()
    canvas.setFillColor(ACCENT)
    canvas.rect(0, A4[1] - 6 * mm, A4[0], 6 * mm, stroke=0, fill=1)
    canvas.setFillColor(MUTED)
    canvas.setFont("Helvetica", 8)
    canvas.drawString(18 * mm, 12 * mm, "Bakery Loyalty - WhatsApp Cloud API Setup Guide")
    canvas.drawRightString(A4[0] - 18 * mm, 12 * mm, f"Page {doc.page}")
    canvas.setStrokeColor(BORDER)
    canvas.line(18 * mm, 15 * mm, A4[0] - 18 * mm, 15 * mm)
    canvas.restoreState()


def table(rows, widths, key_col=False):
    data = [[P(c, "cellb" if i == 0 else ("cellkey" if key_col and j == 0 else "cell"))
             for j, c in enumerate(row)] for i, row in enumerate(rows)]
    t = Table(data, colWidths=widths, repeatRows=1, hAlign="LEFT")
    t.setStyle(TableStyle([
        ("BACKGROUND", (0, 0), (-1, 0), ACCENT),
        ("TEXTCOLOR", (0, 0), (-1, 0), colors.white),
        ("ROWBACKGROUNDS", (0, 1), (-1, -1), [colors.white, CREAM]),
        ("GRID", (0, 0), (-1, -1), 0.4, BORDER),
        ("VALIGN", (0, 0), (-1, -1), "TOP"),
        ("TOPPADDING", (0, 0), (-1, -1), 5),
        ("BOTTOMPADDING", (0, 0), (-1, -1), 5),
        ("LEFTPADDING", (0, 0), (-1, -1), 6),
        ("RIGHTPADDING", (0, 0), (-1, -1), 6),
    ]))
    # Header cells need white text (override cellb ink color).
    for cell in data[0]:
        cell.style = ParagraphStyle("wh", parent=S["cellb"], textColor=colors.white)
    return t


def build():
    doc = BaseDocTemplate(OUTPUT, pagesize=A4, leftMargin=18 * mm, rightMargin=18 * mm,
                          topMargin=16 * mm, bottomMargin=20 * mm,
                          title="How to Get Every Token - Bakery Loyalty", author="Bakery Loyalty")
    frame = Frame(doc.leftMargin, doc.bottomMargin, doc.width, doc.height, id="main")
    doc.addPageTemplates([PageTemplate(id="all", frames=[frame], onPage=section_header)])
    f = []

    # ---- Title & quick checklist ----
    f.append(P("How to Get Every Token &amp; Key", "title"))
    f.append(P("Bakery Loyalty - WhatsApp Business Cloud API + Live Form Setup (STEP-BY-STEP, Rs. 0 setup)", "subtitle"))
    f.append(note(
        "<b>Key idea:</b> The app already sends automatically. Only 4 Meta values are required to make "
        "a real WhatsApp message leave your PC: <b>WHATSAPP_ACCESS_TOKEN</b>, "
        "<b>WHATSAPP_PHONE_NUMBER_ID</b>, <b>WHATSAPP_APP_SECRET</b> and <b>WHATSAPP_VERIFY_TOKEN</b>. "
        "All Meta setup is free; Meta may bill business-initiated template messages beyond its free allowance."
    ))

    f.append(P("1. Complete checklist (every value in .env)", "h1"))
    f.append(table([
        ["Value in .env", "Where to get it", "Notes"],
        ["PUBLIC_BASE_URL", "ngrok free HTTPS URL or your domain", "Encoded in the printed QR; no trailing slash"],
        ["OWNER_PASSWORD_HASH", "Generated by npm run setup", "Scrypt hash of your dashboard password"],
        ["SESSION_SECRET", "Generated by npm run setup", "Signs owner session cookies"],
        ["CRON_SECRET", "Generated by npm run setup", "Protects POST /api/cron/daily"],
        ["WHATSAPP_VERIFY_TOKEN", "You choose any random string", "Must match Meta Webhook verify token"],
        ["WHATSAPP_ACCESS_TOKEN", "Meta: API Setup (quick) or System Users (long-lived)", "This is THE main token"],
        ["WHATSAPP_PHONE_NUMBER_ID", "Meta: WhatsApp -> API Setup", "From phone number, not WABA ID"],
        ["WHATSAPP_APP_SECRET", "Meta: App Settings -> Basic", "Used to verify webhook signatures"],
        ["WHATSAPP_TEMPLATE_* (4)", "Meta: Message Templates (approved names)", "welcome_message, birthday_offer, inactive_offer, we_miss_you"],
        ["WHATSAPP_API_VERSION", "Meta Graph API version", "v23.0 (current)"],
        ["WHATSAPP_SIMULATE", "Set to false when keys are ready", "true = log only, no real sends"],
        ["DEFAULT_COUNTRY_CODE", "You choose (digits only)", "e.g. 91 for India, 1 for US"],
        ["SHOP_TIMEZONE", "IANA name", "e.g. Asia/Kolkata"],
        ["COOKIE_SECURE", "true behind HTTPS", "false only on plain localhost"],
    ], [48 * mm, 58 * mm, 68 * mm], key_col=True))

    # ---- Step 0 ----
    f.append(PageBreak())
    f.append(P("2. Get a public HTTPS URL (needed for the live QR &amp; webhook)", "h1"))
    f.append(P("Your form runs on your PC at port 3000. Customers' phones cannot open localhost, so you must expose it via HTTPS.", "body"))
    f.append(P("Option A - ngrok free (Rs. 0, no card, fastest)", "h2"))
    f.extend(bullets([
        "Sign up at <b>https://dashboard.ngrok.com/signup</b> (email only, free).",
        "Copy your token from <b>https://dashboard.ngrok.com/get-started/your-authtoken</b>.",
        "In PowerShell, run: <font face='Courier'>ngrok config add-authtoken &lt;TOKEN&gt;</font>",
        "Then run: <font face='Courier'>ngrok http 3000</font>",
        "Copy the <b>https://xxxx.ngrok-free.app</b> URL -> that is your <b>PUBLIC_BASE_URL</b>.",
    ]))
    f.append(note(
        "<b>Free tier limits:</b> your PC must stay on, and the URL changes when ngrok restarts - update "
        "PUBLIC_BASE_URL and the Meta webhook callback each time. For a permanent 24/7 shop QR, use a "
        "small VPS + domain + Caddy (~EUR 4-5/month, see README.md section 8). Cloudflare quick tunnels "
        "were rate-limited (429) at the time of writing; ngrok free is the reliable zero-cost route."
    ))

    # ---- Step 1 & 2 ----
    f.append(P("3. Create the Meta app &amp; WhatsApp Business account", "h1"))
    f.extend(bullets([
        "Register as a developer if asked: open <b>https://developers.facebook.com/</b> and log in with Facebook.",
        "Click <b>My Apps</b> (top right) &rarr; <b>Create App</b> &rarr; choose <b>'Connect with customers through WhatsApp'</b> &rarr; Next.",
        "App name: <b>Sunrise Bakery WhatsApp</b> (any unique name; customers never see it). Select your Business portfolio or create one.",
        "Click <b>Create app</b>. You land on <b>Customize use case &rarr; Quickstart</b>.",
        "Click <b>Start using the API</b> &rarr; <b>API Setup</b>: connect a Messaging account (WhatsApp Business account) or create one.",
        "Add your business phone number and verify it by SMS/voice. If the number is on the WhatsApp Business app, choose <b>Migrate</b>.",
    ]))
    f.append(note(
        "<b>Broken link?</b> Meta redirects deep links such as <font face='Courier'>/apps</font> or "
        "<font face='Courier'>/latest/settings</font>. Always start at "
        "<b>https://developers.facebook.com/</b> or <b>https://business.facebook.com/</b> and click through the menu. "
        "Official guide: <b>https://developers.facebook.com/docs/whatsapp/cloud-api/get-started</b>"
    ))

    f.append(P("4. WHATSAPP_ACCESS_TOKEN - fast test token (2 minutes)", "h1"))
    f.extend(bullets([
        "In <b>WhatsApp &rarr; API Setup</b>, click <b>Generate access token</b> (temporary, expires quickly - fine for a first live test).",
        "Copy it into <b>.env</b> as <font face='Courier'>WHATSAPP_ACCESS_TOKEN=...</font>",
        "On the same page, copy <b>Phone Number ID</b> into <font face='Courier'>WHATSAPP_PHONE_NUMBER_ID=...</font>",
        "Under <b>To</b>, add <b>your own WhatsApp number</b> as a test recipient (free test messages).",
        "Set <font face='Courier'>WHATSAPP_TEMPLATE_WELCOME=hello_world</font> and "
        "<font face='Courier'>WHATSAPP_SIMULATE=false</font>, restart the app, and register with consent ticked "
        "-> a real 'Hello World' WhatsApp arrives on your phone.",
    ]))

    f.append(P("5. WHATSAPP_ACCESS_TOKEN - long-lived System User token (ongoing use)", "h1"))
    f.append(P("Open <b>https://business.facebook.com/</b> &rarr; log in &rarr; select your Business &rarr; <b>Business settings</b> (left menu) &rarr; <b>System Users</b>:", "body"))
    f.extend(bullets([
        "Click <b>Add+</b>, name it e.g. <b>Bakery Server</b>, role Admin/Employee, then <b>Create</b>.",
        "Select that system user &rarr; <b>Assign Assets</b>:",
        "&nbsp;&nbsp;- Your <b>App</b> &rarr; toggle <b>Manage app / Full control</b>.",
        "&nbsp;&nbsp;- Your <b>WhatsApp Business account</b> &rarr; toggle <b>Manage WhatsApp Business accounts / Full control</b>.",
        "&nbsp;&nbsp;- Also assign the <b>Messaging account</b> if shown.",
        "Click <b>Assign assets</b> &rarr; click <b>Generate token</b>.",
        "Token expiration: <b>60 days</b> (or non-expiring if offered). Tick all three permissions:",
        "&nbsp;&nbsp;- <font face='Courier'>business_management</font>",
        "&nbsp;&nbsp;- <font face='Courier'>whatsapp_business_messaging</font>",
        "&nbsp;&nbsp;- <font face='Courier'>whatsapp_business_management</font>",
        "Click <b>Generate token</b> and copy it immediately (shown only once) &rarr; <b>WHATSAPP_ACCESS_TOKEN</b>.",
    ]))
    f.append(note("If the token expires after 60 days, generate a new one in System Users and replace WHATSAPP_ACCESS_TOKEN in .env. The app reads .env on startup, so restart it."))

    # ---- Step 6 & 7 ----
    f.append(P("6. WHATSAPP_APP_SECRET", "h1"))
    f.extend(bullets([
        "Open <b>https://developers.facebook.com/</b> &rarr; <b>My Apps</b> &rarr; your app.",
        "<b>App Settings &rarr; Basic</b> &rarr; <b>App Secret</b> &rarr; click <b>Show</b> (confirm password if asked).",
        "Copy into <font face='Courier'>WHATSAPP_APP_SECRET=...</font>. Used only to verify incoming webhook signatures (HMAC-SHA256).",
    ]))

    f.append(P("7. WHATSAPP_VERIFY_TOKEN &amp; webhook (delivery status + STOP replies)", "h1"))
    f.append(P("You do NOT need the webhook to send messages - only to receive 'delivered'/'failed' updates and STOP opt-outs.", "body"))
    f.extend(bullets([
        "Choose any random string yourself, e.g. <font face='Courier'>bakery-verify-2026</font> &rarr; <b>WHATSAPP_VERIFY_TOKEN</b>.",
        "In Meta: <b>App Dashboard &rarr; WhatsApp &rarr; Configuration</b> &rarr; <b>Edit</b> callback URL:",
        "&nbsp;&nbsp;<font face='Courier'>https://YOUR-PUBLIC-HOST/webhook/whatsapp</font>",
        "Verify token: paste the <b>same</b> string &rarr; click <b>Verify and save</b>.",
        "<b>Manage webhook fields</b> &rarr; tick <b>messages</b> (covers statuses and inbound replies).",
        "Keep your ngrok/VPS tunnel running while saving so Meta can verify the GET challenge.",
    ]))

    f.append(P("8. Approved message templates (4 names)", "h1"))
    f.append(P("Business Manager &rarr; <b>Message Templates &rarr; Create Template</b> (English / en). Use these EXACT bodies so the app's parameters line up:", "body"))
    f.append(table([
        ["Template name (.env)", "Category", "Approved body text"],
        ["welcome_message", "Utility or Marketing", "Hi {{1}}, welcome to {{2}}! [party] {{3}}"],
        ["birthday_offer", "Marketing", "Happy Birthday {{1}}! [cake] {{2}} - {{3}} Love, {{4}}"],
        ["inactive_offer", "Marketing", "Hi {{1}}, we haven't seen you at {{2}} lately. {{3}} {{4}}"],
        ["we_miss_you", "Marketing", "Hi {{1}}, we miss you at {{2}}! {{3}}"],
    ], [38 * mm, 30 * mm, 106 * mm]))
    f.append(P("Note: [party] and [cake] above stand for the birthday/celebration emoji in Meta's template editor. You may include them or omit them, but keep the {{1}}, {{2}}, ... variable order identical.", "small"))
    f.append(code(
        "WHATSAPP_TEMPLATE_WELCOME=welcome_message\n"
        "WHATSAPP_TEMPLATE_BIRTHDAY=birthday_offer\n"
        "WHATSAPP_TEMPLATE_INACTIVE_10=inactive_offer\n"
        "WHATSAPP_TEMPLATE_INACTIVE_20=we_miss_you"
    ))
    f.append(note(
        "Meta approves the fixed wording; your dashboard edits the variable values (message text, offer details, day thresholds). "
        "For an instant first test before approval, use <b>WHATSAPP_TEMPLATE_WELCOME=hello_world</b> (Meta's pre-approved test template, no variables)."
    ))

    f.append(P("9. Local secrets generated automatically (no manual work)", "h1"))
    f.append(code(
        "cd C:\\Users\\HANMANTH\\bakery-loyalty\n"
        "npm run setup     # creates .env with:\n"
        "                  # OWNER_PASSWORD_HASH (scrypt hash)\n"
        "                  # SESSION_SECRET, CRON_SECRET, WHATSAPP_VERIFY_TOKEN"
    ))
    f.append(P("Owner dashboard password is asked during setup (min 8 characters). Default country code and shop time zone are also asked.", "body"))

    f.append(P("10. Final .env &amp; restart", "h1"))
    f.append(code(
        "PORT=3000\n"
        "PUBLIC_BASE_URL=https://xxxx.ngrok-free.app\n"
        "OWNER_PASSWORD_HASH=scrypt$...\n"
        "SESSION_SECRET=...\n"
        "CRON_SECRET=...\n"
        "DEFAULT_COUNTRY_CODE=91\n"
        "SHOP_TIMEZONE=Asia/Kolkata\n"
        "COOKIE_SECURE=true\n"
        "WHATSAPP_SIMULATE=false\n"
        "WHATSAPP_API_VERSION=v23.0\n"
        "WHATSAPP_ACCESS_TOKEN=EAA...\n"
        "WHATSAPP_PHONE_NUMBER_ID=123456789...\n"
        "WHATSAPP_APP_SECRET=...\n"
        "WHATSAPP_VERIFY_TOKEN=bakery-verify-2026\n"
        "WHATSAPP_TEMPLATE_WELCOME=hello_world   # switch to welcome_message once approved"
    ))
    f.append(code(
        "# Stop the old server, then:\n"
        "npm start\n"
        "npm run qr        # regenerates data/qr-counter.png with your live HTTPS URL"
    ))

    f.append(P("11. Troubleshooting", "h1"))
    f.append(table([
        ["Symptom", "Fix"],
        ["Message logged as 'simulated'", "WHATSAPP_SIMULATE is true or token/phone ID blank in .env; restart app"],
        ["Link says page removed / broken", "Start from developers.facebook.com or business.facebook.com homepage; Meta deep links redirect"],
        ["Webhook verification fails", "Verify token must match WHATSAPP_VERIFY_TOKEN exactly; tunnel must be running"],
        ["'delivered' never appears", "Tick 'messages' webhook field, set WHATSAPP_APP_SECRET, keep tunnel alive"],
        ["Error 131026 / 131049", "Number blocked or not opted in; app auto-marks customer as STOP"],
        ["Template error on send", "Template not approved, wrong name, or wrong {{1}} variable count"],
        ["ngrok URL changed", "Update PUBLIC_BASE_URL in .env + Meta callback URL, restart, run npm run qr"],
    ], [55 * mm, 119 * mm]))

    f.append(Spacer(1, 6))
    f.append(P("Costs: Meta app, token, templates, ngrok free and running on your own PC = Rs. 0. "
               "Meta may charge for business-initiated template messages beyond its free allowance; "
               "set a monthly spend cap in Business Manager -> Billing before messaging all customers.", "small"))

    doc.build(f)
    print(f"PDF written to {OUTPUT}")


if __name__ == "__main__":
    build()
