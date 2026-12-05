import React, { createContext, useContext, useEffect, useState } from "react";
import { io, type Socket } from "socket.io-client";
import { useAuth } from "@/context/AuthContext";

// The chat socket runs on the API server, at its root (not under /api)
const API_URL = import.meta.env.VITE_API_URL || "http://localhost:5000/api";
const SOCKET_URL = API_URL.replace(/\/api\/?$/, "");

const SocketContext = createContext<Socket | null>(null);

/** One chat connection per logged-in user. Disconnects on logout. */
export function SocketProvider({ children }: { children: React.ReactNode }) {
  const { user } = useAuth();
  const [socket, setSocket] = useState<Socket | null>(null);
  const userId = user?.id ?? (user as { _id?: string } | null)?._id;

  useEffect(() => {
    const token = localStorage.getItem("token");
    // Only lawyers and litigants chat
    if (!userId || !token || !["lawyer", "litigant"].includes(user?.role ?? "")) {
      setSocket(null);
      return;
    }
    const s = io(SOCKET_URL, { auth: { token }, transports: ["websocket", "polling"] });
    s.on("connect_error", (err) => console.warn("Chat connection failed:", err.message));
    setSocket(s);
    return () => {
      s.disconnect();
    };
  }, [userId, user?.role]);

  return <SocketContext.Provider value={socket}>{children}</SocketContext.Provider>;
}

/** The chat socket, or null when not logged in as a lawyer or litigant. */
export const useSocket = () => useContext(SocketContext);

/** Emit and wait for the server's ack ({ ok } or { error }). */
export const emitWithAck = <T = any,>(socket: Socket, event: string, data: unknown, timeoutMs = 8000) =>
  new Promise<T>((resolve, reject) => {
    socket.timeout(timeoutMs).emit(event, data, (err: Error | null, response: any) => {
      if (err) return reject(new Error("The server didn't respond"));
      if (response?.error) return reject(new Error(response.error));
      resolve(response as T);
    });
  });
