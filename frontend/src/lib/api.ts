import axios from "axios";
import type { Campaign, CampaignStatus } from "@/lib/campaigns";

const api = axios.create({
  baseURL: process.env.NEXT_PUBLIC_API_URL || "http://localhost:8000",
});

// Attach JWT token to all requests
api.interceptors.request.use((config) => {
  if (typeof window !== "undefined") {
    const token = localStorage.getItem("icreate_token");
    if (token) {
      config.headers.Authorization = `Bearer ${token}`;
    }
  }
  return config;
});

// Redirect to login on 401
api.interceptors.response.use(
  (response) => response,
  (error) => {
    if (error.response?.status === 401 && typeof window !== "undefined") {
      localStorage.removeItem("icreate_token");
      if (window.location.pathname !== "/login" && window.location.pathname !== "/register") {
        window.location.href = "/login";
      }
    }
    return Promise.reject(error);
  }
);

// --- Auth ---
export const authLogin = (email: string, password: string) =>
  api.post("/api/auth/login", { email, password }).then((r) => r.data);
export const authRegister = (email: string, password: string, name: string) =>
  api.post("/api/auth/register", { email, password, name }).then((r) => r.data);
export const authMe = () => api.get("/api/auth/me").then((r) => r.data);
/** Name and the email switch. Not the address: that moves only through
 *  requestEmailChange / confirmEmailChange, and the endpoint refuses it. */
export const updateProfile = (data: { name?: string; email_notifications?: boolean }) =>
  api.put("/api/auth/profile", data).then((r) => r.data);
/** Deletes the signed-in account and everything it owns. Needs the
 *  current password; refused for the last admin. */
/** Upload a profile picture; the server crops it square and re-encodes it. */
export const uploadAvatar = (file: File): Promise<{ avatar_url: string }> => {
  const form = new FormData();
  form.append("file", file);
  return api.post("/api/auth/avatar", form).then((r) => r.data);
};
export const removeAvatar = (): Promise<{ avatar_url: string }> =>
  api.delete("/api/auth/avatar").then((r) => r.data);
/** A stored avatar path (`/files/uploads/avatars/…`) as a URL the browser
 *  can load, or undefined when there is no picture. */
export const avatarSrc = (path?: unknown) =>
  typeof path === "string" && path ? `${api.defaults.baseURL}${path}` : undefined;
export const deleteMyAccount = (password: string) =>
  api.delete("/api/auth/me", { data: { password } }).then((r) => r.data);

/** Profile details with no column of their own. Each is a `user_settings`
 *  row the user writes with updateUserSetting; an admin reads them with
 *  getAdminUserProfile. */
export const PROFILE_KEYS = ["profile_phone", "profile_location", "profile_company", "profile_timezone"] as const;
export type ProfileKey = (typeof PROFILE_KEYS)[number];
export const changePassword = (current_password: string, new_password: string) =>
  api.put("/api/auth/password", { current_password, new_password }).then((r) => r.data);
export const forgotPassword = (email: string) =>
  api.post("/api/auth/forgot-password", { email }).then((r) => r.data);
export const resetPassword = (email: string, code: string, new_password: string) =>
  api.post("/api/auth/reset-password", { email, code, new_password }).then((r) => r.data);
export const requestEmailChange = (new_email: string) =>
  api.post("/api/users/me/request-email-change", { new_email }).then((r) => r.data);
export const confirmEmailChange = (code: string) =>
  api.post("/api/users/me/confirm-email-change", { code }).then((r) => r.data);

// --- Admin ---
export const getUsers = () => api.get("/api/admin/users").then((r) => r.data);
/** Name, role, status, the sign-in email and the email switch — what the
 *  users table has that an admin can set. Phone, location, company and time
 *  zone are the user's own (see PROFILE_KEYS); an admin reads them with
 *  getAdminUserProfile and cannot change them. */
export const updateUser = (id: number, data: { role?: string; status?: string; name?: string; email?: string }) =>
  api.put(`/api/admin/users/${id}`, data).then((r) => r.data);
export const getAdminUserProfile = (id: number): Promise<Record<ProfileKey, string>> =>
  api.get(`/api/admin/users/${id}/profile`).then((r) => r.data);
export const approveUser = (id: number) =>
  api.post(`/api/admin/users/${id}/approve`).then((r) => r.data);
export const getSiteConfig = () => api.get("/api/admin/site-config").then((r) => r.data);
export const updateSiteConfig = (key: string, value: string) =>
  api.put("/api/admin/site-config", { key, value }).then((r) => r.data);
export const sendTestEmail = () =>
  api.post("/api/admin/send-test-email").then((r) => r.data);
export const getPublicConfig = () =>
  api.get("/api/public/config").then((r) => r.data);
export const uploadAsset = (type: "logo" | "favicon", file: File) => {
  const form = new FormData();
  form.append("file", file);
  return api.post(`/api/admin/upload-asset?type=${type}`, form, {
    headers: { "Content-Type": "multipart/form-data" },
  }).then((r) => r.data as { ok: boolean; url: string });
};
export const getAdminStats = () => api.get("/api/admin/stats").then((r) => r.data);
export const getCacheStats = () => api.get("/api/admin/cache-stats").then((r) => r.data);
export const clearCache = (target: "video_renders" | "caption_variants" | "passthrough_clips" | "all", older_than_days?: number) =>
  api.post("/api/admin/cache/clear", { target, older_than_days: older_than_days ?? null }).then((r) => r.data);
export const getBrandCacheStats = () => api.get("/api/admin/brand-cache-stats").then((r) => r.data);
export const clearBrandCache = (target: "output" | "uploads" | "all", older_than_date?: string) =>
  api.post("/api/admin/brand-cache/clear", { target, older_than_date: older_than_date ?? null }).then((r) => r.data);

// --- User Settings (per-user API keys) ---
export const getUserSettings = () => api.get("/api/user-settings").then((r) => r.data);
export const updateUserSetting = (key: string, value: string) =>
  api.put("/api/user-settings", { key, value }).then((r) => r.data);

// --- Brands ---
export const getBrands = () => api.get("/api/brands").then((r) => r.data);
export const getBrand = (id: number) =>
  api.get(`/api/brands/${id}`).then((r) => r.data);
export const createBrand = (data: {
  name: string;
  slug: string;
  background_color?: string;
  timezone?: string;
  default_post_times?: string;
}) => api.post("/api/brands", data).then((r) => r.data);
export const updateBrand = (
  id: number,
  data: Record<string, string | undefined>
) => api.put(`/api/brands/${id}`, data).then((r) => r.data);
export const deleteBrand = (id: number) =>
  api.delete(`/api/brands/${id}`).then((r) => r.data);

