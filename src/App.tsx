import { useEffect, useState } from "react";
import { supabase } from "./supabase";

const BOARD_SIZE = 64;
const PLAYER_COUNT = 4;
const START_POSITIONS = [0, 16, 32, 48] as const;
const PLAYER_COLORS = ["#ef4444", "#3b82f6", "#22c55e", "#a855f7"] as const;
// P1 = red, P2 = blue, P3 = green, P4 = purple


type GameState = {
  room_id: string;
  turn: number;
  payload: {
    positions: number[]; // length 4, index = player, value = position (0..63)
  };
};

type Room = { 
  id: string; 
  code: string; 
  status: "open" | "playing" | "finished"; 
  created_by?: string | null;  // optional, since your schema has it
};


type Seat = {
  room_id: string;
  user_id: string | null;
  slot: number;
  is_ready: boolean;
};

type ChatMessage = {
  id: number;
  room_id: string;
  author_slot: number | null;
  text: string;
  created_at: string;
};



function randomCode() {
  return Math.random().toString(36).slice(2, 6).toUpperCase();
}

export default function App() {
  const [room, setRoom] = useState<Room | null>(null);
  const [state, setState] = useState<GameState | null>(null);
  const [joinCode, setJoinCode] = useState("");
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [playerIndex, setPlayerIndex] = useState<number | null>(null);
  const [seats, setSeats] = useState<Seat[]>([]);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [chatInput, setChatInput] = useState("");



  // Subscribe to realtime state changes for the current room
  useEffect(() => {
    if (!room) return;
    const channel = supabase
      .channel(`room:${room.id}`)
      .on(
        "postgres_changes",
        {
          event: "*",
          schema: "public",
          table: "state",
          filter: `room_id=eq.${room.id}`,
        },
        (payload) => setState(payload.new as GameState)
      )
      .subscribe();

    return () => {
      supabase.removeChannel(channel);
    };
  }, [room?.id]);

  useEffect(() => {
  if (!room) return;

  const channel = supabase
    .channel(`seats:${room.id}`)
    .on(
      "postgres_changes",
      {
        event: "*",
        schema: "public",
        table: "seats",
        filter: `room_id=eq.${room.id}`,
      },
      async () => {
        const { data: seatRows } = await supabase
          .from("seats")
          .select("*")
          .eq("room_id", room.id);
        setSeats((seatRows || []) as Seat[]);
      }
    )
    .subscribe();

  return () => {
    supabase.removeChannel(channel);
  };
}, [room?.id]);

useEffect(() => {
  if (!room) return;

  const channel = supabase
    .channel(`room-meta:${room.id}`)
    .on(
      "postgres_changes",
      {
        event: "*",
        schema: "public",
        table: "rooms",
        filter: `id=eq.${room.id}`,
      },
      (payload) => {
        const newRoom = payload.new as Room;
        setRoom((prev) => (prev ? { ...prev, ...newRoom } : newRoom));
      }
    )
    .subscribe();

  return () => {
    supabase.removeChannel(channel);
  };
}, [room?.id]);

  // 🔔 Subscribe to chat messages for this room
useEffect(() => {
  if (!room) return;

  const channel = supabase
    .channel(`chat:${room.id}`)
    .on(
      "postgres_changes",
      {
        event: "*",
        schema: "public",
        table: "chat_messages",
        filter: `room_id=eq.${room.id}`,
      },
      (payload) => {
        if (payload.eventType === "INSERT") {
          setMessages((prev) => [...prev, payload.new as ChatMessage]);
        }
      }
    )
    .subscribe();

  return () => {
    supabase.removeChannel(channel);
  };
}, [room?.id]);




  async function createRoom() {
    setErrorMsg(null);
    setLoading(true);
    try {
      const code = randomCode();
      const { data: newRoom, error } = await supabase
        .from("rooms")
        .insert({ code, status: "open" })
        .select()
        .single();
      if (error) throw error;

      // Create initial state row: 4 players at 0, 16, 32, 48
      const { data: st, error: sErr } = await supabase
        .from("state")
        .insert({
          room_id: newRoom.id,
          turn: 0,
          payload: { positions: [...START_POSITIONS] },
        })
        .select()
        .single();
      if (sErr) throw sErr;

      setRoom(newRoom as Room);
      setState(st as GameState);
      setPlayerIndex(null);

      // fetch current seats (should be empty initially)
      const { data: seatRows, error: seatErr } = await supabase
        .from("seats")
        .select("*")
        .eq("room_id", newRoom.id);

      if (!seatErr && seatRows) {
        setSeats(seatRows as Seat[]);
      }

      // Fetch initial chat messages (probably empty)
      const { data: msgRows } = await supabase
        .from("chat_messages")
        .select("*")
        .eq("room_id", newRoom.id)
        .order("created_at", { ascending: true });

      setMessages((msgRows || []) as ChatMessage[]);



    } catch (e: any) {
      setErrorMsg(e.message ?? String(e));
    } finally {
      setLoading(false);
    }
  }

  async function joinByCode() {
    setErrorMsg(null);
    setLoading(true);
    try {
      const code = joinCode.trim().toUpperCase();
      const { data: rm, error } = await supabase
        .from("rooms")
        .select("*")
        .eq("code", code)
        .single();
      if (error) throw new Error("Room not found");
      

      // Fetch existing state
      const { data: st, error: sErr } = await supabase
        .from("state")
        .select("*")
        .eq("room_id", rm.id)
        .single();
      if (sErr) throw sErr;

      setRoom(rm as Room);
      setState(st as GameState);
      setPlayerIndex(null);

      const { data: seatRows, error: seatErr } = await supabase
        .from("seats")
        .select("*")
        .eq("room_id", rm.id);

      if (!seatErr && seatRows) {
        setSeats(seatRows as Seat[]);
      }

      const { data: msgRows } = await supabase
        .from("chat_messages")
        .select("*")
        .eq("room_id", rm.id)
        .order("created_at", { ascending: true });

      setMessages((msgRows || []) as ChatMessage[]);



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

  async function makeMove() {
  if (!state || !room) return;

  // 🚫 Block moves until game starts
  if (room.status !== "playing") {
    alert("The game hasn't started yet!");
    return;
  }

  if (playerIndex == null) {
    alert("Pick a player (P1–P4) first in this tab.");
    return;
  }
  
  // Whose turn is it? (0..3)
  const currentPlayer = state.turn % PLAYER_COUNT;

  if (currentPlayer !== playerIndex) {
    alert(`It’s Player ${currentPlayer + 1}'s turn, not yours.`);
    return;
  }

  const positions = [...state.payload.positions];
  const currentPos = positions[currentPlayer] ?? 0;
  const nextPos = (currentPos + 1) % BOARD_SIZE; // move 1 step clockwise
  positions[currentPlayer] = nextPos;

  const { error } = await supabase
    .from("state")
    .update({
      payload: { positions },
      turn: state.turn + 1,
    })
    .eq("room_id", room.id);

  if (error) alert(error.message);
}

function isSlotTaken(slot: number): boolean {
  return seats.some((s) => s.slot === slot);
}

async function claimSeat(slot: number) {
  if (!room) return;

  // If we already are this player, nothing to do
  if (playerIndex === slot) return;

  // Try to create a seat row for this slot
  const { error } = await supabase.from("seats").insert({
    room_id: room.id,
    slot,
    user_id: null, // you can wire this to auth later
    is_ready: false,
  });

  if (error) {
    // Most likely unique violation: (room_id, slot) already exists
    alert(`Player ${slot + 1} is already taken.`);
    return;
  }

  // If we previously occupied another slot, free it
  if (playerIndex != null) {
    await supabase
      .from("seats")
      .delete()
      .eq("room_id", room.id)
      .eq("slot", playerIndex);
  }

  // Refresh seats from DB so isSlotTaken() sees the latest
  const { data: seatRows, error: seatErr } = await supabase
    .from("seats")
    .select("*")
    .eq("room_id", room.id);

  if (!seatErr && seatRows) {
    setSeats(seatRows as Seat[]);
  }

  setPlayerIndex(slot);
}



async function releaseSeat() {
  if (!room || playerIndex == null) {
    setPlayerIndex(null);
    return;
  }

  await supabase
    .from("seats")
    .delete()
    .eq("room_id", room.id)
    .eq("slot", playerIndex);

  // Refresh seats from DB
  const { data: seatRows, error: seatErr } = await supabase
    .from("seats")
    .select("*")
    .eq("room_id", room.id);

  if (!seatErr && seatRows) {
    setSeats(seatRows as Seat[]);
  }

  setPlayerIndex(null);
}

async function toggleReady(slot: number) {
  if (!room) return;

  const current = seats.find(s => s.slot === slot);
  if (!current) return;

  await supabase
    .from("seats")
    .update({ is_ready: !current.is_ready })
    .eq("room_id", room.id)
    .eq("slot", slot);

  // Refresh seats locally
  const { data: seatRows } = await supabase
    .from("seats")
    .select("*")
    .eq("room_id", room.id);

  setSeats((seatRows || []) as Seat[]);
}

async function sendChat() {
  if (!room) return;

  const text = chatInput.trim();
  if (!text) return;

  const { error } = await supabase.from("chat_messages").insert({
    room_id: room.id,
    author_slot: playerIndex, // can be null if not chosen
    text,
  });

  if (error) {
    alert("Error sending message: " + error.message);
    return;
  }

  // Realtime will deliver the new message; just clear input locally
  setChatInput("");
}





// Helper: which players stand on a given circle index?
function playersOnCircle(index: number): number[] {
  if (!state) return [];
  const positions = state.payload.positions || [];
  const here: number[] = [];
  positions.forEach((pos, playerIndex) => {
    if (pos === index) here.push(playerIndex);
  });
  return here;
}

function allPlayersReady() {
  const claimedSeats = seats.filter(s => s.slot != null);
  return claimedSeats.length >= 4 && claimedSeats.every(s => s.is_ready);
}


const currentPlayerIndex = state ? state.turn % PLAYER_COUNT : 0;

return (
  <div
    style={{
      width: "100vw",
      minHeight: "100vh",           // 👈 allow taller than viewport
      display: "flex",
      justifyContent: "center",
      alignItems: "flex-start",     // 👈 start at top
      background: "#262626ff",
      overflowX: "hidden",          // 👈 horizontal hidden is fine
      padding: 10,
    }}
  >
    <div
      style={{
        width: "100%",
        maxWidth: 600,
        margin: "0 auto",
        padding: 10,
        display: "flex",
        flexDirection: "column",
        alignItems: "center",
        textAlign: "center",
      }}
    >

    <h1>Online Circle Runner</h1>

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
        <button
          onClick={closeRoom}
          style={{
            background: "#c33",
            color: "#fff",
            border: "none",
            padding: "6px 12px",
            borderRadius: 4,
            marginBottom: 10,
          }}
        >
          Close Room
        </button>
        <p>
          Room Code: <b>{room.code}</b> &nbsp;|&nbsp; Room ID:{" "}
          <code>{room.id}</code>
        </p>

        {/* Circular board */}
        <div
          style={{
            position: "relative",
            width: "min(90vw, 420px)",    // 👈 shrink on small screens
            height: "min(90vw, 420px)",   // 👈 keep it a square
            margin: "20px auto",
            borderRadius: "50%",
            border: "1px dashed #999",
          }}
        >
          {Array.from({ length: BOARD_SIZE }, (_, i) => {
            // Spread the 64 circles evenly around the ring
            const angle = (i / BOARD_SIZE) * 2 * Math.PI - Math.PI / 2; // start at top
            const radiusPercent = 42; // distance from center (percentage)

            const x = 50 + Math.cos(angle) * radiusPercent;
            const y = 50 + Math.sin(angle) * radiusPercent;

            const here = playersOnCircle(i);

            // Default: empty cell style
            let bg = "#fff";
            let borderColor = "#555";
            let textColor = "#111";
            let label = "";

            if (here.length === 1) {
              // Exactly one player on this circle → color it with that player's color
              const pIndex = here[0];
              bg = PLAYER_COLORS[pIndex];
              borderColor = PLAYER_COLORS[pIndex];
              textColor = "#fff";
              label = `P${pIndex + 1}`;
            } else if (here.length > 1) {
              // More than one player here → special combined style
              bg = "#fbbf24";          // yellow-ish
              borderColor = "#92400e"; // brown-ish
              textColor = "#111";
              label = here.map((p) => `P${p + 1}`).join("");
            }

            return (
              <div
                key={i}
                style={{
                  position: "absolute",
                  left: `${x}%`,
                  top: `${y}%`,
                  transform: "translate(-50%, -50%)",
                  width: 12,                 // smaller circles → no overlap
                  height: 12,
                  borderRadius: "50%",
                  border: `1px solid ${borderColor}`,
                  background: bg,
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "center",
                  fontSize: 7,
                  fontWeight: 600,
                  color: textColor,
                  boxShadow: here.length
                    ? "0 0 4px rgba(0,0,0,0.3)"
                    : "none",
                }}
                title={`Circle ${i}`}
              >
                {label}
              </div>
            );
          })}
        </div>


        {/* Turn + controls */}
        <div style={{ textAlign: "center" }}>
          <p style={{ marginBottom: 4 }}>
            Current Turn: <b>Player {currentPlayerIndex + 1}</b>
          </p>
          <p style={{ marginTop: 0, opacity: 0.75 }}>
            Global Turn Count: {state?.turn ?? 0}
          </p>

          {/* Player selection */}
          <div style={{ marginTop: 12, marginBottom: 8 }}>
            <p style={{ marginBottom: 6 }}>
              This tab is playing as:{" "}
              <b>{playerIndex != null ? `Player ${playerIndex + 1}` : "Not chosen"}</b>
            </p>

            {/* Seat selection (only allowed before game starts) */}
            {playerIndex == null && room.status === "open" && (
              <div style={{ display: "flex", justifyContent: "center", gap: 8 }}>
                {[0, 1, 2, 3].map((i) => {
                  const taken = isSlotTaken(i);
                  return (
                    <button
                      key={i}
                      onClick={() => claimSeat(i)}
                      disabled={taken}
                      style={{
                        padding: "4px 10px",
                        borderRadius: 4,
                        border: "1px solid #444",
                        cursor: taken ? "not-allowed" : "pointer",
                        opacity: taken ? 0.5 : 1,
                      }}
                    >
                      {taken ? `P${i + 1} (taken)` : `Play as P${i + 1}`}
                    </button>
                  );
                })}
              </div>
            )}

            {/* Change player button — only before game starts */}
            {playerIndex != null && room.status === "open" && (
              <button
                onClick={releaseSeat}
                style={{
                  marginTop: 6,
                  padding: "3px 8px",
                  fontSize: 12,
                  borderRadius: 4,
                  border: "1px solid #888",
                  cursor: "pointer",
                  background: "#f5f5f5",
                }}
              >
                Change player
              </button>
            )}

            {/* ⭐ INSERT READY BUTTON RIGHT HERE ⭐ */}
            {playerIndex != null && room.status === "open" && (
              <button
                onClick={() => toggleReady(playerIndex)}
                style={{
                  marginTop: 8,
                  padding: "4px 10px",
                  borderRadius: 4,
                  border: "1px solid #444",
                  cursor: "pointer",
                }}
              >
                {seats.find((s) => s.slot === playerIndex)?.is_ready
                  ? "Unready"
                  : "Ready Up"}
              </button>
            )}
          </div>


          {/* Host-only Start Game button */}
          {room.status === "open" && playerIndex === 0 && (
            <div style={{ marginTop: 12 }}>
              <button
                onClick={async () => {
                  if (!allPlayersReady()) {
                    alert("All players must be ready to start!");
                    return;
                  }

                  const { error } = await supabase
                    .from("rooms")
                    .update({ status: "playing" })
                    .eq("id", room.id);

                  if (error) {
                    alert(error.message);
                  } else {
                    // ✅ update local React state so UI knows we are now playing
                    setRoom((prev) => prev ? { ...prev, status: "playing" } : prev);
                    alert("Game started!");
                  }

                }}
                style={{
                  padding: "6px 16px",
                  borderRadius: 6,
                  background: allPlayersReady() ? "#16a34a" : "#aaa",
                  color: "white",
                  cursor: allPlayersReady() ? "pointer" : "not-allowed"
                }}
                disabled={!allPlayersReady()}
              >
                Start Game
              </button>
            </div>
          )}



          {/* Move button */}
          <button
            onClick={makeMove}
            style={{
              marginTop: 8,
              padding: "8px 16px",
              borderRadius: 6,
              border: "1px solid #333",
              cursor:
                room.status !== "playing" ||
                playerIndex == null ||
                currentPlayerIndex !== playerIndex
                  ? "not-allowed"
                  : "pointer",
              opacity:
                room.status !== "playing" ||
                playerIndex == null ||
                currentPlayerIndex !== playerIndex
                  ? 0.5
                  : 1,
            }}
            disabled={
              playerIndex == null ||
              room.status !== "playing" ||
              currentPlayerIndex !== playerIndex
            }
          >
            {room.status !== "playing"
              ? "Waiting for game to start…"
              : playerIndex == null
              ? "Pick your player above"
              : currentPlayerIndex !== playerIndex
              ? `Waiting for Player ${currentPlayerIndex + 1}…`
              : `Move Forward`}
          </button>




          {/* Chat */}
          <div style={{ 
            marginTop: 24,
            width: "100%",         // Expand to container width
            maxWidth: 400,         // Keep it nicely sized
            textAlign: "center"    // Center the title + input area
          }}>
            <h3 style={{ marginBottom: 8 }}>Chat</h3>

            <div style={{
              maxHeight: 180,
              overflowY: "auto",
              border: "1px solid #ddd",
              borderRadius: 6,
              padding: 8,
              background: "#000000ff",
              fontSize: 13,
              textAlign: "left",   // ⭐ Messages stay readable left-aligned
              margin: "0 auto",    // ⭐ Centers the whole chat box
              width: "100%",
            }}>
              {messages.length === 0 ? (
                <p style={{ opacity: 0.6, margin: 0 }}>
                  No messages yet. Say hi! 👋
                </p>
              ) : (
                messages.map((m) => {
                  const slot = m.author_slot;
                  const from =
                    slot != null ? `P${slot + 1}` : "Someone";
                  const color =
                    slot != null ? PLAYER_COLORS[slot] : "#8f8f8fff";
                  return (
                    <div key={m.id} style={{ marginBottom: 4 }}>
                      <span style={{ fontWeight: 600, color }}>
                        {from}:
                      </span>{" "}
                      <span>{m.text}</span>
                    </div>
                  );
                })
              )}
            </div>

            <div style={{ display: "flex", gap: 8, marginTop: 8 }}>
              <input
                value={chatInput}
                onChange={(e) => setChatInput(e.target.value)}
                placeholder="Type a message…"
                style={{ flex: 1, padding: "6px 8px", borderRadius: 4, border: "1px solid #000000ff" }}
                onKeyDown={(e) => {
                  if (e.key === "Enter" && !e.shiftKey) {
                    e.preventDefault();
                    sendChat();
                  }
                }}
              />
              <button
                onClick={sendChat}
                disabled={!chatInput.trim()}
                style={{
                  padding: "6px 12px",
                  borderRadius: 4,
                  border: "1px solid #333",
                  cursor: chatInput.trim() ? "pointer" : "not-allowed",
                }}
              >
                Send
              </button>
            </div>
          </div>


        </div> 
      </>      //end of room UI fragment */}
    )}         
    </div>     
  </div>       //end of full-screen flex centering container */}
);             //close return 
}
