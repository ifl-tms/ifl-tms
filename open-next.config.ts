import { defineCloudflareConfig } from "@opennextjs/cloudflare";

// Every page shows live data and renders on request, so no shared page cache is needed.
export default defineCloudflareConfig({});