// --- Accounts ---
export const createAccount = (
  brandId: number,
  data: { name: string; role?: string; tiktok_handle?: string; youtube_handle?: string; instagram_handle?: string; facebook_handle?: string }
) => api.post(`/api/brands/${brandId}/accounts`, data).then((r) => r.data);
export const updateAccount = (
  id: number,
  data: Record<string, string | undefined>
) => api.put(`/api/accounts/${id}`, data).then((r) => r.data);
export const deleteAccount = (id: number) =>
  api.delete(`/api/accounts/${id}`).then((r) => r.data);

// --- Posts ---
export const getPosts = (params?: { brand_id?: number; date?: string }) =>
  api.get("/api/posts", { params }).then((r) => r.data);
export const getPost = (id: number) =>
  api.get(`/api/posts/${id}`).then((r) => r.data);
export const duplicatePost = (id: number) =>
  api.post(`/api/posts/${id}/duplicate`).then((r) => r.data);
export const deletePost = (id: number) =>
  api.delete(`/api/posts/${id}`).then((r) => r.data);

export const importTikTokPost = (data: {
  tiktok_url: string;
  brand_id: number;
  caption?: string;
  import_audio?: boolean;
  audio_name?: string;
}) => api.post("/api/posts/import", data).then((r) => r.data);

export const uploadSlidesManually = (
  brandId: number,
  caption: string,
  files: File[]
) => {
  const form = new FormData();
  form.append("brand_id", String(brandId));
  form.append("caption", caption);
  files.forEach((f) => form.append("files", f));
  return api.post("/api/posts/upload-slides", form).then((r) => r.data);
};

// --- Slides ---
export const updateSlide = (
  postId: number,
  slideNumber: number,
  data: {
    type?: string;
    has_face?: boolean;
    title_text?: string;
    body_text?: string;
    cta_text?: string;
  }
) => api.put(`/api/posts/${postId}/slides/${slideNumber}`, data).then((r) => r.data);

export const uploadSlideImage = (
  postId: number,
  slideNumber: number,
  file: File
) => {
  const form = new FormData();
  form.append("file", file);
  return api
    .post(`/api/posts/${postId}/slides/${slideNumber}/image`, form)
    .then((r) => r.data);
};

// --- Variations ---
export const updateVariation = (id: number, action: string) =>
  api.put(`/api/variations/${id}/action`, { action }).then((r) => r.data);

export const uploadVariationImage = (id: number, file: File) => {
  const form = new FormData();
  form.append("file", file);
  return api.post(`/api/variations/${id}/upload`, form).then((r) => r.data);
};

export const generateVariationImage = (
  id: number,
  prompt: string,
  use_reference: boolean = true
) =>
  api
    .post(`/api/variations/${id}/generate`, { prompt, aspect_ratio: "3:4", use_reference })
    .then((r) => r.data);

export const approveVariation = (id: number) =>
  api.post(`/api/variations/${id}/approve`).then((r) => r.data);

// --- Generation ---
export const generatePost = (postId: number) =>
  api.post(`/api/posts/${postId}/generate`).then((r) => r.data);
export const getGenerationStatus = (postId: number) =>
  api.get(`/api/posts/${postId}/generate/status`).then((r) => r.data);

// --- Schedule ---
export const schedulePost = (
  postId: number,
  data: { scheduled_time?: string; caption?: string; music_track_id?: number }
) => api.put(`/api/posts/${postId}/schedule`, data).then((r) => r.data);
export const getSchedule = (brandId?: number) =>
  api.get("/api/schedule", { params: brandId ? { brand_id: brandId } : {} }).then((r) => r.data);
export const postNow = (postId: number) =>
  api.post(`/api/posts/${postId}/post-now`).then((r) => r.data);
export const unschedulePost = (postId: number) =>
  api.post(`/api/posts/${postId}/unschedule`).then((r) => r.data);

// --- Clipping: failed posts + retry ---
export const getArtistFailedPosts = (artistId: number) =>
  api.get(`/api/artists/${artistId}/failed-clip-posts`).then((r) => r.data);
export const clearArtistFailedPosts = (artistId: number) =>
  api.delete(`/api/artists/${artistId}/failed-clip-posts`).then((r) => r.data);
export const retryClipPost = (clipPostId: number, mode: "normal" | "draft" = "normal") =>
  api.post(`/api/clip-posts/${clipPostId}/retry?mode=${mode}`).then((r) => r.data);

// --- Brand: failed outputs + retry ---
export const getFailedOutputs = (postId: number) =>
  api.get(`/api/posts/${postId}/failed-outputs`).then((r) => r.data);
export const retryOutput = (outputId: number, mode: "normal" | "draft" | "delayed" = "normal") =>
  api.post(`/api/outputs/${outputId}/retry?mode=${mode}`).then((r) => r.data);
export const clearFailedOutputs = (postId: number) =>
  api.delete(`/api/posts/${postId}/failed-outputs`).then((r) => r.data);

// --- Music ---
export const getMusicTracks = (platform?: string) =>
  api.get("/api/music", { params: platform ? { platform } : {} }).then((r) => r.data);
export const uploadMusicTrack = (name: string, genre: string, file: File) => {
  const form = new FormData();
  form.append("name", name);
  form.append("genre", genre);
  form.append("file", file);
  return api.post("/api/music", form).then((r) => r.data);
};
export const addMusicFromLink = (url: string, name: string, genre: string) =>
  api
    .post("/api/music/from-link", { url, name: name || null, genre: genre || null }, { timeout: 180_000 })
    .then((r) => r.data);
export const updateMusicTrack = (
  id: number,
  data: { platforms_allowed?: string; name?: string; genre?: string },
) => api.put(`/api/music/${id}`, data).then((r) => r.data);
export const deleteMusicTrack = (id: number) =>
  api.delete(`/api/music/${id}`).then((r) => r.data);

// --- Re-run OCR ---
export const rerunOcr = (postId: number) =>
  api.post(`/api/posts/${postId}/rerun-ocr`).then((r) => r.data);

// --- Output slides preview ---
export const getOutputSlides = (postId: number) =>
  api.get(`/api/posts/${postId}/output-slides`).then((r) => r.data);

export const regenerateSlide = (postId: number, data: {
  account_id: number; slide_number: number;
  title_text?: string; body_text?: string; cta_text?: string;
  font_size_title?: number; font_size_body?: number; font_size_cta?: number;
  y_ratio_title?: number; y_ratio_body?: number; y_ratio_cta?: number;
  x_ratio_title?: number; x_ratio_body?: number; x_ratio_cta?: number;
  scale_title?: number; scale_body?: number; scale_cta?: number;
  font_weight?: string; text_style?: string;
}) => api.post(`/api/posts/${postId}/regenerate-slide`, data).then((r) => r.data);

export const regenerateVideo = (
  postId: number,
  accountId: number,
  platform?: "youtube" | "instagram" | "facebook" | "tiktok",
) =>
  api
    .post(`/api/posts/${postId}/regenerate-video`, { account_id: accountId, platform })
    .then((r) => r.data);

