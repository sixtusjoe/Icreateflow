"use client";

import { useCallback, useEffect, useState } from "react";
import { useParams, useRouter } from "next/navigation";
import { Download, ExternalLink, Pause, Pencil, Play, RefreshCw, Square, Users, Video } from "lucide-react";
import { toast } from "sonner";
import { useAuth } from "@/lib/auth";
import {
  BackLink, Card, CardHead, Chip, DotsMenu, PageHead, PageTitle, PageActions,
  Empty, Note, Skeleton, Tabs, Tag, TH, TD, MONO,
} from "@/components/kit";
import { ConfirmDialog } from "@/components/kit/dialog";
import { Stat } from "@/components/admin/ui";
import { CampaignFormDialog } from "@/components/admin/CampaignFormDialog";
import {
  getCreatorCampaign, updateCreatorVideo, deleteCreatorVideo, deleteCreatorMember, setCreatorCampaignStatus,
  type CreatorCampaignDetail, type CreatorMember, type CreatorVideo,
} from "@/lib/api";
import { CAMPAIGN_TONE, type CampaignStatus } from "@/lib/campaigns";

/**
 * Admin — one creator campaign: its creators, their videos, and its status.
 *
 * The public artist pages (icreateflow.com/campaigns/<artist>) collect two things:
 *
 *   POST /api/public/campaigns/{slug}/join     a creator's handles, email
 *                                              and how they want to be paid
 *   POST /api/public/campaigns/{slug}/videos   TikTok links against that
 *                                              membership, "in_review"
 *
 * This page is where both land. Views are typed in by hand — nothing reads
 * TikTok counts for these yet — and the payout column is views ÷ 10,000 ×
 * the campaign's rate, so it is only as right as the number entered.
 *
 * A second join with the same email is refused on the server, so payout
 * details here can only be changed by deleting the member.
 */


const STATUS: Record<CreatorVideo["status"], { label: string; tone: "queue" | "done" | "stop" | "live" }> = {
  in_review: { label: "In review", tone: "queue" },
  approved: { label: "Approved", tone: "live" },
  rejected: { label: "Rejected", tone: "stop" },
  paid: { label: "Paid", tone: "done" },
};

