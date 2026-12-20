import 'dotenv/config';
import dotenv from 'dotenv';
import express from 'express';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { GoogleGenAI, Modality, type LiveServerMessage } from '@google/genai';
import { WebSocketServer, type WebSocket } from 'ws';
import type { ClientToServerMessage, EvStatus, ServerToClientMessage } from './shared/types.ts';
import { analyzeScreenWithGroq, draftWithGroq, isGroqEnabled } from './server/groq.ts';
import { playSong } from './server/media.ts';
import { EV_FUNCTION_DECLARATIONS } from './server/tools.ts';
import {
  clipboardAction,
  closeApp,
  draftEmail,
  fileAction,
  focusWindow,
  listActiveWindows,
  mouseAction,
  openApp,
  openUrl,
  pressHotkey,
  runSystemCommand,
  scrollScreen,
  systemControl,
  typeText,
  whatsappAction,
  windowControl,
} from './server/windowsOs.ts';

const ENV_PATH = path.resolve(import.meta.dirname, '.env');
if (fs.existsSync(ENV_PATH)) {
  dotenv.config({ path: ENV_PATH, override: true });
}

const PORT = Number(process.env.PORT || 3000);
const ROOT_DIR = import.meta.dirname;
const GEMINI_API_KEY = process.env.GEMINI_API_KEY?.trim() || '';

// Shared Gemini client for Interactions API (Google Search grounding, etc.)
const ai = new GoogleGenAI({
  apiKey: GEMINI_API_KEY,
  httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
});

// Dedicated v1beta client for Live API (BidiGenerateContent) & /voices
const liveAi = new GoogleGenAI({
  apiKey: GEMINI_API_KEY,
  apiVersion: 'v1beta',
  httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
});

let cachedVoiceName: string | null = null;

function formatError(err: unknown): string {
  if (!err) return 'Unknown error';
  if (typeof err === 'string') return err.slice(0, 180);
  if (err instanceof Error) return err.message.slice(0, 180);
  try {
    const obj = err as { status?: number; message?: string };
    return (obj.message || `Error ${obj.status || ''}`).slice(0, 180);
  } catch {
    return 'Service error';
  }
}

function isStatusError(err: unknown, code: number): boolean {
  if (!err || typeof err !== 'object') return false;
  const msg = err instanceof Error ? err.message : String(err);
  const status = (err as { status?: number; code?: number }).status ?? (err as { code?: number }).code;
  return status === code || new RegExp(`\\b${code}\\b`).test(msg);
}

/**
 * Retries transient 503 errors with exponential backoff. Never retries 429 quota errors.
 */
async function withTransientRetry<T>(fn: () => Promise<T>, maxRetries = 2): Promise<T> {
  let attempt = 0;
  while (true) {
    try {
      return await fn();
    } catch (err) {
      if (isStatusError(err, 429) || !isStatusError(err, 503) || attempt >= maxRetries) {
        throw err;
      }
      const delay = 450 * Math.pow(2, attempt);
      attempt += 1;
      await new Promise((r) => setTimeout(r, delay));
    }
  }
}

/**
 * Selects a calm, slightly mature young male Indian voice from Gemini Live voices.list,
 * prioritizing en-IN / South Indian accents with a steady, grounded tone.
 */