export const updatePostMusic = (
  postId: number,
  data: {
    youtube_music_track_id?: number | null;
    instagram_music_track_id?: number | null;
    facebook_music_track_id?: number | null;
    tiktok_music_track_id?: number | null;
  },
) => api.put(`/api/posts/${postId}/music`, data).then((r) => r.data);

/** Whether TikTok gets the post's slides or its TikTok video. */
export const setPostTikTokFormat = (postId: number, asVideo: boolean) =>
  api.put(`/api/posts/${postId}/tiktok-format`, { as_video: asVideo }).then((r) => r.data);

/** Whether Instagram gets the post's slides as a carousel or its Reel. */
export const setPostInstagramFormat = (postId: number, asSlides: boolean) =>
  api.put(`/api/posts/${postId}/instagram-format`, { as_slides: asSlides }).then((r) => r.data);

// --- Downloads ---
export const downloadFile = async (postId: number, accountId?: number) => {
  const url = accountId
    ? `/api/posts/${postId}/download/${accountId}`
    : `/api/posts/${postId}/download`;
  const resp = await api.get(url, { responseType: "blob" });
  const blob = new Blob([resp.data], { type: "application/zip" });
  const link = document.createElement("a");
  link.href = URL.createObjectURL(blob);
  const disposition = resp.headers["content-disposition"];
  const filename = disposition?.match(/filename="?(.+?)"?$/)?.[1] || `post_${postId}.zip`;
  link.download = filename;
  link.click();
  URL.revokeObjectURL(link.href);
};
export const getDownloadUrl = (postId: number, accountId?: number) =>
  accountId
    ? `${api.defaults.baseURL}/api/posts/${postId}/download/${accountId}`
    : `${api.defaults.baseURL}/api/posts/${postId}/download`;

// --- Settings (global) ---
export const getSettings = () =>
  api.get("/api/settings").then((r) => r.data);
export const updateSetting = (key: string, value: string) =>
  api.put("/api/settings", { key, value }).then((r) => r.data);
export const getDiscoveryStatus = () =>
  api.get("/api/discovery/status").then((r) => r.data);

// --- Stats ---
export const getStats = () => api.get("/api/stats").then((r) => r.data);

// --- File URL helper ---
// Encode per segment so forward-slashes remain literal (Apache's AllowEncodedSlashes=Off
// rejects %2F in URL paths, which would break reverse-proxy file serving otherwise).
export const fileUrl = (path: string) =>
  `${api.defaults.baseURL}/api/files/${path
    .split("/")
    .filter(Boolean)
    .map(encodeURIComponent)
    .join("/")}`;

// --- Admin: cross-user resource management ---
export const getAdminBrands = () => api.get("/api/admin/brands").then((r) => r.data);
export const deleteAdminBrand = (id: number) =>
  api.delete(`/api/admin/brands/${id}`).then((r) => r.data);
export const getAdminPosts = (params?: { user_id?: number; brand_id?: number; status?: string }) =>
  api.get("/api/admin/posts", { params }).then((r) => r.data);
export const deleteAdminPost = (id: number) =>
  api.delete(`/api/admin/posts/${id}`).then((r) => r.data);
export const getAdminAccounts = () => api.get("/api/admin/accounts").then((r) => r.data);
export const getAdminMusic = () => api.get("/api/admin/music").then((r) => r.data);
export const deleteAdminMusic = (id: number) =>
  api.delete(`/api/admin/music/${id}`).then((r) => r.data);
export const getAdminSchedule = () => api.get("/api/admin/schedule").then((r) => r.data);
export const getAdminApiKeys = () => api.get("/api/admin/api-keys").then((r) => r.data);
export const deleteAdminUser = (id: number) =>
  api.delete(`/api/admin/users/${id}`).then((r) => r.data);

// --- Admin: OAuth app credentials ---
export const getOAuthApps = () => api.get("/api/admin/oauth-apps").then((r) => r.data);
export const updateOAuthApp = (
  platform: string,
  data: {
    client_id?: string;
    client_secret?: string;
    api_key?: string;
    redirect_base?: string;
    /** Instagram only: verify_token for webhook subscription. */
    webhook_verify_token?: string;
  },
) => api.put(`/api/admin/oauth-apps/${platform}`, data).then((r) => r.data);

// --- OAuth connect (user-scoped) ---
// `kind` is "account" (brand accounts) or "variation" (artist accounts).
// `flow` controls how the callback page returns control: "popup" (default —
// renders close-html that postMessages opener and self-closes) or
// "redirect" (302s back to `return_to`). Standalone IG uses redirect on
// mobile because iOS deep-links instagram.com/oauth into the IG app,
// which can't postMessage back to the opener window.
export const startOAuth = (
  platform: string,
  id: number,
  kind: "account" | "variation" = "account",
  opts?: { flow?: "popup" | "redirect"; return_to?: string },
) => {
  const params: Record<string, string | number> =
    kind === "variation" ? { variation_id: id } : { account_id: id };
  if (opts?.flow) params.flow = opts.flow;
  if (opts?.return_to) params.return_to = opts.return_to;
  return api.get(`/api/oauth/${platform}/start`, { params }).then((r) => r.data);
};
export const disconnectOAuth = (
  platform: string,
  id: number,
  kind: "account" | "variation" = "account",
) => {
  const params = kind === "variation" ? { variation_id: id } : { account_id: id };
  return api.post(`/api/oauth/${platform}/disconnect`, null, { params }).then((r) => r.data);
};

// --- Meta multi-asset assignment ---
// One Meta OAuth grant can authorize multiple Pages + IG accounts. After the
// popup posts the granted asset list, the user picks one and we finalize via
// this endpoint.
export type MetaAsset = {
  page_id: string | null;
  page_name: string | null;
  page_access_token: string | null;
  ig_user_id: string | null;
  ig_handle: string | null;
};
export const assignMetaAsset = (data: {
  assign_token: string;
  page_id?: string | null;
  ig_user_id?: string | null;
}) => api.post(`/api/oauth/meta/assign`, data).then((r) => r.data);

// --- Clipping: Artists ---
export const getArtists = () => api.get("/api/artists").then((r) => r.data);
export const getArtist = (id: number) => api.get(`/api/artists/${id}`).then((r) => r.data);
export const getArtistBySlug = (slug: string) =>
  api.get(`/api/artists/by-slug/${encodeURIComponent(slug)}`).then((r) => r.data);
export const createArtist = (data: {
  name: string;
  slug: string;
  timezone?: string;
  posts_per_day?: number;
  window_start?: string;
  window_end?: string;
}) => api.post("/api/artists", data).then((r) => r.data);
export const updateArtist = (id: number, data: Record<string, string | number | undefined>) =>
  api.put(`/api/artists/${id}`, data).then((r) => r.data);
export const deleteArtist = (id: number) =>
  api.delete(`/api/artists/${id}`).then((r) => r.data);

