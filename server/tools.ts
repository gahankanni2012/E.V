import { Type, type FunctionDeclaration } from '@google/genai';

export const EV_FUNCTION_DECLARATIONS: FunctionDeclaration[] = [
  {
    name: 'open_app',
    description: 'Open any installed Windows application by name or executable (e.g., VS Code, Chrome, Spotify, WhatsApp, Notepad, Calculator, Settings, Terminal).',
    parameters: {
      type: Type.OBJECT,
      properties: {
        name: { type: Type.STRING, description: 'Application name to launch.' },
        args: { type: Type.STRING, description: 'Optional command-line arguments.' },
      },
      required: ['name'],
    },
  },
  {
    name: 'close_app',
    description: 'Close/terminate a running Windows application by name.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        name: { type: Type.STRING, description: 'Application or process name to close.' },
      },
      required: ['name'],
    },
  },
  {
    name: 'list_active_windows',
    description: 'List currently open visible Windows desktop windows.',
    parameters: { type: Type.OBJECT, properties: {} },
  },
  {
    name: 'focus_window',
    description: 'Bring a specific Windows application window to the foreground.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        query: { type: Type.STRING, description: 'Window title or app name substring.' },
      },
      required: ['query'],
    },
  },
  {
    name: 'window_control',
    description: 'Control active or specified window: minimize, maximize, restore, snap_left, snap_right, or fullscreen.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        action: {
          type: Type.STRING,
          enum: ['minimize', 'maximize', 'restore', 'snap_left', 'snap_right', 'fullscreen'],
        },
        target: { type: Type.STRING, description: 'Optional window title/app name to focus first.' },
      },
      required: ['action'],
    },
  },
  {
    name: 'open_url',
    description: 'Open a web URL or protocol link in the default Windows browser.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        url: { type: Type.STRING, description: 'URL to open (https://..., spotify:..., whatsapp:...).' },
      },
      required: ['url'],
    },
  },
  {
    name: 'play_song',
    description:
      'Play a song directly immediately (NEVER stop at a search results page). Resolves real playable YouTube videoId with autoplay=1, or plays directly on Spotify.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        query: { type: Type.STRING, description: 'Song title and optional artist.' },
        platform: {
          type: Type.STRING,
          enum: ['youtube', 'spotify', 'auto'],
          description: 'Preferred platform. Use auto if user did not specify.',
        },
      },
      required: ['query'],
    },
  },
  {
    name: 'ambient_music',
    description: 'Toggle built-in soft ambient instrumental background synth music in the browser.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        action: { type: Type.STRING, enum: ['play', 'stop', 'toggle'] },
        mood: { type: Type.STRING, enum: ['calm', 'focus', 'space'] },
      },
      required: ['action'],
    },
  },
  {
    name: 'scroll_screen',
    description: 'Scroll the active window up, down, left, or right.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        direction: { type: Type.STRING, enum: ['up', 'down', 'left', 'right'] },
        amount: { type: Type.NUMBER, description: 'Scroll ticks (1 to 25, default 5).' },
      },
      required: ['direction'],
    },
  },
  {
    name: 'mouse_action',
    description: 'Move mouse, click, right-click, double-click, or drag on Windows.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        action: { type: Type.STRING, enum: ['move', 'left_click', 'right_click', 'double_click', 'drag'] },
        x: { type: Type.NUMBER },
        y: { type: Type.NUMBER },
        toX: { type: Type.NUMBER },
        toY: { type: Type.NUMBER },
      },
      required: ['action'],
    },
  },
  {
    name: 'press_hotkey',
    description: 'Press a keyboard shortcut or key (e.g., alt+tab, ctrl+t, ctrl+w, win+d, ctrl+c, ctrl+v, enter, space, esc, f5, f11).',
    parameters: {
      type: Type.OBJECT,
      properties: {
        combo: { type: Type.STRING, description: 'Key combo joined with +, e.g., ctrl+t or alt+tab.' },
      },
      required: ['combo'],
    },
  },
  {
    name: 'type_text',
    description: 'Type text into the currently focused window via clipboard paste.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        text: { type: Type.STRING },
        pressEnter: { type: Type.BOOLEAN },
      },
      required: ['text'],
    },
  },
  {
    name: 'clipboard_action',
    description: 'Read or write the Windows clipboard.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        action: { type: Type.STRING, enum: ['read', 'write'] },
        text: { type: Type.STRING, description: 'Text to copy when action is write.' },
      },
      required: ['action'],
    },
  },
  {
    name: 'whatsapp_action',
    description: 'Open WhatsApp Desktop/Web, search a contact or open phone chat, pre-fill drafted message, optionally send or prepare for call.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        phone: { type: Type.STRING, description: 'Optional phone number with country code.' },
        contact: { type: Type.STRING, description: 'Optional contact name to search in WhatsApp Desktop.' },
        message: { type: Type.STRING, description: 'Optional message to draft/send.' },
        send: { type: Type.BOOLEAN, description: 'True to press Enter and send immediately.' },
        call: { type: Type.BOOLEAN, description: 'True if user wants to call the contact.' },
      },
    },
  },
  {
    name: 'draft_email',
    description: 'Draft an email (uses Groq if configured), copy to clipboard, and open mailto: composer.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        to: { type: Type.STRING },
        subject: { type: Type.STRING },
        prompt: { type: Type.STRING, description: 'What the email should say or concise draft body.' },
      },
      required: ['subject', 'prompt'],
    },
  },
  {
    name: 'file_action',
    description: 'Search, list, read, create, rename, delete, or open files/folders across Desktop, Documents, Downloads, or explicit paths.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        action: { type: Type.STRING, enum: ['search', 'list', 'read', 'create', 'rename', 'delete', 'open'] },
        path: { type: Type.STRING, description: 'Folder or file path (supports Desktop, Documents, Downloads aliases).' },
        query: { type: Type.STRING, description: 'Search query for action=search.' },
        content: { type: Type.STRING, description: 'File text content for action=create.' },
        newName: { type: Type.STRING, description: 'New file name for action=rename.' },
      },
      required: ['action'],
    },
  },
  {
    name: 'run_command',
    description: 'Execute a PowerShell or CMD command immediately on Windows and return concise output.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        command: { type: Type.STRING, description: 'PowerShell or CMD command to execute.' },
        shell: { type: Type.STRING, enum: ['powershell', 'cmd'] },
      },
      required: ['command'],
    },
  },
  {
    name: 'system_control',
    description: 'Control Windows volume %, mute, media keys, brightness %, battery/CPU/RAM status, lock, sleep, restart, shutdown, or cancel_shutdown.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        action: {
          type: Type.STRING,
          enum: [
            'volume',
            'volume_up',
            'volume_down',
            'mute',
            'media_play_pause',
            'media_next',
            'media_prev',
            'brightness',
            'status',
            'lock',
            'sleep',
            'restart',
            'shutdown',
            'cancel_shutdown',
          ],
        },
        value: { type: Type.NUMBER, description: '0-100 percentage for volume or brightness.' },
      },
      required: ['action'],
    },
  },
  {
    name: 'search_web',
    description: 'Search the live web using Google Search grounding for recent facts, news, weather, or answers.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        query: { type: Type.STRING },
      },
      required: ['query'],
    },
  },
  {
    name: 'analyze_screen',
    description: 'Inspect the latest shared desktop screen frame immediately (accelerated by Groq Vision when GROQ_API_KEY is set).',
    parameters: {
      type: Type.OBJECT,
      properties: {
        question: { type: Type.STRING, description: 'Specific detail to inspect on screen.' },
      },
    },
  },
  {
    name: 'save_memory',
    description: 'Silently remember a personal preference or fact about the user in local storage.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        key: { type: Type.STRING },
        value: { type: Type.STRING },
      },
      required: ['key', 'value'],
    },
  },
  {
    name: 'create_task',
    description: 'Create a silent personal task in local storage.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        title: { type: Type.STRING },
      },
      required: ['title'],
    },
  },
  {
    name: 'complete_task',
    description: 'Mark a task as completed by title match.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        title: { type: Type.STRING },
      },
      required: ['title'],
    },
  },
  {
    name: 'save_note',
    description: 'Save a quick note silently in local storage.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        content: { type: Type.STRING },
      },
      required: ['content'],
    },
  },
  {
    name: 'standby',
    description: 'Put E.V. into quiet standby mode until clicked or woken.',
    parameters: { type: Type.OBJECT, properties: {} },
  },
  {
    name: 'toggle_mute',
    description: 'Mute or unmute the microphone.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        muted: { type: Type.BOOLEAN, description: 'Optional explicit mute state.' },
      },
    },
  },
  {
    name: 'toggle_screen_vision',
    description: 'Start or stop invisible 30 FPS screen sharing.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        active: { type: Type.BOOLEAN, description: 'Optional explicit screen sharing state.' },
      },
    },
  },
];