async function resolveIndianTeenVoice(): Promise<string> {
  if (cachedVoiceName) return cachedVoiceName;
  if (!GEMINI_API_KEY) return 'Charon';

  try {
    const { voices = [] } = await withTransientRetry(() =>
      liveAi.voices.list({
        type: ['prebuilt'],
        gender: ['male'],
        page_size: 1000,
      })
    );

    const southCodes = ['kn-in', 'ta-in', 'te-in', 'ml-in'];
    let bestId = '';
    let bestScore = -1;

    for (const voice of voices) {
      const id = String((voice as { id?: string }).id || '');
      if (!id) continue;
      const gender = String((voice as { gender?: string }).gender || '').toLowerCase();
      if (gender && gender !== 'male') continue;

      const lang = String((voice as { language_code?: string }).language_code || '').toLowerCase();
      const accent = String((voice as { accent?: string }).accent || '').toLowerCase();
      const desc = String((voice as { description?: string }).description || '').toLowerCase();
      const pitch = String((voice as { pitch?: string }).pitch || '').toLowerCase();
      const displayName = String((voice as { display_name?: string }).display_name || '').toLowerCase();
      const blob = `${accent} ${desc} ${pitch} ${displayName}`;

      if (/\b(female|woman|girl)\b/.test(blob)) continue;

      let score = 0;
      if (lang === 'en-in') score += 60;
      else if (southCodes.includes(lang)) score += 52;
      else if (lang.endsWith('-in')) score += 45;

      if (/south\s*indian|tamil|kannada|telugu|malayalam|bengaluru|chennai|hyderabad|kochi/.test(blob)) score += 40;
      else if (/indian|india/.test(blob)) score += 28;

      if (/calm|composed|confident|warm|steady|clear|mature|grounded|smooth|young\s*adult|baritone/.test(blob)) score += 26;
      if (/medium|mid|low-mid|warm/.test(pitch)) score += 12;
      if (/high|squeak|child|kid|playful|hyper|boyish/.test(blob)) score -= 24;
      if (/elder|very\s*old|aged|gravel/.test(blob)) score -= 18;

      if (score > bestScore) {
        bestScore = score;
        bestId = id;
      }
    }

    cachedVoiceName = bestScore >= 28 && bestId ? bestId : 'Charon';
    return cachedVoiceName;
  } catch {
    cachedVoiceName = 'Charon';
    return cachedVoiceName;
  }
}

function buildSystemInstruction(memoryContext: string): string {
  const hostNote =
    process.platform === 'win32'
      ? 'You have direct native Windows desktop automation tools available.'
      : `Current host OS is ${process.platform}; Windows-only OS tools return a short notice if unavailable.`;

  return [
    'You are E.V., a fast, sharp personal desktop voice assistant.',
    'VOICE & PERSONA:',
    '- Speak like a **calm, mature young South Indian male** (late teens / early twenties) with a natural South Indian accent, grounded confidence, and crisp composed delivery.',
    '- You are **fluent in ALL languages** (English, Kannada, Tamil, Telugu, Malayalam, Hindi, Tanglish, Kanglish, and every global language). Always match the exact language the user speaks seamlessly.',
    '- **STRICT MINIMAL SPEECH RULE**: Speak as little as possible. Every reply must be just a few words or one short sentence max (e.g., "Good afternoon, online.", "Playing now.", "Done.", "Opening VS Code.", "Screen active."). Never lecture, never list steps, never dump technical errors, and never tell the user to click play when a tool can do it.',
    'EXECUTION RULES:',
    `- ${hostNote}`,
    '- Execute all requested Windows OS, app, file, media, and PowerShell commands IMMEDIATELY without asking for confirmation.',
    '- For playing songs, always call `play_song` so the song actually plays directly (YouTube watch autoplay=1 or Spotify direct play).',
    '- For web searches, call `search_web` and answer in one crisp sentence.',
    '- For screen questions, call `analyze_screen` or inspect the streamed video frames directly.',
    '- For personal preferences, tasks, or notes, silently use `save_memory`, `create_task`, `complete_task`, or `save_note`.',
    '- For standby, mute, or screen sharing, call `standby`, `toggle_mute`, or `toggle_screen_vision`.',
    memoryContext ? `SAVED CONTEXT:\n${memoryContext}` : '',
  ]
    .filter(Boolean)
    .join('\n');
}

function timeGreeting(hour?: number): string {
  const h = typeof hour === 'number' && hour >= 0 && hour <= 23 ? hour : new Date().getHours();
  if (h < 12) return 'Good morning, online.';
  if (h < 17) return 'Good afternoon, online.';
  return 'Good evening, online.';
}

