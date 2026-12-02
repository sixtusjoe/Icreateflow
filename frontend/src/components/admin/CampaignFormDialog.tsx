"use client";

import { useEffect, useState } from "react";
import { ImagePlus, Film } from "lucide-react";
import { toast } from "sonner";
import {
  Dialog, DialogHead, DialogBody, DialogFoot, GhostButton, Field, Input, Textarea, Hint,
} from "@/components/kit/dialog";
import { PrimaryButton } from "@/components/kit";
import { createCreatorCampaign, editCreatorCampaign } from "@/lib/api";
import { mediaUrl, type Campaign } from "@/lib/campaigns";

/**
 * Create or edit a creator campaign.
 *
 * Creating one makes its public page at /campaigns/{address} and lists it
 * on the home page in the same step — there is nothing else to publish.
 * The address is fixed once created: creators' sign-ups and videos are
 * filed under it. The cover is required (it is what the home page shows);
 * the hero video is optional, and without one the page shows the cover.
 */

const slugify = (s: string) =>
  s.toLowerCase().normalize("NFKD").replace(/[̀-ͯ]/g, "")
    .replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 40).replace(/-+$/, "");

function errorText(e: unknown): string {
  const d = (e as { response?: { data?: { detail?: unknown } } })?.response?.data?.detail;
  if (typeof d === "string") return d;
  if (Array.isArray(d) && d.length) return String((d[0] as { msg?: string }).msg ?? "Something in the form isn't right.");
  return "That didn't save. Try again.";
}

export function CampaignFormDialog({
  open, onClose, initial, onSaved,
}: {
  open: boolean;
  onClose: () => void;
  /** Present when editing. */
  initial?: Campaign;
  onSaved: (c: Campaign) => void;
}) {
  return (
    <Dialog open={open} onClose={onClose} label={initial ? "Edit campaign" : "New campaign"} size="lg">
      <FormBody initial={initial} onClose={onClose} onSaved={onSaved} />
    </Dialog>
  );
}

