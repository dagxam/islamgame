#!/usr/bin/env python3
"""Local-only integration test: ten answers, seven correct -> exactly seven points."""
import http.cookiejar, json, os, pathlib, subprocess, time, urllib.error, urllib.request
assert os.environ.get('QUIZ_TEST_LOCAL_ONLY') == '1', 'Never run against production'
ROOT='http://127.0.0.1:8765'
GUARD="<?php http_response_code(404); exit; ?>\n"
PATH=pathlib.Path('data/private/state.php')
def new_device():
    return urllib.request.build_opener(urllib.request.HTTPCookieProcessor(http.cookiejar.CookieJar()))
def send(client,action,data=None):
    body=None
    headers={'Origin':ROOT,'Referer':ROOT+'/'}
    if data is not None:
        body=json.dumps(data,ensure_ascii=False).encode('utf-8')
        headers['Content-Type']='application/json'
    request=urllib.request.Request(ROOT+'/api.php?action='+action,data=body,headers=headers)
    try:
        with client.open(request,timeout=15) as resp:
            return resp.status,json.loads(resp.read().decode('utf-8'))
    except urllib.error.HTTPError as exc:
        return exc.code,json.loads(exc.read().decode('utf-8'))
def check(value,reason):
    assert value, reason
for _ in range(30):
    try:
        if send(new_device(),'config')[0]==200: break
    except Exception: time.sleep(.2)
else: raise AssertionError('Local PHP server not running')
# The answer key is read privately via PHP CLI in the isolated checkout.
# It is NEVER transmitted as a web response and NEVER printed in CI logs.
keys=json.loads(subprocess.check_output(
    ['php','-r','echo json_encode(array_map(static fn($q) => (int)$q["correct"], require "server/questions.php"));'],
    text=True))
def state():
    raw=PATH.read_text()
    check(raw.startswith(GUARD),'Invalid guarded game state')
    return json.loads(raw[len(GUARD):])
def write_state(value):
    PATH.write_text(GUARD+json.dumps(value,ensure_ascii=False))
def complete(client,sid):
    data=state()
    data['sessions'][sid]['expires']=time.time()-1
    write_state(data)
    status,result=send(client,'status',{'session':sid})
    check(status==200 and result.get('finished'),f'Completion failed: {status}')
    return result
user=new_device()
status,reg=send(user,'register_account',{
    'name':'SevenOfTenTest','avatar':'🌙',
    'username':'seven_of_ten','password':'complex-example-password-2026'
})
check(status==200 and reg['profile']['linked'],'Linked player could not register')
state0=state()
pid=next(pid for pid,p in state0['players'].items() if p['name']=='SevenOfTenTest')
# Existing legacy -1 penalty-based records are archived, not silently reinterpreted.
if isinstance(state0['leaderboard'],list): state0['leaderboard']={}
state0['leaderboard'][pid]={'records':{'60':25},'games':3,'lastDate':'01.10.2026'}
write_state(state0)
status,start=send(user,'start',{'timeMode':60})
check(status==200,'Could not start 1-minute round')
sid=start['session']
current=start['question']
for cursor in range(10):
    game=state()
    sess=game['sessions'][sid]
    question_index=sess['order'][sess['index']]
    correct_index=sess['choices'].index(keys[question_index])
    # Seven correct answers, two incorrect and one skip: 7 + 2 + 1 = 10.
    if cursor < 7: selected=correct_index
    elif cursor == 9: selected=None
    else: selected=(correct_index+1)%4
    previous_score=sess['score']
    # Allow the server's 0.65 s minimum inter-answer interval.
    time.sleep(.7)
    status,reply=send(user,'answer',{'session':sid,'cursor':cursor,'answer':selected})
    check(status==200,f'Answer {cursor}: {status} {reply}')
    expected=previous_score+(1 if cursor<7 else 0)
    check(reply['score']==expected,f'Wrong answer changed score: {reply["score"]} != {expected}')
    current=reply['question']
    check(current['cursor']==cursor+1,'Cursor not advanced after answer')
print('PASS ten questions: seven correct, two wrong, one skip -> seven points')
result=complete(user,sid)
check(result['score']==7 and result['correct']==7 and result['wrong']==3,
      f'Unexpected final result: {result}')
check(result['bestScore']==7,'New best record did not replace old penalty-based 25')
end=state()
record=end['leaderboard'][pid]
check(record['records']['60']==7 and record['scoreRules']['60']==2,
      'Leaderboard did not use correct-only scoring')
check(record['legacyRecords']['60']==25 and record['games']==4,
      'Historic record was discarded instead of archived')
status,board=send(new_device(),'leaderboard')
check(status==200 and any(
    row['name']=='SevenOfTenTest' and row['records']['60']==7 and
    60 not in row['legacyModes'] for row in board
),'Public leaderboard does not show seven points')
status,again=send(user,'status',{'session':sid})
check(status==200 and again==result,'Double-counted a completed round')
check(state()['leaderboard'][pid]['games']==4,'Completion was counted twice')
print('PASS public leaderboard = 7, legacy archived, duplicate completion idempotent')
# Negative or impossible scores may not appear in public standings.
assert subprocess.run(['php','-r',
    'require "server/anti-cheat.php"; exit(quizScorePlausible(60,-1) ? 1 : 0);'],
    check=False).returncode==0
print('PASS negative scores are rejected by plausibility checks')
print('ALL correct-answer scoring tests passed')
