import { useState } from "react";
import { api } from "../lib/api";

export default function JobForm({ onCreated }) {
  const [name, setName] = useState("");
  const [sec, setSec] = useState(0);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");

  async function submit(e) {
    e.preventDefault();
    setBusy(true);
    setErr("");
    try {
      const job = await api("/jobs", {
        method: "POST",
        body: JSON.stringify({ name, run_after_seconds: Number(sec) }),
      });
      setName("");
      setSec(0);
      onCreated?.(job);
    } catch (ex) {
      setErr(ex.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={submit} style={{ display: "grid", gap: 8, maxWidth: 420 }}>
      <label>
        <div>Job name</div>
        <input
          value={name}
          onChange={(e) => setName(e.target.value)}
          required
          placeholder="e.g., Send report"
          style={{ width: "100%", padding: 8 }}
        />
      </label>
      <label>
        <div>Run after (seconds)</div>
        <input
          type="number"
          min="0"
          value={sec}
          onChange={(e) => setSec(e.target.value)}
          style={{ width: "100%", padding: 8 }}
        />
      </label>
      <button disabled={busy} style={{ padding: "8px 12px" }}>
        {busy ? "Creating..." : "Create Job"}
      </button>
      {err && <div style={{ color: "crimson" }}>Error: {err}</div>}
    </form>
  );
}
