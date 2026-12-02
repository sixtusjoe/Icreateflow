import type { Metadata } from "next";
import VibeToTheMoon from "@/components/campaign/VibeToTheMoon";

export const metadata: Metadata = {
  title: "Vibe to the Moon — Lancastarmoon × Icreateflow",
  description:
    "Showcasing the energy that comes from listening to the voice of Lancastarmoon. TikTok creators earn $100 per 10K views.",
  openGraph: {
    title: "Vibe to the Moon",
    description: "Make a TikTok with Lancastarmoon's sound and earn $100 per 10K views.",
    images: ["/campaigns/lancastarmoon/hero-poster.jpg"],
  },
};

export default function Page() {
  return <VibeToTheMoon />;
}
