export interface D1PreparedStatement {
  bind(...values: unknown[]): D1PreparedStatement;
  first<T = unknown>(): Promise<T | null>;
  all<T = unknown>(): Promise<{ results: T[] }>;
  run(): Promise<{ meta?: { changes?: number } }>;
}

export interface D1Database {
  prepare(query: string): D1PreparedStatement;
  batch<T = unknown>(statements: D1PreparedStatement[]): Promise<T[]>;
}

export interface Env {
  ASSETS: { fetch(request: Request): Promise<Response> };
  DB?: D1Database;
  AI?: { run(model: string, input: Record<string, unknown>): Promise<unknown> };
  PASS_SAHAN?: string;
  PASS_SENALI?: string;
  PASS_DEV?: string;
  SESSION_SECRET?: string;
  ADMIN_TOKEN?: string;
}

export const ALLOWED_ACCOUNTS: Record<
  string,
  { name: string; secretKey: "PASS_SAHAN" | "PASS_SENALI" | "PASS_DEV" }
> = {
  "t.sahan.gunawardhana@gmail.com": { name: "Sahan", secretKey: "PASS_SAHAN" },
  "senalilakshrini@gmail.com": { name: "Senali", secretKey: "PASS_SENALI" },
  "dev@saltandpixels.com": { name: "Dev", secretKey: "PASS_DEV" }
};

export const SESSION_TTL_MS = 7 * 24 * 60 * 60 * 1000;
export const THIRTY_MINUTES_MS = 30 * 60 * 1000;
export const ANCHOR_SLOT = Math.floor(Date.UTC(2026, 0, 1) / THIRTY_MINUTES_MS);
export const MAX_POST_BYTES = 512;
export const MAX_CMS_POST_BYTES = 65_536;
export const RATE_WINDOW_MS = 60_000;
export const VISITOR_DEDUPE_MS = 30 * 60 * 1000;

export const VALID_CATEGORIES = new Set([
  "salt & ink.",
  "salt & stories.",
  "salt & silence.",
  "salt & curiosity.",
  "salt & frames.",
  "salt & static."
]);

export const VALID_REACTIONS = new Set(["heart", "coffee", "spark", "smile"]);

export interface DbPostRow {
  id: string;
  issue: string;
  category: string;
  date: string;
  read_time: string;
  title: string;
  excerpt: string;
  body_json: string;
  chapters_json?: string;
  published: number;
  nsfw?: number;
  cover_image?: string;
  layout?: string;
  created_at: number;
}

export interface StoredChapter {
  id: string;
  title: string;
  body: string[];
  published: boolean;
}

export interface PinterestPin {
  id: string;
  title: string;
  caption: string;
  imageUrl: string;
  pinUrl: string;
  date: string;
}

export type Season = "spring" | "summer" | "autumn" | "winter";
export type WeatherKind = "clear" | "cloudy" | "fog" | "rain" | "storm" | "snow";

// In-memory fallback stores (used only when D1 is unavailable in local dev)
export const memoryPosts = new Map<string, DbPostRow>();
export const memoryReactions: Record<string, Record<string, number>> = {};
export const memoryMessages: Array<{
  id: string;
  sender: string;
  text: string;
  read: number;
  created_at: number;
}> = [];
export const memoryJukebox: Array<{
  id: string;
  provider: string;
  track_id: string;
  url: string;
  title: string;
  artist: string;
  thumb: string;
  note: string;
  day_key: string;
  ip_hash: string;
  created_at: number;
}> = [];
export const recentVisitors = new Map<string, number>();
export const memoryState = {
  visitors: 0,
  pinterestSource: ""
};
