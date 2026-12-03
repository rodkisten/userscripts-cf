import type { XEntity } from "@/userscripts/x2/shared/api/types.js";

function record(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
}

function text(value: unknown): string {
  return typeof value === "string" ? value : "";
}

function mediaUrl(value: unknown): string {
  try {
    const url = new URL(text(value));
    return url.protocol === "https:" && ["pbs.twimg.com", "video.twimg.com"].includes(url.hostname)
      ? url.href
      : "";
  } catch {
    return "";
  }
}

export function entityDisplay(entity: XEntity) {
  const raw = entity.raw;
  const legacy = record(raw.legacy);
  const author = entity.kind === "user" ? raw : record(record(record(raw.core).user_results).result);
  const core = record(author.core);
  const profile = record(author.legacy);
  const attachments = record(legacy.extended_entities).media;
  const media = (Array.isArray(attachments) ? attachments : [])
    .slice(0, 4)
    .map((value) => {
      const item = record(value);
      const variants = record(item.video_info).variants;
      const videos = (Array.isArray(variants) ? variants : [])
        .map(record)
        .filter((v) => v.content_type === "video/mp4" && mediaUrl(v.url))
        .sort((a, b) => Number(b.bitrate ?? 0) - Number(a.bitrate ?? 0));
      return {
        image: mediaUrl(item.media_url_https),
        video: mediaUrl(videos[0]?.url),
        alt: text(item.ext_alt_text),
        type: text(item.type),
      };
    })
    .filter((item) => item.image || item.video);
  return {
    name: text(core.name ?? profile.name),
    handle: text(core.screen_name ?? profile.screen_name ?? entity.handle),
    avatar: mediaUrl(record(author.avatar).image_url ?? profile.profile_image_url_https),
    body: text(record(record(record(raw.note_tweet).note_tweet_results).result).text) || entity.text || "",
    date: text(legacy.created_at),
    repost: Boolean(legacy.retweeted_status_result),
    media,
  };
}
