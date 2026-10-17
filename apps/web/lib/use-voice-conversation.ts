"use client";

import type { AgentEvent, AudioFormat } from "@voice-agent/shared";
import { useCallback, useEffect, useRef, useState } from "react";
import { type Microphone, startMicrophone } from "./audio/microphone";
import { AudioPlayer } from "./audio/player";

export type CallStatus = "idle" | "connecting" | "live" | "reconnecting" | "ending";

export type TranscriptEntry = {
  key: string;
  role: "user" | "assistant";
  text: string;
  interrupted: boolean;
};

type Connection = {
  conversationId: string;
  wsUrl: string;
  ticket: string | null;
  socket: WebSocket | null;
  player: AudioPlayer;
  microphone: Microphone | null;
  audio: AudioFormat | null;
  closing: boolean;
  attempts: number;
};

const maxReconnectAttempts = 3;

const startErrors: Record<string, string> = {
  already_active: "You already have a conversation in progress. End it before starting another.",
  rate_limited: "Too many conversations started. Please wait a few minutes.",
  daily_limit: "You have used today's talk time. Please come back tomorrow.",
  agent_unavailable: "The assistant is not available right now. Please try again shortly.",
};

const endUrl = (conversationId: string) => `/api/conversations/${conversationId}/end`;

async function fetchTicket(conversationId: string): Promise<string> {
  const response = await fetch(`/api/conversations/${conversationId}/ticket`, { method: "POST" });
  if (!response.ok) throw new Error("The connection was lost. Please start a new conversation.");
  const { ticket } = (await response.json()) as { ticket: string };
  return ticket;
}

function notifyEnded(conversationId: string) {
  void fetch(endUrl(conversationId), { method: "POST", keepalive: true }).catch(() => {});
}

function describeFailure(cause: unknown) {
  if (cause instanceof DOMException && cause.name === "NotAllowedError") {
    return "Microphone access was blocked. Allow it in your browser and try again.";
  }
  if (cause instanceof DOMException && cause.name === "NotFoundError") {
    return "No microphone was found.";
  }
  return cause instanceof Error ? cause.message : "Something went wrong.";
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
    active.closing = true;
    notifyEnded(active.conversationId);
    if (active.socket && active.socket.readyState <= WebSocket.OPEN) active.socket.close();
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
        active.attempts = 0;
        active.audio = event.audio;
        active.microphone ??= await startMicrophone({
          sampleRate: event.audio.inputSampleRate,
          onFrame: (frame) => {
            if (active.socket?.readyState === WebSocket.OPEN) active.socket.send(frame);
          },
        });
        setError(null);
        setStatus(active.closing ? "ending" : "live");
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
        active.closing = true;
        if (event.reason === "time_limit") setError("This call reached its time limit.");
        await cleanUp();
      }
    },
    [cleanUp, upsert],
  );

  const openSocket = useCallback(
    (active: Connection) => {
      const socket = new WebSocket(active.wsUrl);
      socket.binaryType = "arraybuffer";
      active.socket = socket;
      const ticket = active.ticket;
      active.ticket = null;
      socket.onopen = () => socket.send(JSON.stringify({ type: "auth", ticket }));
      socket.onmessage = (message) => {
        if (message.data instanceof ArrayBuffer) {
          if (active.audio) active.player.play(message.data, active.audio.outputSampleRate);
          return;
        }
        handleEvent(JSON.parse(String(message.data)) as AgentEvent, active).catch((cause) => {
          setError(describeFailure(cause));
          void cleanUp();
        });
      };
      socket.onclose = () => {
        if (connection.current !== active || active.socket !== socket) return;
        if (active.closing || active.attempts >= maxReconnectAttempts) {
          if (!active.closing)
            setError("The connection was lost. Please start a new conversation.");
          void cleanUp();
          return;
        }
        active.attempts++;
        active.player.clear();
        setStatus("reconnecting");
        setTimeout(
          () => {
            if (connection.current !== active || active.closing) return;
            fetchTicket(active.conversationId)
              .then((ticket) => {
                if (connection.current !== active || active.closing) return;
                active.ticket = ticket;
                openSocket(active);
              })
              .catch((cause) => {
                setError(describeFailure(cause));
                void cleanUp();
              });
          },
          1000 * 2 ** (active.attempts - 1),
        );
      };
    },
    [cleanUp, handleEvent],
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
      if (!response.ok) {
        const body = (await response.json().catch(() => ({}))) as { error?: string };
        throw new Error(startErrors[body.error ?? ""] ?? "Could not start a conversation.");
      }
      const { conversationId, wsUrl, ticket } = (await response.json()) as {
        conversationId: string;
        wsUrl: string;
        ticket: string;
      };
      const active: Connection = {
        conversationId,
        wsUrl,
        ticket,
        socket: null,
        player,
        microphone: null,
        audio: null,
        closing: false,
        attempts: 0,
      };
      connection.current = active;
      openSocket(active);
    } catch (cause) {
      setError(describeFailure(cause));
      await player.close();
      await cleanUp();
    }
  }, [cleanUp, openSocket]);

  const end = useCallback(() => {
    const active = connection.current;
    if (!active) return;
    active.closing = true;
    setStatus("ending");
    void active.microphone?.stop();
    active.microphone = null;
    if (active.socket?.readyState === WebSocket.OPEN) {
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
