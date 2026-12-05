import { useEffect, useRef, useState } from 'react';
import AgoraRTC, {
  IAgoraRTCClient,
  IAgoraRTCRemoteUser,
  ICameraVideoTrack,
  IMicrophoneAudioTrack,
} from 'agora-rtc-react';
import { Mic, MicOff, Video, VideoOff, PhoneOff } from 'lucide-react';
import { Button } from '@/components/ui/button';

interface VideoCallProps {
  /** All four come from POST /api/meeting/:id/join */
  appId: string;
  channel: string;
  token: string;
  uid: string;
  onLeave: () => void;
  onError?: (error: Error) => void;
}

/** Plays one remote participant's video into its own tile. */
function RemoteTile({ user }: { user: IAgoraRTCRemoteUser }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (ref.current && user.videoTrack) user.videoTrack.play(ref.current);
    return () => user.videoTrack?.stop();
  }, [user, user.videoTrack]);
  return (
    <div ref={ref} className="relative aspect-video rounded-lg overflow-hidden bg-black">
      {!user.hasVideo && <div className="absolute inset-0 flex items-center justify-center text-white/70 text-sm">Camera off</div>}
    </div>
  );
}

export function VideoCall({ appId, channel, token, uid, onLeave, onError }: VideoCallProps) {
  const clientRef = useRef<IAgoraRTCClient | null>(null);
  // Refs, not state: the cleanup function must see the real tracks to turn the camera off
  const audioRef = useRef<IMicrophoneAudioTrack | null>(null);
  const videoRef = useRef<ICameraVideoTrack | null>(null);
  const localVideoEl = useRef<HTMLDivElement>(null);
  const [remoteUsers, setRemoteUsers] = useState<IAgoraRTCRemoteUser[]>([]);
  const [joined, setJoined] = useState(false);
  const [micOn, setMicOn] = useState(true);
  const [camOn, setCamOn] = useState(true);

  useEffect(() => {
    const client = AgoraRTC.createClient({ mode: 'rtc', codec: 'vp8' });
    clientRef.current = client;
    let cancelled = false;

    const refresh = () => setRemoteUsers([...client.remoteUsers]);
    client.on('user-published', async (user, mediaType) => {
      await client.subscribe(user, mediaType);
      if (mediaType === 'audio') user.audioTrack?.play();
      refresh();
    });
    client.on('user-unpublished', refresh);
    client.on('user-left', refresh);

    (async () => {
      try {
        await client.join(appId, channel, token, uid);
        const [audio, video] = await AgoraRTC.createMicrophoneAndCameraTracks();
        if (cancelled) {
          audio.close();
          video.close();
          return;
        }
        audioRef.current = audio;
        videoRef.current = video;
        if (localVideoEl.current) video.play(localVideoEl.current);
        await client.publish([audio, video]);
        setJoined(true);
      } catch (error) {
        if (!cancelled) onError?.(error as Error);
      }
    })();

    return () => {
      cancelled = true;
      audioRef.current?.close();
      videoRef.current?.close();
      audioRef.current = null;
      videoRef.current = null;
      client.removeAllListeners();
      client.leave().catch(() => {});
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [appId, channel, token, uid]);

  const toggleMic = async () => {
    await audioRef.current?.setEnabled(!micOn);
    setMicOn(!micOn);
  };
  const toggleCam = async () => {
    await videoRef.current?.setEnabled(!camOn);
    setCamOn(!camOn);
  };

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        <div className="relative aspect-video rounded-lg overflow-hidden bg-black">
          <div ref={localVideoEl} className="absolute inset-0" />
          <span className="absolute bottom-2 left-2 text-xs text-white bg-black/50 px-2 py-0.5 rounded">You</span>
          {!joined && <div className="absolute inset-0 flex items-center justify-center text-white">Joining hearing…</div>}
        </div>
        {remoteUsers.map((u) => (
          <RemoteTile key={String(u.uid)} user={u} />
        ))}
      </div>
      {joined && remoteUsers.length === 0 && (
        <p className="text-sm text-muted-foreground">Waiting for the other participants to join…</p>
      )}
      <div className="flex justify-center gap-3">
        <Button variant="outline" size="icon" onClick={toggleMic} aria-label={micOn ? 'Mute microphone' : 'Unmute microphone'}>
          {micOn ? <Mic className="h-4 w-4" /> : <MicOff className="h-4 w-4" />}
        </Button>
        <Button variant="outline" size="icon" onClick={toggleCam} aria-label={camOn ? 'Turn camera off' : 'Turn camera on'}>
          {camOn ? <Video className="h-4 w-4" /> : <VideoOff className="h-4 w-4" />}
        </Button>
        <Button variant="destructive" onClick={onLeave} className="gap-2">
          <PhoneOff className="h-4 w-4" /> Leave
        </Button>
      </div>
    </div>
  );
}
