import json, sys, os
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from fakegame import Server
ok=bad=0
def check(name, cond, extra=''):
    global ok,bad
    if cond: ok+=1
    else: bad+=1; print('  FAIL',name,extra)
def parse(lines): return [json.loads(l[len('[CAMPFIRE]'):]) for l in lines if l.startswith('[CAMPFIRE]')]
def run(s,a,b,dt=.05):
    t=a; out=[]
    while t<b-1e-9: s.step(t); t+=dt
    return parse(s.take())
s=Server(); a=s.join('KU_aaa','웬디 "불"\\',12.34,-4.56); b=s.join('KU_bbb','Wilson|,]',0,100)
got=run(s,0,1)
check('first line is names','n' in got[0]); names={k:bytes.fromhex(v).decode('utf-8') for k,v in got[0]['n']}
check('korean name and symbols survive', names=={'KU_aaa':'웬디 "불"\\','KU_bbb':'Wilson|,]'}, names)
pos=[g for g in got if 'p' in g]
check('positions', pos[0]['p']==[['KU_aaa',12.3,-4.6,0,-1,0],['KU_bbb',0.0,100.0,0,-1,0]] or pos[0]['p']==[['KU_aaa',12.3,-4.5,0,-1,0],['KU_bbb',0.0,100.0,0,-1,0]], pos[0])
check('world id and not cave', pos[0]['w']=='AAAA1111' and pos[0]['c']==0)
check('standing still: about one line a second', len(pos)==1, len(pos))
t=1; n=0
while t<3: a.x=a.x+.5; s.step(t); t+=.05
mv=[g for g in parse(s.take()) if 'p' in g]; check('moving: five a second', 9<=len(mv)<=11, len(mv))
b.tags['playerghost']=True; got=run(s,3,4); check('ghost flag', [p for g in got if 'p' in g for p in g['p'] if p[0]=='KU_bbb'][-1][3]==1)
c=s.join('KU_ccc','월프강',1,1); got=run(s,4,4.5); check('someone joins: names again at once', any('n' in g and len(g['n'])==3 for g in got))
s.leave(b); got=run(s,4.5,5); check('someone leaves: names again', any('n' in g and len(g['n'])==2 for g in got) and len([g for g in got if 'p' in g][-1]['p'])==2)
got=run(s,5,16); check('names every five seconds', 2<=len([g for g in got if 'n' in g])<=3, len([g for g in got if 'n' in g]))
s.leave(a); s.leave(c); got=run(s,16,17); check('empty world says so once', [g for g in got if 'p' in g][-1]['p']==[] and len(got)<=2, got)
check('then stays quiet', run(s,17,30)==[])
d=s.join('KU_ddd','x',5,5); check('and speaks again', len(run(s,30,31))>=2)
d.valid=False; got=run(s,31,32); check('a removed player is left out', [g for g in got if 'p' in g][-1]['p']==[])
e=Server(); e.join('','loading',1,1); check('nobody without an id', run(e,0,2)==[])
e=Server(); e.join('KU_"]}x','bad id',1,1); check('odd id cannot break the line', run(e,0,1)[0]['n'][0][0]=='KU_x')
cave=Server('BBBB2222',cave=True); cave.join('KU_aaa','웬디',1,2); g=[x for x in run(cave,0,1) if 'p' in x][0]; check('cave flag and its own world id', g['c']==1 and g['w']=='BBBB2222')
k=Server(master=False,dedicated=False); p=k.join('KU_a','a',0,0); run(k,0,.5); check('a friend\'s game waits for the player', k.sent==[])
k.g.me(p); run(k,.5,2); check('then tells which way the screen faces, once', k.sent==[('campfire_voice','look',45)], k.sent)
k.g.camera.heading=-45.5; run(k,2,3); check('turned: tells at once, as 0 to 359', k.sent[1:]==[('campfire_voice','look',314)], k.sent); k.g.camera.heading=-44; run(k,3,4); check('a tiny move is not sent', len(k.sent)==2)
run(k,4,9); check('says it again after a while', len(k.sent)==3, k.sent); check('a friend\'s game writes nothing', k.saves==0 and k.take()==[] and k.tasks==1)
k=Server(master=False,dedicated=False); p=k.join('KU_a','a',0,0); k.g.me(p); mics=lambda: len([q for q in k.sent if q[1]=='mic'])
k.g.press(True); k.g.press(True); check('mic key: once per press, not while held', mics()==1, k.sent); k.g.press(False); k.g.press(True); check('and again', mics()==2); k.g.press(False)
k.g.busy.on=True; k.g.press(True); k.g.busy.on=False; k.g.press(True); check('not while typing', mics()==2); k.g.press(False)
k=Server(); a=k.join('KU_a','a',0,0); run(k,0,1); k.mic(a); k.mic(a); k.mic(a); check('presses are counted by the server', run(k,1,2)[-1]['p'][0][5]==3)
k=Server(); a=k.join('KU_a','a',0,0); b=k.join('KU_b','b',9,9); k.look(a,90.7); [k.look(b,x) for x in (float('nan'),-1,360,'x',None)]; k.look(None,5); check('screen direction is written, nonsense is not', [q[4] for q in run(k,0,1)[-1]['p']]==[90,-1])
k=Server(dedicated=False); p=k.join('KU_a','a',0,0); k.g.me(p); check('world without caves: the host\'s own screen too', run(k,0,1)[-1]['p'][0][4]==45 and k.sent==[])
f=Server(per_second=10); p=f.join('KU_a','a',0,0); t=0
while t<2: p.x=p.x+1; f.step(t); t+=.02
n=len([g for g in parse(f.take()) if 'p' in g]); check('ten a second when chosen', 18<=n<=21, n)
g=Server(session=None,shard='2'); g.join('KU_a','a',0,0); check('no session id: falls back to the shard', run(g,0,1)[0]['w']=='2')
m=Server(); [m.join('KU_%08d'%i,'플레이어이름열글자'+str(i),-1234.5,1234.5) for i in range(12)]; L=[]; m.step(0); L=m.take(); check('12 players: line stays short', max(map(len,L))<1000, max(map(len,L)))
k=Server(); a=k.join('KU_a','웬디',1,2); k.join('KU_b','윌슨',3,4); t=0; seen=[]
while t<4:
    a.x=a.x+.3; k.step(t); t+=.05
    if k.saves: seen.append(k.files['campfire_voice'])
