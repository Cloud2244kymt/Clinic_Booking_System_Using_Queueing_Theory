const BASE = import.meta.env.VITE_API_URL || "http://127.0.0.1:8000";

export async function api(path, opts = {}) {
  const url = path.startsWith("/") ? BASE + path : `${BASE}/${path}`;
  const res = await fetch(url, {
    headers: { "Content-Type": "application/json", ...(opts.headers || {}) },
    ...opts,
  });
  const ct = res.headers.get("content-type") || "";
  const data = ct.includes("application/json")
    ? await res.json()
    : await res.text();
  if (!res.ok)
    throw new Error(
      typeof data === "string" ? data : data.detail || "Request failed"
    );
  return data;
}
