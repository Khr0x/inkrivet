/**
 * As it is stored: always the same address for the same video, whichever was pasted. At the end,
 * the second it starts at, as each site writes it.
 */
export const VIDEO =
  /^https:\/\/(?:www\.youtube\.com\/watch\?v=[A-Za-z0-9_-]{11}(?:&t=[1-9][0-9]{0,4})?|vimeo\.com\/[0-9]{1,12}(?:\/[0-9a-f]{1,20})?(?:#t=[1-9][0-9]{0,4}s)?)$/;
const MAX_START = 99_999;

/**
 * The address to store, from any that YouTube and Vimeo give when sharing: `youtu.be`, a short,
 * the player's. `undefined` if it does not lead to one of their videos.
 */
export function toVideo(text: string): string | undefined {
  const pasted = text.trim();
  const address = /^https?:\/\//i.test(pasted) ? pasted : `https://${pasted}`;
  if (!URL.canParse(address)) return undefined;
  const url = new URL(address);
  const host = url.hostname.replace(/^(?:www|m|music)\./, "");
  const parts = url.pathname.split("/").filter(Boolean);
  let video: string | undefined;
  if (host === "youtu.be") video = youTube(parts[0]);
  else if (host === "youtube.com" || host === "youtube-nocookie.com") {
    const inPath = ["shorts", "embed", "live", "v"].includes(parts[0] ?? "");
    video = youTube(inPath ? parts[1] : url.searchParams.get("v"));
  } else if (host === "vimeo.com" || host === "player.vimeo.com") {
    // `/76979871`, `/channels/staffpicks/76979871`, and with a code if it is not listed.
    const at = parts.findIndex((part) => /^\d+$/.test(part));
    const code = url.searchParams.get("h") ?? parts[at + 1];
    video = `https://vimeo.com/${parts[at]}${code ? `/${code}` : ""}`;
  }
  if (!video || !VIDEO.test(video)) return undefined;
  const time = url.searchParams.get("t") ?? url.searchParams.get("start") ?? /^#t=(.+)$/.exec(url.hash)?.[1];
  return startAt(video, secondsIn(time));
}

const youTube = (id: string | null | undefined) => `https://www.youtube.com/watch?v=${id}`;

/** Where it starts, in seconds, from what the addresses say: `90`, `90s`, `1m30s`. */
function secondsIn(time: string | null | undefined): number {
  const [, hours, minutes, seconds] = /^(?:(\d+)h)?(?:(\d+)m)?(?:(\d+)s?)?$/.exec(time ?? "") ?? [];
  return Number(hours ?? 0) * 3600 + Number(minutes ?? 0) * 60 + Number(seconds ?? 0);
}

/** The second a stored video starts at. */
export const startOf = (video: string): number => Number(/[&#]t=(\d+)s?$/.exec(video)?.[1] ?? 0);

/** The same video, from that second. */
export function startAt(video: string, second: number): string {
  const whole = video.replace(/[&#]t=\d+s?$/, "");
  if (!(second > 0 && second <= MAX_START)) return whole;
  return whole.startsWith("https://vimeo.com/") ? `${whole}#t=${second}s` : `${whole}&t=${second}`;
}

/**
 * Address of its player, which starts right away. The ones that follow visitors the least. With
 * `loop` it is muted and starts again when it ends: browsers do not let sound start by itself.
 */
export function playerOf(video: string, { loop = false } = {}): string | undefined {
  if (!VIDEO.test(video)) return undefined;
  const { pathname, searchParams } = new URL(video);
  const id = searchParams.get("v");
  const start = startOf(video);
  if (id) {
    const from = start ? `&start=${start}` : "";
    // It only repeats lists: this one has a single video.
    const again = loop ? `&mute=1&loop=1&playlist=${id}` : "";
    return `https://www.youtube-nocookie.com/embed/${id}?autoplay=1&rel=0${from}${again}`;
  }
  const [number, code] = pathname.split("/").filter(Boolean);
  const query = `${code ? `h=${code}&` : ""}autoplay=1&dnt=1${loop ? "&muted=1&loop=1" : ""}`;
  return `https://player.vimeo.com/video/${number}?${query}${start ? `#t=${start}s` : ""}`;
}
