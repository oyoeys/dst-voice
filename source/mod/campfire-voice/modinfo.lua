name = "모닥불 음성 (Campfire Voice)"
description = [[
돈스타브 투게더용 거리별 음성 채팅 모드임. 가까우면 크게, 멀면 작게 들림.
화면 왼쪽에 있는 친구는 왼쪽 귀에서 들림.

음성은 웹페이지로 함. 크롬이나 엣지로 들어가면 됨.
https://oyoeys.github.io/dst-voice/
게임하면서 V 누르면 마이크 켜고 끌 수 있음. (키는 설정에서 바꿀 수 있음)

플레이어 이름, 위치, 유령인지, 화면 방향을 방장 컴퓨터의 작은 파일(campfire_voice)과 서버 로그에 적기만 함.
게임 내용은 안 바꿈.

Proximity voice chat. Voice is through the web page above. Everyone on the server needs this mod.
]]
author = "oyoeys"
version = "1.3.0"

api_version = 10

dst_compatible = true
dont_starve_compatible = false
reign_of_giants_compatible = false
shipwrecked_compatible = false

-- 각자 화면 방향은 그 사람 게임만 알기 때문에 모두에게 필요합니다.
client_only_mod = false
all_clients_require_mod = true
server_filter_tags = { "voice", "proximity voice" }

icon_atlas = "modicon.xml"
icon = "modicon.tex"

local keys = { { description = "쓰지 않음", data = "OFF" } }
local letters = "BCGHIJKLNORTUVXYZ"
for i = 1, #letters do
    local ch = letters:sub(i, i)
    keys[#keys + 1] = { description = ch, data = "KEY_" .. ch }
end
for i = 5, 11 do
    keys[#keys + 1] = { description = "F" .. i, data = "KEY_F" .. i }
end

configuration_options =
{
    {
        name = "per_second",
        label = "위치 기록 횟수",
        hover = "많을수록 소리가 부드럽게 바뀌고, 파일에 더 자주 적습니다.",
        options =
        {
            { description = "초당 3번", data = 3 },
            { description = "초당 5번", data = 5 },
            { description = "초당 10번", data = 10 },
        },
        default = 5,
    },
    {
        name = "mic_key",
        label = "마이크 켜기/끄기 키",
        hover = "게임하면서 이 키를 누르면 음성 페이지의 마이크가 켜지거나 꺼집니다. 각자 따로 정합니다.",
        options = keys,
        default = "KEY_V",
        client = true,
    },
}
