"""세 사람이 진짜 크롬으로 들어와서 가짜 게임을 하는 시험. 게임 쪽은 실제 모드 파일을 그대로 돌린다."""
import functools, http.server, os, shutil, subprocess, sys, threading, time
HERE=os.path.dirname(os.path.abspath(__file__)); sys.path.insert(0,HERE)
from playwright.sync_api import sync_playwright
from fakegame import Server
SITE=os.path.abspath(os.environ.get('SITE') or os.path.join(HERE,'..','..')); TMP=os.path.join(HERE,'tmp'); GAME=TMP+'/DoNotStarveTogether'; SHOTS=os.path.join(HERE,'shots')
ok=bad=0
def check(name,cond,extra=''):
    global ok,bad
    if cond: ok+=1
    else: bad+=1; print('  FAIL',name,extra)
shutil.rmtree(TMP,ignore_errors=True); os.makedirs(SHOTS,exist_ok=True)
for d in ('123456789/Cluster_1/Master/save','123456789/Cluster_1/Caves/save','123456789/Cluster_2/Master/save','backup/server_log','cached_mod_manifests'): os.makedirs(f'{GAME}/{d}')
OLD='[00:00:01]: old line\n[00:00:02]: [CAMPFIRE]{"v":1,"w":"OLDWORLD","c":0,"p":[["KU_old",0.0,0.0,0]]}\n'
for f in ('client_log.txt','master_server_log.txt','caves_server_log.txt','123456789/Cluster_1/Master/server_log.txt','backup/server_log/master_server_log_2026.txt'): open(f'{GAME}/{f}','w',encoding='utf-8').write('[00:00:00]: 시작\n'*500+OLD)

def small(where):                                              # 게임이 저장하는 모양 그대로: 머리말을 붙이고, 적을 때마다 새로 쓰고 닫는다
    def save(name,data):
        with open(f'{GAME}/123456789/{where}/save/{name}','w',encoding='utf-8') as f: f.write('KLEI     1 '+data)
    return save
small('Cluster_2/Master')('campfire_voice','[CAMPFIRE]{"v":1,"w":"OLDWORLD","r":5,"s":9,"t":5,"n":[["KU_old","6f6c64"]]}\n[CAMPFIRE]{"v":1,"w":"OLDWORLD","r":5,"s":10,"t":5,"c":0,"p":[["KU_old",0.0,0.0,0]]}\n'); os.utime(GAME+'/123456789/Cluster_2/Master/save/campfire_voice',(1e9,1e9))
class Game(threading.Thread):
    """숲과 동굴 서버. 로그는 4096바이트씩 모였을 때만 파일에 보이게 해서, 작은 파일이 없으면 통과할 수 없게 한다."""
    def __init__(s): super().__init__(daemon=True); s.lock=threading.Lock(); s.run_=True; s.on=False; s.todo=[]
    def start_world(s):
        def go():
            s.forest,s.caves=Server('F0F0AAAA',save=small('Cluster_1/Master')),Server('CCCC1111',cave=True,shard='2',save=small('Cluster_1/Caves')); s.t0=time.time()
            s.files=[open(GAME+'/master_server_log.txt','w',buffering=4096,encoding='utf-8'),open(GAME+'/caves_server_log.txt','w',buffering=4096,encoding='utf-8')]
            for f in s.files: f.write('[00:00:00]: Starting Up\n')
            s.on=True
        s.do(go)
    def stop_world(s): s.do(lambda: (setattr(s,'on',False),[f.close() for f in s.files]))
    def do(s,fn):
        e=threading.Event(); r=[]
        with s.lock: s.todo.append((fn,e,r))
        e.wait(5); return r[0] if r else None
    def run(s):
        while s.run_:
            with s.lock: todo,s.todo=s.todo,[]
            for fn,e,r in todo: r.append(fn()); e.set()
            if s.on:
                for w,f in zip((s.forest,s.caves),s.files):
                    w.step(time.time()-s.t0)
                    for l in w.take(): f.write('[00:01:02]: '+l+'\t\n'); f.write('[00:01:02]: 다른 모드가 찍은 줄\n')
            time.sleep(.02)
