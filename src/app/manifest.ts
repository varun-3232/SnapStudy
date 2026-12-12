import type { MetadataRoute } from "next";

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "SnapStudy — Shared Study Brain",
    short_name: "SnapStudy",
    description:
      "AI study companion for your class: digitized handwritten notes, auto-sorted PYQs, and grounded exam prep.",
    start_url: "/",
    display: "standalone",
    background_color: "#faf9f5",
    theme_color: "#c96442",
    icons: [
      {
        src: "/icons/icon-192.png",
        sizes: "192x192",
        type: "image/png",
      },
      {
        src: "/icons/icon-512.png",
        sizes: "512x512",
        type: "image/png",
        purpose: "any",
      },
      {
        src: "/icons/icon-512.png",
        sizes: "512x512",
        type: "image/png",
        purpose: "maskable",
      },
    ],
  };
}
