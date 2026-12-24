name = "모닥불 음성 - 위치 기록"
description = [[
거리별 음성 웹페이지 "모닥불 음성"에 플레이어 위치를 알려 주는 서버 모드임.
서버 여는 사람만 켜면 됨. 친구들은 이 모드 없어도 접속됨.

플레이어 이름, 위치, 유령인지 아닌지를 내 컴퓨터의 작은 파일(campfire_voice)과 서버 로그에 적기만 함.
게임 내용은 안 바꾸고, 인터넷으로 보내는 것도 없음.

Server only. Writes player positions to a small local file and the server log for the "Campfire Voice" web page.
]]
author = "oyoeys"
version = "1.1.0"

api_version = 10

dst_compatible = true
dont_starve_compatible = false
reign_of_giants_compatible = false
shipwrecked_compatible = false

-- 서버에서만 돕니다. 접속하는 친구에게는 필요 없습니다.
client_only_mod = false
all_clients_require_mod = false
server_filter_tags = { "voice" }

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
}
