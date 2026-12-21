import type { MetadataRoute } from "next";

// Lets drivers add "IFL Driver" to their phone's home screen; it opens full-screen on the loads page.
export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "IFL Driver – I Freight Logistics",
    short_name: "IFL Driver",
    start_url: "/driver",
    scope: "/",
    display: "standalone",
    background_color: "#f1f5f9",
    theme_color: "#0b2545",
    icons: [{ src: "/icon.png", sizes: "512x512", type: "image/png", purpose: "any" }],
  };
}
