"use client";

import { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { ChevronRight, Megaphone, Plus, RefreshCw } from "lucide-react";
import { toast } from "sonner";
import { useAuth } from "@/lib/auth";
import {
  Card, CardHead, Chip, DotsMenu, PageHead, PageTitle, PageActions, PrimaryButton,
  Empty, Note, Skeleton, Tag, TH, TD, MONO,
} from "@/components/kit";
import { ConfirmDialog } from "@/components/kit/dialog";
import { Stat } from "@/components/admin/ui";
import { CampaignFormDialog } from "@/components/admin/CampaignFormDialog";
import { getCreatorCampaigns, setCreatorCampaignStatus, type AdminCampaign } from "@/lib/api";
import { CAMPAIGN_TONE, mediaUrl, type CampaignStatus } from "@/lib/campaigns";

/**
 * Admin — Creator campaigns, the list.
 *
 * Every campaign the home page shows, in the same order (active, paused,
 * ended). "New campaign" creates the public page at /campaigns/{address}
 * and the home-page card in one step. A row opens that campaign's creators
 * and videos; the row menu changes its status without opening it.
 *
 * Status, end to end:
 *   active  — page and home card live, creators can join and submit
 *   paused  — page and card show a Paused badge; joins and links refused
 *   ended   — card greyed out, page says it has ended; nothing accepted.
 *             Reactivating is allowed; nothing is deleted.
 */

const day = (iso: string | null) =>
  iso ? new Date(iso).toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" }) : "—";

export default function AdminCreatorCampaignsPage() {
  const { user } = useAuth();
  const router = useRouter();

  const [rows, setRows] = useState<AdminCampaign[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [creating, setCreating] = useState(false);
  const [ending, setEnding] = useState<AdminCampaign | null>(null);

  const load = useCallback(() => {
    getCreatorCampaigns()
      .then((r) => { setRows(r); setFailed(false); })
      .catch(() => setFailed(true))
      .finally(() => setBusy(false));
  }, []);
  const refresh = useCallback(() => { setBusy(true); load(); }, [load]);

  useEffect(() => {
    if (user && user.role !== "admin") { router.push("/dashboard"); return; }
    if (!user) return;
    load();
  }, [user, router, load]);

  if (!user || user.role !== "admin") return null;

  const list = rows ?? [];
  const live = list.filter((c) => c.status === "active").length;
  const creators = list.reduce((t, c) => t + c.members, 0);
  const waiting = list.reduce((t, c) => t + c.in_review, 0);

  const setStatus = async (c: AdminCampaign, next: CampaignStatus) => {
    try {
      const u = await setCreatorCampaignStatus(c.slug, next);
      setRows((rs) => rs && rs.map((x) => (x.slug === c.slug ? { ...x, ...u } : x)));
      toast.success(`${c.name} is ${next === "active" ? "active" : next === "paused" ? "paused" : "ended"}.`);
    } catch {
      toast.error("That didn't change. Try again.");
    }
    setEnding(null);
  };

  return (
    <>
      <PageHead>
        <PageTitle title="Creator campaigns" sub="Artist campaigns on the home page. Open one to see who joined and the videos they sent." />
        <PageActions>
          <Chip icon={RefreshCw} onClick={refresh} disabled={busy}>{busy ? "Working…" : "Refresh"}</Chip>
          <PrimaryButton icon={Plus} onClick={() => setCreating(true)}>New campaign</PrimaryButton>
        </PageActions>
      </PageHead>

      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <Stat value={list.length} label="Campaigns" note="on the home page" />
        <Stat value={live} label="Active" note="taking creators and videos" />
        <Stat value={creators} label="Creators joined" note="across every campaign" />
        <Stat value={waiting} label="Videos to review" note="in review, all campaigns" tone={waiting ? "warn" : undefined} />
      </div>

      <Card>
        <CardHead title="Campaigns" sub="Active first, then paused, then ended — the order the home page shows them." />
        {rows === null && !failed ? (
          <div className="flex flex-col gap-2 p-5">{[0, 1, 2].map((k) => <Skeleton key={k} className="h-16" />)}</div>
        ) : failed ? (
          <Empty icon={RefreshCw} title="Couldn't load the campaigns" action={<Chip onClick={refresh}>Try again</Chip>} />
        ) : list.length === 0 ? (
          <Empty icon={Megaphone} title="No campaigns yet"
                 action={<PrimaryButton icon={Plus} onClick={() => setCreating(true)}>New campaign</PrimaryButton>}>
            A campaign gets its own page where TikTok creators join and send their videos, and a card on the home page.
          </Empty>
        ) : (
          <div className="mt-3 overflow-x-auto">
            <table className="w-full min-w-[820px] border-collapse">
              <thead><tr>
                <th className={TH}>Campaign</th><th className={TH}>Status</th><th className={TH}>Creators</th>
                <th className={TH}>Videos</th><th className={TH}>Pay</th><th className={TH}>Created</th><th className={TH} />
              </tr></thead>
              <tbody>
                {list.map((c) => {
                  const st = CAMPAIGN_TONE[c.status];
                  const open = () => router.push(`/admin/campaigns/${c.slug}`);
                  return (
                    <tr key={c.slug} onClick={open} className={`cursor-pointer hover:bg-secondary ${c.status === "ended" ? "opacity-60" : ""}`}>
                      <td className={TD}>
                        <span className="flex items-center gap-3">
                          <span className="h-[52px] w-[42px] flex-none overflow-hidden rounded-[9px] bg-secondary">
                            {c.cover_url && (
                              // eslint-disable-next-line @next/next/no-img-element
                              <img src={mediaUrl(c.cover_url)} alt="" className={`h-full w-full object-cover ${c.status === "ended" ? "grayscale" : ""}`} />
                            )}
                          </span>
                          <span className="min-w-0">
                            <span className="block font-bold text-foreground">{c.name}</span>
                            <span className="block text-[11.5px] text-subtle">{c.artist} · /campaigns/{c.slug}</span>
                          </span>
                        </span>
                      </td>
                      <td className={TD}><Tag tone={st.tone}>{st.label}</Tag></td>
                      <td className={`${TD} ${MONO}`}>{c.members}</td>
                      <td className={`${TD} ${MONO}`}>
                        {c.videos}
                        {c.in_review > 0 && <span className="ml-1.5 text-warn">· {c.in_review} to review</span>}
                      </td>
                      <td className={`${TD} ${MONO}`}>${c.pay_per_10k} / 10K</td>
                      <td className={`${TD} ${MONO} text-muted-foreground`}>{day(c.created_at)}</td>
                      <td className={`${TD} text-right`} onClick={(e) => e.stopPropagation()}>
                        <span className="inline-flex items-center gap-1">
                          <DotsMenu items={[
                            { label: "Open", onClick: open },
                            { label: "View the page", onClick: () => window.open(`/campaigns/${c.slug}`, "_blank", "noopener") },
                            "-",
                            { label: c.status === "ended" ? "Reactivate" : "Activate", disabled: c.status === "active", onClick: () => setStatus(c, "active") },
                            { label: "Pause", disabled: c.status !== "active", onClick: () => setStatus(c, "paused") },
                            { label: "End campaign", danger: true, disabled: c.status === "ended", onClick: () => setEnding(c) },
                          ]} />
                          <ChevronRight className="h-4 w-4 text-subtle" />
                        </span>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </Card>
      <Note>Paused campaigns stay on the home page with a Paused badge. Ended ones are greyed out. Nothing is deleted either way.</Note>

      <CampaignFormDialog
        open={creating}
        onClose={() => setCreating(false)}
        onSaved={(c) => { setCreating(false); router.push(`/admin/campaigns/${c.slug}`); }}
      />

      <ConfirmDialog
        open={!!ending}
        onClose={() => setEnding(null)}
        onConfirm={() => ending && setStatus(ending, "ended")}
        title={`End ${ending?.name ?? "this campaign"}?`}
        body="The page stays up with an Ended badge and the home-page card is greyed out. Nobody can join or submit any more."
        bullets={["New sign-ups and video links are refused"]}
        keeps={["Every creator, video and payout detail stays", "You can reactivate it later"]}
        confirmLabel="End campaign"
      />
    </>
  );
}