game=Game(); game.start()
class H(http.server.SimpleHTTPRequestHandler):
    extensions_map={**http.server.SimpleHTTPRequestHandler.extensions_map,'.js':'text/javascript','.woff2':'font/woff2'}
    def log_message(self,*a): pass
srv=http.server.ThreadingHTTPServer(('127.0.0.1',0),functools.partial(H,directory=SITE)); threading.Thread(target=srv.serve_forever,daemon=True).start()
relay=subprocess.Popen(['node',HERE+'/relay.mjs','7447'],stdout=subprocess.PIPE); relay.stdout.readline()
TONE={'웬디':440,'윌슨':720,'월프강':1130,'윌로우':1650}; errors=[]
with sync_playwright() as p:
    b=p.chromium.launch(headless=False,args=['--allow-loopback-in-peer-connection','--use-fake-ui-for-media-stream','--use-fake-device-for-media-stream'])
    pages={}
    def person(name,code='',mic=False,size=(1180,760)):
        c=b.new_context(viewport={'width':size[0],'height':size[1]},permissions=['microphone','clipboard-read','clipboard-write']); q=c.new_page()
        q.on('console',lambda m: errors.append(f'{name}: {m.text}') if m.type=='error' else None); q.on('pageerror',lambda e: errors.append(f'{name}: {e}'))
        q.goto(f'http://localhost:{srv.server_port}/?relay=ws://localhost:7447'+('' if mic else f'&tone={TONE[name]}')+(f'#{code}' if code else '')); pages[name]=q; return q
    st=lambda n: pages[n].evaluate('campfire.state()')
    def hears(n,o):
        L=[pages[n].evaluate(f'campfire.tone({TONE[o]})') for _ in range(3)]; return sum(L)/3
    def wait(fn,sec=20,every=.15):
        t=time.time()
        while time.time()-t<sec:
            try:
                if fn(): return time.time()-t
            except Exception: pass
            time.sleep(every)
        return None
    def peer(n,o): return next((q for q in st(n)['peers'] if q['name']==o),None)
    def gain(n,o): q=peer(n,o); return None if q is None else q['gain']
    def settle(): time.sleep(1.1)
    def drop(n):
        s=pages[n].context.new_cdp_session(pages[n]); data={'items':[],'files':[GAME],'dragOperationsMask':1}
        for t in ('dragEnter','dragOver','drop'): s.send('Input.dispatchDragEvent',{'type':t,'x':300,'y':300,'data':data})

    a=person('웬디'); a.wait_for_timeout(2600); a.screenshot(path=SHOTS+'/1_door.png'); check('door says a new room will be made','새 방' in a.inner_text('#doorroom'),a.inner_text('#doorroom'))
    a.click('#enter'); a.wait_for_selector('#room:not([hidden])'); code=a.evaluate('location.hash.slice(1)'); check('room code in the address',len(code)==12,code)
    a.wait_for_timeout(400); a.screenshot(path=SHOTS+'/2_alone.png'); a.click('#copy'); link=a.evaluate('navigator.clipboard.readText()'); check('copied link has the room and nothing else',link.endswith('/#'+code) and '?' not in link,link)
    w=person('윌슨',code); check('door says a friend sent this','친구가 보낸' in w.inner_text('#doorroom')); w.click('#enter'); f=person('월프강',code); f.click('#enter')
    t=wait(lambda: all(len(st(n)['peers'])==2 and all(q['now'] is not None for q in st(n)['peers']) for n in pages),40); check('three people connect to each other',t is not None,[len(st(n)['peers']) for n in pages]); print('  connected in',t and round(t,1),'s')
    settle(); L=[hears('웬디','윌슨'),hears('웬디','월프강'),hears('윌슨','웬디'),hears('월프강','윌슨')]; check('before the game: everyone hears everyone',min(L)>.1,L); base=L[0]; check('nobody hears himself',hears('웬디','웬디')<.01,hears('웬디','웬디'))
    a.screenshot(path=SHOTS+'/3_seated.png')

    game.start_world(); P={}
    def add(world,name,uid,x,z): P[name]=game.do(lambda: getattr(game,world).join(uid,name,x,z))
    add('forest','웬디','KU_wendy',0,0); add('forest','윌슨','KU_wilson',3,0); add('forest','월프강','KU_wolf',100,0)
    drop('웬디'); t=wait(lambda: st('웬디')['feed']['alive'],15); check('finds the right log in the folder',t is not None,st('웬디')['feed']); print('  positions after',t and round(t,1),'s')
    check('looks at four logs and three small files, not the backup',st('웬디')['feed']['files']==7 and st('웬디')['feed']['slow'] is False,st('웬디')['feed']); check('old lines are not used','KU_old' not in a.inner_html('#who'))
    t=wait(lambda: all(st(n)['feed']['alive'] for n in pages)); check('friends get positions from him',t is not None)
    names=[o.strip() for o in w.locator('#who option').all_inner_texts()]; check('names to choose from',names==['골라 주세요','월프강','웬디','윌슨'],names); check('hint to choose','골라야' in w.inner_text('#whohint'))
    f.screenshot(path=SHOTS+'/4_choose.png')
    for n,u in (('웬디','KU_wendy'),('윌슨','KU_wilson'),('월프강','KU_wolf')): pages[n].select_option('#who',u)
    t=wait(lambda: gain('웬디','윌슨')==1 and gain('웬디','월프강')==0 and gain('윌슨','월프강')==0); check('near is heard, far is not',t is not None,st('웬디')['peers']); settle()
    check('measured sound: near loud, far silent',hears('웬디','윌슨')>.8*base and hears('웬디','월프강')<.004 and hears('월프강','웬디')<.004,[hears('웬디','윌슨'),hears('웬디','월프강'),hears('월프강','웬디')])
    def move(n,x,z): game.do(lambda: (setattr(P[n],'x',x),setattr(P[n],'z',z)))
    for d,g in ((11,.75),(19,.5),(27,.25),(34,.03125),(36,0),(3,1)):
        move('윌슨',d,0); t=wait(lambda: gain('웬디','윌슨') is not None and abs(gain('웬디','윌슨')-g)<.01); settle(); m=hears('웬디','윌슨')/base; check(f'distance {d}',t is not None and t<1.5 and abs(m-g*g)<.06,(t,round(m,3))); tx=peer('웬디','윌슨')['state']; print(f'  거리 {d}: {tx}, 실제 소리 {m:.0%}')
    both=lambda n,o: [round(v/base,2) for v in pages[n].evaluate(f'campfire.ears({TONE[o]})')]
    move('윌슨',-5,5); check('direction not known yet: the middle',(peer('웬디','윌슨') or {}).get('pan')==0); game.do(lambda: game.forest.look(P['웬디'],45)); t=wait(lambda: peer('웬디','윌슨')['pan']>.85); settle(); r=both('웬디','윌슨'); check('right of my screen: right ear',t is not None and r[1]>.5 and r[0]<.45*r[1] and '오른쪽' in peer('웬디','윌슨')['state'],(t,r,peer('웬디','윌슨'))); print('  화면 오른쪽 친구, 왼쪽 귀와 오른쪽 귀:',r)
    game.do(lambda: game.forest.look(P['웬디'],225)); t=wait(lambda: peer('웬디','윌슨')['pan']<-.85); settle(); r=both('웬디','윌슨'); check('I turn around: left ear',t is not None and r[0]>.5 and r[1]<.45*r[0],(t,r)); print('  화면을 반 바퀴 돌린 뒤:',r)
    a.click('summary'); a.uncheck('#sides'); settle(); r=both('웬디','윌슨'); check('switched off: both ears the same',abs(r[0]-r[1])<.05 and r[0]>.5,r); a.click('summary')
    move('월프강',-14,-8); move('윌슨',10,-9); settle(); a.wait_for_timeout(700); a.screenshot(path=SHOTS+'/5_playing.png'); a.set_viewport_size({'width':420,'height':900}); a.wait_for_timeout(400); a.screenshot(path=SHOTS+'/6_phone.png',full_page=True); a.set_viewport_size({'width':1180,'height':760})

    game.do(lambda: P['월프강'].tags.__setitem__('playerghost',True)); move('월프강',1,1); t=wait(lambda: peer('웬디','월프강')['why']=='ghost' and peer('월프강','웬디')['why']=='alive'); settle(); check('ghost and living do not hear each other',t is not None and hears('웬디','월프강')<.004 and hears('월프강','웬디')<.004,(t,hears('웬디','월프강')))
    game.do(lambda: P['윌슨'].tags.__setitem__('playerghost',True)); move('윌슨',20,1); t=wait(lambda: abs((gain('윌슨','월프강') or 0)-.5)<.02); settle(); check('ghosts hear each other by distance',t is not None and .17*base<hears('윌슨','월프강')<.33*base,(t,hears('윌슨','월프강')/base)); w.wait_for_timeout(500); w.screenshot(path=SHOTS+'/7_ghosts.png')
    w.click('summary'); check('room settings: a friend cannot change them, his own he can',all(w.is_disabled(x) for x in ('#max','#min','#ghosts','#ghostshear','#echo')) and w.is_enabled('#sides') and w.is_enabled('#check') and '방장(웬디)' in w.inner_text('#cfghint'),w.inner_text('#cfghint')); w.wait_for_timeout(200); w.screenshot(path=SHOTS+'/7b_locked.png',full_page=True); w.evaluate("()=>{const r=document.getElementById('max'); r.disabled=false; r.value=99; r.dispatchEvent(new Event('input'))}"); settle(); check('not even by force',all(st(n)['cfg']['max']==35 for n in pages)); a.click('summary'); check('the host can',a.is_enabled('#ghosts')); a.select_option('#ghosts','all'); t=wait(lambda: all(st(n)['cfg']['ghosts']=='all' for n in pages)); check('a setting reaches everyone',t is not None); move('윌슨',900,900); t=wait(lambda: gain('윌슨','월프강')==1 and gain('월프강','윌슨')==1); check('ghosts anywhere',t is not None); check('living still hears no ghost',gain('웬디','윌슨')==0)
    f.click('summary'); a.check('#ghostshear'); move('월프강',19,0); t=wait(lambda: abs((gain('월프강','웬디') or 0)-.5)<.02 and gain('웬디','월프강')==0); check('option: ghost listens to the living',t is not None,(gain('월프강','웬디'),gain('웬디','월프강'))); a.uncheck('#ghostshear')
    a.evaluate("()=>{const r=document.getElementById('max'); r.value=60; r.dispatchEvent(new Event('input'))}"); t=wait(lambda: all(st(n)['cfg']['max']==60 for n in pages)); check('hearing distance reaches everyone',t is not None and '15칸' in f.inner_text('#maxout'),f.inner_text('#maxout')); a.evaluate("()=>{const r=document.getElementById('max'); r.value=35; r.dispatchEvent(new Event('input'))}")

    for n in ('윌슨','월프강'): game.do(lambda: P[n].tags.__setitem__('playerghost',False))
    move('윌슨',2,0); move('월프강',2,2); t=wait(lambda: gain('웬디','윌슨')==1 and gain('웬디','월프강')==1); check('back to life: heard again',t is not None)
    game.do(lambda: game.forest.leave(P['윌슨'])); t=wait(lambda: peer('웬디','윌슨')['why']=='moving' and st('윌슨')['me']['moving']); settle(); check('on the way to the cave: microphone is forced off at once',t is not None and t<1.5 and not st('윌슨')['me']['open'] and hears('웬디','윌슨')<.004 and '오가는' in w.inner_text('#mute'),(t,st('윌슨')['me'],hears('웬디','윌슨'))); print('  동굴로 갈 때 화면:',peer('웬디','윌슨')['state'],'|',w.inner_text('#mute'))
    add('caves','윌슨','KU_wilson',2,0); t=wait(lambda: peer('웬디','윌슨')['why']=='cave' and peer('윌슨','웬디')['why']=='surface'); settle(); check('arrived: microphone is back on by itself',st('윌슨')['me']['open'] and not st('윌슨')['me']['moving'],st('윌슨')['me']); check('cave and surface do not hear each other at the same spot',t is not None and hears('웬디','윌슨')<.004,(t,hears('웬디','윌슨')))
    game.do(lambda: game.forest.leave(P['월프강'])); add('caves','월프강','KU_wolf',5,0); t=wait(lambda: gain('윌슨','월프강')==1); check('together in the cave: heard',t is not None); a.check('#echo'); t=wait(lambda: peer('윌슨','월프강')['wet']>.4 and peer('월프강','윌슨')['wet']>.4); check('cave echo for both, surface dry',t is not None and peer('웬디','윌슨')['wet']<.01,(t,peer('웬디','윌슨')['wet'])); a.uncheck('#echo'); a.wait_for_timeout(300); a.screenshot(path=SHOTS+'/8_cave.png')

    f.click('#mute'); t=wait(lambda: peer('윌슨','월프강')['state']=='마이크 꺼짐'); settle(); check('muted: silent and shown',t is not None and hears('윌슨','월프강')<.004,hears('윌슨','월프강')); f.screenshot(path=SHOTS+'/9_muted.png'); f.keyboard.press('v'); t=wait(lambda: '들림' in peer('윌슨','월프강')['state']); settle(); check('V key turns it back on',t is not None and hears('윌슨','월프강')>.7*base,hears('윌슨','월프강'))
    game.do(lambda: game.caves.mic(P['월프강'])); t=wait(lambda: peer('윌슨','월프강')['state']=='마이크 꺼짐'); check('V inside the game: off',t is not None and t<1.5 and '켜기 (V)' in f.inner_text('#mute'),(t,f.inner_text('#mute'))); print('  게임에서 V를 누르고 꺼지기까지',t and round(t,2),'초')
    game.do(lambda: game.caves.mic(P['월프강'])); t=wait(lambda: '들림' in peer('윌슨','월프강')['state'] and st('월프강')['me']['open']); check('V again: on',t is not None and t<1.5,t)
    w.evaluate("()=>{const r=[...document.querySelectorAll('#friends li')].find(l=>l.querySelector('.name').textContent==='월프강').querySelector('input'); r.value=50; r.dispatchEvent(new Event('input'))}"); settle(); m=hears('윌슨','월프강')/base; check('one friend turned down to half',.4<m<.6,m)

    w.reload(); w.wait_for_selector('#enter'); w.click('#enter'); t=wait(lambda: len(st('윌슨')['peers'])==2 and st('윌슨')['me']['k']=='KU_wilson' and gain('윌슨','월프강')==1 and peer('윌슨','웬디')['why']=='surface',40); check('refresh: same room, same character, positions at once',t is not None,st('윌슨')); print('  back after refresh in',t and round(t,1),'s'); check('remembers his volume',peer('윌슨','월프강')['vol']==.5,peer('윌슨','월프강')); t=wait(lambda: len(st('웬디')['peers'])==2,30); check('no leftover of the old tab',t is not None,[q['name'] for q in st('웬디')['peers']])
    d=person('윌로우',code); d.click('#listen'); t=wait(lambda: len(st('윌로우')['peers'])==3 and st('윌로우')['feed']['alive'] and st('윌로우')['cfg']['ghosts']=='all',40); check('late joiner without a microphone gets settings and positions',t is not None,st('윌로우')); check('shown as listening only',wait(lambda: any(q['state']=='듣기만 하는 중' for q in st('웬디')['peers'])) is not None); d.context.close(); del pages['윌로우']; check('leaving is noticed',wait(lambda: len(st('웬디')['peers'])==2,40) is not None)

    game.stop_world(); t=wait(lambda: not st('월프강')['feed']['alive'],20); settle(); check('game closed: after ten seconds everyone hears everyone',t is not None and 5<t<14 and gain('웬디','윌슨')==1 and hears('웬디','윌슨')>.8*base,(t,gain('웬디','윌슨'))); check('and it says so','끊겨서' in a.inner_text('#gametext') and '끊겨서' in f.inner_text('#gametext'),f.inner_text('#gametext'))
    game.start_world(); add('forest','웬디','KU_wendy',0,0); add('forest','윌슨','KU_wilson',100,0); add('forest','월프강','KU_wolf',3,0); t=wait(lambda: gain('웬디','윌슨')==0 and gain('웬디','월프강')==1 and gain('윌슨','월프강')==0,25); check('game opened again: works by itself',t is not None,st('웬디')['feed']); print('  after reopening the game',t and round(t,1),'s')
    a.context.close(); del pages['웬디']; t=wait(lambda: gain('윌슨','월프강')==1 and len(st('윌슨')['peers'])==1,40); check('the one with the game leaves: others hear each other',t is not None,st('윌슨'))
    print('  page errors:',errors or 'none'); check('no page errors',not errors,errors); b.close()
game.run_=False; relay.kill(); print('E2E',ok,'ok',bad,'FAIL')
