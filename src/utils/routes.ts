import type { Category } from "../data/essays";

export const CATEGORY_SLUGS: Record<Category, string> = {
  "salt & ink.": "ink",
  "salt & stories.": "stories",
  "salt & silence.": "silence",
  "salt & curiosity.": "curiosity",
  "salt & elsewhere.": "elsewhere",
  "salt & static.": "static"
};

export function categoryFromPathname(pathname: string): Category | null {
  const clean = pathname.replace(/^\/+|\/+$/g, "").toLowerCase();
  const match = (Object.entries(CATEGORY_SLUGS) as [Category, string][]).find(
    ([, slug]) => slug === clean
  );
  return match ? match[0] : null;
}
