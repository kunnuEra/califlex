import { groupRoomId, isGroupRoomId, turnIceServer, type TurnConfig } from "../src/lib/chatConfig";

const assert = (condition: boolean, message: string) => {
  if (!condition) throw new Error(message);
};

assert(groupRoomId("123456") === "group:123456", "crew room uses its shared code");
assert(isGroupRoomId("group:123456"), "valid crew room is recognized");
assert(!isGroupRoomId("group:12345") && !isGroupRoomId("peer-id"), "invalid crew ids are rejected");

const config: TurnConfig = {
  urls: "turn:relay.example:3478?transport=udp, turns:relay.example:5349",
  username: "user",
  credential: "credential",
};
const server = turnIceServer(config);
assert(Array.isArray(server?.urls) && server.urls.length === 2, "multiple TURN URLs are supported");
assert(server?.username === "user" && server.credential === "credential", "TURN credentials are passed through");

for (const invalid of [
  { urls: "https://relay.example", username: "user", credential: "secret" },
  { urls: "turn:relay.example:3478", username: "", credential: "secret" },
]) {
  let threw = false;
  try {
    turnIceServer(invalid);
  } catch {
    threw = true;
  }
  assert(threw, "invalid TURN settings are rejected");
}

console.log("PASS crew room ids and TURN config validation");