// --- Clipping: Variations ---
export const createVariation = (
  artistId: number,
  data: {
    name: string;
    tiktok_handle?: string;
    youtube_handle?: string;
    instagram_handle?: string;
    facebook_handle?: string;
  },
) => api.post(`/api/artists/${artistId}/variations`, data).then((r) => r.data);
export const updateArtistVariation = (id: number, data: Record<string, string | undefined>) =>
  api.put(`/api/variations/${id}`, data).then((r) => r.data);
export const deleteArtistVariation = (id: number) =>
  api.delete(`/api/variations/${id}`).then((r) => r.data);
export const refreshVariationProfile = (id: number) =>
  api.post(`/api/variations/${id}/refresh-profile`).then((r) => r.data);
export const refreshAccountProfile = (id: number) =>
  api.post(`/api/accounts/${id}/refresh-profile`).then((r) => r.data);

// --- Clipping: Clips ---
export const listClips = (artistId: number) =>
  api.get(`/api/artists/${artistId}/clips`).then((r) => r.data);
export const uploadClip = (artistId: number, file: File, caption = "") => {
  const form = new FormData();
  form.append("file", file);
  form.append("caption", caption);
  return api.post(`/api/artists/${artistId}/clips/upload`, form).then((r) => r.data);
};
export const syncGdriveClips = (artistId: number, folder_url: string) =>
  api.post(`/api/artists/${artistId}/clips/gdrive`, { folder_url }).then((r) => r.data);
export const uploadVariationClip = (
  variationId: number,
  file: File,
  caption = "",
  onProgress?: (pct: number) => void,
) => {
  const form = new FormData();
  form.append("file", file);
  form.append("caption", caption);
  return api.post(`/api/variations/${variationId}/clips/upload`, form, {
    onUploadProgress: (e) => {
      if (onProgress && e.total) onProgress(Math.round((e.loaded / e.total) * 100));
    },
  }).then((r) => r.data);
};
export const syncVariationGdriveClips = (variationId: number, folder_url: string) =>
  api.post(`/api/variations/${variationId}/clips/gdrive`, { folder_url }).then((r) => r.data);
export const updateClip = (id: number, data: { caption?: string }) =>
  api.put(`/api/clips/${id}`, data).then((r) => r.data);
export const deleteClip = (id: number) =>
  api.delete(`/api/clips/${id}`).then((r) => r.data);

// --- Clipping: Dashboard + feed ---
export const getArtistDashboard = (id: number) =>
  api.get(`/api/artists/${id}/dashboard`).then((r) => r.data);
export const getArtistFeed = (id: number) =>
  api.get(`/api/artists/${id}/feed`).then((r) => r.data);

// --- Admin: artists ---
export const getAdminArtists = () => api.get("/api/admin/artists").then((r) => r.data);
export const deleteAdminArtist = (id: number) =>
  api.delete(`/api/admin/artists/${id}`).then((r) => r.data);

// --- Clipping: Promotion + Campaigns ---
export const startPromotion = (
  artistId: number,
  data: { view_target?: number; campaign_name?: string },
) => api.post(`/api/artists/${artistId}/promotion/start`, data).then((r) => r.data);
export const stopPromotion = (artistId: number) =>
  api.post(`/api/artists/${artistId}/promotion/stop`).then((r) => r.data);
export const togglePausePromotion = (artistId: number) =>
  api.post(`/api/artists/${artistId}/promotion/toggle-pause`).then((r) => r.data);
export const catchupTodayPromotion = (artistId: number) =>
  api.post(`/api/artists/${artistId}/promotion/catchup`).then((r) => r.data);
export const resetPromotion = (
  artistId: number,
  data: { view_target?: number; campaign_name?: string; delete_clips?: boolean },
) => api.post(`/api/artists/${artistId}/promotion/reset`, data).then((r) => r.data);
export const listCampaigns = (artistId: number) =>
  api.get(`/api/artists/${artistId}/campaigns`).then((r) => r.data);
export const downloadStatsCsv = async (
  artistId: number,
  opts: { slug: string; campaign_id?: number },
) => {
  const params = opts.campaign_id ? { campaign_id: opts.campaign_id } : {};
  const resp = await api.get(`/api/artists/${artistId}/stats.csv`, {
    params,
    responseType: "blob",
  });
  const blob = new Blob([resp.data], { type: "text/csv" });
  const link = document.createElement("a");
  link.href = URL.createObjectURL(blob);
  const suffix = opts.campaign_id ? `-campaign${opts.campaign_id}` : "";
  link.download = `${opts.slug}-stats${suffix}.csv`;
  link.click();
  URL.revokeObjectURL(link.href);
};

// --- Admin: error logs ---
export const getAdminErrorLogs = (params?: { limit?: number; source?: string }) =>
  api.get("/api/admin/error-logs", { params }).then((r) => r.data);
export const clearAdminErrorLogs = () =>
  api.delete("/api/admin/error-logs").then((r) => r.data);

export const clearAdminAudioToVideo = (scope: "videos" | "backgrounds" | "covers" | "all" = "videos") =>
  api.delete("/api/admin/audio-to-video", { params: { scope } }).then((r) => r.data);

// --- TikTok Direct Post API per-row settings ---

export type TikTokCreatorInfo = {
  creator_avatar_url?: string;
  creator_username?: string;
  creator_nickname?: string;
  privacy_level_options: string[];
  comment_disabled?: boolean;
  duet_disabled?: boolean;
  stitch_disabled?: boolean;
  max_video_post_duration_sec?: number;
  // 423 Locked from server when creator can't post right now
  creator_blocked?: boolean;
  detail?: string;
};

export const getTiktokCreatorInfo = (
  account_id: number,
  kind: "brand_account" | "variation",
): Promise<TikTokCreatorInfo> =>
  api
    .get("/api/oauth/tiktok/creator-info", { params: { account_id, kind } })
    .then((r) => r.data)
    .catch((err) => {
      // 423 = creator blocked — return the structured payload instead of
      // throwing so the UI can render a clear "try again later" block.
      if (err?.response?.status === 423) return err.response.data;
      throw err;
    });

export type TikTokSettingsPatch = {
  tiktok_post_as_draft?: boolean;
  tiktok_privacy_level?: string;
  tiktok_disclosure_enabled?: boolean;
  tiktok_disclose_your_brand?: boolean;
  tiktok_disclose_branded_content?: boolean;
  tiktok_allow_comment?: boolean;
  tiktok_allow_duet?: boolean;
  tiktok_allow_stitch?: boolean;
  tiktok_title?: string;
};

/** The output row for one account on one post, created if the build has
 *  not made it yet — TikTok's settings live on it and are chosen before
 *  the files exist. */
export const ensureOutput = (postId: number, accountId: number) =>
  api.post(`/api/posts/${postId}/accounts/${accountId}/output`).then((r) => r.data);

export const updateOutputTiktokSettings = (
  output_id: number,
  data: TikTokSettingsPatch,
) =>
  api.patch(`/api/outputs/${output_id}/tiktok`, data).then((r) => r.data);

export const updateVariationTiktokSettings = (
  variation_id: number,
  data: TikTokSettingsPatch,
) =>
  api.patch(`/api/variations/${variation_id}/tiktok`, data).then((r) => r.data);