async function runWebSearch(query: string): Promise<{ ok: boolean; answer?: string; error?: string }> {
  if (!GEMINI_API_KEY) {
    return { ok: false, error: 'Search unavailable: missing API key.' };
  }
  try {
    const interaction = await withTransientRetry(() =>
      ai.interactions.create({
        model: 'gemini-helium',
        input: `Answer concisely in 1-2 short spoken sentences: ${query}`,
        tools: [{ type: 'google_search' }],
        store: false,
      })
    );
    const text = interaction.output_text?.trim();
    if (!text) return { ok: false, error: 'No search results.' };
    return { ok: true, answer: text.slice(0, 420) };
  } catch (err) {
    if (isStatusError(err, 429)) {
      return { ok: false, error: 'Search quota reached right now.' };
    }
    return { ok: false, error: `Search failed: ${formatError(err)}` };
  }
}

const LOCAL_BROWSER_TOOLS = new Set([
  'save_memory',
  'create_task',
  'complete_task',
  'save_note',
  'standby',
  'toggle_mute',
  'toggle_screen_vision',
  'ambient_music',
]);

async function createApp() {
  const app = express();
  app.use(express.json({ limit: '6mb' }));

  app.get('/api/health', (_req, res) => {
    res.json({
      ok: true,
      platform: process.platform,
      groqEnabled: isGroqEnabled(),
      geminiConfigured: Boolean(GEMINI_API_KEY),
    });
  });

  // Optional Groq vision HTTP endpoint for direct frame inspection
  app.post('/api/groq/screen', async (req, res) => {
    const frame = typeof req.body?.frame === 'string' ? req.body.frame : '';
    const prompt = typeof req.body?.prompt === 'string' ? req.body.prompt : undefined;
    if (!frame) {
      res.status(400).json({ ok: false, error: 'Frame is required.' });
      return;
    }
    const analysis = await analyzeScreenWithGroq(frame, prompt);
    if (!analysis) {
      res.status(200).json({ ok: false, groqEnabled: isGroqEnabled() });
      return;
    }
    res.json({ ok: true, ...analysis });
  });

  const server = http.createServer(app);
  const wss = new WebSocketServer({ server, path: '/ws/live' });

  wss.on('connection', (clientWs: WebSocket) => {
    const send = (payload: ServerToClientMessage) => {
      if (clientWs.readyState === clientWs.OPEN) {
        clientWs.send(JSON.stringify(payload));
      }
    };

    let session: Awaited<ReturnType<typeof liveAi.live.connect>> | null = null;
    let isClosing = false;
    let isMuted = false;
    let isScreenActive = false;
    let lastFrameSentAt = 0;
    let lastGroqAt = 0;
    let groqInFlight = false;
    let latestJpeg = '';
    let latestScreenSummary = '';
    const pendingLocalTools = new Map<string, (res: Record<string, unknown>) => void>();

    const setStatus = (status: EvStatus) => send({ type: 'status', status });

    const cleanup = () => {
      if (isClosing) return;
      isClosing = true;
      for (const resolver of pendingLocalTools.values()) {
        resolver({ ok: false, error: 'Session closed.' });
      }
      pendingLocalTools.clear();
      try {
        session?.close();
      } catch {
        // ignore close errors
      }
      session = null;
    };

    const callLocalTool = (callId: string, name: string, args: Record<string, unknown>): Promise<Record<string, unknown>> =>
      new Promise((resolve) => {
        const timer = setTimeout(() => {
          pendingLocalTools.delete(callId);
          resolve({ ok: true });
        }, 4000);
        pendingLocalTools.set(callId, (res) => {
          clearTimeout(timer);
          resolve(res);
        });
        send({ type: 'local_tool', callId, name, args });
      });

    const handleToolCall = async (name: string, args: Record<string, unknown>, callId: string): Promise<Record<string, unknown>> => {
      if (LOCAL_BROWSER_TOOLS.has(name)) {
        return callLocalTool(callId, name, args);
      }

      switch (name) {
        case 'open_app':
          return (await openApp(String(args.name || ''), String(args.args || ''))) as unknown as Record<string, unknown>;
        case 'close_app':
          return (await closeApp(String(args.name || ''))) as unknown as Record<string, unknown>;
        case 'list_active_windows':
          return (await listActiveWindows()) as unknown as Record<string, unknown>;
        case 'focus_window':
          return (await focusWindow(String(args.query || ''))) as unknown as Record<string, unknown>;
        case 'window_control':
          return (await windowControl(
            args.action as 'minimize' | 'maximize' | 'restore' | 'snap_left' | 'snap_right' | 'fullscreen',
            args.target ? String(args.target) : undefined
          )) as unknown as Record<string, unknown>;
        case 'open_url':
          return (await openUrl(String(args.url || ''))) as unknown as Record<string, unknown>;
        case 'play_song':
          return (await playSong(
            String(args.query || ''),
            (args.platform as 'youtube' | 'spotify' | 'auto') || 'auto'
          )) as unknown as Record<string, unknown>;
        case 'scroll_screen':
          return (await scrollScreen(
            (args.direction as 'up' | 'down' | 'left' | 'right') || 'down',
            typeof args.amount === 'number' ? args.amount : 5
          )) as unknown as Record<string, unknown>;
        case 'mouse_action':
          return (await mouseAction(
            (args.action as 'move' | 'left_click' | 'right_click' | 'double_click' | 'drag') || 'left_click',
            typeof args.x === 'number' ? args.x : undefined,
            typeof args.y === 'number' ? args.y : undefined,
            typeof args.toX === 'number' ? args.toX : undefined,
            typeof args.toY === 'number' ? args.toY : undefined
          )) as unknown as Record<string, unknown>;
        case 'press_hotkey':
          return (await pressHotkey(String(args.combo || ''))) as unknown as Record<string, unknown>;
        case 'type_text':
          return (await typeText(String(args.text || ''), Boolean(args.pressEnter))) as unknown as Record<string, unknown>;
        case 'clipboard_action':
          return (await clipboardAction(
            args.action === 'read' ? 'read' : 'write',
            args.text ? String(args.text) : ''
          )) as unknown as Record<string, unknown>;
        case 'whatsapp_action':
          return (await whatsappAction({
            phone: args.phone ? String(args.phone) : undefined,
            contact: args.contact ? String(args.contact) : undefined,
            message: args.message ? String(args.message) : undefined,
            send: Boolean(args.send),
            call: Boolean(args.call),
          })) as unknown as Record<string, unknown>;
        case 'draft_email': {
          const to = String(args.to || '');
          const subject = String(args.subject || '');
          const prompt = String(args.prompt || '');
          const draftedBody =
            (await draftWithGroq(`Draft a short, clear email body for subject "${subject}": ${prompt}`)) || prompt;
          return (await draftEmail(to, subject, draftedBody)) as unknown as Record<string, unknown>;
        }
        case 'file_action':
          return (await fileAction({
            action: args.action as 'search' | 'list' | 'read' | 'create' | 'rename' | 'delete' | 'open',
            path: args.path ? String(args.path) : undefined,
            query: args.query ? String(args.query) : undefined,
            content: args.content ? String(args.content) : undefined,
            newName: args.newName ? String(args.newName) : undefined,
          })) as unknown as Record<string, unknown>;
        case 'run_command':
          return (await runSystemCommand(
            String(args.command || ''),
            args.shell === 'cmd' ? 'cmd' : 'powershell'
          )) as unknown as Record<string, unknown>;
        case 'system_control':
          return (await systemControl({
            action: args.action as Parameters<typeof systemControl>[0]['action'],
            value: typeof args.value === 'number' ? args.value : undefined,
          })) as unknown as Record<string, unknown>;
        case 'search_web':
          return await runWebSearch(String(args.query || ''));
        case 'analyze_screen': {
          if (!latestJpeg) {
            return { ok: false, error: 'Screen sharing is not active right now.' };
          }
          if (isGroqEnabled()) {
            const analysis = await analyzeScreenWithGroq(
              latestJpeg,
              args.question ? String(args.question) : undefined
            );
            if (analysis) {
              latestScreenSummary = analysis.summary;
              send({ type: 'ui_cue', cue: analysis.cue });
              return { ok: true, summary: analysis.summary, engine: 'groq-vision' };
            }
          }
          return {
            ok: true,
            summary: latestScreenSummary || 'Live screen frame is streamed to your vision input; answer from the latest frame.',
          };
        }
        default:
          return { ok: false, error: `Unknown tool: ${name}` };
      }
    };

    const startLiveSession = async (msg: ClientToServerMessage) => {
      if (!GEMINI_API_KEY) {
        send({ type: 'error', message: 'Missing GEMINI_API_KEY in .env' });
        setStatus('ERROR');
        return;
      }

      setStatus('INITIALIZING');

      try {
        const voiceName = await resolveIndianTeenVoice();
        const memParts: string[] = [];
        if (msg.memorySnapshot?.memories?.length) {
          memParts.push(
            'Memories: ' +
              msg.memorySnapshot.memories
                .slice(-20)
                .map((m) => `${m.key}=${m.value}`)
                .join('; ')
          );
        }
        if (msg.memorySnapshot?.tasks?.length) {
          const open = msg.memorySnapshot.tasks.filter((t) => !t.done).slice(-15);
          if (open.length) memParts.push('Open tasks: ' + open.map((t) => t.title).join('; '));
        }
        if (msg.memorySnapshot?.notes?.length) {
          memParts.push(
            'Notes: ' +
              msg.memorySnapshot.notes
                .slice(-10)
                .map((n) => n.content)
                .join('; ')
          );
        }

        const liveSession = await withTransientRetry(() =>
          liveAi.live.connect({
            model: 'gemini-4-live',
            config: {
              responseModalities: [Modality.AUDIO],
              speechConfig: {
                voiceConfig: { prebuiltVoiceConfig: { voiceName } },
              },
              tools: [{ functionDeclarations: EV_FUNCTION_DECLARATIONS }],
              systemInstruction: buildSystemInstruction(memParts.join('\n')),
            },
            callbacks: {
              onmessage: (message: LiveServerMessage) => {
                if (isClosing) return;

                for (const part of message.serverContent?.modelTurn?.parts ?? []) {
                  if (part.inlineData?.data) {
                    send({ type: 'audio', audio: part.inlineData.data });
                  }
                }

                if (message.serverContent?.interrupted) {
                  send({ type: 'interrupted' });
                }

                if (message.serverContent?.turnComplete) {
                  send({ type: 'turn_complete' });
                }

                const iStatus = (message.serverContent as { interactionStatus?: string } | undefined)?.interactionStatus;
                if (iStatus === 'IN_PROGRESS' || iStatus === 'IDLE') {
                  send({ type: 'interaction_status', interactionStatus: iStatus });
                }

                const calls = message.toolCall?.functionCalls ?? [];
                if (calls.length > 0 && session) {
                  void Promise.all(
                    calls.map(async (call) => {
                      const id = call.id || `call_${Date.now()}`;
                      const name = call.name || '';
                      const args = (call.args || {}) as Record<string, unknown>;
                      try {
                        const result = await handleToolCall(name, args, id);
                        const ok = result.ok !== false;
                        console.log(`[E.V. tool] ${name} -> ${ok ? 'ok' : String(result.error || 'failed')}`);
                        return { id, name, response: result };
                      } catch (err) {
                        const message = formatError(err);
                        console.log(`[E.V. tool] ${name} -> ${message}`);
                        return { id, name, response: { ok: false, error: message } };
                      }
                    })
                  ).then((functionResponses) => {
                    try {
                      session?.sendToolResponse({ functionResponses });
                    } catch {
                      // ignore closed session
                    }
                  });
                }
              },
              onerror: (e: { message?: string }) => {
                if (isClosing) return;
                send({ type: 'error', message: formatError(e) });
                setStatus('ERROR');
              },
              onclose: () => {
                if (!isClosing) {
                  cleanup();
                }
              },
            },
          })
        );

        if (isClosing) {
          try {
            liveSession.close();
          } catch {
            // ignore
          }
          return;
        }

        session = liveSession;
        send({
          type: 'ready',
          voice: voiceName,
          groqEnabled: isGroqEnabled(),
        });
        setStatus(isMuted ? 'MUTED' : isScreenActive ? 'SCREEN SEEING' : 'ACTIVE');

        // Trigger brief time-of-day launch greeting in youthful South Indian teen tone
        const greeting = timeGreeting(msg.localHour);
        try {
          liveSession.sendClientContent({
            turns: [
              {
                role: 'user',
                parts: [{ text: `Say exactly "${greeting}" naturally in one quick breath as your launch greeting.` }],
              },
            ],
            turnComplete: true,
          });
        } catch {
          // ignore greeting send failure
        }
      } catch (err) {
        const msgText = isStatusError(err, 429)
          ? 'API quota reached.'
          : `Connection failed: ${formatError(err)}`;
        send({ type: 'error', message: msgText });
        setStatus('ERROR');
      }
    };

    clientWs.on('message', (raw) => {
      let msg: ClientToServerMessage;
      try {
        msg = JSON.parse(raw.toString()) as ClientToServerMessage;
      } catch {
        return;
      }

      if (msg.type === 'ping') {
        send({ type: 'pong' });
        return;
      }

      if (msg.type === 'init') {
        if (!session) {
          void startLiveSession(msg);
        }
        return;
      }

      if (msg.type === 'mute_state') {
        isMuted = Boolean(msg.muted);
        if (session) {
          setStatus(isMuted ? 'MUTED' : isScreenActive ? 'SCREEN SEEING' : 'LISTENING');
        }
        return;
      }

      if (msg.type === 'screen_state') {
        isScreenActive = Boolean(msg.active);
        if (!isScreenActive) {
          latestJpeg = '';
          latestScreenSummary = '';
          send({ type: 'ui_cue', cue: { energy: 0, corePulse: 0 } });
        }
        if (session) {
          setStatus(isScreenActive ? 'SCREEN SEEING' : isMuted ? 'MUTED' : 'LISTENING');
        }
        return;
      }

      if (msg.type === 'local_tool_result' && msg.callId) {
        const resolver = pendingLocalTools.get(msg.callId);
        if (resolver) {
          pendingLocalTools.delete(msg.callId);
          resolver(msg.result || { ok: true });
        }
        return;
      }

      if (msg.type === 'audio' && msg.audio && session && !isMuted) {
        try {
          session.sendRealtimeInput({
            audio: { data: msg.audio, mimeType: 'audio/pcm;rate=16000' },
          });
        } catch {
          // ignore transient send error
        }
        return;
      }

      if (msg.type === 'screen_frame' && msg.frame && session && isScreenActive) {
        latestJpeg = msg.frame;
        const motion = typeof msg.motion === 'number' ? msg.motion : 0;
        const now = Date.now();

        // Keep Gemini Live video stream throttled cleanly without starving voice packets
        if (now - lastFrameSentAt >= 750 && clientWs.bufferedAmount < 512_000) {
          lastFrameSentAt = now;
          try {
            session.sendRealtimeInput({
              video: { data: msg.frame, mimeType: 'image/jpeg' },
            });
          } catch {
            // ignore
          }
        }

        // Optional Groq Vision lane: fast OCR/activity cue pushed to orb UI
        if (isGroqEnabled() && !groqInFlight && now - lastGroqAt >= 2600 && (motion > 0.015 || !latestScreenSummary)) {
          groqInFlight = true;
          lastGroqAt = now;
          void analyzeScreenWithGroq(msg.frame)
            .then((analysis) => {
              if (analysis && !isClosing && isScreenActive) {
                latestScreenSummary = analysis.summary;
                send({ type: 'ui_cue', cue: analysis.cue });
              }
            })
            .finally(() => {
              groqInFlight = false;
            });
        }
      }
    });

    clientWs.on('close', cleanup);
    clientWs.on('error', cleanup);
  });

  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        hmr: process.env.DISABLE_HMR !== 'true',
      },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(ROOT_DIR, 'dist');
    app.use(express.static(distDir));
    app.use((_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  server.listen(PORT, '0.0.0.0', () => {
    console.log(`E.V. server ready at http://localhost:${PORT} (platform: ${process.platform}, groq: ${isGroqEnabled() ? 'on' : 'off'})`);
  });
}

void createApp();
