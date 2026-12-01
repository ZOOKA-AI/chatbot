/**
 * Ambient background clips for the ZOOKA-AI identity.
 *
 * Every clip comes from the owner's reference set: nine vertical clips, each
 * 464x832, 5.2 s, silent. Each was re-encoded to MP4 (H.264), WebM (VP9) and a
 * WebP poster, and named after what was measured in it, never after a guess at
 * what it shows: brightness, motion between frames, and warm/cool bias.
 *
 *   name          brightness  motion  warm(R-B)  character
 *   cool-deep         85        9.9      -42.1    dark, strongly cool, highest contrast
 *   light-neutral    234        7.8       -1.3    bright, neutral
 *   light-warm       185       12.9       +9.9    bright, warm
 *   light-cool       195       13.2      -14.4    bright, cool, low contrast
 *   warm-deep         68       12.9      +24.1    dark, warm
 *   deep-neutral      53       13.9       -5.6    darkest headroom (top 20% = 17.5)
 *   warm-motion       56       22.2      +11.4    dark, most movement
 *   warm-still        62        7.9      +12.4    dark, least movement
 *   warm-rich         54       15.5      +34.6    dark, warmest
 *
 * Correction, 1 Dec 2026: "warm-still" (downloadfile-23) is the clip the owner
 * sent as the AGENT model, a ghost floating in a copper kitchen. It is the
 * agent's source footage (see public/agent), so it is no longer offered as a
 * page background and the workspace slot moves to "warm-deep".
 *
 * The slot assignment below is a tone-based proposal, so `confirmed` is false
 * everywhere: it says which clip is a plausible fit for a page, not that the
 * owner approved it. Nothing renders a clip that is not in this table, and the
 * unit test fails if a slot points at a file that does not exist.
 */

export const VIDEO_CLIP_IDS = [
  "cool-deep",
  "light-neutral",
  "light-warm",
  "light-cool",
  "warm-deep",
  "deep-neutral",
  "warm-motion",
  "warm-still",
  "warm-rich",
] as const;

export type VideoClipId = (typeof VIDEO_CLIP_IDS)[number];

export const VIDEO_SLOTS = [
  "marketing-hero",
  "auth",
  "wallet",
  "workspace",
  "chat",
  "studio",
  "tv",
  "loading",
] as const;

export type VideoSlot = (typeof VIDEO_SLOTS)[number];

export type ClipTone = {
  /** Mean luminance, 0-255. */
  brightness: number;
  /** Mean absolute frame-to-frame difference, higher is busier. */
  motion: number;
  /** Mean red minus blue. Positive is warm, negative is cool. */
  warmth: number;
};

export const CLIP_TONES: Record<VideoClipId, ClipTone> = {
  "cool-deep": { brightness: 84.9, motion: 9.9, warmth: -42.1 },
  "light-neutral": { brightness: 233.8, motion: 7.8, warmth: -1.3 },
  "light-warm": { brightness: 185.2, motion: 12.9, warmth: 9.9 },
  "light-cool": { brightness: 194.6, motion: 13.2, warmth: -14.4 },
  "warm-deep": { brightness: 68.0, motion: 12.9, warmth: 24.1 },
  "deep-neutral": { brightness: 53.0, motion: 13.9, warmth: -5.6 },
  "warm-motion": { brightness: 56.1, motion: 22.2, warmth: 11.4 },
  "warm-still": { brightness: 62.1, motion: 7.9, warmth: 12.4 },
  "warm-rich": { brightness: 53.5, motion: 15.5, warmth: 34.6 },
};

export type SlotAssignment = {
  clip: VideoClipId | null;
  /** False means: plausible by tone, not approved by the owner yet. */
  confirmed: boolean;
  /** Why this clip, in one line. Shown in the identity report. */
  rationale: string;
};

export const VIDEO_BACKGROUNDS: Record<VideoSlot, SlotAssignment> = {
  "marketing-hero": {
    clip: "cool-deep",
    confirmed: false,
    rationale: "dark and strongly cool with the highest contrast: cinematic tech",
  },
  auth: {
    clip: "deep-neutral",
    confirmed: false,
    rationale: "darkest headroom, so the logo and the form keep full contrast",
  },
  wallet: {
    clip: "warm-rich",
    confirmed: false,
    rationale: "the warmest clip, closest to the gold balance treatment",
  },
  workspace: {
    clip: "warm-deep",
    confirmed: false,
    rationale: "dark and warm with moderate movement, quiet enough behind text",
  },
  chat: {
    clip: null,
    confirmed: true,
    rationale: "the owner asked for a plain dark chat background, so no clip",
  },
  studio: {
    clip: "warm-motion",
    confirmed: false,
    rationale: "most movement in the set: creative and cinematic",
  },
  tv: {
    clip: "light-neutral",
    confirmed: false,
    rationale: "bright and neutral, which reads on a video shelf",
  },
  loading: {
    clip: "cool-deep",
    confirmed: false,
    rationale: "same cool tone as the hero, so the transition does not jump",
  },
};

export function clipAssets(clip: VideoClipId) {
  return {
    mp4: `/videos/identity/${clip}.mp4`,
    webm: `/videos/identity/${clip}.webm`,
    poster: `/videos/identity/${clip}.webp`,
  };
}

export function slotBackground(slot: VideoSlot) {
  const assignment = VIDEO_BACKGROUNDS[slot];
  if (!assignment.clip) return null;
  return { ...assignment, ...clipAssets(assignment.clip) };
}