// ---------------------------------------------------------------------------
// Audio to Video
// ---------------------------------------------------------------------------

export const listAudioTracks = (artistId: number) =>
  api.get(`/api/audio-to-video/tracks?artist_id=${artistId}`).then((r) => r.data);

export const uploadAudioTrack = (artistId: number, file: File, title?: string) => {
  const form = new FormData();
  form.append("artist_id", String(artistId));
  form.append("file", file);
  if (title) form.append("title", title);
  return api.post("/api/audio-to-video/upload", form).then((r) => r.data);
};

export const getAudioTrack = (trackId: number) =>
  api.get(`/api/audio-to-video/${trackId}`).then((r) => r.data);

export const deleteAudioTrack = (trackId: number) =>
  api.delete(`/api/audio-to-video/${trackId}`).then((r) => r.data);

export const splitAudioTrack = (trackId: number, clips: 1 | 3 | 5) =>
  api.post(`/api/audio-to-video/${trackId}/split`, { clips }).then((r) => r.data);

export const getAudioClip = (clipId: number) =>
  api.get(`/api/audio-to-video/clips/${clipId}`).then((r) => r.data);

export const saveAudioClipSettings = (
  clipId: number,
  templateId: string,
  lyricsMode: string,
  backgroundImagePath?: string,
  albumCoverPath?: string,
  lyricStyle?: { offsetY: number; scale: number; align: string } | null,
) =>
  api
    .post(`/api/audio-to-video/clips/${clipId}/settings`, {
      template_id: templateId,
      lyrics_mode: lyricsMode,
      background_image_path: backgroundImagePath ?? null,
      album_cover_path: albumCoverPath ?? null,
      lyric_offset_y: lyricStyle?.offsetY ?? null,
      lyric_scale: lyricStyle?.scale ?? null,
      lyric_align: lyricStyle?.align ?? null,
    })
    .then((r) => r.data);

export const generateAudioVideoClip = (
  clipId: number,
  templateId: string,
  lyricsMode: string,
  backgroundImagePath?: string,
  albumCoverPath?: string,
) =>
  api
    .post(`/api/audio-to-video/clips/${clipId}/generate`, {
      template_id: templateId,
      lyrics_mode: lyricsMode,
      background_image_path: backgroundImagePath ?? null,
      album_cover_path: albumCoverPath ?? null,
    })
    .then((r) => r.data);

export const updateAudioClipLyrics = (
  clipId: number,
  words: { word: string; start_s: number; end_s: number }[],
  lyricsText?: string,
) =>
  api.put(`/api/audio-to-video/clips/${clipId}/lyrics`, { words, lyrics_text: lyricsText ?? null }).then((r) => r.data);

export const assignAudioClip = (clipId: number, artistAccountId: number) =>
  api
    .post(`/api/audio-to-video/clips/${clipId}/assign`, {
      artist_account_id: artistAccountId,
    })
    .then((r) => r.data);

export const uploadAudioClipVideo = (
  clipId: number,
  blob: Blob,
  ext: string,
  filename?: string,
): Promise<{ video_path: string; status: string }> => {
  const formData = new FormData();
  formData.append("file", blob, filename ?? `preview.${ext}`);
  return api
    .post(`/api/audio-to-video/clips/${clipId}/upload-video`, formData)
    .then((r) => r.data);
};

export const renderAudioClipPreview = (
  clipId: number,
  config: {
    template_id: string;
    background_image_path?: string | null;
    album_cover_path?: string | null;
  },
): Promise<{ status: string; clip_id: number }> =>
  api
    .post(`/api/audio-to-video/clips/${clipId}/render-preview`, config)
    .then((r) => r.data);

export const uploadAudioClipAsset = (
  clipId: number,
  file: File,
  assetType: "bg" | "cover",
): Promise<{ path: string; asset_type: string }> => {
  const formData = new FormData();
  formData.append("file", file);
  return api
    .post(
      `/api/audio-to-video/clips/${clipId}/upload-asset?asset_type=${assetType}`,
      formData,
    )
    .then((r) => r.data);
};

// --- Outreach ---
export type OutreachCampaign = {
  id: number;
  name: string;
  description: string | null;
  message_template: string;
  template_id: number | null;
  template_vars: string | null;
  platform: string;
  /** What the campaign does: message each target, follow them, or leave
   *  comments on one video. */
  activity: "message" | "follow" | "unfollow" | "comment";
  /** Comment campaigns only: the video, how many comments, and the lines
   *  to draw from. Empty on the other two. */
  target_url: string | null;
  comment_count: number;
  comment_variations: string[];
  status: "draft" | "running" | "paused" | "completed" | "stopped";
  total_targets: number;
  queued_count: number;
  processed_count: number;
  successful_count: number;
  failed_count: number;
  max_jobs: number | null;
  max_jobs_per_account: number | null;
  retry_limit: number | null;
  progress: number;
  /** Set when a *platform* limit paused this campaign, and until when. A
   *  pause by the operator leaves both null — that was a decision, not a
   *  timer, and nothing resumes it automatically. */
  paused_until?: string | null;
  /** What the platform actually said, verbatim. */
  paused_reason?: string | null;
  /** The platform refused this campaign's current message. It stays paused
   *  until the message is changed; start and resume refuse until then. */
  message_refused?: boolean;
  /** The platform refused a different message from the same sending
   *  account too, so it is refusing the account, not the words. */
  account_refused?: boolean;
  /** An image sent with every message. The path itself never leaves the API. */
  has_attachment?: boolean;
  attachment_name?: string | null;
  created_at: string;
  updated_at: string;
};

export type OutreachAccount = {
  id: number;
  name: string;
  platform: string;
  status: "idle" | "active" | "paused" | "error";
  session_reference: string | null;
  session_updated_at: string | null;
  has_session: boolean;
  messages_processed: number;
  last_activity_at: string | null;
  error_count: number;
  consecutive_errors: number;
  last_error: string | null;
  paused_reason: string | null;
  enabled: boolean;
  created_at: string;
  purpose?: string;
  /** Host and user of this account's proxy — never the password. */
  proxy: string | null;
  /** The phone (adb serial) that does this account's TikTok follows. */
  device_serial?: string | null;
  /** The handle TikTok on that phone must be signed in as. */
  device_handle?: string | null;
  /** Whether the server's browser or the user's phone app does this account's work. */
  via?: "browser" | "phone";
  /** The ICREATEFLOW phone app linked to this account, if any — an install id. */
  companion_device?: string | null;
  /** When that phone last asked for work. */
  companion_seen_at?: string | null;
};

export type OutreachTarget = {
  id: number;
  campaign_id: number;
  username: string;
  profile_url: string;
  status: "queued" | "processing" | "sent" | "failed" | "skipped" | "paused";
  assigned_account_id: number | null;
  attempts: number;
  last_attempt_at: string | null;
  sent_at: string | null;
  error_message: string | null;
};

