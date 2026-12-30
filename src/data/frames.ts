export interface StaticFrame {
  id: string;
  title: string;
  imageUrl: string;
  date: string;
  width: number;
  height: number;
}

export const STATIC_FRAMES: StaticFrame[] = [
  {
    id: "static-cat-sketch",
    title: "Cat sketch",
    imageUrl: "/frames/cat-sketch.jpg",
    date: "Dec 30, 2026",
    width: 1600,
    height: 2200
  }
];
