/**
 * Authenticated Server-Sent Events (SSE) client using fetch() streaming.
 *
 * Security invariants:
 * - Bearer tokens are ALWAYS transmitted in the Authorization header (never in URL query strings).
 * - Automatic exponential backoff reconnect (1s -> 2s -> 4s -> 8s -> 10s cap).
 * - Stops immediately on HTTP 401/403 so revoked or expired sessions never spin-loop.
 * - Clean AbortController teardown prevents memory leaks on unmount or logout.
 */

export interface SseSubscriptionOptions {
  url: string;
  token: string;
  onEvent: (event: string, data: unknown) => void;
  onReconnect?: () => void;
  onAuthError?: (status: number) => void;
  onStatusChange?: (connected: boolean) => void;
}

export interface SseSubscriptionHandle {
  close: () => void;
}

function parseSseBlock(block: string): { event: string; data: unknown } | null {
  const lines = block.split(/\r?\n/);
  let eventName = 'message';
  const dataLines: string[] = [];

  for (const rawLine of lines) {
    if (!rawLine || rawLine.startsWith(':')) continue;
    const colonIdx = rawLine.indexOf(':');
    const field = colonIdx === -1 ? rawLine : rawLine.slice(0, colonIdx);
    const value =
      colonIdx === -1
        ? ''
        : rawLine.slice(colonIdx + 1).replace(/^ /, '');

    if (field === 'event') {
      eventName = value.trim() || 'message';
    } else if (field === 'data') {
      dataLines.push(value);
    }
  }

  if (dataLines.length === 0) return null;
  const rawData = dataLines.join('\n');
  try {
    return { event: eventName, data: JSON.parse(rawData) };
  } catch {
    return { event: eventName, data: rawData };
  }
}

export function subscribeSseStream(
  options: SseSubscriptionOptions
): SseSubscriptionHandle {
  const { url, token, onEvent, onReconnect, onAuthError, onStatusChange } =
    options;
  let closed = false;
  let activeController: AbortController | null = null;
  let reconnectTimer: ReturnType<typeof setTimeout> | null = null;
  let attempt = 0;
  let hasConnectedOnce = false;

  const scheduleReconnect = () => {
    if (closed) return;
    const delay = Math.min(10000, 1000 * Math.pow(2, attempt));
    attempt = Math.min(attempt + 1, 5);
    reconnectTimer = setTimeout(() => {
      reconnectTimer = null;
      void connect();
    }, delay);
  };

  const connect = async () => {
    if (closed || !token) return;
    const controller = new AbortController();
    activeController = controller;

    try {
      const response = await fetch(url, {
        method: 'GET',
        headers: {
          Authorization: `Bearer ${token}`,
          Accept: 'text/event-stream',
          'Cache-Control': 'no-cache',
        },
        signal: controller.signal,
      });

      if (response.status === 401 || response.status === 403) {
        onStatusChange?.(false);
        onAuthError?.(response.status);
        closed = true;
        return;
      }

      if (!response.ok || !response.body) {
        onStatusChange?.(false);
        scheduleReconnect();
        return;
      }

      attempt = 0;
      onStatusChange?.(true);
      if (hasConnectedOnce) {
        onReconnect?.();
      }
      hasConnectedOnce = true;

      const reader = response.body.getReader();
      const decoder = new TextDecoder();
      let buffer = '';

      while (!closed) {
        const { value, done } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });

        let boundaryIdx = buffer.search(/\r?\n\r?\n/);
        while (boundaryIdx !== -1) {
          const match = buffer.slice(boundaryIdx).match(/^\r?\n\r?\n/);
          const sepLen = match ? match[0].length : 2;
          const rawBlock = buffer.slice(0, boundaryIdx);
          buffer = buffer.slice(boundaryIdx + sepLen);
          const parsed = parseSseBlock(rawBlock);
          if (parsed) {
            onEvent(parsed.event, parsed.data);
          }
          boundaryIdx = buffer.search(/\r?\n\r?\n/);
        }
      }

      if (!closed) {
        onStatusChange?.(false);
        scheduleReconnect();
      }
    } catch {
      if (closed || controller.signal.aborted) return;
      onStatusChange?.(false);
      scheduleReconnect();
    } finally {
      if (activeController === controller) {
        activeController = null;
      }
    }
  };

  void connect();

  return {
    close: () => {
      closed = true;
      onStatusChange?.(false);
      if (reconnectTimer !== null) {
        clearTimeout(reconnectTimer);
        reconnectTimer = null;
      }
      if (activeController) {
        activeController.abort();
        activeController = null;
      }
    },
  };
}
