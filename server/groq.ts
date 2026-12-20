import type { UiCue } from '../shared/types.ts';

export interface GroqScreenAnalysis {
  summary: string;
  cue: UiCue;
}

const getTextModel = () => process.env.GROQ_MODEL?.trim() || 'llama-3.3-70b-versatile';
const getVisionModel = () => process.env.GROQ_VISION_MODEL?.trim() || 'meta-llama/llama-4-scout-17b-16e-instruct';
const GROQ_ENDPOINT = 'https://api.groq.com/openai/v1/chat/completions';

export function isGroqEnabled(): boolean {
  return Boolean(process.env.GROQ_API_KEY && process.env.GROQ_API_KEY.trim().length > 0);
}

async function callGroq(body: Record<string, unknown>, timeoutMs = 8000): Promise<string | null> {
  const apiKey = process.env.GROQ_API_KEY?.trim();
  if (!apiKey) return null;

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(GROQ_ENDPOINT, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${apiKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(body),
      signal: controller.signal,
    });
    if (!res.ok) {
      if (res.status === 429) {
        return null;
      }
      return null;
    }
    const json = (await res.json()) as {
      choices?: Array<{ message?: { content?: string } }>;
    };
    return json.choices?.[0]?.message?.content?.trim() || null;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Fast Groq multimodal vision analysis for invisible 30 FPS screen sharing.
 * Returns a crisp summary + UI energy hint for the C60 orb frontend.
 */
export async function analyzeScreenWithGroq(
  jpegBase64: string,
  prompt = 'Summarize what is currently on screen in under 20 words, noting active app, key text/error, and urgency.'
): Promise<GroqScreenAnalysis | null> {
  if (!isGroqEnabled() || !jpegBase64) return null;

  const text = await callGroq(
    {
      model: getVisionModel(),
      messages: [
        {
          role: 'system',
          content:
            'Respond with strict JSON only: {"summary":"<short description under 22 words>","energy":<0.1 to 1.0 activity level>,"corePulse":<0.0 to 1.0 urgency/error intensity>}.',
        },
        {
          role: 'user',
          content: [
            { type: 'text', text: prompt },
            {
              type: 'image_url',
              image_url: { url: `data:image/jpeg;base64,${jpegBase64}` },
            },
          ],
        },
      ],
      max_completion_tokens: 160,
      temperature: 0.2,
    },
    7000
  );

  if (!text) return null;
  try {
    const cleaned = text.replace(/^```json\s*/i, '').replace(/```$/i, '').trim();
    const parsed = JSON.parse(cleaned) as { summary?: string; energy?: number; corePulse?: number };
    return {
      summary: (parsed.summary || '').slice(0, 180),
      cue: {
        energy: typeof parsed.energy === 'number' ? Math.max(0.1, Math.min(1, parsed.energy)) : 0.45,
        corePulse: typeof parsed.corePulse === 'number' ? Math.max(0, Math.min(1, parsed.corePulse)) : 0.2,
        summary: (parsed.summary || '').slice(0, 180),
      },
    };
  } catch {
    return {
      summary: text.slice(0, 180),
      cue: { energy: 0.45, corePulse: 0.15, summary: text.slice(0, 180) },
    };
  }
}

/**
 * Fast Groq frontend UI state cue & drafting helper.
 */
export async function draftWithGroq(prompt: string, systemPrompt?: string): Promise<string | null> {
  if (!isGroqEnabled()) return null;
  return callGroq(
    {
      model: getTextModel(),
      messages: [
        {
          role: 'system',
          content:
            systemPrompt ||
            'You are E.V., a sharp, minimal personal assistant. Return only the requested concise draft or plan with zero filler.',
        },
        { role: 'user', content: prompt },
      ],
      max_completion_tokens: 320,
      temperature: 0.35,
    },
    6500
  );
}
