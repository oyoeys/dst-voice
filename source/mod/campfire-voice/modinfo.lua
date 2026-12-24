name = "모닥불 음성"
description = [[
돈스타브 투게더용 거리별 음성 페이지 "모닥불 음성"에 쓰는 모드임.
가까운 친구는 크게, 먼 친구는 작게, 화면 왼쪽에 있는 친구는 왼쪽에서 들림.
페이지: https://oyoeys.github.io/dst-voice/

서버를 여는 사람이 켜면 들어오는 친구들도 이 모드가 있어야 함.

플레이어 이름, 위치, 유령인지, 화면을 어느 쪽으로 돌렸는지를 방장 컴퓨터의 작은 파일(campfire_voice)과 서버 로그에 적기만 함.
게임 내용은 안 바꾸고, 게임 서버 말고 다른 곳으로 보내는 것도 없음.

Needed by everyone on the server. Tells the "Campfire Voice" web page where players are and which way their camera faces.
]]
author = "oyoeys"
version = "1.2.0"

api_version = 10

dst_compatible = true
dont_starve_compatible = false
reign_of_giants_compatible = false
shipwrecked_compatible = false

-- 각자 화면 방향은 그 사람 게임만 알기 때문에 모두에게 필요합니다.
client_only_mod = false
all_clients_require_mod = true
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
