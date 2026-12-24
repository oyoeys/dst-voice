"""마이크, 폴더 고르기, 막혔을 때의 안내를 진짜 크롬에서 확인한다."""
import functools, http.server, os, subprocess, sys, threading, time
from playwright.sync_api import sync_playwright
HERE=os.path.dirname(os.path.abspath(__file__)); SITE=os.path.abspath(os.environ.get('SITE') or os.path.join(HERE,'..','..')); ok=bad=0
def check(name,cond,extra=''):
    global ok,bad
    if cond: ok+=1
    else: bad+=1; print('  FAIL',name,extra)
class H(http.server.SimpleHTTPRequestHandler):
    extensions_map={**http.server.SimpleHTTPRequestHandler.extensions_map,'.js':'text/javascript','.woff2':'font/woff2'}
    def log_message(self,*a): pass
srv=http.server.ThreadingHTTPServer(('127.0.0.1',0),functools.partial(H,directory=SITE)); threading.Thread(target=srv.serve_forever,daemon=True).start()
relay=subprocess.Popen(['node',HERE+'/relay.mjs','7449'],stdout=subprocess.PIPE); relay.stdout.readline(); URL=f'http://localhost:{srv.server_port}/?relay=ws://localhost:7449'
OPFS='''async (lines)=>{ const r=await navigator.storage.getDirectory(), d=await r.getDirectoryHandle('DoNotStarveTogether',{create:true}); window.showDirectoryPicker=async()=>d;
 window.writeLog=async t=>{ const f=await d.getFileHandle('client_log.txt',{create:true}), w=await f.createWritable({keepExistingData:true}); await w.seek((await f.getFile()).size); await w.write(t); await w.close(); }; if(lines) await window.writeLog(lines); }'''
def wait(fn,sec=20):
    t=time.time()
    while time.time()-t<sec:
        try:
            if fn(): return True
        except Exception: pass
        time.sleep(.15)
    return False
