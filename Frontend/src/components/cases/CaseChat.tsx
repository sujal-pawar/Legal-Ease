import { useCallback, useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { CheckCheck, Send } from "lucide-react";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { emitWithAck, useSocket } from "@/context/SocketContext";
import { messages as messagesApi, type ChatMessage } from "@/services/messages";

interface CaseChatProps {
  caseId: string;
  currentUserId: string;
  /** Name of the other person, for the header */
  otherName?: string;
}

const MAX_LENGTH = 2000;

/** Live chat between the case's lawyer and litigant. History over REST, live messages over the socket. */
export function CaseChat({ caseId, currentUserId, otherName }: CaseChatProps) {
  const socket = useSocket();
  const [items, setItems] = useState<ChatMessage[]>([]);
  const [hasMore, setHasMore] = useState(false);
  const [loading, setLoading] = useState(true);
  const [joined, setJoined] = useState(false);
  const [text, setText] = useState("");
  const [sending, setSending] = useState(false);
  const [otherTyping, setOtherTyping] = useState(false);
  const [otherReadAll, setOtherReadAll] = useState(false);
  const listRef = useRef<HTMLDivElement>(null);
  const typingTimer = useRef<ReturnType<typeof setTimeout>>();
  const lastTypingSent = useRef(0);

  const scrollToEnd = () => requestAnimationFrame(() => {
    if (listRef.current) listRef.current.scrollTop = listRef.current.scrollHeight;
  });

  const addMessage = useCallback((m: ChatMessage) => {
    setItems((list) => (list.some((x) => x._id === m._id) ? list : [...list, m]));
    scrollToEnd();
  }, []);

  const markRead = useCallback(() => {
    if (socket && joined && document.visibilityState === "visible") {
      emitWithAck(socket, "message:read", { caseId }).catch(() => {});
    }
  }, [socket, joined, caseId]);

  // History
  useEffect(() => {
    setLoading(true);
    messagesApi.history(caseId)
      .then(({ messages, hasMore }) => {
        setItems(messages);
        setHasMore(hasMore);
        const mine = messages.filter((m) => m.sender._id === currentUserId);
        setOtherReadAll(mine.length > 0 && mine.every((m) => m.readBy.length > 1));
        scrollToEnd();
      })
      .catch(() => toast.error("Could not load the chat"))
      .finally(() => setLoading(false));
  }, [caseId, currentUserId]);

  // Live updates
  useEffect(() => {
    if (!socket) return;
    let active = true;
    const join = () => emitWithAck(socket, "case:join", { caseId })
      .then(() => active && setJoined(true))
      .catch((err) => active && toast.error(err.message));
    join();
    socket.on("connect", join); // rejoin after a reconnect

    const onNew = ({ message }: { message: ChatMessage }) => {
      if (message.caseId !== caseId) return;
      addMessage(message);
      if (message.sender._id !== currentUserId) {
        setOtherTyping(false);
        emitWithAck(socket, "message:read", { caseId }).catch(() => {});
      } else {
        setOtherReadAll(false);
      }
    };
    const onRead = ({ caseId: id, userId }: { caseId: string; userId: string }) => {
      if (id === caseId && userId !== currentUserId) setOtherReadAll(true);
    };
    const onTyping = ({ caseId: id, userId }: { caseId: string; userId: string }) => {
      if (id !== caseId || userId === currentUserId) return;
      setOtherTyping(true);
      clearTimeout(typingTimer.current);
      typingTimer.current = setTimeout(() => setOtherTyping(false), 3000);
    };
    socket.on("message:new", onNew);
    socket.on("message:read", onRead);
    socket.on("typing", onTyping);

    return () => {
      active = false;
      setJoined(false);
      socket.off("connect", join);
      socket.off("message:new", onNew);
      socket.off("message:read", onRead);
      socket.off("typing", onTyping);
      socket.emit("case:leave", { caseId });
      clearTimeout(typingTimer.current);
    };
  }, [socket, caseId, currentUserId, addMessage]);

  // Mark as read once joined, and whenever the tab becomes visible again
  useEffect(() => {
    markRead();
    document.addEventListener("visibilitychange", markRead);
    return () => document.removeEventListener("visibilitychange", markRead);
  }, [markRead]);

  const loadOlder = async () => {
    if (!items.length) return;
    try {
      const { messages, hasMore } = await messagesApi.history(caseId, items[0].createdAt);
      setItems((list) => [...messages, ...list]);
      setHasMore(hasMore);
    } catch {
      toast.error("Could not load older messages");
    }
  };

  const send = async (e?: React.FormEvent) => {
    e?.preventDefault();
    const content = text.trim();
    if (!content || !socket) return;
    try {
      setSending(true);
      const { message } = await emitWithAck<{ message: ChatMessage }>(socket, "message:send", { caseId, content });
      addMessage(message);
      setText("");
      setOtherReadAll(false);
    } catch (err: any) {
      toast.error(err.message || "Message not sent");
    } finally {
      setSending(false);
    }
  };

  const onType = (value: string) => {
    setText(value);
    // Tell the other side at most every 2 seconds
    if (socket && joined && Date.now() - lastTypingSent.current > 2000) {
      lastTypingSent.current = Date.now();
      socket.emit("typing", { caseId });
    }
  };

  const lastMineIndex = items.map((m) => m.sender._id).lastIndexOf(currentUserId);

  return (
    <Card id="chat">
      <CardHeader className="pb-3">
        <CardTitle className="text-lg">Chat{otherName ? ` with ${otherName}` : ""}</CardTitle>
        <CardDescription>
          Private to you and {otherName ?? "the other party"}. {!socket || !joined ? "Connecting…" : ""}
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-3">
        <div ref={listRef} className="h-80 overflow-y-auto rounded-md border bg-secondary/20 p-3 space-y-2" aria-live="polite">
          {hasMore && (
            <div className="text-center"><Button variant="ghost" size="sm" onClick={loadOlder}>Load older messages</Button></div>
          )}
          {loading ? (
            <p className="text-sm text-muted-foreground text-center">Loading…</p>
          ) : items.length === 0 ? (
            <p className="text-sm text-muted-foreground text-center pt-24">No messages yet. Say hello.</p>
          ) : (
            items.map((m, i) => {
              const mine = m.sender._id === currentUserId;
              return (
                <div key={m._id} className={`flex ${mine ? "justify-end" : "justify-start"}`}>
                  <div className={`max-w-[80%] rounded-lg px-3 py-2 text-sm ${mine ? "bg-primary text-primary-foreground" : "bg-background border"}`}>
                    <p className="whitespace-pre-wrap break-words">{m.content}</p>
                    <p className={`mt-1 flex items-center gap-1 text-[11px] ${mine ? "text-primary-foreground/70" : "text-muted-foreground"}`}>
                      {new Date(m.createdAt).toLocaleString([], { dateStyle: "short", timeStyle: "short" })}
                      {mine && i === lastMineIndex && otherReadAll && <><CheckCheck className="h-3 w-3" /> Read</>}
                    </p>
                  </div>
                </div>
              );
            })
          )}
        </div>
        {otherTyping && <p className="text-xs text-muted-foreground">{otherName ?? "The other person"} is typing…</p>}
        <form onSubmit={send} className="flex gap-2 items-end">
          <Textarea
            rows={2}
            maxLength={MAX_LENGTH}
            value={text}
            placeholder={joined ? "Write a message" : "Connecting…"}
            disabled={!joined}
            onChange={(e) => onType(e.target.value)}
            onKeyDown={(e) => {
              // Enter sends, Shift+Enter adds a new line
              if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); send(); }
            }}
            aria-label="Message"
          />
          <Button type="submit" disabled={!joined || sending || !text.trim()} aria-label="Send message">
            <Send className="h-4 w-4" />
          </Button>
        </form>
      </CardContent>
    </Card>
  );
}
