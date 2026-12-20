# E.V. — Local Windows Voice Assistant

Voice-only personal desktop assistant built exclusively to run locally inside **Visual Studio Code on Windows**.

## Prerequisites
- **Windows 10 or 11**
- **Node.js 20+** (LTS recommended)
- **Visual Studio Code**
- A **Gemini API key** (optional: **Groq**, **YouTube**, and **Spotify** keys)

## Setup in Visual Studio Code (Windows)

1. Open this folder in **Visual Studio Code**.
2. Open a terminal (`Ctrl + \``) and install dependencies:
   ```powershell
   npm install
   ```
3. Copy `.env.example` to `.env`:
   ```powershell
   Copy-Item .env.example .env
   ```
4. Add your `GEMINI_API_KEY` inside `.env` (and optional `GROQ_API_KEY`, `YOUTUBE_API_KEY`, or Spotify keys).
5. Start the server:
   ```powershell
   npm run dev
   ```
6. Open **`http://localhost:3000`** in Chrome or Edge and allow microphone access.

## Controls (Zero Buttons)
- **Auto-connect**: E.V. connects and greets you on load (if browser autoplay blocks audio, click anywhere on the orb once).
- **Single-click orb**: Wake/reconnect (when in `STANDBY`/`ERROR`) or toggle mute (`MUTED`).
- **Double-click orb**: Toggle invisible 30 FPS screen sharing (`SCREEN SEEING`).
- **Voice**: Speak naturally in any language (English, Kannada, Tamil, Telugu, Malayalam, Hindi, and more). Ask E.V. to open apps, play songs directly on YouTube/Spotify, control volume/windows/files/mouse/keyboard, draft emails or WhatsApp messages, run PowerShell commands, search the web, save memories/tasks/notes, mute, share screen, or enter standby.

## Optional Groq Acceleration
Setting `GROQ_API_KEY` in `.env` enables fast server-side screen frame analysis (via `GROQ_VISION_MODEL`), real-time UI activity cues on the orb, and fast email/message drafting without exposing keys to the browser.

## Production Start
```powershell
npm run build
npm start
```
