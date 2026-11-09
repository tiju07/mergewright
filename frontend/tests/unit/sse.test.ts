import { describe, expect, it, vi } from "vitest";

import { SseParser, streamEvents, type SseMessage } from "@/lib/sse";

describe("SseParser", () => {
  it("parses events split across chunks with CRLF and comments", () => {
    const p = new SseParser();
    expect(p.push("id: 3\r\nevent: step\r\nda")).toEqual([]);
    expect(p.push('ta: {"idx":3}\r\n\r\n: heartbeat\n\n')).toEqual([
      { id: "3", event: "step", data: '{"idx":3}' },
    ]);
  });

  it("joins multi-line data, defaults the event name and carries the last id", () => {
    const p = new SseParser();
    const msgs = p.push("id: 7\ndata: a\ndata: b\n\nevent: done\ndata: {}\n\n");
    expect(msgs).toEqual([
      { id: "7", event: "message", data: "a\nb" },
      { id: "7", event: "done", data: "{}" },
    ]);
  });

  it("ignores blocks without data and fields without values", () => {
    const p = new SseParser();
    expect(p.push("event: ping\n\nretry\n\n")).toEqual([]);
  });
});

function sseResponse(body: string, status = 200): Response {
  const bytes = new TextEncoder().encode(body);
  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      controller.enqueue(bytes);
      controller.close();
    },
  });
  return new Response(stream, {
    status,
    headers: { "content-type": "text/event-stream" },
  });
}

describe("streamEvents", () => {
  it("resumes after the last id when the connection drops, and stops on done", async () => {
    const urls: string[] = [];
    const fetchMock = vi
      .fn()
      .mockImplementationOnce(async (u: string) => {
        urls.push(u);
        return sseResponse("id: 0\nevent: step\ndata: {}\n\nid: 1\nevent: step\ndata: {}\n\n");
      })
      .mockImplementationOnce(async (u: string) => {
        urls.push(u);
        return sseResponse('id: 2\nevent: step\ndata: {}\n\nevent: done\ndata: {"status":"succeeded"}\n\n');
      });
    vi.stubGlobal("fetch", fetchMock);
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const seen: SseMessage[] = [];
    const states: string[] = [];
    await streamEvents({
      url: (after) => `/stream?after=${after}`,
      onMessage: (m) => seen.push(m),
      onState: (s) => states.push(s),
      isTerminal: (m) => m.event === "done",
      signal: new AbortController().signal,
      maxBackoffMs: 10,
    });
    vi.useRealTimers();
    vi.unstubAllGlobals();
    expect(urls).toEqual(["/stream?after=-1", "/stream?after=1"]);
    expect(seen.map((m) => m.event)).toEqual(["step", "step", "step", "done"]);
    expect(states).toEqual(["connecting", "open", "reconnecting", "open", "closed"]);
  });

  it("gives up on 404 without retrying", async () => {
    const fetchMock = vi.fn().mockResolvedValue(sseResponse("", 404));
    vi.stubGlobal("fetch", fetchMock);
    const states: string[] = [];
    await streamEvents({
      url: () => "/x",
      onMessage: () => undefined,
      onState: (s) => states.push(s),
      signal: new AbortController().signal,
    });
    vi.unstubAllGlobals();
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(states.at(-1)).toBe("closed");
  });
});
