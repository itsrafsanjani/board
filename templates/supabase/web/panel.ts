import type { BoardEventView } from "@vercel/board";

// The classic page, when it's the office's side panel: it tells the office what the board tells it,
// goes where the office points it, and wears the office's colors.

export const inPanel = window.parent !== window && location.pathname.includes("/classic");

const tell = (events: BoardEventView[], live: boolean) => events.length > 0 && parent.postMessage({ board: "events", events, live }, location.origin);

/** Reads the feed's own copy of what the page is reading, a line at a time. */
async function listen(body: ReadableStream<Uint8Array>): Promise<void> {
  let text = "";
  try {
    for await (const chunk of body.pipeThrough(new TextDecoderStream() as unknown as ReadableWritablePair<string, Uint8Array>) as unknown as AsyncIterable<string>) {
      const lines = (text + chunk).split("\n");
      text = lines.pop()!;
      tell(lines.filter((line) => line.startsWith("data:")).map((line) => JSON.parse(line.slice(5)) as BoardEventView), true);
    }
  } catch {
    // The feed ended. The page opens another, and it comes through here too.
  }
}

/** A response of the board's, with the events in it passed to the office on the way. */
export async function passOn(path: string, asked: Promise<Response>): Promise<Response> {
  const response = await asked;
  if (!/^\/events(\?|$)/.test(path) || !response.ok || !response.body) return response;
  if (response.headers.get("content-type")?.includes("event-stream")) {
    const [theirs, ours] = response.body.tee();
    void listen(ours);
    return new Response(theirs, { status: response.status, headers: response.headers });
  }
  // The page opens with the newest events, asked for by `last`. What it asks for `after` those is happening now.
  const live = !new URLSearchParams(path.split("?")[1]).has("last");
  void response.clone().json().then(({ events }: { events?: BoardEventView[] }) => events && tell(events, live), () => {});
  return response;
}

if (inPanel) {
  document.documentElement.classList.add("in-panel");
  addEventListener("message", (event) => {
    const to = (event.data as { go?: unknown } | null)?.go;
    if (event.origin !== location.origin || typeof to !== "string") return;
    history.pushState(null, "", to);
    dispatchEvent(new PopStateEvent("popstate"));
  });
}
