import type { EvMemoryItem, EvNoteItem, EvTaskItem } from '../../shared/types';

const MEM_KEY = 'ev_memories_v1';
const TASK_KEY = 'ev_tasks_v1';
const NOTE_KEY = 'ev_notes_v1';

function readJson<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : fallback;
  } catch {
    return fallback;
  }
}

function writeJson<T>(key: string, value: T): void {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // ignore quota errors silently
  }
}

export function getMemorySnapshot() {
  return {
    memories: readJson<EvMemoryItem[]>(MEM_KEY, []),
    tasks: readJson<EvTaskItem[]>(TASK_KEY, []),
    notes: readJson<EvNoteItem[]>(NOTE_KEY, []),
  };
}

export function saveMemory(key: string, value: string): EvMemoryItem {
  const list = readJson<EvMemoryItem[]>(MEM_KEY, []);
  const item: EvMemoryItem = {
    id: `m_${Date.now()}`,
    key: key.trim(),
    value: value.trim(),
    createdAt: new Date().toISOString(),
  };
  const filtered = list.filter((m) => m.key.toLowerCase() !== item.key.toLowerCase());
  writeJson(MEM_KEY, [...filtered, item].slice(-80));
  return item;
}

export function createTask(title: string): EvTaskItem {
  const list = readJson<EvTaskItem[]>(TASK_KEY, []);
  const item: EvTaskItem = {
    id: `t_${Date.now()}`,
    title: title.trim(),
    done: false,
    createdAt: new Date().toISOString(),
  };
  writeJson(TASK_KEY, [...list, item].slice(-80));
  return item;
}

export function completeTask(title: string): boolean {
  const list = readJson<EvTaskItem[]>(TASK_KEY, []);
  const needle = title.trim().toLowerCase();
  let matched = false;
  const updated = list.map((t) => {
    if (!matched && !t.done && t.title.toLowerCase().includes(needle)) {
      matched = true;
      return { ...t, done: true };
    }
    return t;
  });
  writeJson(TASK_KEY, updated);
  return matched;
}

export function saveNote(content: string): EvNoteItem {
  const list = readJson<EvNoteItem[]>(NOTE_KEY, []);
  const item: EvNoteItem = {
    id: `n_${Date.now()}`,
    content: content.trim(),
    createdAt: new Date().toISOString(),
  };
  writeJson(NOTE_KEY, [...list, item].slice(-80));
  return item;
}
