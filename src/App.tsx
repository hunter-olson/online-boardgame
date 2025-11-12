import { useEffect, useState } from "react";
import { supabase } from "./supabase";

type GameState = { room_id: string; turn: number; payload: { board: string[] } };
type Room = { id: string; code: string; status: string };

function randomCode() {
  return Math.random().toString(36).slice(2, 6).toUpperCase();
}

export default function App() {
  const [room, setRoom] = useState<Room | null>(null);
  const [state, setState] = useState<GameState | null>(null);
  const [joinCode, setJoinCode] = useState("");
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  // Subscribe to realtime state changes for the current room
  useEffect(() => {
    if (!room) return;
    const channel = supabase
      .channel(`room:${room.id}`)
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "state", filter: `room_id=eq.${room.id}` },
        (payload) => setState(payload.new as GameState)
      )
      .subscribe();
    return () => { supabase.removeChannel(channel); };
  }, [room?.id]);

  async function createRoom() {
    setErrorMsg(null); setLoading(true);
    try {
      const code = randomCode();
      const { data: newRoom, error } = await supabase
        .from("rooms").insert({ code, status: "open" }).select().single();
      if (error) throw error;

      // create initial state row
      const { data: st, error: sErr } = await supabase
        .from("state")
        .insert({ room_id: newRoom.id, turn: 0, payload: { board: Array(9).fill("") } })
        .select()
        .single();
      if (sErr) throw sErr;

      setRoom(newRoom as Room);
      setState(st as GameState);
    } catch (e: any) {
      setErrorMsg(e.message ?? String(e));
    } finally {
      setLoading(false);
    }
  }

  async function joinByCode() {
    setErrorMsg(null); setLoading(true);
    try {
      const code = joinCode.trim().toUpperCase();
      const { data: rm, error } = await supabase
        .from("rooms").select("*").eq("code", code).single();
      if (error) throw new Error("Room not found");
      setRoom(rm as Room);

      // fetch existing state (assumes creator inserted it)
      const { data: st, error: sErr } = await supabase
        .from("state").select("*").eq("room_id", rm.id).single();
      if (sErr) throw sErr;
      setState(st as GameState);
    } catch (e: any) {
      setErrorMsg(e.message ?? String(e));
    } finally {
      setLoading(false);
    }
  }
  async function closeRoom() {
    if (!room) return;
    if (!confirm("Close this room for everyone?")) return;
    try {
      const { error } = await supabase
        .from("rooms")
        .update({ status: "finished" })
        .eq("id", room.id);
      if (error) throw error;
      // optional: delete state to clean up
      await supabase.from("state").delete().eq("room_id", room.id);
      alert("Room closed!");
      setRoom(null);
      setState(null);
    } catch (e: any) {
      alert("Error closing room: " + e.message);
    }
  }


  async function makeMove(index: number) {
    if (!state || !room) return;
    const board = [...state.payload.board];
    if (board[index]) return; // already taken
    const mark = state.turn % 2 === 0 ? "X" : "O";
    board[index] = mark;

    const { error } = await supabase
      .from("state")
      .update({ payload: { board }, turn: state.turn + 1 })
      .eq("room_id", room.id);
    if (error) alert(error.message);
  }

  return (
    <div style={{ fontFamily: "system-ui", maxWidth: 560, margin: "40px auto" }}>
      <h1>Online Board Game</h1>

      {!room && (
        <div style={{ display: "grid", gap: 10, maxWidth: 420 }}>
          <button onClick={createRoom} disabled={loading}>
            {loading ? "Creating…" : "Create Room"}
          </button>
          <div style={{ display: "flex", gap: 8 }}>
            <input
              value={joinCode}
              onChange={(e) => setJoinCode(e.target.value)}
              placeholder="Enter room code (e.g., ABCD)"
              style={{ flex: 1 }}
            />
            <button onClick={joinByCode} disabled={loading || !joinCode.trim()}>
              Join
            </button>
          </div>
          {errorMsg && <p style={{ color: "crimson" }}>Error: {errorMsg}</p>}
        </div>
      )}

      {room && (
        <>
          <button onClick={closeRoom} style={{ background: "#c33", color: "#fff", border: "none", padding: "6px 12px", borderRadius: 4, marginBottom: 10 }}>
          Close Room
          </button>
          <p>
            Room Code: <b>{room.code}</b> &nbsp;|&nbsp; Room ID: <code>{room.id}</code>
          </p>
          <div
            style={{
              display: "grid",
              gridTemplateColumns: "repeat(3, 120px)",
              gap: 6,
              marginTop: 12,
            }}
          >
            {state?.payload.board.map((v, i) => (
              <div
                key={i}
                onClick={() => makeMove(i)}
                style={{
                  border: "1px solid #aaa",
                  height: 120,
                  fontSize: 42,
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "center",
                  cursor: v ? "default" : "pointer",
                  userSelect: "none",
                }}
              >
                {v}
              </div>
            ))}
          </div>
          <p style={{ marginTop: 8 }}>Turn: {state?.turn ?? 0}</p>
          <p style={{ marginTop: 12, opacity: 0.75 }}>
            Open a second browser tab → Join with code <b>{room.code}</b> → click a square here and
            watch it sync there instantly.
          </p>
        </>
      )}
    </div>
  );
}
