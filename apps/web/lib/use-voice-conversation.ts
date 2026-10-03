"use client";

import type { AgentEvent, AudioFormat } from "@voice-agent/shared";
import { useCallback, useEffect, useRef, useState } from "react";
import { type Microphone, startMicrophone } from "./audio/microphone";
import { AudioPlayer } from "./audio/player";

export type CallStatus = "idle" | "connecting" | "live" | "ending";

export type TranscriptEntry = {
  key: string;
  role: "user" | "assistant";
  text: string;
  interrupted: boolean;
};

type Connection = {
  conversationId: string;
  socket: WebSocket;
  player: AudioPlayer;
  microphone: Microphone | null;
  audio: AudioFormat | null;
};

const endUrl = (conversationId: string) => `/api/conversations/${conversationId}/end`;

function notifyEnded(conversationId: string) {
  void fetch(endUrl(conversationId), { method: "POST", keepalive: true }).catch(() => {});
}

export function useVoiceConversation() {
  const [status, setStatus] = useState<CallStatus>("idle");
  const [entries, setEntries] = useState<TranscriptEntry[]>([]);
  const [partial, setPartial] = useState("");
  const [error, setError] = useState<string | null>(null);
  const connection = useRef<Connection | null>(null);

  const upsert = useCallback((entry: TranscriptEntry, append = false) => {
    setEntries((current) => {
      const index = current.findIndex((item) => item.key === entry.key);
      if (index === -1) return [...current, entry];
      const existing = current[index];
      const text = append && existing ? existing.text + entry.text : entry.text;
      return current.map((item, i) => (i === index ? { ...entry, text } : item));
    });
  }, []);

  const cleanUp = useCallback(async () => {
    const active = connection.current;
    connection.current = null;
    setStatus("idle");
    setPartial("");
    if (!active) return;
    notifyEnded(active.conversationId);
    if (active.socket.readyState <= WebSocket.OPEN) active.socket.close();
    await active.microphone?.stop();
    await active.player.close();
  }, []);

  const handleEvent = useCallback(
    async (event: AgentEvent, active: Connection) => {
      if (event.type === "ready") {
        if (!event.audio) {
          setError("Voice is not enabled on the agent.");
          await cleanUp();
          return;
        }
        active.audio = event.audio;
        active.microphone = await startMicrophone({
          sampleRate: event.audio.inputSampleRate,
          onFrame: (frame) => {
            if (active.socket.readyState === WebSocket.OPEN) active.socket.send(frame);
          },
        });
        setStatus("live");
      } else if (event.type === "user_partial") {
        setPartial(event.text);
      } else if (event.type === "transcript") {
        setPartial("");
        upsert({ key: `u-${event.seq}`, role: event.role, text: event.text, interrupted: false });
      } else if (event.type === "assistant_delta") {
        upsert(
          { key: `a-${event.seq}`, role: "assistant", text: event.text, interrupted: false },
          true,
        );
      } else if (event.type === "assistant_done") {
        upsert({
          key: `a-${event.seq}`,
          role: "assistant",
          text: event.text,
          interrupted: event.interrupted,
        });
      } else if (event.type === "audio_clear") {
        active.player.clear();
      } else if (event.type === "error") {
        setError(event.message);
      } else if (event.type === "ended") {
        await cleanUp();
      }
    },
    [cleanUp, upsert],
  );

  const start = useCallback(async () => {
    if (connection.current) return;
    setError(null);
    setEntries([]);
    setStatus("connecting");
    const player = new AudioPlayer();
    await player.resume();
    try {
      const response = await fetch("/api/conversations", { method: "POST" });
      if (!response.ok) throw new Error("Could not start a conversation.");
      const { conversationId, wsUrl } = (await response.json()) as {
        conversationId: string;
        wsUrl: string;
      };
      const socket = new WebSocket(wsUrl);
      socket.binaryType = "arraybuffer";
      const active: Connection = {
        conversationId,
        socket,
        player,
        microphone: null,
        audio: null,
      };
      connection.current = active;
      socket.onmessage = (message) => {
        if (message.data instanceof ArrayBuffer) {
          if (active.audio) player.play(message.data, active.audio.outputSampleRate);
          return;
        }
        handleEvent(JSON.parse(String(message.data)) as AgentEvent, active).catch((cause) => {
          setError(cause instanceof Error ? cause.message : "Microphone failed to start.");
          void cleanUp();
        });
      };
      socket.onclose = () => {
        if (connection.current === active) void cleanUp();
      };
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not start a conversation.");
      await player.close();
      await cleanUp();
    }
  }, [cleanUp, handleEvent]);

  const end = useCallback(() => {
    const active = connection.current;
    if (!active) return;
    setStatus("ending");
    void active.microphone?.stop();
    active.microphone = null;
    if (active.socket.readyState === WebSocket.OPEN) {
      active.socket.send(JSON.stringify({ type: "end" }));
    } else {
      void cleanUp();
    }
  }, [cleanUp]);

  useEffect(() => {
    const onPageHide = () => {
      const active = connection.current;
      if (active) navigator.sendBeacon(endUrl(active.conversationId));
    };
    window.addEventListener("pagehide", onPageHide);
    return () => {
      window.removeEventListener("pagehide", onPageHide);
      void cleanUp();
    };
  }, [cleanUp]);

  return { status, entries, partial, error, start, end };
}