const usd = (n: number) => n.toLocaleString(undefined, { style: "currency", currency: "USD", maximumFractionDigits: 0 });
const day = (iso: string | null) => (iso ? new Date(iso).toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" }) : "—");

function payout(m: CreatorMember) {
  return m.payout_method === "usdt"
    ? { kind: "USDT (TRC20)", detail: m.usdt_wallet ?? "" }
    : { kind: `Naira · ${m.bank_name ?? ""}`, detail: `${m.bank_account_number ?? ""} · ${m.bank_account_name ?? ""}` };
}

function csv(name: string, head: string[], rows: (string | number | null)[][]) {
  const cell = (v: string | number | null) => `"${String(v ?? "").replace(/"/g, '""')}"`;
  const blob = new Blob([[head.join(","), ...rows.map((r) => r.map(cell).join(","))].join("\n")], { type: "text/csv" });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = `${name}-${new Date().toISOString().slice(0, 10)}.csv`;
  a.click();
  URL.revokeObjectURL(a.href);
}

export default function AdminCreatorCampaignPage() {
  const { user } = useAuth();
  const router = useRouter();
  const SLUG = String(useParams<{ slug: string }>().slug ?? "");

  const [data, setData] = useState<CreatorCampaignDetail | null>(null);
  const [failed, setFailed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [tab, setTab] = useState<"videos" | "members">("videos");
  const [filter, setFilter] = useState<"all" | CreatorVideo["status"]>("all");
  const [views, setViews] = useState<Record<number, string>>({});
  const [removing, setRemoving] = useState<CreatorMember | null>(null);
  const [editing, setEditing] = useState(false);
  const [ending, setEnding] = useState(false);

  const load = useCallback(() => {
    getCreatorCampaign(SLUG)
      .then((d) => { setData(d); setFailed(false); })
      .catch(() => setFailed(true))
      .finally(() => setBusy(false));
  }, [SLUG]);
  const refresh = useCallback(() => { setBusy(true); load(); }, [load]);

  useEffect(() => {
    if (user && user.role !== "admin") { router.push("/dashboard"); return; }
    if (!user) return;
    load();
  }, [user, router, load]);

  if (!user || user.role !== "admin") return null;

  const members = data?.members ?? [];
  const RATE = (data?.pay_per_10k ?? 100) / 10_000; // dollars per view
  const status = data?.status ?? "active";

  const setStatus = async (next: CampaignStatus) => {
    try {
      const c = await setCreatorCampaignStatus(SLUG, next);
      setData((d) => d && { ...d, ...c });
      toast.success(next === "active" ? "Campaign is active — creators can join and submit."
        : next === "paused" ? "Campaign paused — the page shows, but nobody can join or submit."
        : "Campaign ended — it's greyed out on the home page.");
    } catch {
      toast.error("That didn't change. Try again.");
    }
    setEnding(false);
  };
  const videos = data?.videos ?? [];
  const shown = filter === "all" ? videos : videos.filter((v) => v.status === filter);
  const waiting = videos.filter((v) => v.status === "in_review").length;
  const owed = videos.filter((v) => v.status === "approved").reduce((t, v) => t + (v.views ?? 0) * RATE, 0);
  const paid = videos.filter((v) => v.status === "paid").reduce((t, v) => t + (v.views ?? 0) * RATE, 0);

  const patch = async (v: CreatorVideo, body: Parameters<typeof updateCreatorVideo>[1], msg: string) => {
    try {
      const next = await updateCreatorVideo(v.id, body);
      setData((d) => d && { ...d, videos: d.videos.map((x) => (x.id === v.id ? next : x)) });
      toast.success(msg);
    } catch {
      toast.error("That didn't save. Try again.");
    }
  };

  const saveViews = (v: CreatorVideo) => {
    const raw = views[v.id];
    if (raw === undefined) return;
    const n = Number(raw.replace(/[,\s]/g, ""));
    if (!Number.isFinite(n) || n < 0) { toast.error("Views must be a whole number."); return; }
    if (n === (v.views ?? 0)) return;
    patch(v, { views: Math.round(n) }, `Views saved · ${usd(Math.round(n) * RATE)} at the campaign rate`);
    setViews((s) => { const next = { ...s }; delete next[v.id]; return next; });
  };

  const removeVideo = async (v: CreatorVideo) => {
    try {
      await deleteCreatorVideo(v.id);
      setData((d) => d && {
        ...d,
        videos: d.videos.filter((x) => x.id !== v.id),
        members: d.members.map((m) => (m.id === v.member_id ? { ...m, videos: m.videos - 1 } : m)),
      });
      toast.success("Video removed.");
    } catch {
      toast.error("That didn't delete. Try again.");
    }
  };

  const removeMember = async () => {
    if (!removing) return;
    const m = removing;
    try {
      await deleteCreatorMember(m.id);
      setData((d) => d && {
        ...d,
        members: d.members.filter((x) => x.id !== m.id),
        videos: d.videos.filter((x) => x.member_id !== m.id),
      });
      toast.success(`@${m.tiktok_handle} removed.`);
    } catch {
      toast.error("That didn't delete. Try again.");
    }
    setRemoving(null);
  };

  const exportMembers = () => csv(`${SLUG}-creators`,
    ["tiktok", "instagram", "youtube", "email", "followers", "payout", "usdt_wallet", "bank", "account_number", "account_name", "videos", "joined"],
    members.map((m) => [m.tiktok_handle, m.instagram_handle, m.youtube_handle, m.email, m.follower_range, m.payout_method,
      m.usdt_wallet, m.bank_name, m.bank_account_number, m.bank_account_name, m.videos, m.created_at]));
  const exportVideos = () => csv(`${SLUG}-videos`,
    ["tiktok", "email", "url", "status", "views", "payout_usd", "submitted", "reviewed"],
    videos.map((v) => [v.tiktok_handle, v.email, v.url, v.status, v.views, Math.round((v.views ?? 0) * RATE), v.created_at, v.reviewed_at]));

  return (
    <>
      <BackLink href="/admin/campaigns">All campaigns</BackLink>
      <PageHead>
        <PageTitle
          title={data?.name ?? "Campaign"}
          sub={<span className="inline-flex flex-wrap items-center gap-2">
            {data && <Tag tone={CAMPAIGN_TONE[status].tone}>{CAMPAIGN_TONE[status].label}</Tag>}
            <span>{data?.artist} · icreateflow.com/campaigns/{SLUG} · ${data?.pay_per_10k ?? 100} per 10K views</span>
          </span>}
        />
        <PageActions>
          {status === "active" && <Chip icon={Pause} onClick={() => setStatus("paused")} disabled={!data}>Pause</Chip>}
          {status !== "active" && <Chip icon={Play} onClick={() => setStatus("active")} disabled={!data}>{status === "ended" ? "Reactivate" : "Activate"}</Chip>}
          {status !== "ended" && <Chip icon={Square} danger onClick={() => setEnding(true)} disabled={!data}>End campaign</Chip>}
          <Chip icon={Pencil} onClick={() => setEditing(true)} disabled={!data}>Edit</Chip>
          <Chip icon={ExternalLink} href={`/campaigns/${SLUG}`}>Open the page</Chip>
          <Chip icon={Download} onClick={tab === "members" ? exportMembers : exportVideos}
                disabled={tab === "members" ? !members.length : !videos.length}>Export as CSV</Chip>
          <Chip icon={RefreshCw} onClick={refresh} disabled={busy}>{busy ? "Working…" : "Refresh"}</Chip>
        </PageActions>
      </PageHead>

      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <Stat value={members.length} label="Creators joined" note="from the campaign page" />
        <Stat value={videos.length} label="Videos submitted" note={`${waiting} waiting for review`} tone={waiting ? "warn" : undefined} />
        <Stat value={usd(owed)} label="Owed" note="approved, not yet paid" />
        <Stat value={usd(paid)} label="Paid out" note={`$${data?.pay_per_10k ?? 100} per 10K views`} />
      </div>

      <Tabs
        value={tab}
        onChange={(k) => setTab(k as "videos" | "members")}
        items={[
          { key: "videos", label: "Videos", count: videos.length, icon: Video },
          { key: "members", label: "Creators", count: members.length, icon: Users },
        ]}
      />

      {tab === "videos" ? (
        <Card>
          <CardHead
            title="Submitted videos"
            sub="Newest first. Type the view count once it settles (14 days after posting), then approve and mark paid."
            right={
              <Tabs
                value={filter}
                onChange={(k) => setFilter(k as typeof filter)}
                items={[
                  { key: "all", label: "All" },
                  { key: "in_review", label: "In review", count: waiting },
                  { key: "approved", label: "Approved" },
                  { key: "paid", label: "Paid" },
                  { key: "rejected", label: "Rejected" },
                ]}
              />
            }
          />
          {data === null && !failed ? (
            <div className="flex flex-col gap-2 p-5">{[0, 1, 2].map((k) => <Skeleton key={k} className="h-12" />)}</div>
          ) : failed ? (
            <Empty icon={RefreshCw} title="Couldn't load the campaign" action={<Chip onClick={refresh}>Try again</Chip>} />
          ) : shown.length === 0 ? (
            <Empty icon={Video} title={videos.length ? "Nothing in this filter" : "No videos yet"}>
              {videos.length ? "Pick another filter above." : "Creators submit TikTok links from the campaign page after joining. They land here as In review."}
            </Empty>
          ) : (
            <div className="mt-3 overflow-x-auto">
              <table className="w-full min-w-[860px] border-collapse">
                <thead><tr>
                  <th className={TH}>Creator</th><th className={TH}>Video</th><th className={TH}>Status</th>
                  <th className={TH}>Views</th><th className={TH}>Payout</th><th className={TH}>Submitted</th><th className={TH} />
                </tr></thead>
                <tbody>
                  {shown.map((v) => {
                    const st = STATUS[v.status] ?? STATUS.in_review;
                    const draft = views[v.id];
                    return (
                      <tr key={v.id} className="hover:bg-secondary">
                        <td className={TD}>
                          <div className="font-semibold text-foreground">@{v.tiktok_handle ?? "—"}</div>
                          <div className="text-[11.5px] text-subtle">{v.email}</div>
                        </td>
                        <td className={`${TD} max-w-[280px]`}>
                          <a href={v.url} target="_blank" rel="noopener noreferrer" className="inline-flex max-w-full items-center gap-1.5 text-foreground underline-offset-2 hover:underline">
                            <span className="truncate">{v.url.replace(/^https:\/\/(www\.)?/, "")}</span>
                            <ExternalLink className="h-3 w-3 flex-none text-subtle" />
                          </a>
                        </td>
                        <td className={TD}><Tag tone={st.tone}>{st.label}</Tag></td>
                        <td className={TD}>
                          <input
                            inputMode="numeric"
                            aria-label={`Views for @${v.tiktok_handle}`}
                            value={draft ?? (v.views ?? "").toLocaleString()}
                            placeholder="0"
                            onChange={(e) => setViews((s) => ({ ...s, [v.id]: e.target.value }))}
                            onBlur={() => saveViews(v)}
                            onKeyDown={(e) => { if (e.key === "Enter") (e.target as HTMLInputElement).blur(); }}
                            className={`${MONO} w-[110px] rounded-[9px] border border-border bg-card px-2.5 py-1.5 text-foreground outline-none focus:border-foreground`}
                          />
                        </td>
                        <td className={`${TD} ${MONO}`}>{v.views ? usd(v.views * RATE) : "—"}</td>
                        <td className={`${TD} ${MONO} text-muted-foreground`}>{day(v.created_at)}</td>
                        <td className={`${TD} text-right`}>
                          <span className="inline-flex items-center gap-1.5">
                            {v.status === "in_review" && <Chip onClick={() => patch(v, { status: "approved" }, "Approved.")}>Approve</Chip>}
                            {v.status === "approved" && <Chip onClick={() => patch(v, { status: "paid" }, "Marked paid.")}>Mark paid</Chip>}
                            <DotsMenu items={[
                              { label: "Open on TikTok", onClick: () => window.open(v.url, "_blank", "noopener") },
                              "-",
                              { label: "Back to In review", disabled: v.status === "in_review", onClick: () => patch(v, { status: "in_review" }, "Moved back to In review.") },
                              { label: "Approve", disabled: v.status === "approved", onClick: () => patch(v, { status: "approved" }, "Approved.") },
                              { label: "Mark paid", disabled: v.status === "paid", onClick: () => patch(v, { status: "paid" }, "Marked paid.") },
                              { label: "Reject", disabled: v.status === "rejected", onClick: () => patch(v, { status: "rejected" }, "Rejected.") },
                              "-",
                              { label: "Delete", danger: true, onClick: () => removeVideo(v) },
                            ]} />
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
      ) : (
        <Card>
          <CardHead title="Creators" sub="Everyone who joined, with where to send their money. Newest first." />
          {data === null && !failed ? (
            <div className="flex flex-col gap-2 p-5">{[0, 1, 2].map((k) => <Skeleton key={k} className="h-12" />)}</div>
          ) : failed ? (
            <Empty icon={RefreshCw} title="Couldn't load the campaign" action={<Chip onClick={refresh}>Try again</Chip>} />
          ) : members.length === 0 ? (
            <Empty icon={Users} title="Nobody has joined yet">
              Creators join from the campaign page with their TikTok handle, email and payment details.
            </Empty>
          ) : (
            <div className="mt-3 overflow-x-auto">
              <table className="w-full min-w-[900px] border-collapse">
                <thead><tr>
                  <th className={TH}>Creator</th><th className={TH}>Other accounts</th><th className={TH}>Followers</th>
                  <th className={TH}>Paid by</th><th className={TH}>Videos</th><th className={TH}>Joined</th><th className={TH} />
                </tr></thead>
                <tbody>
                  {members.map((m) => {
                    const p = payout(m);
                    return (
                      <tr key={m.id} className="hover:bg-secondary">
                        <td className={TD}>
                          <a href={`https://www.tiktok.com/@${m.tiktok_handle}`} target="_blank" rel="noopener noreferrer" className="font-semibold text-foreground hover:underline">@{m.tiktok_handle}</a>
                          <div className="text-[11.5px] text-subtle">{m.email}</div>
                        </td>
                        <td className={`${TD} text-muted-foreground`}>
                          {m.instagram_handle && <div>Instagram @{m.instagram_handle}</div>}
                          {m.youtube_handle && <div>YouTube @{m.youtube_handle}</div>}
                          {!m.instagram_handle && !m.youtube_handle && "—"}
                        </td>
                        <td className={TD}>{m.follower_range ?? "—"}</td>
                        <td className={TD}>
                          <div className="font-semibold text-foreground">{p.kind}</div>
                          <div className={`${MONO} break-all text-[11.5px] text-muted-foreground`}>{p.detail}</div>
                        </td>
                        <td className={`${TD} ${MONO}`}>{m.videos}</td>
                        <td className={`${TD} ${MONO} text-muted-foreground`}>{day(m.created_at)}</td>
                        <td className={`${TD} text-right`}>
                          <DotsMenu items={[
                            { label: "Copy payment details", onClick: () => { navigator.clipboard?.writeText(`${p.kind}\n${p.detail}`); toast.success("Copied."); } },
                            { label: "Copy email", onClick: () => { navigator.clipboard?.writeText(m.email); toast.success("Copied."); } },
                            "-",
                            { label: "Remove creator", danger: true, onClick: () => setRemoving(m) },
                          ]} />
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </Card>
      )}
      <Note>Views are entered by hand. Payout is views × ${data?.pay_per_10k ?? 100} ÷ 10,000.</Note>

      <ConfirmDialog
        open={!!removing}
        onClose={() => setRemoving(null)}
        onConfirm={removeMember}
        title={`Remove @${removing?.tiktok_handle ?? ""}?`}
        body="They leave the campaign. They can join again from the page with the same email."
        bullets={[
          "Their handles, email and payment details",
          `${removing?.videos ?? 0} submitted video${removing?.videos === 1 ? "" : "s"}, with views and status`,
        ]}
        confirmLabel="Remove creator"
      />

      <ConfirmDialog
        open={ending}
        onClose={() => setEnding(false)}
        onConfirm={() => setStatus("ended")}
        title={`End ${data?.name ?? "this campaign"}?`}
        body="The page stays up with an Ended badge and the home-page card is greyed out. Nobody can join or submit any more."
        bullets={["New sign-ups and video links are refused"]}
        keeps={["Every creator, video and payout detail stays here", "You can reactivate it later"]}
        confirmLabel="End campaign"
      />

      {data && (
        <CampaignFormDialog
          open={editing}
          onClose={() => setEditing(false)}
          initial={data}
          onSaved={(c) => { setData((d) => d && { ...d, ...c }); setEditing(false); }}
        />
      )}
    </>
  );
}