two=parse(k.files['campfire_voice'].split('\n')); lines=parse(k.take())
check('small file: names, then the newest positions', list(k.files)==['campfire_voice'] and len(two)==2 and len(two[0]['n'])==2 and two[1]==[g for g in lines if 'p' in g][-1], two)
check('small file is written as often as the log', 18<=k.saves<=22 and k.saves-1==len([g for g in lines if 'p' in g]), k.saves)
check('every line has a later number', [g['s'] for g in lines]==list(range(2,len(lines)+2)) and len({g['r'] for g in lines})==1 and all(abs(g['t']-g['r'])<=60 for g in lines), [g['s'] for g in lines][:5])
import re; src=lambda f: open(os.path.join(os.path.dirname(os.path.abspath(__file__)),'..','mod','campfire-voice',f),encoding='utf-8').read()
z=Server(cave=True); z.step(0); empty=parse(z.files['campfire_voice'].split('\n')); check('an empty cave has its file from the start, and the log stays quiet', len(empty)==1 and empty[0]['p']==[] and empty[0]['c']==1 and z.take()==[], empty)
check('version is the same in both files', re.search(r'\nversion = "([^"]+)"',src('modinfo.lua')).group(1)==re.search(r'VERSION = "([^"]+)"',src('modmain.lua')).group(1)==two[0]['m'])
k.on_save=lambda *a: 1/0; a.x=a.x+1; k.step(5); check('a failed write does not stop the game', any('p' in g for g in parse(k.take())))
print('MOD',ok,'ok',bad,'FAIL')
