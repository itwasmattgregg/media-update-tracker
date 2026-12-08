import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Native addon used by the Drizzle SQLite client.
  serverExternalPackages: ["better-sqlite3"],
};

export default nextConfig;
