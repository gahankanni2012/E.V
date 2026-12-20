export type EvStatus =
  | 'INITIALIZING'
  | 'ACTIVE'
  | 'LISTENING'
  | 'SPEAKING'
  | 'STANDBY'
  | 'SCREEN SEEING'
  | 'MUTED'
  | 'ERROR';

export interface EvMemoryItem {
  id: string;
  key: string;
  value: string;
  createdAt: string;
}

export interface EvTaskItem {
  id: string;
  title: string;
  done: boolean;
  createdAt: string;
}

export interface EvNoteItem {
  id: string;
  content: string;
  createdAt: string;
}

export interface UiCue {
  energy?: number; // 0..1 extra orb visual energy driven by Groq screen/state analysis
  corePulse?: number; // 0..1 red plasma core intensity boost
  statusHint?: EvStatus;
  summary?: string;
}

export interface ClientToServerMessage {
  type: 'init' | 'audio' | 'screen_frame' | 'screen_state' | 'local_tool_result' | 'mute_state' | 'ping';
  audio?: string; // base64 16kHz PCM16
  frame?: string; // base64 JPEG
  motion?: number; // 0..1 offscreen frame diff motion energy
  active?: boolean;
  muted?: boolean;
  localHour?: number;
  callId?: string;
  name?: string;
  result?: Record<string, unknown>;
  memorySnapshot?: {
    memories: EvMemoryItem[];
    tasks: EvTaskItem[];
    notes: EvNoteItem[];
  };
}

export interface ServerToClientMessage {
  type:
    | 'ready'
    | 'audio'
    | 'interrupted'
    | 'status'
    | 'turn_complete'
    | 'interaction_status'
    | 'ui_cue'
    | 'local_tool'
    | 'error'
    | 'pong';
  audio?: string; // base64 24kHz PCM16
  status?: EvStatus;
  interactionStatus?: 'IN_PROGRESS' | 'IDLE';
  cue?: UiCue;
  voice?: string;
  groqEnabled?: boolean;
  callId?: string;
  name?: string;
  args?: Record<string, unknown>;
  message?: string;
}
