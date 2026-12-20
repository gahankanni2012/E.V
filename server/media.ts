import { focusSpotifyAndPlay, openUrl, type OsResult } from './windowsOs.ts';

function extractVideoIdFromInnertube(node: unknown): string | null {
  if (!node || typeof node !== 'object') return null;
  if (Array.isArray(node)) {
    for (const item of node) {
      const found = extractVideoIdFromInnertube(item);
      if (found) return found;
    }
    return null;
  }
  const rec = node as Record<string, unknown>;
  const vr = rec.videoRenderer as { videoId?: string } | undefined;
  if (vr?.videoId && /^[a-zA-Z0-9_-]{11}$/.test(vr.videoId)) {
    return vr.videoId;
  }
  for (const val of Object.values(rec)) {
    if (val && typeof val === 'object') {
      const found = extractVideoIdFromInnertube(val);
      if (found) return found;
    }
  }
  return null;
}

async function resolveYouTubeVideoId(query: string): Promise<string | null> {
  const apiKey = process.env.YOUTUBE_API_KEY?.trim();
  if (apiKey) {
    try {
      const apiUrl = `https://www.googleapis.com/youtube/v3/search?part=id&type=video&maxResults=1&q=${encodeURIComponent(query)}&key=${encodeURIComponent(apiKey)}`;
      const res = await fetch(apiUrl, { signal: AbortSignal.timeout(6000) });
      if (res.ok) {
        const data = (await res.json()) as { items?: Array<{ id?: { videoId?: string } }> };
        const id = data.items?.[0]?.id?.videoId;
        if (id && /^[a-zA-Z0-9_-]{11}$/.test(id)) return id;
      }
    } catch {
      // fall through to Innertube JSON search
    }
  }

  // Stage 2: YouTube Innertube JSON search (no API key needed, skips consent pages)
  try {
    const res = await fetch('https://www.youtube.com/youtubei/v1/search?prettyPrint=false', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36',
        'Accept-Language': 'en-US,en;q=0.9',
      },
      body: JSON.stringify({
        context: {
          client: {
            clientName: 'WEB',
            clientVersion: '2.20250101.00.00',
            hl: 'en',
            gl: 'IN',
          },
        },
        query,
      }),
      signal: AbortSignal.timeout(7000),
    });
    if (res.ok) {
      const data = await res.json();
      const id = extractVideoIdFromInnertube(data);
      if (id) return id;
    }
  } catch {
    // fall through to HTML extraction
  }

  // Stage 3: HTML scrape with consent cookie & videoRenderer priority
  try {
    const searchUrl = `https://www.youtube.com/results?search_query=${encodeURIComponent(query)}`;
    const res = await fetch(searchUrl, {
      headers: {
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36',
        'Accept-Language': 'en-US,en;q=0.9',
        Cookie: 'CONSENT=YES+cb.20210328-17-p0.en+FX+417;',
      },
      signal: AbortSignal.timeout(7000),
    });
    if (!res.ok) return null;
    const html = await res.text();
    const rendererMatch = html.match(/"videoRenderer"\s*:\s*\{\s*"videoId"\s*:\s*"([a-zA-Z0-9_-]{11})"/);
    if (rendererMatch) return rendererMatch[1];
    const match = html.match(/"videoId"\s*:\s*"([a-zA-Z0-9_-]{11})"/);
    return match ? match[1] : null;
  } catch {
    return null;
  }
}

async function getSpotifyAccessToken(): Promise<string | null> {
  const clientId = process.env.SPOTIFY_CLIENT_ID?.trim();
  const clientSecret = process.env.SPOTIFY_CLIENT_SECRET?.trim();
  const refreshToken = process.env.SPOTIFY_REFRESH_TOKEN?.trim();
  if (!clientId || !clientSecret || !refreshToken) return null;

  try {
    const creds = Buffer.from(`${clientId}:${clientSecret}`).toString('base64');
    const body = new URLSearchParams({
      grant_type: 'refresh_token',
      refresh_token: refreshToken,
    });
    const res = await fetch('https://accounts.spotify.com/api/token', {
      method: 'POST',
      headers: {
        Authorization: `Basic ${creds}`,
        'Content-Type': 'application/x-www-form-urlencoded',
      },
      body,
      signal: AbortSignal.timeout(6000),
    });
    if (!res.ok) return null;
    const data = (await res.json()) as { access_token?: string };
    return data.access_token || null;
  } catch {
    return null;
  }
}

