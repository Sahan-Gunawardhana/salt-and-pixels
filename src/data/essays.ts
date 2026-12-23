export type Category =
  | "salt & ink."
  | "salt & silence."
  | "salt & curiosity."
  | "salt & elsewhere."
  | "salt & static.";

export interface CategoryMeta {
  name: Category;
  image: string;
  alt: string;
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
}

export const CATEGORY_TILES: CategoryMeta[] = [
  {
    name: "salt & ink.",
    image: "/assets/cat-poetry.jpg",
    alt: "Rainy bedroom window"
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
    name: "salt & elsewhere.",
    image: "/assets/cat-travel.jpg",
    alt: "Train through the mountains"
  },
  {
    name: "salt & static.",
    image: "/assets/cat-tech.jpg",
    alt: "Late-night workstation"
  }
];

export const CATEGORY_IMAGE_MAP: Record<Category, string> = {
  "salt & ink.": "/assets/cat-poetry.jpg",
  "salt & silence.": "/assets/cat-thoughts.jpg",
  "salt & curiosity.": "/assets/cat-research.jpg",
  "salt & elsewhere.": "/assets/cat-travel.jpg",
  "salt & static.": "/assets/cat-tech.jpg"
};

export const CATEGORIES: readonly ("Everything" | Category)[] = [
  "Everything",
  "salt & ink.",
  "salt & silence.",
  "salt & curiosity.",
  "salt & elsewhere.",
  "salt & static."
];

export const ESSAYS: Essay[] = [
  {
    id: "placeholder-post",
    issue: "No. 01",
    category: "salt & silence.",
    date: "Dec 24, 2026",
    readTime: "2 min",
    title: "Placeholder post — testing the desk",
    excerpt: "A temporary post so you can test reading, scrolling, reactions, and sharing before connecting your CMS.",
    body: [
      "This is a placeholder article sitting here while the site is being set up. Once your CMS is connected, your real posts will replace this automatically.",
      "You can scroll down inside this sheet, try the A- / A+ text size controls up top, test the reaction buttons below, or click Share to preview the postcard and Instagram Story card.",
      "> Swap this out whenever you write your first real post.",
      "Everything else—the categories, empty states in each room, and the visitor counter in the footer—is ready to go."
    ]
  }
];
