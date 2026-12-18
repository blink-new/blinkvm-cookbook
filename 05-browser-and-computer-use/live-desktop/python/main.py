# /// script
# requires-python = ">=3.10"
# dependencies = ["blinkvm==1.0.6", "httpx==0.29.0", "websockets==17.4"]
# ///
import re
import sys
from urllib.parse import parse_qsl, urlencode, urlsplit, urlunsplit

import httpx
from blinkvm import Sandbox
from websockets.sync.client import connect

note = """This Linux desktop runs in a BlinkVM sandbox.

Click and type here: noVNC sends your mouse and keyboard.
An agent driving it with xdotool shows up here live.
"""

# Xfce, xdotool, x11vnc and noVNC come with the template; it deletes itself after 5 minutes even if this program crashes.
with Sandbox.create("desktop", timeout=300) as sbx:
    print(f"Sandbox {sbx.sandbox_id} is ready")

    def start(cmd):
        sbx.commands.run(cmd, background=True, envs={"DISPLAY": ":0"})

    def wait_for(check):
        sbx.commands.run(f"until {check}; do sleep 0.2; done", timeout=60)

    start("Xvfb :0 -screen 0 1280x800x24 -nolisten tcp")
    wait_for("xdpyinfo -display :0 > /dev/null 2>&1")
    start("startxfce4")
    wait_for("pgrep -x xfdesktop > /dev/null")
    sbx.files.write("/home/user/Desktop/hello.txt", note)
    start("mousepad /home/user/Desktop/hello.txt")

    # x11vnc shares the screen; noVNC turns it into a web page with a WebSocket on port 6080.
    start("x11vnc -display :0 -forever -shared -nopw -rfbport 5900")
    start("/opt/noVNC/utils/novnc_proxy --vnc localhost:5900 --listen 6080 --web /opt/noVNC")
    wait_for("curl -sf http://localhost:6080/vnc.html > /dev/null")
    print("Xfce runs on a 1280x800 screen, streamed by noVNC on port 6080")

    # A signed URL for port 6080 only; autoconnect opens the desktop as soon as the page loads.
    u = urlsplit(sbx.ports.preview_url(6080))
    query = urlencode([*parse_qsl(u.query), ("autoconnect", "true"), ("resize", "scale")])
    url = urlunsplit((u.scheme, u.netloc, "/vnc.html", query, ""))

    res = httpx.get(url, timeout=30)
    title = re.search(r"<title>(.*?)</title>", res.text)
    print(f'The preview URL serves noVNC: HTTP {res.status_code}, page title "{title and title[1]}"')

    # The page alone does not prove the stream works, so open noVNC's WebSocket through the same signed link and read
    # the VNC server's greeting. Errors never include the link, since it opens the desktop for anyone who has it.
    try:
        with connect(urlunsplit(("wss", u.netloc, "/websockify", u.query, "")), subprotocols=["binary"], open_timeout=15) as ws:
            greeting = ws.recv(timeout=15)
    except Exception as e:
        raise SystemExit(f"VNC handshake failed: {type(e).__name__}") from None
    if not isinstance(greeting, bytes) or not re.fullmatch(rb"RFB \d{3}\.\d{3}\n", greeting):
        raise SystemExit("VNC handshake failed: the server did not send an RFB greeting")
    print(f"VNC handshake: {greeting.decode().strip()}")
    # The link works for anyone who has it until it expires, so it is printed only to a terminal, never to logs.
    if sys.stdin.isatty() and sys.stdout.isatty():
        print(f"Open the desktop in your browser:\n{url}")
        input("The desktop deletes itself after 5 minutes; press Enter to delete it now ")
    else:
        print(f"noVNC is served at https://{u.netloc}/vnc.html; run this in a terminal to get the signed link")
print("Sandbox deleted")