export type OutreachJob = {
  id: number;
  campaign_id: number;
  target_id: number;
  sending_account_id: number | null;
  status: "queued" | "processing" | "succeeded" | "failed" | "cancelled";
  attempts: number;
  started_at: string | null;
  completed_at: string | null;
  error_message: string | null;
  result_status: string | null;
};

export type OutreachTemplate = {
  id: number;
  name: string;
  body: string;
  defaults: string | null;
  variables?: string[];
  /** An image inherited by campaigns made from this template. */
  has_attachment?: boolean;
  attachment_name?: string | null;
  created_at: string;
};

export type OutreachImportSummary = {
  imported: number;
  duplicates: number;
  invalid: number;
  ready: number;
  invalid_rows: { line: number; value: string; reason: string }[];
  invalid_truncated: number;
};

export type OutreachAudit = {
  id: number;
  action: string;
  entity_type: string;
  entity_id: number | null;
  detail: string | null;
  created_at: string;
};

// Campaigns
export const listOutreachCampaigns = (): Promise<OutreachCampaign[]> =>
  api.get("/api/outreach/campaigns").then((r) => r.data);

/** Everything the dashboard needs about outreach that the campaign list
 *  cannot answer: lead count, the chosen window of sends, and the weekday
 *  split. One round trip, scoped to the caller by the server.
 *
 *  `days` moves `daily_sends` and `range` only — the target counts, the
 *  delivery rate and the weekday split are all-time whatever is passed.
 *  The server accepts 7, 14, 30 or 90 and rejects anything else. */
export const getOutreachSummary = (days = 14) =>
  api.get("/api/outreach/summary", { params: { days } }).then((r) => r.data);
export const createOutreachCampaign = (data: {
  name: string;
  description?: string;
  message_template?: string;
  template_id?: number | null;
  template_vars?: Record<string, string>;
  platform?: string;
  /** What the campaign does. The server validates a message template for
   *  "message" only, and ignores the comment fields unless "comment". */
  activity?: "message" | "follow" | "unfollow" | "comment";
  target_url?: string;
  comment_count?: number;
  comment_variations?: string[];
  max_jobs?: number | null;
  max_jobs_per_account?: number | null;
  retry_limit?: number | null;
}): Promise<OutreachCampaign> =>
  api.post("/api/outreach/campaigns", data).then((r) => r.data);
export const getOutreachCampaign = (id: number) =>
  api.get(`/api/outreach/campaigns/${id}`).then((r) => r.data);
export const getOutreachProgress = (id: number) =>
  api.get(`/api/outreach/campaigns/${id}/progress`).then((r) => r.data);
export const updateOutreachCampaign = (
  id: number,
  data: Partial<{
    name: string;
    description: string;
    message_template: string;
    activity: "message" | "follow" | "unfollow" | "comment";
    target_url: string;
    comment_count: number;
    comment_variations: string[];
    template_vars: Record<string, string>;
    max_jobs: number | null;
    max_jobs_per_account: number | null;
    retry_limit: number | null;
  }>,
): Promise<OutreachCampaign> =>
  api.put(`/api/outreach/campaigns/${id}`, data).then((r) => r.data);
export const deleteOutreachCampaign = (id: number) =>
  api.delete(`/api/outreach/campaigns/${id}`).then((r) => r.data);

export const importOutreachTargetsFile = (
  id: number,
  file: File,
): Promise<OutreachImportSummary> => {
  const form = new FormData();
  form.append("file", file);
  return api
    .post(`/api/outreach/campaigns/${id}/import`, form, {
      headers: { "Content-Type": "multipart/form-data" },
    })
    .then((r) => r.data);
};
export const importOutreachTargetsText = (
  id: number,
  content: string,
): Promise<OutreachImportSummary> =>
  api
    .post(`/api/outreach/campaigns/${id}/import-text`, { content })
    .then((r) => r.data);

export const listOutreachTargets = (
  id: number,
  params: { status?: string; limit?: number; offset?: number } = {},
): Promise<{ targets: OutreachTarget[]; counts: Record<string, number>; total: number }> =>
  api.get(`/api/outreach/campaigns/${id}/targets`, { params }).then((r) => r.data);

export const startOutreachCampaign = (id: number) =>
  api.post(`/api/outreach/campaigns/${id}/start`).then((r) => r.data);
export const pauseOutreachCampaign = (id: number) =>
  api.post(`/api/outreach/campaigns/${id}/pause`).then((r) => r.data);
export const resumeOutreachCampaign = (id: number) =>
  api.post(`/api/outreach/campaigns/${id}/resume`).then((r) => r.data);
export const stopOutreachCampaign = (id: number) =>
  api.post(`/api/outreach/campaigns/${id}/stop`).then((r) => r.data);
export const retryOutreachFailed = (id: number) =>
  api.post(`/api/outreach/campaigns/${id}/retry-failed`).then((r) => r.data);
/**
 * The unfollow campaign for everyone this follow campaign followed, oldest
 * follow first. Made once; later calls add only the people followed since.
 */
export const unfollowEveryoneFollowed = (
  id: number,
): Promise<{ campaign: OutreachCampaign; people: number; created: boolean }> =>
  api.post(`/api/outreach/campaigns/${id}/unfollow-followed`).then((r) => r.data);
export const outreachExportUrl = (id: number) =>
  `${api.defaults.baseURL}/api/outreach/campaigns/${id}/export.csv`;
export const downloadOutreachResults = (
  id: number,
  /** Narrow the export: statuses (comma-separated), a row cap, and whether
   *  the bookkeeping columns are wanted. Omitting all three is the whole
   *  list, which is what this did before the options existed. */
  params?: { status?: string; limit?: number; links_only?: boolean },
) =>
  api
    .get(`/api/outreach/campaigns/${id}/export.csv`, {
      responseType: "blob",
      params,
    })
    .then((r) => r.data as Blob);

export const assignOutreachAccount = (campaignId: number, accountId: number) =>
  api
    .post(`/api/outreach/campaigns/${campaignId}/accounts/${accountId}`)
    .then((r) => r.data);
export const unassignOutreachAccount = (campaignId: number, accountId: number) =>
  api
    .delete(`/api/outreach/campaigns/${campaignId}/accounts/${accountId}`)
    .then((r) => r.data);

// Sending accounts
export const listOutreachAccounts = (): Promise<OutreachAccount[]> =>
  api.get("/api/outreach/accounts").then((r) => r.data);
export const createOutreachAccount = (data: {
  name: string;
  platform?: string;
  /** "sending" or "discovery" — kept apart so harvesting cannot cost your sender. */
  purpose?: string;
  session_reference?: string;
}): Promise<OutreachAccount> =>
  api.post("/api/outreach/accounts", data).then((r) => r.data);
