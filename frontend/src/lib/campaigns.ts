/**
 * Creator campaigns as the public pages see them (no member data).
 *
 * Server components read them straight from the API; the address is the
 * public one in production (Apache routes /api/ to the backend on the same
 * host) and the dev API locally.
 */
export type CampaignStatus = "active" | "paused" | "ended";

export type Campaign = {
  slug: string;
  name: string;
  artist: string;
  artist_handle: string | null;
  description: string;
  sound: string | null;
  pay_per_10k: number;
  status: CampaignStatus;
  cover_url: string | null;
  hero_video_url: string | null;
  hero_video_hd_url: string | null;
  hero_poster_url: string | null;
  created_at: string | null;
  ended_at: string | null;
};

const API = process.env.API_INTERNAL_URL || process.env.NEXT_PUBLIC_API_URL || "http://localhost:8000";

/** A stored media path as a URL the browser can load. Files shipped in the
 *  frontend (/campaigns/...) are used as they are; uploads live behind the API. */
export function mediaUrl(path: string | null | undefined): string | undefined {
  if (!path) return undefined;
  if (/^https?:\/\//.test(path) || !path.startsWith("/api/")) return path;
  return `${process.env.NEXT_PUBLIC_API_URL || "http://localhost:8000"}${path}`;
}

/** Every campaign, active first, read fresh so a campaign created, paused or
 *  ended in the admin shows on the next page load. An unreachable API reads
 *  as none, so the home page renders without the section rather than failing. */
export async function fetchCampaigns(): Promise<Campaign[]> {
  try {
    const r = await fetch(`${API}/api/public/campaigns`, { cache: "no-store" });
    if (!r.ok) return [];
    return (await r.json()) as Campaign[];
  } catch {
    return [];
  }
}

/** One campaign, or null when there is none at that address. */
export async function fetchCampaign(slug: string): Promise<Campaign | null> {
  const r = await fetch(`${API}/api/public/campaigns/${encodeURIComponent(slug)}`, { cache: "no-store" });
  if (r.status === 404) return null;
  if (!r.ok) throw new Error(`campaign ${slug}: ${r.status}`);
  return (await r.json()) as Campaign;
}

export const STATUS_LABEL: Record<CampaignStatus, string> = { active: "ACTIVE", paused: "PAUSED", ended: "ENDED" };

/** How each status reads in the admin, as a kit Tag tone. */
export const CAMPAIGN_TONE: Record<CampaignStatus, { label: string; tone: "live" | "pause" | "draft" }> = {
  active: { label: "Active", tone: "live" },
  paused: { label: "Paused", tone: "pause" },
  ended: { label: "Ended", tone: "draft" },
};

/** "Vibe to the Moon" → ["Vibe to the", "Moon"]: the last word on its own
 *  line, the way the first campaign was designed. Short names stay whole. */
export function splitTitle(name: string): [string, string | null] {
  const words = name.trim().split(/\s+/);
  if (words.length < 3) return [name, null];
  return [words.slice(0, -1).join(" "), words[words.length - 1]];
}
