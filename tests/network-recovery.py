#!/usr/bin/env python3
"""Exercise lost replies against an isolated localhost PHP instance, never production."""
import http.cookiejar
import json
import os
import time
import urllib.error
import urllib.request
from pathlib import Path
BASE = 'http://127.0.0.1:8765'
assert os.environ.get('QUIZ_TEST_LOCAL_ONLY') == '1'
jar = http.cookiejar.CookieJar()
client = urllib.request.build_opener(urllib.request.HTTPCookieProcessor(jar))
def send(path, data=None):
    headers = {'Origin': BASE, 'Referer':BASE+'/'}
    encoded = None
    if data is not None:
        encoded = json.dumps(data,ensure_ascii=False).encode()
        headers['Content-Type']='application/json'
    req=urllib.request.Request(BASE+path,data=encoded,headers=headers)
    try:
        with client.open(req,timeout=12) as resp:
            return resp.status, json.loads(resp.read().decode('utf8'))
    except urllib.error.HTTPError as exc:
        return exc.code,json.loads(exc.read().decode('utf8'))
def check(ok,description):
    assert ok, description
for i in range(25):
    try:
        check(send('/api.php?action=config')[0]==200,'Config unavailable')
        break
    except Exception: time.sleep(.2)
else: raise AssertionError('Local PHP server did not start')
status, reg=send('/api.php?action=register',{'name':'VPNNetworkTest','avatar':'🌙'})
check(status==200, f'Register failed: {status}')
status, start=send('/api.php?action=start', {'timeMode':60})
check(status==200,f'Start failed: {status}')
sid=start['session']
first=start['question']
check(first['cursor']==0, 'Cursor should start at zero')
# Simulate an answer that the PHP backend accepts, but the mobile client does not see.
status, reply=send('/api.php?action=answer',{
    'session':sid,'cursor':0,'answer':0
})
check(status==200,f'First answer rejected: {status}')
check(reply['question']['cursor']==1,'Answer cursor not advanced')
# VPN dropped the reply: the client checks status instead of replaying answer.
status, sync=send('/api.php?action=status',{'session':sid})
check(status==200 and sync['question']['cursor']==1,'Cannot recover current question')
check(sync['score']==reply['score'],'Recovered score differs from authoritative score')
check(sync['question']['question']==reply['question']['question'],'Question mismatch')
status, stale=send('/api.php?action=answer',{
    'session':sid,'cursor':0,'answer':0
})
check(status==409,'Replay of an already-scored answer was not blocked')
# A definitely rejected too-early answer reports when to submit again.
status,too_early=send('/api.php?action=answer',{
    'session':sid,'cursor':1,'answer':0
})
check(status==429 and 0 <= too_early.get('retryAfterMs',-1) <= 900,
      'Premature answer must return an explicit cooldown without scoring')
status,unchanged=send('/api.php?action=status',{'session':sid})
check(status==200 and unchanged['question']['cursor']==1,
      'Rejected answer changed question/score')
time.sleep((too_early['retryAfterMs'] + 80)/1000)
status,accepted=send('/api.php?action=answer',{
    'session':sid,'cursor':1,'answer':0
})
check(status==200 and accepted['question']['cursor']==2,
      'Cooldown expiry should allow the pending answer')
print('PASS rejected early answers are not counted; explicit retry delay works')
print('PASS lost answer response: status reconciles cursor/score without double counting')

path=Path('data/private/state.php')
guard="<?php http_response_code(404); exit; ?>\n"
raw=path.read_text()
check(raw.startswith(guard),'Invalid state guard')
state=json.loads(raw[len(guard):])
state['sessions'][sid]['expires']=time.time()-0.25
path.write_text(guard+json.dumps(state,ensure_ascii=False))
status,finished=send('/api.php?action=status',{'session':sid})
check(status==200 and finished.get('finished')==True,'Game did not finish after expiry')
status,finished_again=send('/api.php?action=status',{'session':sid})
check(status==200 and finished_again==finished,'Lost finish acknowledgement cannot be recovered')
state=json.loads(path.read_text()[len(guard):])
pid=next(pid for pid,p in state['players'].items() if p['name']=='VPNNetworkTest')
check(pid not in state['leaderboard'],'Guest score leaked into Hall of Fame')
print('PASS lost completion response: latest guest result recoverable without ranking')
print('ALL VPN/API recovery checks passed')
