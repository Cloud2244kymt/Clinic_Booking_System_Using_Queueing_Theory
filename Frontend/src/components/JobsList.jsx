import { api } from "../lib/api";

export default function JobsList({ jobs, setJobs }) {
  async function runNow(id) {
    const j = await api(`/jobs/${id}/run-now`, { method: "POST" });
    setJobs((list) => list.map((x) => (x.id === id ? j : x)));
  }
  async function remove(id) {
    await api(`/jobs/${id}`, { method: "DELETE" });
    setJobs((list) => list.filter((x) => x.id !== id));
  }

  return (
    <div style={{ marginTop: 16 }}>
      <h3>Jobs</h3>
      {jobs.length === 0 ? (
        <p>No jobs yet.</p>
      ) : (
        <table style={{ borderCollapse: "collapse", width: "100%" }}>
          <thead>
            <tr>
              <th style={{ textAlign: "left", padding: 8 }}>Name</th>
              <th style={{ textAlign: "left", padding: 8 }}>Status</th>
              <th style={{ textAlign: "left", padding: 8 }}>Scheduled (UTC)</th>
              <th style={{ padding: 8 }}>Actions</th>
            </tr>
          </thead>
          <tbody>
            {jobs.map((j) => (
              <tr key={j.id} style={{ borderTop: "1px solid #eee" }}>
                <td style={{ padding: 8 }}>{j.name}</td>
                <td style={{ padding: 8 }}>{j.status}</td>
                <td style={{ padding: 8 }}>
                  {new Date(j.scheduled_at).toLocaleString()}
                </td>
                <td style={{ padding: 8, display: "flex", gap: 8 }}>
                  <button onClick={() => runNow(j.id)}>Run now</button>
                  <button onClick={() => remove(j.id)}>Delete</button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </div>
  );
}
