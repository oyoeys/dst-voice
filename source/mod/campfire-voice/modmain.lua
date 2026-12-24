-- 모닥불 음성 - 위치 기록 (서버 전용)
--
-- 플레이어 위치를 작은 파일 하나(세이브 폴더 안의 campfire_voice)에 계속 새로 적습니다.
-- 웹페이지가 그 파일을 읽어서 거리별로 소리를 조절합니다. 파일에는 두 줄이 있습니다.
--   [CAMPFIRE]{"v":1,"w":"세계 번호","r":켠 시각,"s":순서,"t":적은 시각,"m":"모드 버전","n":[["KU_abc","이름을 16진수로"],...]}
--   [CAMPFIRE]{"v":1,"w":"세계 번호","r":켠 시각,"s":순서,"t":적은 시각,"c":0,"p":[["KU_abc",12.3,-4.5,0],...]}
--       w: 세계마다 다른 번호 (숲과 동굴은 서로 다릅니다)   c: 동굴이면 1   p: 아이디, x, z, 유령이면 1
--
-- 서버 로그에도 같은 줄을 적지만, 작은 파일을 찾지 못했을 때만 쓰는 예비입니다.
-- 게임은 로그 파일을 계속 열어 두기 때문에, 윈도우에서 다른 프로그램이 새로 적힌 줄을 늦게 볼 수 있습니다.
-- 작은 파일은 적을 때마다 닫으므로 바로 보입니다.

local TAG = "[CAMPFIRE]"
local FILE = "campfire_voice"
local VERSION = "1.1.0"     -- modinfo.lua 의 version 과 같게 합니다
local NAMES_EVERY = 5       -- 이름은 이 시간(초)마다, 그리고 사람이 바뀔 때 적습니다
local STILL_EVERY = 1       -- 아무도 움직이지 않으면 이 시간(초)마다 한 번만 적습니다

local format, byte, gsub, concat = string.format, string.byte, string.gsub, table.concat
local Clock = GLOBAL.os.time

local function Hex(s)
    return (gsub(s, ".", function(c) return format("%02x", byte(c)) end))
end

-- 따옴표나 역슬래시가 들어와도 줄이 깨지지 않게 합니다
local function Safe(s)
    return (gsub(tostring(s), "[^%w_%-]", ""))
end

local function Line(state, rest)
    state.order = state.order + 1
    return format("%s{\"v\":1,\"w\":\"%s\",\"r\":%.0f,\"s\":%d,\"t\":%.0f,%s}", TAG, state.world, state.run, state.order, Clock(), rest)
end

-- 파일을 못 적어도 게임은 멈추지 않게 합니다
local function Save(text)
    GLOBAL.pcall(function() GLOBAL.TheSim:SetPersistentString(FILE, text, false) end)
end

local function Places(state, places)
    return Line(state, format("\"c\":%d,\"p\":[%s]", state.cave, places))
end

local function Record(world, state, now)
    -- 세계가 열리면 빈 파일을 먼저 만들어 둡니다. 아무도 안 간 동굴의 파일도 웹페이지가 미리 찾아 둘 수 있습니다
    if state.order == 0 then
        Save(Places(state, "") .. "\n")
    end

    local places, names, who = {}, {}, {}
    for _, player in ipairs(GLOBAL.AllPlayers) do
        local id = player.userid
        if id ~= nil and id ~= "" and player:IsValid() then
            local x, _, z = player.Transform:GetWorldPosition()
            if x ~= nil then
                id = Safe(id)
                places[#places + 1] = format("[\"%s\",%.1f,%.1f,%d]", id, x, z, player:HasTag("playerghost") and 1 or 0)
                names[#names + 1] = format("[\"%s\",\"%s\"]", id, Hex(tostring(player.name or "")))
                who[#who + 1] = id
            end
        end
    end

    local everyone = concat(who, ",")
    if everyone ~= state.who or (#who > 0 and now - state.names >= NAMES_EVERY) then
        state.who, state.names = everyone, now
        state.nameline = Line(state, format("\"m\":\"%s\",\"n\":[%s]", VERSION, concat(names, ",")))
        print(state.nameline)
        state.places = nil
    end

    -- 아무도 없으면 비었다고 한 번만 적고 조용히 있습니다
    local line = concat(places, ",")
    if line ~= state.places or (#places > 0 and now - state.at >= STILL_EVERY) then
        state.places, state.at = line, now
        local placeline = Places(state, line)
        print(placeline)
        Save((state.nameline or "") .. "\n" .. placeline .. "\n")
    end
end

AddSimPostInit(function()
    local world = GLOBAL.TheWorld
    if world == nil or not world.ismastersim then
        return
    end

    local state =
    {
        world = Safe(world.meta ~= nil and world.meta.session_identifier or GLOBAL.TheShard:GetShardId()),
        cave = world:HasTag("cave") and 1 or 0,
        run = Clock(), order = 0,
        who = "", names = -NAMES_EVERY, at = -STILL_EVERY, places = "",
    }
    local every = 1 / (GetModConfigData("per_second") or 5)
    -- "Static" 작업이라서 게임을 일시정지해도 계속 돕니다
    world:DoStaticPeriodicTask(every, function()
        Record(world, state, GLOBAL.GetStaticTime())
    end)
end)
