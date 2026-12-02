import type { Metadata } from "next";
import { notFound } from "next/navigation";
import CampaignPage from "@/components/campaign/CampaignPage";
import { fetchCampaign, mediaUrl } from "@/lib/campaigns";

/** A campaign page per CreatorCampaign row, read fresh on every request so
 *  pausing or ending one in the admin shows straight away. */
type Props = { params: Promise<{ slug: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const c = await fetchCampaign((await params).slug).catch(() => null);
  if (!c) return { title: "Campaign — Icreateflow" };
  const cover = mediaUrl(c.cover_url);
  const pitch = `Make a TikTok with ${c.artist}'s sound and earn $${c.pay_per_10k} per 10K views.`;
  return {
    title: `${c.name} — ${c.artist} × Icreateflow`,
    description: c.description || pitch,
    openGraph: { title: c.name, description: pitch, images: cover ? [cover] : undefined },
  };
}

export default async function Page({ params }: Props) {
  const c = await fetchCampaign((await params).slug);
  if (!c) notFound();
  return <CampaignPage campaign={c} />;
}
