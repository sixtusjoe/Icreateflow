"use client";

/**
 * A creator campaign page, for any campaign the admin creates.
 *
 * Served at icreateflow.com/campaigns/{slug} — campaigns live under the main
 * site, never on their own subdomain. The campaign arrives from the server
 * page as a prop; only an active campaign shows the join and submit forms. It talks to the API by
 * relative /api paths (same origin); only on localhost does it point at the
 * separate dev API.
 *
 * Joining stores the creator's handles, email and payout details; submitting
 * stores TikTok links against that membership. Admins see both on
 * /admin/campaigns.
 */
import { useEffect, useRef, useState, type FormEvent } from "react";
import Link from "next/link";
import "./campaign.css";
import { mediaUrl, splitTitle, STATUS_LABEL, type Campaign } from "@/lib/campaigns";

const MAX_LINKS = 5;
const BANKS = [
  "Access Bank", "Ecobank", "Fidelity Bank", "First Bank", "FCMB", "GTBank", "Kuda", "Moniepoint", "OPay",
  "PalmPay", "Polaris Bank", "Stanbic IBTC", "Sterling Bank", "UBA", "Union Bank", "Wema Bank", "Zenith Bank", "Other",
];
const SIZES = [
  { v: "1K–10K", t: "Small" },
  { v: "10K–50K", t: "Growing" },
  { v: "50K–150K", t: "Mid-size" },
];
const EXAMPLES = [
  { n: "The hook drop", d: "Hold a still shot, cut on the beat drop.", ov: "wait for it…", sc: "radial-gradient(40% 40% at 40% 40%,#F26B1D,transparent 70%),radial-gradient(40% 40% at 60% 70%,#1B2A6B,transparent 70%),#2a1018" },
  { n: "POV storytime", d: "A relatable line on screen over simple b-roll. No face.", ov: "POV: the song that got you through it", sc: "radial-gradient(40% 40% at 30% 60%,#0E7C7B,transparent 70%),radial-gradient(40% 40% at 70% 30%,#2EC4B6,transparent 70%),#0b1420" },
  { n: "Outfit transition", d: "Switch looks exactly on the beat.", ov: "before → after", sc: "radial-gradient(40% 40% at 50% 40%,#C2185B,transparent 70%),radial-gradient(40% 40% at 40% 80%,#F5B700,transparent 70%),#1b0b14" },
  { n: "Dance the hook", d: "Three easy moves on the chorus. Tag a friend.", ov: "1 · 2 · 3", sc: "radial-gradient(40% 40% at 60% 50%,#5FA82A,transparent 70%),radial-gradient(40% 40% at 30% 30%,#F26B1D,transparent 70%),#0e1a0b" },
];

const HANDLE_RE = /^[A-Za-z0-9._]{2,30}$/;
const EMAIL_RE = /^\S+@\S+\.\S+$/;
const TRC20_RE = /^T[1-9A-HJ-NP-Za-km-z]{33}$/;
const TIKTOK_RE = /^(https?:\/\/)?(www\.|m\.|vm\.|vt\.)?tiktok\.com\/\S+/i;

function apiBase(): string {
  if (typeof window === "undefined") return "";
  const h = window.location.hostname;
  if (h === "localhost" || h === "127.0.0.1") return process.env.NEXT_PUBLIC_API_URL || "http://localhost:8000";
  return "";
}