with sync_playwright() as p:
    b=p.chromium.launch(headless=False,args=['--allow-loopback-in-peer-connection','--use-fake-ui-for-media-stream','--use-fake-device-for-media-stream']); errs=[]
    def person(code=''):
        q=b.new_context(permissions=['microphone']).new_page(); q.on('pageerror',lambda e: errs.append(str(e))); q.goto(URL+(f'#{code}' if code else '')); return q
    a=person(); a.click('#enter'); a.wait_for_selector('#room:not([hidden])'); code=a.evaluate('location.hash.slice(1)'); c=person(code); c.click('#enter')
    check('two people with microphones connect',wait(lambda: all(q.evaluate('campfire.state().peers.length')==1 and q.evaluate('campfire.state().peers[0].now')==1 for q in (a,c)),40),c.evaluate('campfire.state()'))
    def loudest(q,n=25): return max(q.evaluate('campfire.state().out') or 0 for _ in range(n) if not time.sleep(.06))
    check('microphone sound arrives',loudest(c)>.01,loudest(c)); check('own flame moves with the voice',max(a.evaluate('campfire.state().me.level') for _ in range(20) if not time.sleep(.06))>.01)
    mics=a.evaluate("[...document.querySelectorAll('#mic option')].map(o=>[o.value,o.textContent])"); check('microphones are listed',len(mics)>=2,mics)
    a.click('summary'); other=[m[0] for m in mics if m[0]!=a.evaluate("document.getElementById('mic').value")][-1]; a.select_option('#mic',other); time.sleep(1.5)
    check('another microphone: still heard',loudest(c)>.01 and a.evaluate('campfire.state().notice')=='',(loudest(c),a.evaluate('campfire.state().notice'))); check('and it is remembered',a.evaluate("JSON.parse(localStorage.getItem('campfire.mic'))")==other)
    a.click('#mute'); time.sleep(.8); check('mute works after changing it',loudest(c)<.002,loudest(c)); a.click('#mute'); time.sleep(.6); check('and on again',loudest(c)>.01)
    d=person(code); d.click('#enter'); check('someone who joins after the change hears the new microphone',wait(lambda: d.evaluate('campfire.state().peers.length')==2 and all(x['now']==1 for x in d.evaluate('campfire.state().peers')),40) and loudest(d)>.01)
    # 폴더 고르기
    a.evaluate(OPFS,None); a.click('#gamea'); check('folder without a log: says so',wait(lambda: '게임 로그가 없습니다' in a.inner_text('#gametext')),a.inner_text('#gametext'))
    a.click('#gameb') if a.is_visible('#gameb') else None
    a.evaluate("writeLog('[00:00:00]: start\\n')"); a.evaluate("document.getElementById('gamea').textContent"); a.click('#gamea') if a.is_visible('#gamea') else None
    check('right folder, world not open yet',wait(lambda: '세계가 열리면' in a.inner_text('#gametext'),15),a.inner_text('#gametext'))
    say='''()=>{ window.n=0; window.talk=setInterval(()=>writeLog('[00:00:09]: [CAMPFIRE]{"v":1,"w":"W","n":[["KU_a","eca09c"],["KU_b","62"]]}\\n[00:00:09]: [CAMPFIRE]{"v":1,"w":"W","c":0,"p":[["KU_a",0,0,0],["KU_b",'+(n++%9)+',0,0]]}\\n'),300) }'''
    a.evaluate(say); check('picked folder gives positions to all',wait(lambda: a.evaluate('campfire.state().feed.alive') and c.evaluate('campfire.state().feed.alive') and d.evaluate('campfire.state().feed.alive')),a.inner_text('#gametext')); check('number of people',wait(lambda: '2명' in c.inner_text('#gametext')),c.inner_text('#gametext'))
    a.reload(); a.wait_for_selector('#enter'); check('door remembers the room','친구가 보낸' in a.inner_text('#doorroom') or '지난번' in a.inner_text('#doorroom')); a.click('#enter'); a.wait_for_selector('#room:not([hidden])'); a.evaluate(OPFS,None); a.evaluate(say)
    check('after a refresh the folder is connected again without asking',wait(lambda: a.evaluate('campfire.state().feed.alive'),20),a.inner_text('#gametext'))
    a.click('#gameb'); check('disconnect stops it',wait(lambda: a.inner_text('#gamea')=='지난번 폴더 다시 연결' and not a.evaluate('campfire.state().feed.alive'),15),(a.inner_text('#gamea'),a.inner_text('#gametext'))); a.click('#gamea'); check('one click connects the last folder',wait(lambda: a.evaluate('campfire.state().feed.alive'),15))
    # 주소만 열었을 때
    a.goto(URL); check('plain address: offers the last room and a new one','지난번' in a.inner_text('#doorroom') and a.is_visible('#fresh')); a.click('#fresh'); a.click('#enter'); a.wait_for_selector('#room:not([hidden])'); check('new room is a different one',a.evaluate('location.hash.slice(1)')!=code)
    check('no page errors',not errs,errs); b.close()
    # 막혔을 때
    b=p.chromium.launch(headless=False,args=['--use-fake-device-for-media-stream','--deny-permission-prompts']); q=b.new_context().new_page(); q.add_init_script('delete window.showDirectoryPicker'); q.goto(URL); q.click('#enter')
    check('blocked microphone: explains how to allow it',wait(lambda: q.is_visible('#doorbad') and '허용' in q.inner_text('#doorbad'),10),q.inner_text('#doorbad')); check('and can try again',q.is_enabled('#enter')); q.screenshot(path=HERE+'/shots/10_blocked.png')
    q.click('#listen'); q.wait_for_selector('#room:not([hidden])'); check('listening only works without permission',q.inner_text('#mute')=='듣기만 하는 중' and q.is_disabled('#mute')); check('browser that cannot pick folders is told','크롬이나 엣지' in q.inner_text('#gametext') and not q.is_visible('#gamea'),q.inner_text('#gametext'))
    b.close()
relay.kill(); print('MIC',ok,'ok',bad,'FAIL')