export interface BrowserLoginCapture {
  /** Whether there is a virtual screen to stream. False on a machine
   *  without one, where the window opens on that desktop instead. */
  on_screen: boolean;
  account_id: number;
  platform: string;
  status: "opening" | "waiting" | "saved" | "failed";
  message: string;
  cookies: number;
  done: boolean;
  started_at: string;
  finished_at: string | null;
}
export interface BrowserLoginState {
  available: boolean;
  unavailable_reason: string | null;
  running: boolean;
  capture: BrowserLoginCapture | null;
}
/** Open a real login window on the machine running the backend. */
/** `reuse`: open the account's saved session, already signed in, instead of
 *  a sign-in page — to clear a verification puzzle as that account. */
export const startBrowserLogin = (id: number, reuse = false): Promise<BrowserLoginCapture> =>
  api.post(`/api/outreach/accounts/${id}/session/browser`, null, { params: reuse ? { reuse: true } : {} }).then((r) => r.data);
/** Poll a sign-in in progress — it takes minutes, so it is not a request. */
export const getBrowserLoginState = (id: number): Promise<BrowserLoginState> =>
  api.get(`/api/outreach/accounts/${id}/session/browser`).then((r) => r.data);
export interface ProxyCheck {
  proxy: string;
  egress_ip: string;
  server_ip: string;
  ok: boolean;
  detail: string;
}
export interface ConnectedPhones {
  /** False when the machine running the worker has no adb at all. */
  adb: boolean;
  phones: { serial: string; model: string; state: string }[];
}
/** Android phones plugged into the machine running the worker. */
export const listOutreachDevices = (): Promise<ConnectedPhones> =>
  api.get(`/api/outreach/devices`).then((r) => r.data);
/** Prove the proxy carries traffic and changes the address. */
export const testAccountProxy = (id: number): Promise<ProxyCheck> =>
  api.post(`/api/outreach/accounts/${id}/proxy/test`).then((r) => r.data);

export interface ViewerTicket {
  ticket: string;
  expires_in: number;
  path: string;
}
/** A one-time pass to watch the sign-in browser. Spent on first use. */
export const issueViewerTicket = (id: number): Promise<ViewerTicket> =>
  api
    .post(`/api/outreach/accounts/${id}/session/viewer-ticket`)
    .then((r) => r.data);

/** The same, for the browser a watched campaign run is driving. */
export const issueWatchViewerTicket = (
  campaignId: number,
): Promise<ViewerTicket> =>
  api
    .post(`/api/outreach/campaigns/${campaignId}/watch/viewer-ticket`)
    .then((r) => r.data);

/** Where the viewer's websocket goes. Same origin, so it inherits the
 *  page's TLS and cookies rather than needing a host of its own. */
export const viewerSocketUrl = (t: ViewerTicket): string => {
  // The socket has to reach the API, which in development is a different
  // port from the page: the dev server does not proxy websockets, so a URL
  // built from the page's own origin arrives nowhere and closes as 1006.
  // In production both are one origin and this resolves to the same thing.
  const base = api.defaults.baseURL || window.location.origin;
  const url = new URL(base, window.location.origin);
  const scheme = url.protocol === "https:" ? "wss" : "ws";
  return `${scheme}://${url.host}${t.path}?ticket=${encodeURIComponent(t.ticket)}`;
};

export interface WatchRun {
  campaign_id: number;
  /** Whether the run has a virtual screen to stream. False on a machine
   *  without one, where the browser opens a real window instead. */
  on_screen: boolean;
  platform: string;
  status: "starting" | "running" | "finished" | "failed";
  message: string;
  did_work: boolean;
  done: boolean;
  started_at: string;
  finished_at: string | null;
}
export interface WatchState {
  available: boolean;
  unavailable_reason: string | null;
  running: boolean;
  busy_elsewhere: boolean;
  watch: WatchRun | null;
  /** A local sender is up: campaigns send by themselves, window already open. */
  sender_running: boolean;
  sender_busy: boolean;
  sender_error: string | null;
}
/** Run one job in a browser window on the machine hosting the backend. */
// --- Lead discovery -------------------------------------------------------
export interface LeadSearchAccount {
  id: number;
  name: string;
  used_today: number;
  /** Running a search right now; another account can still start one. */
  busy?: boolean;
}
export interface LeadSearchAvailability {
  available: boolean;
  unavailable_reason: string | null;
  /** No new search can start at all right now — `busy_reason` says why. */
  busy: boolean;
  busy_reason?: string | null;
  /** Searches running on this server now. */
  running?: number;
  accounts: LeadSearchAccount[];
  max_per_search: number;
}
export interface LeadSearchRun {
  search_id: number;
  status: "queued" | "running" | "done" | "failed" | "cancelled";
  message: string;
  found: number;
  wanted: number;
  done: boolean;
}
export interface Lead {
  id: number;
  username: string;
  followers?: number | null;
  profile_url: string;
  display_name: string | null;
  bio: string | null;
  source: string | null;
  score: number | null;
  reason: string | null;
  imported_at: string | null;
}
export const getLeadSearchAvailability = (
  platform: string
): Promise<LeadSearchAvailability> =>
  api
    .get("/api/outreach/leads/availability", { params: { platform } })
    .then((r) => r.data);
export const startLeadSearch = (
  campaignId: number,
  data: {
    niche: string;
    seed_accounts?: string;
    location?: string;
    interests?: string;
    wanted: number;
    platform: string;
    account_id?: number;
    include_commenters: boolean;
    include_likers: boolean;
    /** Open the "View N replies" threads under each comment. */
    include_replies?: boolean;
    enrich_profiles: boolean;
  }
): Promise<LeadSearchRun> =>
  api
    .post(`/api/outreach/campaigns/${campaignId}/leads/search`, data)
    .then((r) => r.data);
export const getLeadSearch = (
  searchId: number
): Promise<{ run: LeadSearchRun | null; running: boolean }> =>
  api.get(`/api/outreach/leads/searches/${searchId}`).then((r) => r.data);
export const cancelLeadSearch = (searchId: number) =>
  api.post(`/api/outreach/leads/searches/${searchId}/cancel`).then((r) => r.data);
export const listLeads = (searchId: number): Promise<Lead[]> =>
  api.get(`/api/outreach/leads/searches/${searchId}/leads`).then((r) => r.data);
export interface LeadImportSummary extends OutreachImportSummary {
  campaigns?: { campaign_id: number; campaign_name: string; ready: number }[];
}
/** Import leads, optionally split evenly across several campaigns. */
/** Leads found earlier that are in no campaign — recoverable without browsing. */
export const listPendingLeads = (platform: string): Promise<Lead[]> =>
  api
    .get("/api/outreach/leads/pending", { params: { platform } })
    .then((r) => r.data);
export const importLeads = (
  campaignId: number,
  leadIds: number[],
  campaignIds?: number[]
): Promise<LeadImportSummary> =>
  api
    .post(`/api/outreach/campaigns/${campaignId}/leads/import`, {
      lead_ids: leadIds,
      campaign_ids: campaignIds && campaignIds.length ? campaignIds : undefined,
    })
    .then((r) => r.data);

