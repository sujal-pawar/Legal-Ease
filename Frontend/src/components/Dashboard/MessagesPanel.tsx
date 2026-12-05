import { useCallback, useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { MessageSquare } from "lucide-react";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { messages, type Conversation } from "@/services/messages";
import { useSocket } from "@/context/SocketContext";

/** Lawyer/litigant dashboard: chats per case with unread counts, refreshed live when a message arrives. */
export function MessagesPanel() {
  const socket = useSocket();
  const [conversations, setConversations] = useState<Conversation[]>([]);
  const [loading, setLoading] = useState(true);

  const load = useCallback(() => {
    messages.conversations()
      .then(setConversations)
      .catch(() => setConversations([]))
      .finally(() => setLoading(false));
  }, []);

  useEffect(() => { load(); }, [load]);

  useEffect(() => {
    if (!socket) return;
    socket.on("message:notify", load);
    return () => { socket.off("message:notify", load); };
  }, [socket, load]);

  const totalUnread = conversations.reduce((n, c) => n + c.unread, 0);

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <MessageSquare className="h-5 w-5" /> Messages
          {totalUnread > 0 && <Badge>{totalUnread} new</Badge>}
        </CardTitle>
        <CardDescription>Chats between you and your lawyer or client, one per case.</CardDescription>
      </CardHeader>
      <CardContent>
        {loading ? (
          <p className="text-sm text-muted-foreground">Loading…</p>
        ) : conversations.length === 0 ? (
          <p className="text-sm text-muted-foreground">
            No chats yet. A chat opens on a case once a lawyer has accepted a litigant's request.
          </p>
        ) : (
          <ul className="divide-y">
            {conversations.map((c) => (
              <li key={c.caseId}>
                <Link to={`/cases/${c.caseId}#chat`} className="flex items-center justify-between gap-3 py-3 hover:bg-secondary/40 rounded px-2 -mx-2">
                  <div className="min-w-0">
                    <p className="font-medium truncate">
                      {c.otherParty?.fullName ?? "Unknown"} <span className="font-normal text-muted-foreground">· {c.caseNumber}</span>
                    </p>
                    <p className="text-sm text-muted-foreground truncate">
                      {c.lastMessage ? c.lastMessage.content : "No messages yet"}
                    </p>
                  </div>
                  <div className="flex flex-col items-end gap-1 shrink-0">
                    {c.lastMessage && (
                      <span className="text-xs text-muted-foreground">{new Date(c.lastMessage.createdAt).toLocaleDateString()}</span>
                    )}
                    {c.unread > 0 && <Badge>{c.unread}</Badge>}
                  </div>
                </Link>
              </li>
            ))}
          </ul>
        )}
      </CardContent>
    </Card>
  );
}
