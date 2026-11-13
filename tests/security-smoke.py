#!/usr/bin/env python3
"""Isolated local security checks. Never point this script at production."""
import http.cookiejar
import json
import os
import re
import subprocess
import time
import urllib.error
import urllib.parse
import urllib.request
from pathlib import Path

ROOT = "http://127.0.0.1:8765"
assert os.environ.get("QUIZ_TEST_LOCAL_ONLY") == "1", "Refusing unsafe target"
ADMIN_PASSWORD = ""
def client():
    jar = http.cookiejar.CookieJar()
    return urllib.request.build_opener(urllib.request.HTTPCookieProcessor(jar))

def send(browser, path, obj=None, form=None):
    if obj is not None and form is not None:
        raise AssertionError("Only one body")
    headers = {"Origin": ROOT, "Referer": ROOT + "/"}
    data = None
    if obj is not None:
        data = json.dumps(obj,ensure_ascii=False).encode()
        headers["Content-Type"] = "application/json"
    elif form is not None:
        data = urllib.parse.urlencode(form).encode()
        headers["Content-Type"] = "application/x-www-form-urlencoded"
    req = urllib.request.Request(ROOT + path, data=data, headers=headers)
    try:
        with browser.open(req,timeout=15) as res:
            return res.status, res.read().decode("utf-8")
    except urllib.error.HTTPError as ex:
        return ex.code, ex.read().decode("utf-8")

def expect(status, target, message):
    assert status == target, f"{message}: HTTP {status} instead of {target}"

def read_state():
    raw = Path("data/private/state.php").read_text()
    return json.loads(raw.split("\n",1)[1])

# PHP server is started by the CI wrapper in the same isolated checkout.
for _ in range(20):
    try:
        status, _ = send(client(),"/")
        if status == 200:break
    except Exception: time.sleep(.25)
else: raise RuntimeError("Local server did not start")
anonymous = client()
status, body = send(anonymous,"/api.php?action=config")
expect(status,200,"Public config")
assert json.loads(body)["enabled"] is True
status, body = send(anonymous,"/api.php?action=leaderboard",obj={"records":{"60":999}})
assert 400 <= status < 500, f"Client tried to write leaderboard: HTTP {status}"
print("PASS leaderboard rejects writes")

alice=client()
status, body=send(alice,"/api.php?action=register",obj={"name":"AlphaTest","avatar":"🌙"})
expect(status,200,"Registration")
assert json.loads(body)["profile"]["name"]=="AlphaTest"
status, body=send(alice,"/api.php?action=start",obj={"timeMode":60})
expect(status,200,"Start")
payload=json.loads(body)
assert isinstance(payload["question"]["answers"],list)
assert "correct" not in payload["question"],"Answer leaked before submission"
assert "correctIndex" not in payload["question"]
status, body=send(alice,"/api.php?action=answer",obj={"session":payload["session"],"cursor":0,"answer":0})
expect(status,200,"Server answer")
assert isinstance(json.loads(body)["score"],int)
print("PASS registration, server scoring and key secrecy")

for n in range(3):
    status, body=send(alice,"/api.php?action=start",obj={"timeMode":60,"score":999999})
    expect(status,403,"Injected score rejected")
status, body=send(alice,"/api.php?action=profile")
expect(status,403,"Repeated tampering triggers temporary ban")
state=read_state()
pid=next(id for id,p in state["players"].items() if p["name"]=="AlphaTest")
assert state["bans"][pid]["auto"] is True
assert state["bans"][pid]["until"]>time.time()
print("PASS auto-ban after three confirmed score injection attempts")

beta=client()
status, body=send(beta,"/api.php?action=register",obj={"name":"BetaTest","avatar":"🕌"})
expect(status,200,"Normal user can still register")
status, body=send(beta,"/api.php?action=profile")
expect(status,200,"Normal player remains active")

result=subprocess.run(["php","scripts/setup-admin.php"],check=True,capture_output=True,text=True)
ADMIN_PASSWORD=result.stdout.strip().split("One-time generated password (save securely): ")[1]
admin=client()
status, body=send(admin,"/admin/reset.php")
expect(status,200,"Administrator login is available")
csrf=re.search(r'name="csrf" value="([^"]+)"',body)
assert csrf
status, body=send(admin,"/admin/reset.php",form=[("csrf",csrf.group(1)),("password",ADMIN_PASSWORD)])
expect(status,200,"Administrator login")
status, body=send(admin,"/admin/")
expect(status,200,"Authorized dashboard")
assert "Центр управления" in body
status, body=send(admin,"/admin/questions.php")
expect(status,200,"Question editor")
csrf=re.search(r'name="csrf" value="([^"]+)"',body)
assert csrf
new_question="Тестовый вопрос для CI: сколько дней в неделе?"
form=[("csrf",csrf.group(1)),("question",new_question)]
for a in ("Пять","Шесть","Семь","Восемь"):form.append(("answers[]",a))
form.append(("correct","2"))
status, body=send(admin,"/admin/questions.php",form=form)
expect(status,200,"Question created")
assert "Вопрос сохранён" in body
custom=Path("data/private/custom-questions.php").read_text()
assert new_question in custom
status,body=send(anonymous,"/data/private/custom-questions.php")
assert status in (403,404),"Private answer keys leaked"
print("PASS authenticated question creation and storage protection")

state=read_state()
beta_id=next(id for id,p in state["players"].items() if p["name"]=="BetaTest")
status,body=send(admin,"/admin/players.php")
expect(status,200,"Moderator screen")
csrf=re.search(r'name="csrf" value="([^"]+)"',body)
assert csrf
status,body=send(admin,"/admin/player.php?id="+beta_id)
expect(status,200,"Authenticated player editor")
csrf=re.search(r'name="csrf" value="([^"]+)"',body)
assert csrf
status,body=send(admin,"/admin/player.php",form=[("csrf",csrf.group(1)),("player",beta_id),("action","ban")])
expect(status,200,"Admin ban")
status,body=send(beta,"/api.php?action=profile")
expect(status,403,"Ban enforced")
csrf=re.search(r'name="csrf" value="([^"]+)"',body)
# The previous body is API JSON; revisit admin.
status,body=send(admin,"/admin/players.php")
csrf=re.search(r'name="csrf" value="([^"]+)"',body)
assert csrf
status,body=send(admin,"/admin/player.php",form=[("csrf",csrf.group(1)),("player",beta_id),("action","unban")])
expect(status,200,"Unban")
status,body=send(beta,"/api.php?action=profile")
expect(status,200,"Unban restored access")
print("PASS moderator ban/unban is enforced and reversible")
print("ALL security smoke tests passed")