/** Attach an image to a template. New campaigns from it get a copy. */
export const setTemplateAttachment = (
  templateId: number,
  file: File
): Promise<OutreachTemplate> => {
  const form = new FormData();
  form.append("file", file);
  return api
    .post(`/api/outreach/templates/${templateId}/attachment`, form)
    .then((r) => r.data);
};
export const clearTemplateAttachment = (
  templateId: number
): Promise<OutreachTemplate> =>
  api.delete(`/api/outreach/templates/${templateId}/attachment`).then((r) => r.data);
export const templateAttachmentUrl = (templateId: number) =>
  `${api.defaults.baseURL}/api/outreach/templates/${templateId}/attachment`;

/** Attach an image to every message this campaign sends. */
export const setCampaignAttachment = (
  campaignId: number,
  file: File
): Promise<OutreachCampaign> => {
  const form = new FormData();
  form.append("file", file);
  return api
    .post(`/api/outreach/campaigns/${campaignId}/attachment`, form)
    .then((r) => r.data);
};
export const clearCampaignAttachment = (
  campaignId: number
): Promise<OutreachCampaign> =>
  api.delete(`/api/outreach/campaigns/${campaignId}/attachment`).then((r) => r.data);
/** Where to preview it. Authenticated like every other campaign route. */
export const campaignAttachmentUrl = (campaignId: number) =>
  `${api.defaults.baseURL}/api/outreach/campaigns/${campaignId}/attachment`;
export const startWatchRun = (campaignId: number): Promise<WatchRun> =>
  api.post(`/api/outreach/campaigns/${campaignId}/watch`).then((r) => r.data);
export const getWatchState = (campaignId: number): Promise<WatchState> =>
  api.get(`/api/outreach/campaigns/${campaignId}/watch`).then((r) => r.data);
export const getOutreachAccount = (id: number) =>
  api.get(`/api/outreach/accounts/${id}`).then((r) => r.data);
export const updateOutreachAccount = (
  id: number,
  data: {
    name?: string;
    enabled?: boolean;
    purpose?: string;
    session_reference?: string;
    /** scheme://user:pass@host:port. Blank clears it. Never returned. */
    proxy_url?: string;
    /** Blank clears either. */
    device_serial?: string;
    device_handle?: string;
    via?: "browser" | "phone";
  },
): Promise<OutreachAccount> =>
  api.put(`/api/outreach/accounts/${id}`, data).then((r) => r.data);
export const setOutreachAccountSession = (
  id: number,
  session_state: string,
): Promise<OutreachAccount> =>
  api
    .post(`/api/outreach/accounts/${id}/session`, { session_state })
    .then((r) => r.data);
export const resumeOutreachAccount = (id: number): Promise<OutreachAccount> =>
  api.post(`/api/outreach/accounts/${id}/resume`).then((r) => r.data);
export const deleteOutreachAccount = (id: number) =>
  api.delete(`/api/outreach/accounts/${id}`).then((r) => r.data);

// Templates
export const listOutreachTemplates = (): Promise<OutreachTemplate[]> =>
  api.get("/api/outreach/templates").then((r) => r.data);
export const createOutreachTemplate = (data: {
  name: string;
  body: string;
  defaults?: Record<string, string>;
}): Promise<OutreachTemplate> =>
  api.post("/api/outreach/templates", data).then((r) => r.data);
export const updateOutreachTemplate = (
  id: number,
  data: { name?: string; body?: string; defaults?: Record<string, string> },
): Promise<OutreachTemplate> =>
  api.put(`/api/outreach/templates/${id}`, data).then((r) => r.data);
export const deleteOutreachTemplate = (id: number) =>
  api.delete(`/api/outreach/templates/${id}`).then((r) => r.data);
export const previewOutreachTemplate = (
  body: string,
  variables?: Record<string, string>,
): Promise<{ variables: string[]; preview: string }> =>
  api.post("/api/outreach/templates/preview", { body, variables }).then((r) => r.data);

// Admin controls
export const getOutreachSettings = () =>
  api.get("/api/outreach/settings").then((r) => r.data);
export const updateOutreachSettings = (values: Record<string, string | number | boolean>) =>
  api.put("/api/outreach/settings", { values }).then((r) => r.data);
export const listOutreachAudit = (params: {
  entity_type?: string;
  entity_id?: number;
  limit?: number;
} = {}): Promise<OutreachAudit[]> =>
  api.get("/api/outreach/audit", { params }).then((r) => r.data);

// Creator campaigns (artist campaign pages: who joined, what they submitted)
export type CreatorMember = {
  id: number; campaign_slug: string; email: string;
  tiktok_handle: string; instagram_handle: string | null; youtube_handle: string | null;
  follower_range: string | null; payout_method: "usdt" | "bank";
  usdt_wallet: string | null; bank_name: string | null;
  bank_account_number: string | null; bank_account_name: string | null;
  created_at: string | null; videos: number;
};
export type CreatorVideo = {
  id: number; campaign_slug: string; member_id: number;
  tiktok_handle: string | null; email: string | null; url: string;
  status: "in_review" | "approved" | "rejected" | "paid";
  views: number | null; note: string | null;
  created_at: string | null; reviewed_at: string | null;
};
export type CreatorCampaignDetail = Campaign & { members: CreatorMember[]; videos: CreatorVideo[] };
export type AdminCampaign = Campaign & { members: number; videos: number; in_review: number };
export const getCreatorCampaigns = (): Promise<AdminCampaign[]> =>
  api.get("/api/admin/creator-campaigns").then((r) => r.data);
export const getCreatorCampaign = (slug: string): Promise<CreatorCampaignDetail> =>
  api.get(`/api/admin/creator-campaigns/${slug}`).then((r) => r.data);
/** `form` carries the text fields plus `cover` (and optionally `hero_video`) files. */
export const createCreatorCampaign = (form: FormData): Promise<Campaign> =>
  api.post("/api/admin/creator-campaigns", form).then((r) => r.data);
export const editCreatorCampaign = (slug: string, form: FormData): Promise<Campaign> =>
  api.put(`/api/admin/creator-campaigns/${slug}`, form).then((r) => r.data);
export const setCreatorCampaignStatus = (slug: string, status: CampaignStatus): Promise<Campaign> =>
  api.post(`/api/admin/creator-campaigns/${slug}/status`, { status }).then((r) => r.data);
export const updateCreatorVideo = (
  id: number,
  data: { status?: CreatorVideo["status"]; views?: number; note?: string },
): Promise<CreatorVideo> =>
  api.patch(`/api/admin/creator-campaigns/videos/${id}`, data).then((r) => r.data);
export const deleteCreatorVideo = (id: number) =>
  api.delete(`/api/admin/creator-campaigns/videos/${id}`).then((r) => r.data);
export const deleteCreatorMember = (id: number) =>
  api.delete(`/api/admin/creator-campaigns/members/${id}`).then((r) => r.data);
