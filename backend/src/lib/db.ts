import "dotenv/config";
import pg from "pg";

const { Pool } = pg;

function connectionStringWithoutSslMode(raw: string): string {
  try {
    const url = new URL(raw);
    url.searchParams.delete("sslmode");
    // Drop empty search so we don't leave a trailing "?"
    const qs = url.searchParams.toString();
    url.search = qs ? `?${qs}` : "";
    return url.toString();
  } catch {
    // Fall back to a simple strip if URL parsing fails
    return raw
      .replace(/([?&])sslmode=[^&]*/gi, "$1")
      .replace(/[?&]$/, "")
      .replace(/\?&/, "?");
  }
}

const rawUrl = process.env.DATABASE_URL;
if (!rawUrl) {
  throw new Error(
    "DATABASE_URL is not set. Add it to backend/.env (see .env.example).",
  );
}

export const pool = new Pool({
  connectionString: connectionStringWithoutSslMode(rawUrl),
  ssl: { rejectUnauthorized: false },
});
