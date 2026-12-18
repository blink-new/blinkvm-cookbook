# Runs inside the sandbox: a sign-up form on port 8000 that saves each submission to /home/user/submission.json.
import html
import json
from http.server import BaseHTTPRequestHandler, HTTPServer
from urllib.parse import parse_qs

STYLE = """
body { margin: 0; font: 20px/1.4 sans-serif; background: #eef1f5; color: #1c2430; }
.card { position: absolute; left: 192px; top: 40px; width: 560px; padding: 32px 48px; background: #fff;
        border-radius: 16px; box-shadow: 0 2px 12px #0002; }
h1 { margin: 0 0 24px; font-size: 32px; }
label { display: block; margin: 16px 0 6px; font-weight: bold; }
input[type=text], input[type=email] { box-sizing: border-box; width: 100%; height: 52px; padding: 0 14px;
        font-size: 22px; border: 2px solid #9aa5b4; border-radius: 8px; }
.plans { display: flex; gap: 16px; }
.plans label { flex: 1; margin: 0; padding: 12px; font-weight: normal; border: 2px solid #9aa5b4; border-radius: 8px; }
button { margin-top: 28px; width: 100%; height: 60px; font-size: 24px; font-weight: bold; color: #fff;
         background: #2563eb; border: 0; border-radius: 10px; }
"""
FORM = f"""<!doctype html><title>Sign up</title><style>{STYLE}</style>
<form class="card" method="post">
  <h1>Join the beta</h1>
  <label for="name">Full name</label><input id="name" name="name" type="text">
  <label for="email">Email</label><input id="email" name="email" type="email">
  <label>Plan</label>
  <div class="plans">
    <label><input type="radio" name="plan" value="Hobby"> Hobby</label>
    <label><input type="radio" name="plan" value="Pro"> Pro</label>
    <label><input type="radio" name="plan" value="Team"> Team</label>
  </div>
  <button type="submit">Sign up</button>
</form>"""
THANKS = """<!doctype html><title>Thanks</title><style>{style}</style>
<div class="card"><h1>Thanks, {name}!</h1><p>We saved your sign-up for the {plan} plan and will write to {email}.</p></div>"""


class Form(BaseHTTPRequestHandler):
    def do_GET(self):
        self.send(FORM)

    def do_POST(self):
        body = self.rfile.read(int(self.headers["Content-Length"])).decode()
        data = {key: values[0] for key, values in parse_qs(body).items()}
        with open("/home/user/submission.json", "w") as f:
            json.dump(data, f)
        safe = {key: html.escape(data.get(key, "")) for key in ("name", "email", "plan")}
        self.send(THANKS.format(style=STYLE, **safe))

    def send(self, page):
        self.send_response(200)
        self.send_header("Content-Type", "text/html; charset=utf-8")
        self.end_headers()
        self.wfile.write(page.encode())


HTTPServer(("127.0.0.1", 8000), Form).serve_forever()
