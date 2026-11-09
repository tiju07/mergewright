/**
 * Server-sent events over fetch (EventSource can't send credentials options or resume headers we
 * control). Spec-compliant enough for our server: `id`, `event`, `data`, comments, CRLF/LF.
 */

export interface SseMessage {
  id?: string;
  event: string;
  data: string;
}

export class SseParser {
  private buffer = "";
  private lastId: string | undefined;

  /** Feed a decoded chunk; returns every complete message it finished. */
  push(chunk: string): SseMessage[] {
    this.buffer += chunk.replace(/\r\n?/g, "\n");
    const out: SseMessage[] = [];
    let sep: number;
    while ((sep = this.buffer.indexOf("\n\n")) !== -1) {
      const block = this.buffer.slice(0, sep);
      this.buffer = this.buffer.slice(sep + 2);
      const msg = this.parseBlock(block);
      if (msg) out.push(msg);
    }
    return out;
  }

  private parseBlock(block: string): SseMessage | null {
    let event = "message";
    const data: string[] = [];
    let id: string | undefined;
    for (const line of block.split("\n")) {
      if (line === "" || line.startsWith(":")) continue;
      const colon = line.indexOf(":");
      const field = colon === -1 ? line : line.slice(0, colon);
      let value = colon === -1 ? "" : line.slice(colon + 1);
      if (value.startsWith(" ")) value = value.slice(1);
      if (field === "event") event = value;
      else if (field === "data") data.push(value);
      else if (field === "id") id = value;
    }
    if (id !== undefined) this.lastId = id;
    if (data.length === 0) return null;
    return { id: id ?? this.lastId, event, data: data.join("\n") };
  }
}

export type StreamState = "connecting" | "open" | "reconnecting" | "closed";

export interface StreamOptions {
  url: (afterId: number) => string;
  onMessage: (msg: SseMessage) => void;
  onState?: (state: StreamState) => void;
  /** Stop when this returns true for a message (e.g. the `done` event). */
  isTerminal?: (msg: SseMessage) => boolean;
  signal: AbortSignal;
  initialAfter?: number;
  maxBackoffMs?: number;
}

/** Connects, parses, and reconnects with backoff, resuming after the last seen event id. */
export async function streamEvents(opts: StreamOptions): Promise<void> {
  let after = opts.initialAfter ?? -1;
  let attempt = 0;
  const decoder = new TextDecoder();
  while (!opts.signal.aborted) {
    opts.onState?.(attempt === 0 ? "connecting" : "reconnecting");
    try {
      const res = await fetch(opts.url(after), {
        credentials: "include",
        headers: { Accept: "text/event-stream" },
        signal: opts.signal,
      });
      if (res.status === 401 || res.status === 403 || res.status === 404) {
        // Not retryable: the run is gone or not visible to this user.
        opts.onState?.("closed");
        return;
      }
      if (!res.ok || !res.body) throw new Error(`stream failed: ${res.status}`);
      opts.onState?.("open");
      attempt = 0;
      const parser = new SseParser();
      const reader = res.body.getReader();
      for (;;) {
        const { value, done } = await reader.read();
        if (done) break;
        for (const msg of parser.push(decoder.decode(value, { stream: true }))) {
          if (msg.id !== undefined && /^\d+$/.test(msg.id)) after = Math.max(after, Number(msg.id));
          opts.onMessage(msg);
          if (opts.isTerminal?.(msg)) {
            opts.onState?.("closed");
            return;
          }
        }
      }
    } catch (err) {
      if (opts.signal.aborted) break;
      if (err instanceof DOMException && err.name === "AbortError") break;
    }
    attempt += 1;
    const delay = Math.min(opts.maxBackoffMs ?? 15_000, 500 * 2 ** Math.min(attempt, 6));
    await new Promise((r) => setTimeout(r, delay + Math.random() * 250));
  }
  opts.onState?.("closed");
}