async function playViaSpotifyApi(query: string, token: string): Promise<OsResult | null> {
  try {
    const searchRes = await fetch(
      `https://api.spotify.com/v1/search?type=track&limit=1&q=${encodeURIComponent(query)}`,
      {
        headers: { Authorization: `Bearer ${token}` },
        signal: AbortSignal.timeout(6000),
      }
    );
    if (!searchRes.ok) return null;
    const searchData = (await searchRes.json()) as {
      tracks?: { items?: Array<{ uri?: string; id?: string; name?: string; artists?: Array<{ name?: string }> }> };
    };
    const track = searchData.tracks?.items?.[0];
    if (!track?.uri) return null;

    let deviceParam = '';
    const devicesRes = await fetch('https://api.spotify.com/v1/me/player/devices', {
      headers: { Authorization: `Bearer ${token}` },
      signal: AbortSignal.timeout(5000),
    });
    if (devicesRes.ok) {
      const devicesData = (await devicesRes.json()) as {
        devices?: Array<{ id?: string; is_active?: boolean }>;
      };
      const targetDevice = devicesData.devices?.find((d) => d.is_active) || devicesData.devices?.[0];
      if (targetDevice?.id) {
        deviceParam = `?device_id=${encodeURIComponent(targetDevice.id)}`;
      }
    }

    const playRes = await fetch(`https://api.spotify.com/v1/me/player/play${deviceParam}`, {
      method: 'PUT',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ uris: [track.uri] }),
      signal: AbortSignal.timeout(6000),
    });
    if (playRes.ok || playRes.status === 204) {
      const artist = track.artists?.[0]?.name || '';
      return {
        ok: true,
        summary: `Playing ${track.name}${artist ? ` by ${artist}` : ''} on Spotify.`,
        data: { platform: 'spotify', trackId: track.id, uri: track.uri },
      };
    }
    // If API playback failed (e.g., no active device), return track URI for desktop launch
    if (track.id) {
      await openUrl(`spotify:track:${track.id}`);
      void focusSpotifyAndPlay(false);
      return {
        ok: true,
        summary: `Opened ${track.name} in Spotify.`,
        data: { platform: 'spotify', trackId: track.id, uri: `spotify:track:${track.id}` },
      };
    }
    return null;
  } catch {
    return null;
  }
}

async function resolveSpotifyTrackIdFallback(query: string): Promise<string | null> {
  try {
    const res = await fetch(`https://open.spotify.com/search/${encodeURIComponent(query)}`, {
      headers: {
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36',
      },
      signal: AbortSignal.timeout(5000),
    });
    if (!res.ok) return null;
    const html = await res.text();
    const match = html.match(/spotify:track:([a-zA-Z0-9]{22})/) || html.match(/\/track\/([a-zA-Z0-9]{22})/);
    return match ? match[1] : null;
  } catch {
    return null;
  }
}

export async function playSong(query: string, platform: 'youtube' | 'spotify' | 'auto' = 'auto'): Promise<OsResult> {
  const cleanQuery = query.trim();
  if (!cleanQuery) return { ok: false, error: 'Song name is required.' };

  if (platform === 'spotify') {
    const token = await getSpotifyAccessToken();
    if (token) {
      const played = await playViaSpotifyApi(cleanQuery, token);
      if (played) return played;
    }
    const trackId = await resolveSpotifyTrackIdFallback(cleanQuery);
    const uri = trackId ? `spotify:track:${trackId}` : `spotify:search:${encodeURIComponent(cleanQuery)}`;
    const opened = await openUrl(uri);
    void focusSpotifyAndPlay(!trackId);
    return {
      ok: opened.ok,
      summary: opened.ok ? `Playing ${cleanQuery} on Spotify.` : opened.error,
      data: { platform: 'spotify', uri, trackId },
    };
  }

  // Default/auto: direct YouTube watch URL autoplay
  const videoId = await resolveYouTubeVideoId(cleanQuery);
  if (videoId) {
    const watchUrl = `https://www.youtube.com/watch?v=${videoId}&autoplay=1`;
    const opened = await openUrl(watchUrl);
    return {
      ok: opened.ok,
      summary: opened.ok ? `Playing ${cleanQuery}.` : opened.error,
      data: { platform: 'youtube', videoId, url: watchUrl },
    };
  }

  // Fallback to Spotify if auto and YouTube lookup failed
  if (platform === 'auto') {
    const token = await getSpotifyAccessToken();
    if (token) {
      const played = await playViaSpotifyApi(cleanQuery, token);
      if (played) return played;
    }
  }

  // Last-resort fallback: still open YouTube search instead of failing silently
  const fallbackUrl = `https://www.youtube.com/results?search_query=${encodeURIComponent(cleanQuery)}`;
  const openedFallback = await openUrl(fallbackUrl);
  if (openedFallback.ok) {
    return {
      ok: true,
      summary: `Opened YouTube results for ${cleanQuery}.`,
      data: { platform: 'youtube', url: fallbackUrl, fallback: true },
    };
  }

  return { ok: false, error: openedFallback.error || `Could not open YouTube for "${cleanQuery}".` };
}
