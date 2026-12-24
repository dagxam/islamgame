#!/usr/bin/env python3
"""Never touches production: isolated account migration/sync integration tests."""
import http.cookiejar,json,os,time,urllib.request,urllib.error,hashlib,fcntl
from pathlib import Path
assert os.environ.get("QUIZ_TEST_LOCAL_ONLY")=="1"
ROOT="http://127.0.0.1:8765"
def new_device():
    return urllib.request.build_opener(urllib.request.HTTPCookieProcessor(http.cookiejar.CookieJar()))
def send(device,action,data=None):
    headers={"Origin":ROOT,"Referer":ROOT+"/"}
    body=None
    if data is not None:
        body=json.dumps(data,ensure_ascii=False).encode()
        headers["Content-Type"]="application/json"
    req=urllib.request.Request(ROOT+"/api.php?action="+action,data=body,headers=headers)
    try:
        with device.open(req,timeout=10) as r:return r.status,json.loads(r.read().decode())
    except urllib.error.HTTPError as error:
        return error.code,json.loads(error.read().decode())
def ok(cond,desc):
    if not cond:raise AssertionError(desc)
for _ in range(20):
    try:
        if send(new_device(),"config")[0]==200:break
    except Exception:time.sleep(.2)
else:raise AssertionError("Local game API did not start")
a=new_device()
s,registered=send(a,"register",{"name":"AccountTest","avatar":"🌙"})
ok(s==200,"Initial guest registration")
s,profile=send(a,"profile")
ok(s==200 and not profile["profile"]["linked"],"Existing guest profile must work without password")
s,started=send(a,"start",{"timeMode":60})
ok(s==200,"Guest may play")
sid=started["session"]
# Finish a genuine server session; do not fabricate a score from client.
guard="<?php http_response_code(404); exit; ?>\n"
path=Path("data/private/state.php")
state=json.loads(path.read_text()[len(guard):])
pid=next(k for k,v in state["players"].items() if v["name"]=="AccountTest")
state["sessions"][sid]["expires"]=time.time()-1
path.write_text(guard+json.dumps(state,ensure_ascii=False))
s,finished=send(a,"status",{"session":sid})
ok(s==200 and finished["finished"],"Guest game finished")
state=json.loads(path.read_text()[len(guard):])
ok(pid not in state["leaderboard"],"Guest must never be ranked")
s,board=send(a,"leaderboard")
ok(s==200 and not any(p["name"]=="AccountTest" for p in board),"Guest leaked into public Hall of Fame")
prior_games=0
print("PASS guest round completed, Hall of Fame remains private")
username="account_test_2026"
password="correct-horse-battery-quiz-2026"
s,linked=send(a,"account_link",{"username":username,"password":password})
ok(s==200 and linked["profile"]["linked"],"Cannot link existing anonymous player")
s,existing=send(a,"profile")
ok(s==200 and existing["profile"]["username"]==username,"Binding missing on original device")
s,renamed=send(a,"account_profile",{"name":"AccountRenamed","avatar":"🌟"})
ok(s==200 and renamed["profile"]["linked"],"Linked player cannot change name/icon")
s,existing=send(a,"profile")
ok(s==200 and existing["profile"]["name"]=="AccountRenamed","Rename not persisted")
s,duplicate=send(a,"account_link",{"username":"other_name","password":password})
ok(s==409,"Already linked account could be overwritten")
state=json.loads(path.read_text()[len(guard):])
ok(pid in state["players"] and pid not in state["leaderboard"],"Account binding fabricated an earlier guest score")
s,started=send(a,"start",{"timeMode":60})
ok(s==200,"Linked account can start")
state=json.loads(path.read_text()[len(guard):])
state["sessions"][started["session"]]["expires"]=time.time()-1
path.write_text(guard+json.dumps(state,ensure_ascii=False))
s,result=send(a,"status",{"session":started["session"]})
ok(s==200 and result["finished"],"Linked account round completed")
state=json.loads(path.read_text()[len(guard):])
prior_games=state["leaderboard"][pid]["games"]
ok(prior_games==1,"Linked score not ranked")
ok("passwordHash" in state["players"][pid] and "password" not in state["players"][pid],"Plaintext password stored")
print("PASS existing profile linked without losing player identity or ranking")
b=new_device()
s,wanted=send(b,"account_login",{"username":username,"password":"incorrect-password-xyz"})
ok(s==401,"Wrong password should be rejected")
s,wanted=send(b,"profile")
ok(s==200 and wanted["profile"] is None,"Wrong-password request must not authenticate")
s,logged=send(b,"account_login",{"username":username,"password":password})
ok(s==200 and logged["profile"]["name"]=="AccountRenamed","Second-device login failed")
s,pb=send(b,"profile")
ok(s==200 and pb["profile"]["linked"] and pb["profile"]["avatar"]=="🌟","Second device did not recover profile")
s,pa=send(a,"profile")
ok(s==200 and pa["profile"]["username"]==username,"Second device invalidated original device")
state=json.loads(path.read_text()[len(guard):])
ok(state["leaderboard"][pid]["games"]==prior_games,"Login altered ranking")
print("PASS two-device sign in preserves both sessions and existing records")
s,logout=send(b,"account_logout",{})
ok(s==200 and logout["ok"],"Logout failed")
s,pa=send(a,"profile")
ok(s==200 and pa["profile"]["name"]=="AccountRenamed","Logging out second device revoked first")
s,pb=send(b,"profile")
ok(s==200 and pb["profile"] is None,"Logout did not revoke current cookie")
print("PASS per-device logout without deleting player")
c=new_device()
s,p=send(c,"register",{"name":"NewGuest","avatar":"📿"})
ok(s==200,"New guest registration")
s,p=send(c,"account_link",{"username":username,"password":"another-super-long-password"})
ok(s==409,"Duplicate username was accepted")
s,p=send(c,"profile")
ok(s==200 and p["profile"]["name"]=="NewGuest","Account conflict damaged guest profile")
print("PASS username uniqueness and no accidental profile merge")
# Six-character passwords and copycat usernames are checked on the server.
d=new_device()
s,p=send(d,"register_account",{"name":"ShortPass5","avatar":"🌙","username":"shortpass_test","password":"ab123"})
ok(s==422,"Five-character password was allowed")
s,p=send(d,"register_account",{"name":"EmojiShort","avatar":"🌙","username":"emoji_short_test","password":"🙃🙃"})
ok(s==422,"Two emoji incorrectly counted as six characters")
s,p=send(d,"register_account",{"name":"SecureSix","avatar":"🌙","username":"secure_six_test","password":"ab7!Cd"})
ok(s==200 and p["profile"]["linked"],"Six-character registration failed")
s,p=send(new_device(),"account_login",{"username":"secure_six_test","password":"ab7!Cd"})
ok(s==200,"Six-character password could not authenticate")
s,p=send(new_device(),"register_account",{"name":"CopycatUser","avatar":"🌙","username":"secure_s1x_test","password":"ab7!Cd"})
ok(s==409,"Visually similar username was allowed")
s,p=send(new_device(),"register_account",{"name":"OneCharCopy","avatar":"🌙","username":"secure_six_tes","password":"ab7!Cd"})
ok(s==409,"One-character copycat was allowed")
s,p=send(new_device(),"register_account",{"name":"ClaimOwner","avatar":"🌙","username":"dagxam","password":"ab7!Cd"})
ok(s==409,"Owner username was not reserved")
s,p=send(new_device(),"register_account",{"name":"FakeOwner","avatar":"🌙","username":"dagxam1","password":"ab7!Cd"})
ok(s==409,"Owner lookalike username was not reserved")
print("PASS server-side password length, copycat protection, reserved owner handle")
# New clients send only a login and password. A legacy nickname may collide
# with the login prefix without blocking a unique login or merging accounts.
legacy=new_device()
s,p=send(legacy,"register",{"name":"sunrise_registe","avatar":"🕌"})
ok(s==200,"Legacy nickname fixture")
e=new_device()
new_login="sunrise_registe_1234"
ok(len(new_login)==20,"Test uses full allowed username length")
s,p=send(e,"register_account",{"username":new_login,"password":"Ab7!cd"})
ok(s==200 and p["profile"]["username"]==new_login and p["profile"]["avatar"]=="🌙","Login-only registration with full length")
s,p=send(new_device(),"account_login",{"username":new_login,"password":"Ab7!cd"})
ok(s==200 and p["profile"]["username"]==new_login,"Login-only account works on another device")
s,p=send(new_device(),"register_account",{"username":new_login,"password":"Ab7!cd"})
ok(s==409,"Login-only duplicate was accepted")
s,p=send(new_device(),"register_account",{"username":"dagxam","password":"Ab7!cd"})
ok(s==409,"Login-only account bypassed reserved-name check")
s,p=send(legacy,"register_account",{"username":"sunrise_guest_bind","password":"Ab7!cd"})
ok(s==200 and p["profile"]["name"]=="sunrise_registe" and p["profile"]["avatar"]=="🕌","Guest identity/avatar not preserved")
s,board=send(a,"leaderboard")
ok(s==200 and any(row["username"]==username and row["name"]=="AccountRenamed" for row in board),"Historical record does not expose its login for display")
print("PASS login-only registration, long logins, legacy identity preservation, public login, duplicate/reserved protection")
# Persistent device credentials renew on activity after a day and expire
# server-side after 180 idle days. Age only a synthetic fixture on the local server.
remember=new_device()
s,p=send(remember,"register_account",{"username":"persistent_cookie_01","password":"Ab7!cd"})
ok(s==200 and set(p)=={"profile"},"Registration must not return device secrets")
jar=next(h.cookiejar for h in remember.handlers if isinstance(h,urllib.request.HTTPCookieProcessor))
token=next(c for c in jar if c.name=="islamquiz_player_v2")
ok(token.expires>time.time()+170*86400,"Remembered login cookie is not persistent")
pid,secret=token.value.split(".");digest=hashlib.sha256(secret.encode()).hexdigest()
state_path=Path("data/private/state.php");guard="<?php http_response_code(404); exit; ?>\n"
def age_session(days):
    with open(state_path.with_name("state.lock"),"a+") as lock:
        fcntl.flock(lock,fcntl.LOCK_EX)
        raw=state_path.read_text();ok(raw.startswith(guard),"Invalid isolated state")
        state=json.loads(raw[len(guard):])
        state["players"][pid]["devices"][digest]=int(time.time())-days*86400
        tmp=state_path.with_name("state-test-tmp")
        tmp.write_text(guard+json.dumps(state,ensure_ascii=False));os.chmod(tmp,0o600);os.replace(tmp,state_path)
        fcntl.flock(lock,fcntl.LOCK_UN)
age_session(2)
s,p=send(remember,"profile")
ok(s==200 and p["profile"]["username"]=="persistent_cookie_01","Active device could not renew")
updated=json.loads(state_path.read_text()[len(guard):])
ok(updated["players"][pid]["devices"][digest]>time.time()-60,"Renewal did not refresh verified device")
age_session(181)
s,p=send(remember,"profile")
ok(s==200 and p["profile"] is None,"Expired device credential remained valid")
s,p=send(remember,"account_login",{"username":"persistent_cookie_01","password":"Ab7!cd"})
ok(s==200 and p["profile"]["linked"] and "device" not in p,"Password login failed or returned secret")
print("PASS persistent session, rolling renewal, server-side expiration and password re-entry")
print("ALL account sync tests passed")
