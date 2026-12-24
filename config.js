// 필요할 때만 고치는 설정입니다. 고친 뒤 저장하면 바로 적용됩니다.
export default {
  // 친구끼리 처음 만날 때 쓰는 공개 서버. 비워 두면 알아서 고릅니다. 예: ['wss://relay.example.com']
  relays: [],
  // 직접 연결이 안 되는 친구를 위한 중계(TURN) 서버. 예: [{ urls: 'turn:turn.example.com:3478', username: 'id', credential: 'pw' }]
  turn: [],
};
