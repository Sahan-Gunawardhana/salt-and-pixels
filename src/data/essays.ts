export type Category =
  | "salt & ink."
  | "salt & stories."
  | "salt & silence."
  | "salt & curiosity."
  | "salt & frames."
  | "salt & static.";

export interface CategoryMeta {
  name: Category;
  image: string;
  alt: string;
}

export type ArticleLayout = "classic" | "split" | "bottom" | "centered";

export interface StoryChapter {
  id: string;
  title: string;
  body: string[];
  published?: boolean;
}

export interface Essay {
  id: string;
  issue: string;
  category: Category;
  date: string;
  readTime: string;
  title: string;
  excerpt: string;
  body: string[];
  chapters?: StoryChapter[];
  published?: boolean;
  nsfw?: boolean;
  coverImage?: string;
  layout?: ArticleLayout;
  createdAt?: number;
}

export const CATEGORY_TILES: CategoryMeta[] = [
  {
    name: "salt & ink.",
    image: "/assets/cat-poetry.jpg",
    alt: "Rainy bedroom window"
  },
  {
    name: "salt & stories.",
    image: "/assets/cat-poetry.jpg",
    alt: "Open storybook by lamplight"
  },
  {
    name: "salt & silence.",
    image: "/assets/cat-thoughts.jpg",
    alt: "Sunset overlooking the ocean"
  },
  {
    name: "salt & curiosity.",
    image: "/assets/cat-research.jpg",
    alt: "Library desk"
  },
  {
    name: "salt & frames.",
    image: "/assets/cat-travel.jpg",
    alt: "Photographs and moments"
  },
  {
    name: "salt & static.",
    image: "/assets/cat-tech.jpg",
    alt: "Late-night workstation"
  }
];

export const CATEGORY_IMAGE_MAP: Record<Category, string> = {
  "salt & ink.": "/assets/cat-poetry.jpg",
  "salt & stories.": "/assets/cat-poetry.jpg",
  "salt & silence.": "/assets/cat-thoughts.jpg",
  "salt & curiosity.": "/assets/cat-research.jpg",
  "salt & frames.": "/assets/cat-travel.jpg",
  "salt & static.": "/assets/cat-tech.jpg"
};

export const CATEGORIES: readonly ("Everything" | Category)[] = [
  "Everything",
  "salt & ink.",
  "salt & stories.",
  "salt & silence.",
  "salt & curiosity.",
  "salt & frames.",
  "salt & static."
];

export const ESSAYS: Essay[] = [];