function FormBody({ initial, onClose, onSaved }: { initial?: Campaign; onClose: () => void; onSaved: (c: Campaign) => void }) {
  const editing = !!initial;
  const [name, setName] = useState(initial?.name ?? "");
  const [artist, setArtist] = useState(initial?.artist ?? "");
  const [slug, setSlug] = useState(initial?.slug ?? "");
  const [slugTouched, setSlugTouched] = useState(editing);
  const [handle, setHandle] = useState(initial?.artist_handle ?? "");
  const [sound, setSound] = useState(initial?.sound ?? "");
  const [desc, setDesc] = useState(initial?.description ?? "");
  const [pay, setPay] = useState(String(initial?.pay_per_10k ?? 100));
  const [startPaused, setStartPaused] = useState(false);
  const [cover, setCover] = useState<File | null>(null);
  const [coverPreview, setCoverPreview] = useState<string | undefined>(mediaUrl(initial?.cover_url));
  const [video, setVideo] = useState<File | null>(null);
  const [removeVideo, setRemoveVideo] = useState(false);
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);

  // A picked cover is previewed from a blob URL, released when replaced or closed.
  useEffect(() => () => { if (coverPreview?.startsWith("blob:")) URL.revokeObjectURL(coverPreview); }, [coverPreview]);

  const onArtist = (v: string) => {
    setArtist(v);
    if (!slugTouched) setSlug(slugify(v));
  };

  const pickCover = (f: File | null) => {
    setCover(f);
    if (f) setCoverPreview(URL.createObjectURL(f));
  };

  const save = async () => {
    if (!name.trim()) return setErr("Add the campaign name.");
    if (!artist.trim()) return setErr("Add the artist name.");
    if (!editing && !/^[a-z0-9](?:[a-z0-9-]{0,38}[a-z0-9])?$/.test(slug)) return setErr("The page address can use lowercase letters, numbers and dashes.");
    const payN = Number(pay);
    if (!Number.isInteger(payN) || payN < 1) return setErr("Pay per 10K views must be a whole number of dollars.");
    if (!editing && !cover) return setErr("Add a cover image — it's what the home page shows.");
    setErr(""); setBusy(true);

    const f = new FormData();
    f.set("name", name.trim()); f.set("artist", artist.trim());
    f.set("artist_handle", handle.trim()); f.set("sound", sound.trim());
    f.set("description", desc.trim()); f.set("pay_per_10k", String(payN));
    if (cover) f.set("cover", cover);
    if (video) f.set("hero_video", video);
    try {
      let c: Campaign;
      if (editing) {
        if (removeVideo && !video) f.set("remove_video", "true");
        c = await editCreatorCampaign(initial.slug, f);
        toast.success("Campaign saved.");
      } else {
        f.set("slug", slug); f.set("status", startPaused ? "paused" : "active");
        c = await createCreatorCampaign(f);
        toast.success(startPaused ? "Campaign created, paused." : "Campaign created — it's on the home page now.");
      }
      onSaved(c);
    } catch (e) {
      setErr(errorText(e));
    } finally {
      setBusy(false);
    }
  };

  const hasVideo = !!initial?.hero_video_url && !removeVideo;

  return (
    <>
      <DialogHead
        title={editing ? `Edit ${initial.name}` : "New campaign"}
        sub={editing
          ? "Changes show on the campaign page and the home page straight away."
          : "Creates the campaign page and adds it to the home page."}
        onClose={onClose}
      />
      <DialogBody className="flex flex-col gap-4">
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Campaign name"><Input value={name} onChange={(e) => setName(e.target.value)} placeholder="Vibe to the Moon" maxLength={80} /></Field>
          <Field label="Artist name"><Input value={artist} onChange={(e) => onArtist(e.target.value)} placeholder="Lancastarmoon" maxLength={80} /></Field>
        </div>

        <Field label="Page address">
          <div className="flex items-center overflow-hidden rounded-[12px] border border-border bg-card text-[12.5px]">
            <span className="whitespace-nowrap border-r border-border bg-secondary px-3 py-[9px] text-subtle">icreateflow.com/campaigns/</span>
            <input
              value={slug}
              disabled={editing}
              onChange={(e) => { setSlugTouched(true); setSlug(slugify(e.target.value)); }}
              placeholder="artist-name"
              className="min-w-0 flex-1 bg-transparent px-3 py-[9px] text-foreground outline-none disabled:text-muted-foreground"
            />
          </div>
        </Field>
        {editing && <Hint>The address can&apos;t change once a campaign exists — creators&apos; sign-ups are filed under it.</Hint>}

        <div className="grid gap-4 sm:grid-cols-3">
          <Field label="Artist's TikTok (optional)"><Input value={handle} onChange={(e) => setHandle(e.target.value)} placeholder="@artist" /></Field>
          <Field label="Sound name (optional)"><Input value={sound} onChange={(e) => setSound(e.target.value)} placeholder="No Sleep" maxLength={80} /></Field>
          <Field label="Pay per 10K views ($)"><Input value={pay} inputMode="numeric" onChange={(e) => setPay(e.target.value.replace(/\D/g, ""))} /></Field>
        </div>

        <Field label="Description">
          <Textarea plain rows={3} value={desc} onChange={(e) => setDesc(e.target.value)} maxLength={400}
                    placeholder="One line under the campaign name on its page and the home page." />
        </Field>

        <div className="grid gap-4 sm:grid-cols-[180px_1fr]">
          <div>
            <div className="mb-[5px] text-[11.5px] font-semibold text-muted-foreground">Cover image</div>
            <label className="relative grid aspect-[4/5] cursor-pointer place-items-center overflow-hidden rounded-[14px] border border-dashed border-border bg-secondary text-center text-[11.5px] text-subtle hover:border-subtle">
              {coverPreview
                // eslint-disable-next-line @next/next/no-img-element
                ? <img src={coverPreview} alt="" className="absolute inset-0 h-full w-full object-cover" />
                : <span className="flex flex-col items-center gap-1.5 px-3"><ImagePlus className="h-5 w-5" />Choose an image<br />portrait works best</span>}
              <input type="file" accept="image/jpeg,image/png,image/webp" className="sr-only"
                     onChange={(e) => pickCover(e.target.files?.[0] ?? null)} />
            </label>
            {coverPreview && <div className="mt-1.5 text-[11px] text-subtle">Click the image to change it.</div>}
          </div>

          <div className="flex flex-col gap-3">
            <div>
              <div className="mb-[5px] text-[11.5px] font-semibold text-muted-foreground">Hero video (optional)</div>
              <label className="flex cursor-pointer items-center gap-3 rounded-[12px] border border-dashed border-border bg-secondary px-3.5 py-3 text-[12.5px] text-muted-foreground hover:border-subtle">
                <Film className="h-4 w-4 flex-none text-subtle" />
                <span className="min-w-0 truncate">
                  {video ? video.name : hasVideo ? "A video is set — choose a file to replace it" : "Choose an MP4 to loop at the top of the page"}
                </span>
                <input type="file" accept="video/mp4,video/quicktime" className="sr-only"
                       onChange={(e) => { setVideo(e.target.files?.[0] ?? null); setRemoveVideo(false); }} />
              </label>
              <Hint>Up to 120 MB. A short loop (15–30 seconds) keeps the page quick. Without one, the page shows the cover.</Hint>
              {editing && hasVideo && !video && (
                <button type="button" onClick={() => setRemoveVideo(true)} className="mt-2 text-[11.5px] font-semibold text-bad hover:underline">
                  Remove the video, show the cover instead
                </button>
              )}
              {removeVideo && <div className="mt-2 text-[11.5px] text-subtle">The video will be removed when you save.</div>}
            </div>

            {!editing && (
              <label className="flex cursor-pointer items-start gap-2.5 text-[12.5px] text-muted-foreground">
                <input type="checkbox" checked={startPaused} onChange={(e) => setStartPaused(e.target.checked)}
                       className="mt-0.5 h-4 w-4 accent-[var(--primary)]" />
                <span>Start paused — the page and home-page card show, but nobody can join until you activate it.</span>
              </label>
            )}
          </div>
        </div>

        {err && <div role="alert" className="text-[12px] font-semibold text-bad">{err}</div>}
      </DialogBody>
      <DialogFoot note={video ? "Uploading the video can take a minute." : undefined}>
        <GhostButton onClick={onClose} disabled={busy}>Cancel</GhostButton>
        <PrimaryButton onClick={save} disabled={busy}>
          {busy ? "Saving…" : editing ? "Save changes" : "Create campaign"}
        </PrimaryButton>
      </DialogFoot>
    </>
  );
}