/** POST to the campaign API; throws with the server's own message on failure. */
async function post<T>(slug: string, path: string, body: unknown): Promise<T> {
  let r: Response;
  try {
    r = await fetch(`${apiBase()}/api/public/campaigns/${encodeURIComponent(slug)}/${path}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
  } catch {
    throw new Error("We couldn't reach the server. Check your connection and try again.");
  }
  const data: unknown = await r.json().catch(() => null);
  if (!r.ok) {
    const detail = (data as { detail?: unknown } | null)?.detail;
    if (typeof detail === "string") throw new Error(detail);
    if (Array.isArray(detail) && detail.length) {
      const first = detail[0] as { msg?: string };
      throw new Error((first.msg || "Something in the form isn't right.").replace(/^Value error, /, ""));
    }
    if (r.status === 429) throw new Error("Too many tries from this connection. Wait a while and try again.");
    throw new Error("Something went wrong on our side. Try again in a minute.");
  }
  return data as T;
}

const cleanHandle = (s: string) => s.trim().replace(/^@/, "");

/* ---------- icons ---------- */
const Arr = () => (<svg viewBox="0 0 24 24"><path fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" d="M5 12h14M13 6l6 6-6 6" /></svg>);
const Up = () => (<svg viewBox="0 0 24 24" style={{ width: 17, height: 17 }}><path fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" d="M12 16V4M6 10l6-6 6 6M4 20h16" /></svg>);
const Close = () => (<svg width="16" height="16" viewBox="0 0 24 24"><path fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" d="M6 6l12 12M18 6 6 18" /></svg>);
const Check = () => (<svg width="26" height="26" viewBox="0 0 24 24"><path fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" d="M5 12.5l4.5 4.5L19 7.5" /></svg>);
const TT = () => (<svg width="16" height="16" viewBox="0 0 24 24"><path fill="currentColor" d="M21 8.6a6.6 6.6 0 0 1-4.6-1.9v7.9a6.2 6.2 0 1 1-5.4-6.1v2.9a3.3 3.3 0 1 0 2.5 3.2V2h2.9A6.6 6.6 0 0 0 21 6.7z" /></svg>);
const IG = () => (<svg width="16" height="16" viewBox="0 0 24 24"><g fill="none" stroke="currentColor" strokeWidth="2"><rect x="3" y="3" width="18" height="18" rx="5" /><circle cx="12" cy="12" r="4" /></g><circle cx="17.3" cy="6.7" r="1.1" fill="currentColor" /></svg>);
const YT = () => (<svg width="16" height="16" viewBox="0 0 24 24"><path fill="currentColor" d="M23 12s0-3.8-.5-5.6a2.9 2.9 0 0 0-2-2C18.7 4 12 4 12 4s-6.7 0-8.5.5a2.9 2.9 0 0 0-2 2C1 8.2 1 12 1 12s0 3.8.5 5.6a2.9 2.9 0 0 0 2 2C5.3 20 12 20 12 20s6.7 0 8.5-.5a2.9 2.9 0 0 0 2-2C23 15.8 23 12 23 12zM9.8 15.4V8.6l5.8 3.4z" /></svg>);
const Sound = ({ on }: { on: boolean }) => (
  <svg width="18" height="18" viewBox="0 0 24 24">
    <path fill="currentColor" d="M4 9v6h4l5 4V5L8 9z" />
    {on
      ? <path fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" d="M16 8.5a5 5 0 0 1 0 7M18.5 6a8.5 8.5 0 0 1 0 12" />
      : <path fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" d="M16 9l5 6M21 9l-5 6" />}
  </svg>
);
const Mark = () => (
  <svg width="24" height="24" viewBox="0 0 64 64" aria-hidden="true">
    <circle cx="20" cy="32" r="3.5" fill="#D4F33D" />
    <path d="M27 24 A10 10 0 0 1 27 40" stroke="#D4F33D" strokeWidth="3.5" strokeLinecap="round" fill="none" />
    <path d="M35 18 A17 17 0 0 1 35 46" stroke="#D4F33D" strokeWidth="3.5" strokeLinecap="round" fill="none" opacity=".65" />
    <path d="M43 12 A24 24 0 0 1 43 52" stroke="#D4F33D" strokeWidth="3.5" strokeLinecap="round" fill="none" opacity=".35" />
  </svg>
);

/* ---------- Ankara background: wax-print motifs whose colours travel across the page like a sound wave ---------- */
function useAnkara(ref: React.RefObject<HTMLCanvasElement | null>) {
  useEffect(() => {
    const cv = ref.current;
    const ctx = cv?.getContext("2d");
    if (!cv || !ctx) return;
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const PAL = ["#F26B1D", "#F5B700", "#0E7C7B", "#C2185B", "#5FA82A", "#FFF1D6", "#E63946", "#2EC4B6"];
    const BASE = "#1B2A6B";
    const P = PAL.map((h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16)));
    const mix = (f: number) => {
      f = ((f % P.length) + P.length) % P.length;
      const i = Math.floor(f), t = f - i, a = P[i], b = P[(i + 1) % P.length];
      return `rgb(${a.map((v, k) => Math.round(v + (b[k] - v) * t)).join(",")})`;
    };
    let W = 0, H = 0, S = 84, cols = 0, rows = 0;
    const size = () => {
      const d = Math.min(window.devicePixelRatio || 1, 2);
      W = window.innerWidth; H = window.innerHeight;
      cv.width = W * d; cv.height = H * d; ctx.setTransform(d, 0, 0, d, 0, 0);
      S = W < 600 ? 64 : 84; cols = Math.ceil(W / S) + 1; rows = Math.ceil(H / S) + 1;
    };
    const motif = (kind: number, x: number, y: number, s: number, c1: string, c2: string, c3: string, k: number) => {
      const h = s / 2;
      ctx.save(); ctx.translate(x + h, y + h); ctx.scale(k, k);
      if (kind === 0) {
        ([[h * .92, c1], [h * .68, c2], [h * .44, c3], [h * .2, c1]] as [number, string][]).forEach(([r, c]) => {
          ctx.fillStyle = c; ctx.beginPath(); ctx.arc(0, 0, r, 0, 7); ctx.fill();
        });
      } else if (kind === 1) {
        const d = (r: number) => { ctx.beginPath(); ctx.moveTo(0, -r); ctx.lineTo(r, 0); ctx.lineTo(0, r); ctx.lineTo(-r, 0); ctx.closePath(); ctx.fill(); };
        ctx.fillStyle = c1; d(h * .95); ctx.fillStyle = c2; d(h * .62); ctx.fillStyle = c3; d(h * .3);
        ctx.fillStyle = c2;
        [[-h * .78, -h * .78], [h * .78, -h * .78], [-h * .78, h * .78], [h * .78, h * .78]].forEach(([a, b]) => {
          ctx.beginPath(); ctx.arc(a, b, h * .12, 0, 7); ctx.fill();
        });
      } else if (kind === 2) {
        const leaf = (w: number, c: string) => {
          ctx.fillStyle = c; ctx.beginPath(); ctx.moveTo(-h * .95, 0);
          ctx.quadraticCurveTo(0, -w, h * .95, 0); ctx.quadraticCurveTo(0, w, -h * .95, 0); ctx.fill();
        };
        ctx.rotate(Math.PI / 4); leaf(h * 1.1, c1); leaf(h * .7, c2);
        ctx.fillStyle = c3; ctx.beginPath(); ctx.arc(0, 0, h * .2, 0, 7); ctx.fill();
      } else {
        ctx.lineWidth = s * .11; ctx.lineCap = "round"; ctx.lineJoin = "round";
        ([[-h * .55, c1], [-h * .1, c2], [h * .35, c3]] as [number, string][]).forEach(([o, c]) => {
          ctx.strokeStyle = c; ctx.beginPath(); ctx.moveTo(-h * .8, o + h * .25); ctx.lineTo(0, o - h * .25); ctx.lineTo(h * .8, o + h * .25); ctx.stroke();
        });
      }
      ctx.restore();
    };
    const draw = (t: number) => {
      ctx.fillStyle = BASE; ctx.fillRect(0, 0, W, H);
      for (let j = 0; j < rows; j++) for (let i = 0; i < cols; i++) {
        // the wave: a travelling sine across x, gently bent by y, like a waveform
        const ph = Math.sin(i * .42 - t * 2.2 + Math.sin(j * .5 + t * .6) * 1.2);
        const amp = .5 + .5 * Math.sin(i * .21 + t * 1.3); // the "loudness" envelope
        const f = (i + j) * .9 + ph * 1.6 * amp + t * .35;
        const kind = (i * 3 + j * 5 + ((i * j) % 3)) % 4;
        const k = .78 + .2 * ((ph + 1) / 2) * amp; // motifs pulse with the beat
        motif(kind, i * S - (j % 2 ? S / 2 : 0), j * S, S, mix(f), mix(f + 2.6), mix(f + 5.1), k);
      }
    };
    size();
    const onResize = () => { size(); if (reduce) draw(0); };
    window.addEventListener("resize", onResize);
    let raf = 0;
    if (reduce) draw(0);
    else {
      let last = 0;
      const loop = (now: number) => {
        raf = requestAnimationFrame(loop);
        if (document.hidden || now - last < 33) return;
        last = now; draw(now / 1000);
      };
      raf = requestAnimationFrame(loop);
    }
    return () => { cancelAnimationFrame(raf); window.removeEventListener("resize", onResize); };
  }, [ref]);
}

type Which = "join" | "submit" | null;

export default function CampaignPage({ campaign: c }: { campaign: Campaign }) {
  const isOpen = c.status === "active";
  const pay = `$${c.pay_per_10k.toLocaleString()}`;
  const [t1, t2] = splitTitle(c.name);
  const sd = mediaUrl(c.hero_video_url);
  const hd = mediaUrl(c.hero_video_hd_url);
  const poster = mediaUrl(c.hero_poster_url) ?? mediaUrl(c.cover_url);
  const soundLine = c.sound ? `${c.artist} · ${c.sound}` : c.artist;
  const canvas = useRef<HTMLCanvasElement>(null);
  const video = useRef<HTMLVideoElement>(null);
  useAnkara(canvas);

  const [sound, setSound] = useState(false);
  const [open, setOpen] = useState<Which>(null);

  // join form
  const [jTt, setJTt] = useState("");
  const [jIg, setJIg] = useState("");
  const [jYt, setJYt] = useState("");
  const [jEm, setJEm] = useState("");
  const [size, setSize] = useState("10K–50K");
  const [method, setMethod] = useState<"usdt" | "bank">("usdt");
  const [wallet, setWallet] = useState("");
  const [bank, setBank] = useState("");
  const [acct, setAcct] = useState("");
  const [acctName, setAcctName] = useState("");
  const [agreed, setAgreed] = useState(false);
  const [jErr, setJErr] = useState("");
  const [jBusy, setJBusy] = useState(false);
  const [joinedAs, setJoinedAs] = useState<string | null>(null);

  // submit form
  const [sTt, setSTt] = useState("");
  const [sEm, setSEm] = useState("");
  const [links, setLinks] = useState<string[]>([""]);
  const [sErr, setSErr] = useState("");
  const [sBusy, setSBusy] = useState(false);
  const [subDone, setSubDone] = useState<string | null>(null);

  // hero video: 1080p on big or sharp screens, 720p otherwise; starts muted so browsers allow autoplay
  useEffect(() => {
    const v = video.current;
    if (!v) return;
    const big = window.innerWidth * (window.devicePixelRatio || 1) > 1400;
    const src = big && hd ? hd : sd;
    if (!src) return;
    v.src = src;
    v.muted = true;
    if (!window.matchMedia("(prefers-reduced-motion: reduce)").matches) v.play().catch(() => {});
  }, [sd, hd]);

  // lock page scroll and close on Escape while a dialog is open
  const lastFocus = useRef<HTMLElement | null>(null);
  useEffect(() => {
    if (!open) return;
    document.body.style.overflow = "hidden";
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") setOpen(null); };
    window.addEventListener("keydown", onKey);
    const dlg = document.getElementById(open === "join" ? "vtmJoin" : "vtmSubmit");
    dlg?.querySelector<HTMLElement>("input:not([type=radio]):not([type=checkbox]), button")?.focus();
    return () => {
      document.body.style.overflow = "";
      window.removeEventListener("keydown", onKey);
    };
  }, [open]);

  const show = (w: Which) => {
    if (!lastFocus.current && document.activeElement instanceof HTMLElement) lastFocus.current = document.activeElement;
    setOpen(w);
  };
  const hide = () => {
    setOpen(null);
    lastFocus.current?.focus();
    lastFocus.current = null;
  };

  const toggleSound = () => {
    const v = video.current;
    if (!v) return;
    const on = !sound;
    v.muted = !on;
    if (on) v.play().catch(() => {});
    setSound(on);
  };

  const onJoin = async (e: FormEvent) => {
    e.preventDefault();
    const h = cleanHandle(jTt), em = jEm.trim();
    const fail = (m: string) => setJErr(m);
    if (!HANDLE_RE.test(h)) return fail("Add your TikTok handle. Letters, numbers, dots and underscores only.");
    if (!EMAIL_RE.test(em)) return fail("Add an email we can reach you on, like you@example.com.");
    if (method === "usdt") {
      if (!TRC20_RE.test(wallet.trim())) return fail("Add a TRC20 wallet address. It starts with T and is 34 characters long.");
    } else {
      if (!bank) return fail("Choose your bank.");
      if (!/^\d{10}$/.test(acct)) return fail("Add your 10-digit account number.");
      if (acctName.trim().length < 3) return fail("Add the account name as your bank shows it.");
    }
    if (!agreed) return fail("Tick the box to confirm you’ve read the rules.");
    setJErr(""); setJBusy(true);
    try {
      const r = await post<{ email: string; tiktok_handle: string }>(c.slug, "join", {
        tiktok_handle: h,
        instagram_handle: cleanHandle(jIg) || null,
        youtube_handle: cleanHandle(jYt) || null,
        email: em,
        follower_range: size,
        payout_method: method,
        usdt_wallet: method === "usdt" ? wallet.trim() : null,
        bank_name: method === "bank" ? bank : null,
        bank_account_number: method === "bank" ? acct : null,
        bank_account_name: method === "bank" ? acctName.trim() : null,
        agreed,
      });
      setJoinedAs(r.email);
      setSTt(r.tiktok_handle); setSEm(r.email);
    } catch (err) {
      setJErr((err as Error).message);
    } finally {
      setJBusy(false);
    }
  };

  const onSubmit = async (e: FormEvent) => {
    e.preventDefault();
    const h = cleanHandle(sTt), em = sEm.trim();
    const urls = links.map((l) => l.trim()).filter(Boolean);
    const fail = (m: string) => setSErr(m);
    if (!HANDLE_RE.test(h)) return fail("Add the TikTok handle you joined with.");
    if (!EMAIL_RE.test(em)) return fail("Add the email you joined with.");
    if (!urls.length) return fail("Paste at least one TikTok video link.");
    if (urls.some((l) => !TIKTOK_RE.test(l))) return fail("One of those isn’t a TikTok link. In the TikTok app tap Share, then Copy link.");
    setSErr(""); setSBusy(true);
    try {
      const r = await post<{ added: number; already_submitted: number }>(c.slug, "videos", { tiktok_handle: h, email: em, urls });
      if (r.added === 0) setSubDone(r.already_submitted > 1 ? "Those videos were already submitted." : "That video was already submitted.");
      else setSubDone(r.added > 1 ? `${r.added} videos submitted.` : "Video submitted.");
    } catch (err) {
      setSErr((err as Error).message);
    } finally {
      setSBusy(false);
    }
  };

  const again = () => { setLinks([""]); setSubDone(null); };
  const onBack = (e: React.MouseEvent) => { if (e.target === e.currentTarget) hide(); };

  return (
    <div className="vtm">
      <canvas ref={canvas} className="ankara" aria-hidden="true" />
      <div className="veil" aria-hidden="true" />

      <div className="page">
        <header className="nav"><div className="wrap wide">
          <div className="bar">
            <a className="logo" href="#top" aria-label="Icreateflow"><span className="tile"><Mark /></span><b>Icreateflow</b></a>
            <span className="camp">{c.name} · {c.artist}</span>
            <span className="sp" />
            {isOpen && <>
              <button type="button" className="btn btn-ghost" onClick={() => show("submit")}>Submit video</button>
              <button type="button" className="btn btn-ink" onClick={() => show("join")}>Join campaign</button>
            </>}
          </div>
        </div></header>

        <main id="top">
          <section className="hero"><div className="wrap wide"><div className="screen">
            <div className="vid">
              {/* the campaign's hero video (an HD copy for big screens when there is one), or its cover as a still */}
              {sd
                ? <video ref={video} autoPlay muted loop playsInline preload="auto" poster={poster} aria-label={`${soundLine} video`} />
                // eslint-disable-next-line @next/next/no-img-element
                : poster && <img className="still" src={poster} alt="" />}
              <div className="shade" />
              <div className="curve" aria-hidden="true" />
              {sd && <div className="ctl">
                <button type="button" onClick={toggleSound} aria-label={sound ? "Turn sound off" : "Turn sound on"}><Sound on={sound} /></button>
              </div>}
              <div className="ovl">
                <div className="top">
                  <span className={`chip ${c.status}`}><em>{STATUS_LABEL[c.status]}</em><span className="chip-t">Creator campaign · TikTok</span></span>
                </div>
                <div className="mid">
                  <span className="artist">{c.artist}</span>
                  <h1>{t1}{t2 && <><br />{t2}</>}</h1>
                  {c.description && <p className="desc">{c.description}</p>}
                </div>
                <div className="bottom">
                  {isOpen ? (
                    <div className="acts">
                      <button type="button" className="btn btn-lime" onClick={() => show("join")}>Join campaign <Arr /></button>
                      <button type="button" className="btn btn-white" onClick={() => show("submit")}><Up />Submit your video</button>
                    </div>
                  ) : (
                    <p className="closed">
                      {c.status === "paused"
                        ? "This campaign is paused. It isn't taking new creators or videos right now — check back soon."
                        : "This campaign has ended. Thank you to every creator who took part."}
                    </p>
                  )}
                  <p className="pay"><b>{pay} per 10K views</b>For small and mid-size TikTok creators.</p>
                </div>
              </div>
            </div>
          </div></div></section>

          <section className="s"><div className="wrap"><div className="card">
            <span className="mono eyebrow">How to take part</span>
            <h2 className="h2">Four steps to getting paid.</h2>
            <ol className="steps">
              <li><span className="n">1</span><b>Join the campaign</b><p>Tap Join and add your TikTok handle and email.</p></li>
              <li><span className="n">2</span><b>Make your video</b><p>Use the official {c.sound ? `“${c.sound}” ` : ""}sound by {c.artist}. The examples below show what works.</p></li>
              <li><span className="n">3</span><b>Submit the link</b><p>Tap Submit your video and paste the TikTok link.</p></li>
              <li><span className="n">4</span><b>Get paid</b><p>{pay} for every 10,000 views, counted 14 days after you post.</p></li>
            </ol>
            <details className="rules">
              <summary>Campaign rules<span>+</span></summary>
              <ul className="rl">
                <li><span><b>Use the official sound</b> from TikTok&apos;s sound page.</span></li>
                <li className="no"><span><b>No bought or bot views.</b> The account is removed.</span></li>
                <li><span><b>Tag {c.artist_handle ? `@${c.artist_handle}` : c.artist}</b> and add #ad, or switch on the paid-partnership label.</span></li>
                <li className="no"><span><b>No reposts</b> of anyone else&apos;s video.</span></li>
                <li><span><b>Public account</b>, and keep the video up for 30 days.</span></li>
                <li className="no"><span><b>Nothing hateful, sexual or misleading</b>, and nothing that mocks the artist.</span></li>
                <li><span><b>Submit within 7 days</b> of posting.</span></li>
                <li className="no"><span><b>Videos posted before you joined</b> don&apos;t count.</span></li>
              </ul>
            </details>
          </div></div></section>

          <section className="s"><div className="wrap"><div className="card">
            <span className="mono eyebrow">Example videos</span>
            <h2 className="h2">The kind of video you&apos;ll make.</h2>
            <p className="sub">Short, simple, built around the hook of the song. You don&apos;t need to dance or show your face.</p>
            <div className="exs">
              {EXAMPLES.map((e, i) => (
                <article className="ex" key={e.n}>
                  <div className="ph9" style={{ "--sc": e.sc, "--d": `${-i * 2.5}s` } as React.CSSProperties} aria-hidden="true">
                    <span className="lbl"><span className="ph">Example</span></span>
                    <div className="ov"><span>{e.ov}</span></div>
                    <div className="side"><i /><i /><i /></div>
                    <div className="snd"><span className="eq"><i /><i /><i /><i /><i /></span>{soundLine}</div>
                  </div>
                  <div><h3>{e.n}</h3><p>{e.d}</p></div>
                </article>
              ))}
            </div>
          </div></div></section>
        </main>

        <footer><div className="wrap"><div className="bar">
          <a className="logo" href="#top" style={{ color: "#fff" }}><span className="tile"><Mark /></span><b>Icreateflow</b></a>
          <nav aria-label="Footer"><Link href="/terms">Terms</Link><Link href="/privacy">Privacy</Link><Link href="/">Icreateflow</Link></nav>
          <span>© 2026 Icreateflow</span>
        </div></div></footer>
      </div>

      {open === "join" && (
        <div className="back" onMouseDown={onBack}>
          <div className="dlg" id="vtmJoin" role="dialog" aria-modal="true" aria-labelledby="vtmJT">
            {!joinedAs ? (
              <>
                <div className="hd">
                  <div><h2 id="vtmJT">Join {c.name}</h2><p>{pay} for every 10,000 views on your videos.</p></div>
                  <button type="button" className="x" onClick={hide} aria-label="Close"><Close /></button>
                </div>
                <form onSubmit={onJoin} noValidate>
                  <div className="fld"><label htmlFor="jTt">TikTok handle</label><div className="inp"><span className="pf"><TT />@</span><input id="jTt" autoComplete="off" placeholder="yourhandle" value={jTt} onChange={(e) => setJTt(e.target.value)} /></div></div>
                  <div className="row2">
                    <div className="fld"><label htmlFor="jIg">Instagram <span>(optional)</span></label><div className="inp"><span className="pf"><IG />@</span><input id="jIg" autoComplete="off" placeholder="yourhandle" value={jIg} onChange={(e) => setJIg(e.target.value)} /></div></div>
                    <div className="fld"><label htmlFor="jYt">YouTube <span>(optional)</span></label><div className="inp"><span className="pf"><YT />@</span><input id="jYt" autoComplete="off" placeholder="yourchannel" value={jYt} onChange={(e) => setJYt(e.target.value)} /></div></div>
                  </div>
                  <div className="fld"><label htmlFor="jEm">Email</label><div className="inp"><input id="jEm" type="email" autoComplete="email" placeholder="you@example.com" value={jEm} onChange={(e) => setJEm(e.target.value)} /></div></div>
                  <div className="fld"><span className="lb">TikTok followers</span>
                    <div className="sizes" role="radiogroup" aria-label="TikTok followers">
                      {SIZES.map((s) => (
                        <label key={s.v}><input type="radio" name="size" value={s.v} checked={size === s.v} onChange={() => setSize(s.v)} /><b>{s.v}</b>{s.t}</label>
                      ))}
                    </div>
                  </div>
                  <div className="paysec">
                    <div className="ttl"><b>How you want to be paid</b><span>Your earnings go here after each video is approved.</span></div>
                    <div className="sizes two" role="radiogroup" aria-label="Payment method">
                      <label><input type="radio" name="paym" checked={method === "usdt"} onChange={() => { setMethod("usdt"); setJErr(""); }} /><span className="ic" style={{ background: "#26A17B" }}>₮</span><b>USDT</b>TRC20 wallet</label>
                      <label><input type="radio" name="paym" checked={method === "bank"} onChange={() => { setMethod("bank"); setJErr(""); }} /><span className="ic" style={{ background: "#0b0d12" }}>₦</span><b>Naira</b>Bank transfer</label>
                    </div>
                    {method === "usdt" ? (
                      <div className="fld">
                        <label htmlFor="jWallet">USDT wallet address (TRC20)</label>
                        <div className="inp"><input id="jWallet" autoComplete="off" spellCheck={false} placeholder="T…" value={wallet} onChange={(e) => setWallet(e.target.value)} /></div>
                        <span className="hint">Only a TRC20 (Tron) address, starting with T. Sending to another network can lose the payment.</span>
                      </div>
                    ) : (
                      <div style={{ display: "grid", gap: 14 }}>
                        <div className="fld">
                          <label htmlFor="jBank">Bank name</label>
                          <div className="inp"><select id="jBank" value={bank} onChange={(e) => setBank(e.target.value)}>
                            <option value="">Choose your bank</option>
                            {BANKS.map((b) => <option key={b}>{b}</option>)}
                          </select></div>
                        </div>
                        <div className="row2">
                          <div className="fld"><label htmlFor="jAcct">Account number</label><div className="inp"><input id="jAcct" inputMode="numeric" maxLength={10} autoComplete="off" placeholder="10 digits" value={acct} onChange={(e) => setAcct(e.target.value.replace(/\D/g, "").slice(0, 10))} /></div></div>
                          <div className="fld"><label htmlFor="jAcctName">Account name</label><div className="inp"><input id="jAcctName" autoComplete="off" placeholder="As shown by your bank" value={acctName} onChange={(e) => setAcctName(e.target.value)} /></div></div>
                        </div>
                      </div>
                    )}
                  </div>
                  <label className="chk"><input type="checkbox" checked={agreed} onChange={(e) => setAgreed(e.target.checked)} /><span>I&apos;ve read the campaign rules and I&apos;ll mark every video as paid.</span></label>
                  <div className="err" role="alert">{jErr}</div>
                  <button className="btn btn-lime" type="submit" style={{ width: "100%" }} disabled={jBusy}>{jBusy ? "Joining…" : <>Join campaign <Arr /></>}</button>
                </form>
              </>
            ) : (
              <div className="done">
                <span className="ok"><Check /></span>
                <h2>You&apos;re in.</h2>
                <p>You joined with <b>{joinedAs}</b>. Make your video with the official sound, then submit the link here.</p>
                <div className="acts">
                  <button type="button" className="btn btn-ink" onClick={() => show("submit")}>Submit a video</button>
                  <button type="button" className="btn btn-ghost" onClick={hide}>Close</button>
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {open === "submit" && (
        <div className="back" onMouseDown={onBack}>
          <div className="dlg" id="vtmSubmit" role="dialog" aria-modal="true" aria-labelledby="vtmST">
            {!subDone ? (
              <>
                <div className="hd">
                  <div><h2 id="vtmST">Submit your video</h2><p>Use the email you joined with. We check each video within 48 hours.</p></div>
                  <button type="button" className="x" onClick={hide} aria-label="Close"><Close /></button>
                </div>
                <form onSubmit={onSubmit} noValidate>
                  <div className="row2">
                    <div className="fld"><label htmlFor="sTt">TikTok handle</label><div className="inp"><span className="pf">@</span><input id="sTt" autoComplete="off" placeholder="yourhandle" value={sTt} onChange={(e) => setSTt(e.target.value)} /></div></div>
                    <div className="fld"><label htmlFor="sEm">Email</label><div className="inp"><input id="sEm" type="email" autoComplete="email" placeholder="you@example.com" value={sEm} onChange={(e) => setSEm(e.target.value)} /></div></div>
                  </div>
                  <div className="fld"><label htmlFor="sL0">TikTok video link</label>
                    <div className="links">
                      {links.map((l, i) => (
                        <div className="inp" key={i}>
                          <span className="pf"><TT /></span>
                          <input id={`sL${i}`} aria-label={i ? "Another TikTok video link" : undefined} placeholder="https://www.tiktok.com/@you/video/…" value={l}
                            autoFocus={i > 0 && i === links.length - 1}
                            onChange={(e) => setLinks((xs) => xs.map((x, k) => (k === i ? e.target.value : x)))} />
                        </div>
                      ))}
                    </div>
                    {links.length < MAX_LINKS
                      ? <button type="button" className="add" onClick={() => setLinks((xs) => [...xs, ""])}>+ Add another video</button>
                      : <span className="hint">Up to {MAX_LINKS} links at a time.</span>}
                  </div>
                  <div className="err" role="alert">{sErr}</div>
                  <button className="btn btn-ink" type="submit" style={{ width: "100%" }} disabled={sBusy}><Up />{sBusy ? "Submitting…" : "Submit video"}</button>
                </form>
              </>
            ) : (
              <div className="done">
                <span className="ok"><Check /></span>
                <h2>{subDone}</h2>
                <p>We&apos;ll check it within 48 hours and email you. Views are counted 14 days after you posted.</p>
                <div className="acts">
                  <button type="button" className="btn btn-ink" onClick={again}>Submit another</button>
                  <button type="button" className="btn btn-ghost" onClick={hide}>Close</button>
                </div>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
