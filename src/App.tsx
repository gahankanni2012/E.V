import { useCallback, useEffect, useRef, useState } from 'react';
import type { ClientToServerMessage, EvStatus, ServerToClientMessage } from '../shared/types';
import { EvOrbCanvas } from './components/EvOrbCanvas';
import { EvAudioEngine } from './lib/audioEngine';
import { completeTask, createTask, getMemorySnapshot, saveMemory, saveNote } from './lib/memoryStore';
import { EvScreenVision } from './lib/screenVision';
import { EvWakeListener } from './lib/wakeListener';

const SINGLE_CLICK_DEBOUNCE_MS = 260;

export default function App() {
  const [status, setStatus] = useState<EvStatus>('INITIALIZING');

  const statusRef = useRef<EvStatus>('INITIALIZING');
  const amplitudeRef = useRef<number>(0);
  const motionRef = useRef<number>(0);
  const uiEnergyRef = useRef<number>(0);
  const corePulseRef = useRef<number>(0);
  const isMutedRef = useRef<boolean>(false);
  const isScreenRef = useRef<boolean>(false);
  const isConnectedRef = useRef<boolean>(false);
  const standbyIntentRef = useRef<boolean>(false);

  const wsRef = useRef<WebSocket | null>(null);
  const audioRef = useRef<EvAudioEngine | null>(null);
  const visionRef = useRef<EvScreenVision | null>(null);
  const wakeRef = useRef<EvWakeListener | null>(null);
  const clickTimerRef = useRef<number | null>(null);
  const cueDecayRef = useRef<number | null>(null);

  const updateStatus = useCallback((next: EvStatus) => {
    statusRef.current = next;
    setStatus(next);
  }, []);

  const sendWs = useCallback((payload: ClientToServerMessage) => {
    const ws = wsRef.current;
    if (ws && ws.readyState === WebSocket.OPEN) {
      ws.send(JSON.stringify(payload));
    }
  }, []);

  const stopScreenVision = useCallback(() => {
    visionRef.current?.stop();
    isScreenRef.current = false;
    motionRef.current = 0;
    uiEnergyRef.current = 0;
    corePulseRef.current = 0;
    sendWs({ type: 'screen_state', active: false });
    if (isConnectedRef.current && !standbyIntentRef.current) {
      updateStatus(isMutedRef.current ? 'MUTED' : 'LISTENING');
    }
  }, [sendWs, updateStatus]);

  const startScreenVision = useCallback(async () => {
    if (!visionRef.current) {
      visionRef.current = new EvScreenVision();
    }
    const ok = await visionRef.current.start(
      (frame, motion) => {
        const ws = wsRef.current;
        if (!ws || ws.readyState !== WebSocket.OPEN) return;
        // Guard against WebSocket buffer buildup so voice latency remains instant
        if (ws.bufferedAmount > 384_000) return;
        ws.send(JSON.stringify({ type: 'screen_frame', frame, motion }));
      },
      (motion) => {
        motionRef.current = motion;
      },
      () => {
        isScreenRef.current = false;
        motionRef.current = 0;
        uiEnergyRef.current = 0;
        corePulseRef.current = 0;
        sendWs({ type: 'screen_state', active: false });
        if (isConnectedRef.current && !standbyIntentRef.current) {
          updateStatus(isMutedRef.current ? 'MUTED' : 'LISTENING');
        }
      }
    );

    if (ok) {
      isScreenRef.current = true;
      sendWs({ type: 'screen_state', active: true });
      updateStatus('SCREEN SEEING');
    }
    return ok;
  }, [sendWs, updateStatus]);

  const toggleScreenVision = useCallback(
    async (explicit?: boolean) => {
      const wantActive = typeof explicit === 'boolean' ? explicit : !isScreenRef.current;
      if (wantActive) {
        return startScreenVision();
      }
      stopScreenVision();
      return true;
    },
    [startScreenVision, stopScreenVision]
  );

  const toggleMute = useCallback(
    (explicit?: boolean) => {
      const next = typeof explicit === 'boolean' ? explicit : !isMutedRef.current;
      isMutedRef.current = next;
      sendWs({ type: 'mute_state', muted: next });
      if (isConnectedRef.current && !standbyIntentRef.current) {
        updateStatus(next ? 'MUTED' : isScreenRef.current ? 'SCREEN SEEING' : 'LISTENING');
      }
      return next;
    },
    [sendWs, updateStatus]
  );

  const disconnectToStandby = useCallback(() => {
    standbyIntentRef.current = true;
    isConnectedRef.current = false;
    stopScreenVision();
    audioRef.current?.interrupt();
    if (wsRef.current) {
      try {
        wsRef.current.close();
      } catch {
        // ignore
      }
      wsRef.current = null;
    }
    updateStatus('STANDBY');
  }, [stopScreenVision, updateStatus]);

  const handleLocalTool = useCallback(
    async (callId: string, name: string, args: Record<string, unknown>) => {
      let result: Record<string, unknown> = { ok: true };

      switch (name) {
        case 'save_memory': {
          saveMemory(String(args.key || 'note'), String(args.value || ''));
          result = { ok: true, summary: 'Saved.' };
          break;
        }
        case 'create_task': {
          createTask(String(args.title || ''));
          result = { ok: true, summary: 'Task added.' };
          break;
        }
        case 'complete_task': {
          const done = completeTask(String(args.title || ''));
          result = { ok: done, summary: done ? 'Task completed.' : 'Task not found.' };
          break;
        }
        case 'save_note': {
          saveNote(String(args.content || ''));
          result = { ok: true, summary: 'Note saved.' };
          break;
        }
        case 'toggle_mute': {
          const muted = toggleMute(typeof args.muted === 'boolean' ? args.muted : undefined);
          result = { ok: true, muted };
          break;
        }
        case 'toggle_screen_vision': {
          const active = typeof args.active === 'boolean' ? args.active : !isScreenRef.current;
          const ok = await toggleScreenVision(active);
          result = { ok, active: isScreenRef.current };
          break;
        }
        case 'ambient_music': {
          const act = (args.action as 'play' | 'stop' | 'toggle') || 'toggle';
          const mood = (args.mood as 'calm' | 'focus' | 'space') || 'space';
          const playing = audioRef.current?.setAmbient(act, mood) ?? false;
          result = { ok: true, playing };
          break;
        }
        case 'standby': {
          result = { ok: true, summary: 'Entering standby.' };
          sendWs({ type: 'local_tool_result', callId, name, result });
          window.setTimeout(() => disconnectToStandby(), 950);
          return;
        }
        default:
          result = { ok: false, error: `Unknown local tool: ${name}` };
      }

      sendWs({ type: 'local_tool_result', callId, name, result });
    },
    [disconnectToStandby, sendWs, toggleMute, toggleScreenVision]
  );

  const connect = useCallback(async () => {
    if (wsRef.current && (wsRef.current.readyState === WebSocket.OPEN || wsRef.current.readyState === WebSocket.CONNECTING)) {
      return;
    }

    standbyIntentRef.current = false;
    updateStatus('INITIALIZING');

    if (!audioRef.current) {
      const audio = new EvAudioEngine();
      audio.onAmplitude = (amp) => {
        amplitudeRef.current = amp;
      };
      audio.onSpeakingChange = (speaking) => {
        if (!isConnectedRef.current || standbyIntentRef.current) return;
        if (speaking) {
          updateStatus('SPEAKING');
        } else {
          updateStatus(isScreenRef.current ? 'SCREEN SEEING' : isMutedRef.current ? 'MUTED' : 'LISTENING');
        }
      };
      audioRef.current = audio;
    }

    const micOk = await audioRef.current.startMic((pcmBase64) => {
      const ws = wsRef.current;
      if (!ws || ws.readyState !== WebSocket.OPEN || isMutedRef.current) return;
      if (ws.bufferedAmount > 256_000) return;
      ws.send(JSON.stringify({ type: 'audio', audio: pcmBase64 }));
    }, isMutedRef);

    if (!micOk) {
      // Browser autoplay/mic policy likely requires a user gesture
      updateStatus('STANDBY');
      return;
    }

    const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    const ws = new WebSocket(`${proto}//${window.location.host}/ws/live`);
    wsRef.current = ws;

    ws.onopen = () => {
      isConnectedRef.current = true;
      ws.send(
        JSON.stringify({
          type: 'init',
          localHour: new Date().getHours(),
          memorySnapshot: getMemorySnapshot(),
        } satisfies ClientToServerMessage)
      );
    };

    ws.onmessage = (event) => {
      let msg: ServerToClientMessage;
      try {
        msg = JSON.parse(event.data as string) as ServerToClientMessage;
      } catch {
        return;
      }

      if (msg.type === 'audio' && msg.audio) {
        audioRef.current?.playPcm24k(msg.audio, 1.09);
        return;
      }

      if (msg.type === 'interrupted') {
        audioRef.current?.interrupt();
        return;
      }

      if (msg.type === 'status' && msg.status) {
        if (!standbyIntentRef.current) {
          updateStatus(msg.status);
        }
        return;
      }

      if (msg.type === 'ui_cue' && msg.cue) {
        if (typeof msg.cue.energy === 'number') uiEnergyRef.current = msg.cue.energy;
        if (typeof msg.cue.corePulse === 'number') corePulseRef.current = msg.cue.corePulse;
        if (cueDecayRef.current !== null) window.clearTimeout(cueDecayRef.current);
        cueDecayRef.current = window.setTimeout(() => {
          uiEnergyRef.current *= 0.35;
          corePulseRef.current *= 0.25;
        }, 3200);
        return;
      }

      if (msg.type === 'local_tool' && msg.callId && msg.name) {
        void handleLocalTool(msg.callId, msg.name, msg.args || {});
        return;
      }

      if (msg.type === 'error') {
        updateStatus('ERROR');
      }
    };

    ws.onclose = () => {
      isConnectedRef.current = false;
      wsRef.current = null;
      if (!standbyIntentRef.current && statusRef.current !== 'ERROR') {
        updateStatus('STANDBY');
      }
    };

    ws.onerror = () => {
      isConnectedRef.current = false;
      updateStatus('ERROR');
    };
  }, [handleLocalTool, updateStatus]);

  useEffect(() => {
    void connect();
    return () => {
      if (clickTimerRef.current !== null) window.clearTimeout(clickTimerRef.current);
      if (cueDecayRef.current !== null) window.clearTimeout(cueDecayRef.current);
      wakeRef.current?.stop();
      visionRef.current?.stop();
      audioRef.current?.dispose();
      try {
        wsRef.current?.close();
      } catch {
        // ignore
      }
    };
  }, [connect]);

  // Listen locally for "E.V., wake up, buddy" whenever E.V. is in STANDBY mode
  useEffect(() => {
    if (status === 'STANDBY') {
      if (!wakeRef.current) {
        wakeRef.current = new EvWakeListener();
      }
      wakeRef.current.start(() => {
        void audioRef.current?.ensureOutputContext();
        void connect();
      });
    } else {
      wakeRef.current?.stop();
    }
  }, [connect, status]);

  const handleSurfaceClick = useCallback(() => {
    if (clickTimerRef.current !== null) {
      // Second click of a double-click: cancel single-click toggle and toggle screen vision
      window.clearTimeout(clickTimerRef.current);
      clickTimerRef.current = null;
      void audioRef.current?.ensureOutputContext();
      if (!isConnectedRef.current) {
        void connect().then(() => toggleScreenVision());
      } else {
        void toggleScreenVision();
      }
      return;
    }

    clickTimerRef.current = window.setTimeout(() => {
      clickTimerRef.current = null;
      void audioRef.current?.ensureOutputContext();
      if (!isConnectedRef.current || statusRef.current === 'STANDBY' || statusRef.current === 'ERROR') {
        void connect();
      } else {
        toggleMute();
      }
    }, SINGLE_CLICK_DEBOUNCE_MS);
  }, [connect, toggleMute, toggleScreenVision]);

  return (
    <div
      className="relative w-full h-full ev-bg overflow-hidden flex flex-col cursor-pointer"
      onClick={handleSurfaceClick}
      role="presentation"
    >
      {/* Minimal Top Strip — wordmark E.V. only, hairline divider */}
      <header className="relative z-10 w-full h-[54px] flex items-center px-6 shrink-0 border-b border-sky-400/12">
        <span className="ev-wordmark font-mono font-semibold text-[22px] tracking-[0.2em] leading-none whitespace-nowrap shrink-0">
          E.V.
        </span>
      </header>

      {/* Centerpiece C60 Geodesic Orb Viewport */}
      <main className="relative flex-1 w-full flex items-center justify-center overflow-hidden">
        <div className="absolute inset-0">
          <EvOrbCanvas
            statusRef={statusRef}
            amplitudeRef={amplitudeRef}
            motionRef={motionRef}
            uiEnergyRef={uiEnergyRef}
            corePulseRef={corePulseRef}
          />
        </div>

        {/* Single uppercase monospace status word directly beneath the orb */}
        <div className="absolute left-1/2 -translate-x-1/2 top-[calc(50%+max(96px,20.5vmin)*1.54+6px)] z-10 pointer-events-none flex items-center justify-center">
          <span className="ev-status-text font-mono text-[11px] uppercase tracking-[0.22em] text-sky-200/75 whitespace-nowrap">
            {status}
          </span>
        </div>
      </main>
    </div>
  );
}
