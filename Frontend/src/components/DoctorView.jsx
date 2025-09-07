import React, { useEffect, useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";

import "./DoctorView.css";

const API = "http://127.0.0.1:8000/bookings";

function buildUrl(base, params) {
  const qs = new URLSearchParams();
  Object.entries(params).forEach(([k, v]) => {
    if (v) qs.set(k, v);
  });
  const s = qs.toString();
  return s ? `${base}?${s}` : base;
}

export default function DoctorView() {
  const navigate = useNavigate();
  useEffect(() => {
    if (sessionStorage.getItem("doctor_ok") !== "1") navigate("/patient");
  }, [navigate]);
  const [bookings, setBookings] = useState([]);
  const [loading, setLoading] = useState(true);
  const [date, setDate] = useState(""); // YYYY-MM-DD
  const [session, setSession] = useState(""); // AM | PM | ""
  const [q, setQ] = useState(""); // search (name/phone/service)
  const [error, setError] = useState("");

  const fetchBookings = async (d = date, s = session) => {
    setLoading(true);
    setError("");
    try {
      const url = buildUrl(API, {
        date: d || undefined,
        session: s || undefined,
      });
      const res = await fetch(url);
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = await res.json();
      setBookings(Array.isArray(data) ? data : []);
    } catch (e) {
      console.error(e);
      setError("Failed to load bookings.");
      setBookings([]);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchBookings();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Client-side search filter (name, phone, service)
  const filtered = useMemo(() => {
    const needle = q.trim().toLowerCase();
    if (!needle) return bookings;
    return bookings.filter((b) => {
      return (
        (b.full_name || "").toLowerCase().includes(needle) ||
        (b.phone || "").toLowerCase().includes(needle) ||
        (b.service_name || "").toLowerCase().includes(needle)
      );
    });
  }, [bookings, q]);

  // Group by date (backend already sorts date/session/start_minute ascending)
  const grouped = useMemo(() => {
    const g = {};
    for (const b of filtered) {
      const key = b.date || "Unknown";
      if (!g[key]) g[key] = [];
      g[key].push(b);
    }
    // Ensure ascending dates in the render order
    const keys = Object.keys(g).sort((a, b) => a.localeCompare(b));
    return keys.map((k) => ({ date: k, items: g[k] }));
  }, [filtered]);

  const clearFilters = () => {
    setDate("");
    setSession("");
    setQ("");
    fetchBookings("", "");
  };

  const applyFilters = (e) => {
    e.preventDefault();
    fetchBookings(date, session);
  };

  return (
    <div className="dv-wrap">
      <header className="dv-header">
        <h2>Doctor Dashboard – Patient Bookings</h2>
        <form className="dv-filters" onSubmit={applyFilters}>
          <div className="dv-field">
            <label>Date</label>
            <input
              type="date"
              value={date}
              onChange={(e) => setDate(e.target.value)}
            />
          </div>
          <div className="dv-field">
            <label>Session</label>
            <select
              value={session}
              onChange={(e) => setSession(e.target.value)}
            >
              <option value="">All</option>
              <option value="AM">AM</option>
              <option value="PM">PM</option>
            </select>
          </div>
          <div className="dv-field dv-grow">
            <label>Search (name / phone / service)</label>
            <input
              type="text"
              placeholder="e.g., Khine, 09123456, Root Canal"
              value={q}
              onChange={(e) => setQ(e.target.value)}
            />
          </div>
          <div className="dv-actions">
            <button type="submit" className="btn btn--sm">
              Apply
            </button>
            <button
              type="button"
              className="btn btn--sm"
              onClick={clearFilters}
            >
              Clear
            </button>
            <button
              type="button"
              className="btn btn--sm"
              onClick={() => fetchBookings()}
            >
              Refresh
            </button>
          </div>
        </form>
      </header>

      {error && <div className="dv-alert">{error}</div>}
      {loading ? (
        <div className="dv-loading">Loading…</div>
      ) : grouped.length === 0 ? (
        <div className="dv-empty">No bookings found.</div>
      ) : (
        <section className="dv-content">
          {grouped.map(({ date, items }) => (
            <article key={date} className="dv-card">
              <div className="dv-datebar">{date}</div>
              <table className="dv-table">
                <thead>
                  <tr>
                    <th style={{ minWidth: 90 }}>Session</th>
                    <th style={{ minWidth: 150 }}>Arrival (local)</th>
                    <th style={{ minWidth: 160 }}>Name</th>
                    <th style={{ minWidth: 130 }}>Phone</th>
                    <th style={{ minWidth: 220 }}>Service</th>
                    <th style={{ minWidth: 110 }}>Duration</th>
                  </tr>
                </thead>
                <tbody>
                  {items.map((b, i) => (
                    <tr key={i}>
                      <td>
                        <span
                          className={`badge ${
                            b.session === "AM" ? "am" : "pm"
                          }`}
                        >
                          {b.session}
                        </span>
                      </td>
                      <td>{b.arrival_time_local || "-"}</td>
                      <td>{b.full_name || "-"}</td>
                      <td>{b.phone || "-"}</td>
                      <td>{b.service_name || "-"}</td>
                      <td>{b.duration_min ? `${b.duration_min} min` : "-"}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </article>
          ))}
        </section>
      )}
    </div>
  );
}
