"""돈스타브 서버 흉내: 실제 모드 파일(modmain.lua)을 Lua 5.1로 돌리고, 모드가 찍은 줄과 저장한 작은 파일을 돌려준다."""
import lupa.lua51 as lupa, os
MOD=os.path.join(os.path.dirname(os.path.abspath(__file__)),'..','mod','campfire-voice')
BOOT='''
local out, per_second, session, cave, master, shard, save, dedicated, sent = ...
local G = setmetatable({}, { __index = _G })
G.GLOBAL = G
now, tasks, players = 0, {}, {}
G.AllPlayers = players
G.GetStaticTime = function() return now end
G.TheNet = { IsDedicated = function() return dedicated end }
G.MOD_RPC = {}
G.SendModRPCToServer = function(id, ...) sent(id.namespace, id.name, ...) end
camera, rpc, keydown, keyup, busy = { heading = 45 }, {}, {}, {}, { on = false }
G.KEY_V = 118
G.TheInput = { AddKeyDownHandler = function(_, k, fn) keydown[k] = fn end, AddKeyUpHandler = function(_, k, fn) keyup[k] = fn end }
G.TheCamera = { GetHeading = function() return camera.heading end }
G.TheSim = { SetPersistentString = function(_, name, data, encode) save(name, data, encode) end }
G.TheShard = { GetShardId = function() return shard end }
G.TheWorld = { ismastersim = master, meta = session and { session_identifier = session } or nil,
    HasTag = function(_, t) return t == "cave" and cave end,
    DoStaticPeriodicTask = function(_, every, fn) tasks[#tasks + 1] = { every = every, fn = fn, at = 0 } end }
local env = { pairs = pairs, ipairs = ipairs, math = math, table = table, type = type, string = string, tostring = tostring,
    print = function(...) out(...) end, GLOBAL = G, GetModConfigData = function(k) return k == "per_second" and per_second or nil end,
    AddSimPostInit = function(fn) simpost = fn end,
    AddModRPCHandler = function(ns, name, fn) G.MOD_RPC[ns] = G.MOD_RPC[ns] or {}; G.MOD_RPC[ns][name] = { namespace = ns, name = name }; rpc[name] = fn end }
look = function(p, h) rpc.look(p, h) end
mic = function(p) rpc.mic(p) end
press = function(down) (down and keydown or keyup)[118]() end
boot = function(src) local f = assert(loadstring(src, "modmain")); setfenv(f, env); f(); simpost() end
join = function(id, name, x, z)
    local p = { userid = id, name = name, x = x, z = z, valid = true, tags = {} }
    p.Transform = { GetWorldPosition = function() return p.x, 0, p.z end }
    p.HasTag = function(_, t) return p.tags[t] == true end
    p.IsValid = function() return p.valid end
    players[#players + 1] = p; return p
end
me = function(p) G.ThePlayer = p; p.HUD = { HasInputFocus = function() return busy.on end } end
leave = function(p) for i = #players, 1, -1 do if players[i] == p then table.remove(players, i) end end end
step = function(t) now = t; for _, k in ipairs(tasks) do if t >= k.at - 1e-6 then k.at = k.at + k.every; if k.at < t then k.at = t + k.every end; k.fn() end end end
'''
class Server:
    def __init__(s, session='AAAA1111', cave=False, master=True, per_second=5, shard='1', save=None, dedicated=True):
        s.lines=[]; s.sent=[]; s.files={}; s.saves=0; s.on_save=save; s.lua=lupa.LuaRuntime(encoding='latin-1',unpack_returned_tuples=True); g=s.lua.globals()
        s.lua.execute(BOOT, lambda *a: s.lines.append(' '.join(str(x) for x in a)), per_second, session, cave, master, shard, s._save, dedicated, lambda *a: s.sent.append(a))
        g.boot(open(os.path.join(MOD,'modmain.lua'),encoding='utf-8').read().encode('utf-8').decode('latin-1')); s.g=g
    def _save(s,name,data,encode):
        s.files[name]=data; s.saves+=1
        if s.on_save: s.on_save(name,data)
    def join(s,uid,name,x,z): return s.g.join(uid,name.encode('utf-8').decode('latin-1'),x,z)
    def look(s,p,heading): s.g.look(p,heading)                  # 친구 게임이 화면 방향을 알려 왔을 때
    def mic(s,p): s.g.mic(p)                                    # 친구가 게임에서 마이크 키를 눌렀을 때
    def leave(s,p): s.g.leave(p)
    def step(s,t): s.g.step(t)
    def take(s): out,s.lines=s.lines,[]; return out
    @property
    def tasks(s): return len(s.g.tasks)
