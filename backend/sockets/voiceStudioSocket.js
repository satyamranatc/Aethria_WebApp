/**
 * Aethria Voice Studio Real-Time Synchronization Socket Handler
 * Powers the Android Remote Control app connection with Desktop Voice Studio
 */

import User from "../models/User.js";
import { verifyToken } from "../utils/authToken.js";

export function initVoiceStudioSockets(io) {
  // A room can run commands on someone's canvas, so only signed-in users may connect
  io.use(async (socket, next) => {
    try {
      const { id } = verifyToken(socket.handshake.auth?.token);
      if (!(await User.exists({ _id: id }))) throw new Error("Unknown user");
      socket.data.userId = String(id);
      next();
    } catch {
      next(new Error("Sign in to use the phone remote."));
    }
  });

  const activeRooms = new Map(); // roomId -> { desktopSockets: Set, mobileSockets: Set }

  io.on("connection", (socket) => {
    let currentRoomId = null;
    let clientRole = "unknown";

    // 1. Join a Studio Pairing Room (e.g., "AETH-7492" or "user_<id>")
    socket.on("studio:join", ({ roomId, role = "mobile" } = {}) => {
      if (typeof roomId !== "string" || !roomId.trim()) return;
      const roomCode = roomId.trim().toUpperCase().slice(0, 40);
      // The same code used by two accounts is two different rooms
      const newRoomId = `${socket.data.userId}:${roomCode}`;

      // If socket is already in a different room, clean up previous room first
      if (currentRoomId && currentRoomId !== newRoomId && activeRooms.has(currentRoomId)) {
        socket.leave(currentRoomId);
        const prevRoom = activeRooms.get(currentRoomId);
        if (clientRole === "desktop") {
          prevRoom.desktopSockets.delete(socket.id);
        } else {
          prevRoom.mobileSockets.delete(socket.id);
        }

        if (prevRoom.desktopSockets.size === 0 && prevRoom.mobileSockets.size === 0) {
          activeRooms.delete(currentRoomId);
        } else {
          io.to(currentRoomId).emit("studio:peer_status", {
            hasDesktop: prevRoom.desktopSockets.size > 0,
            hasMobile: prevRoom.mobileSockets.size > 0,
            desktopCount: prevRoom.desktopSockets.size,
            mobileCount: prevRoom.mobileSockets.size,
            leftRole: clientRole
          });
        }
      }

      currentRoomId = newRoomId;
      clientRole = role;

      socket.join(currentRoomId);

      if (!activeRooms.has(currentRoomId)) {
        activeRooms.set(currentRoomId, {
          desktopSockets: new Set(),
          mobileSockets: new Set()
        });
      }

      const roomData = activeRooms.get(currentRoomId);
      if (role === "desktop") {
        roomData.desktopSockets.add(socket.id);
      } else {
        roomData.mobileSockets.add(socket.id);
      }

      console.log(`[Socket] ${role} (${socket.id}) joined studio room ${currentRoomId}`);

      // Notify the room about peer status
      io.to(currentRoomId).emit("studio:peer_status", {
        hasDesktop: roomData.desktopSockets.size > 0,
        hasMobile: roomData.mobileSockets.size > 0,
        desktopCount: roomData.desktopSockets.size,
        mobileCount: roomData.mobileSockets.size,
        joinedRole: role
      });

      // Confirm to joiner
      socket.emit("studio:joined", {
        roomId: roomCode,
        role,
        hasPeer: role === "mobile" ? roomData.desktopSockets.size > 0 : roomData.mobileSockets.size > 0
      });
    });

    // 2. Mobile sends voice prompt to Desktop Canvas
    socket.on("studio:voice_command", (data) => {
      if (!currentRoomId) return;
      console.log(`[Socket] Voice command from ${socket.id} in ${currentRoomId}:`, data?.text?.slice(0, 50));
      socket.to(currentRoomId).emit("studio:remote_voice_command", {
        text: data?.text || "",
        sender: clientRole,
        timestamp: Date.now()
      });
    });

    // 3. Mobile sends remote control action (viewport, save, clear, vs code push)
    socket.on("studio:control_action", (data) => {
      if (!currentRoomId) return;
      console.log(`[Socket] Control action from ${socket.id} in ${currentRoomId}:`, data?.action);
      socket.to(currentRoomId).emit("studio:remote_control_action", {
        action: data?.action, // 'set_viewport' | 'save_build' | 'clear_canvas' | 'push_vscode' | 'undo'
        payload: data?.payload || null,
        sender: clientRole
      });
    });

    // 4. Desktop reports live state (idle, thinking, rendering, assistant reply)
    socket.on("studio:state_update", (state) => {
      if (!currentRoomId) return;
      socket.to(currentRoomId).emit("studio:desktop_state", {
        ...state,
        timestamp: Date.now()
      });
    });

    // 5. Chat message sync
    socket.on("studio:chat_message", (message) => {
      if (!currentRoomId) return;
      socket.to(currentRoomId).emit("studio:new_chat_message", message);
    });

    // 6. Project Selection Sync
    socket.on("studio:select_project", (data) => {
      if (!currentRoomId) return;
      console.log(`[Socket] Project selected in ${currentRoomId}:`, data?.projectName || data?.projectId);
      socket.to(currentRoomId).emit("studio:project_selected", {
        ...data,
        sender: clientRole,
        timestamp: Date.now()
      });
    });

    // 7. Project Created Sync
    socket.on("studio:project_created", (data) => {
      if (!currentRoomId) return;
      console.log(`[Socket] New project created in ${currentRoomId}:`, data?.project?.name);
      socket.to(currentRoomId).emit("studio:project_created", {
        ...data,
        sender: clientRole,
        timestamp: Date.now()
      });
    });

    // Clean disconnect
    socket.on("disconnect", () => {
      if (currentRoomId && activeRooms.has(currentRoomId)) {
        const roomData = activeRooms.get(currentRoomId);
        if (clientRole === "desktop") {
          roomData.desktopSockets.delete(socket.id);
        } else {
          roomData.mobileSockets.delete(socket.id);
        }

        if (roomData.desktopSockets.size === 0 && roomData.mobileSockets.size === 0) {
          activeRooms.delete(currentRoomId);
        } else {
          io.to(currentRoomId).emit("studio:peer_status", {
            hasDesktop: roomData.desktopSockets.size > 0,
            hasMobile: roomData.mobileSockets.size > 0,
            desktopCount: roomData.desktopSockets.size,
            mobileCount: roomData.mobileSockets.size,
            leftRole: clientRole
          });
        }
      }
      console.log(`[Socket] ${clientRole} (${socket.id}) disconnected`);
    });
  });
}
