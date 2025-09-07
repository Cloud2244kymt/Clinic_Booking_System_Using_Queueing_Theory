import { useEffect, useState, useMemo, useRef } from "react";
import React from "react";
const CLINIC_NAME = "Sunrise Dental Clinic";
const CLINIC_SLOGAN = "Care on time — no waiting.";
const API_BASE = import.meta.env.VITE_API_BASE || "http://127.0.0.1:8000";

// helper: local "YYYY-MM-DD"
//const todayLocal = new Date().toLocaleDateString("en-CA"); // e.g., 2025-09-07

// state
//const [date, setDate] = useState(todayLocal);

// ---- session window helpers ----
const SESSION_WINDOWS = {
  AM: { start: "07:00", end: "11:00", label: "AM 7:00–11:00" },
  PM: { start: "16:00", end: "20:00", label: "PM 4:00–8:00" },
};
function isSessionPast(dateStr, sessionKey) {
  const win = SESSION_WINDOWS[sessionKey];
  if (!win) return false;

  // Only check for today
  const todayStr = new Date().toLocaleDateString("en-CA");
  if (dateStr !== todayStr) return false;

  const now = new Date();
  const end = new Date(`${dateStr}T${win.end}`);
  return now > end; // disable if current time > session end
}

function toHM(d) {
  const h = String(d.getHours()).padStart(2, "0");
  const m = String(d.getMinutes()).padStart(2, "0");
  return `${h}:${m}`;
}
function addMin(dateObj, min) {
  return new Date(dateObj.getTime() + min * 60000);
}
function isoFromDateTime(dateStr, hm) {
  return `${dateStr}T${hm}:00`;
}
function escapeHTML(s) {
  return String(s)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;");
}
// "2025-09-07 16:20" -> Date (local)
/*function parseLocalDateTime(yyyy_mm_dd_hhmm) {
  const [d, t] = yyyy_mm_dd_hhmm.split(" ");
  return new Date(`${d}T${t}`);
}

// Build session start Date (local) for a given booking date
function getSessionStartLocal(dateStr, session) {
  const startTime = session === "AM" ? "07:00" : "16:00";
  return new Date(`${dateStr}T${startTime}`);
}

function minutesBetween(later, earlier) {
  return Math.max(0, Math.round((later - earlier) / 60000));
}
*/
export default function PatientForm() {
  // ---------------- state ----------------
  const [services, setServices] = useState([]);
  const [form, setForm] = useState({
    full_name: "",
    phone: "",
    patient_type: "new", // "new" | "returning"
    service_code: "CONSULT", // locked to CONSULT for new
    date: new Date().toLocaleDateString("en-CA"), // YYYY-MM-DD
    session: "AM", // "AM" | "PM"
    notes: "",
    consent: false,
  });
  const [avail, setAvail] = useState({
    AM: null,
    PM: null,
    loading: false,
    error: "",
  });
  const [confirmHTML, setConfirmHTML] = useState("");
  const [posting, setPosting] = useState(false);
  const [prebook, setPrebook] = useState(null); // snapshot of session next slot before booking
  /*const waitFromSessionStart = useMemo(() => {
    if (!confirm?.arrival_time_local || !form?.date || !form?.session)
      return null;
    const arrival = parseLocalDateTime(confirm.arrival_time_local); // "YYYY-MM-DD HH:MM"
    const sessionStart = getSessionStartLocal(form.date, form.session); // 07:00 or 16:00
    return minutesBetween(arrival, sessionStart);
  }, [confirm?.arrival_time_local, form?.date, form?.session]);
*/
  // ---------------- derived values ----------------
  const effectiveServiceCode = useMemo(
    () => (form.patient_type === "new" ? "CONSULT" : form.service_code),
    [form.patient_type, form.service_code]
  );

  const selectedService = useMemo(() => {
    const s = (Array.isArray(services) ? services : []).find(
      (x) => x.code === effectiveServiceCode
    );
    return s || { code: "CONSULT", name: "Discuss with Dentist", minutes: 20 };
  }, [services, effectiveServiceCode]);

  const serviceMinutes = selectedService.minutes ?? 20;

  // ------------- date limits -------------
  const todayLocal = new Date().toLocaleDateString("en-CA"); // "YYYY-MM-DD"
  const minDateStr = todayLocal;
  const maxDateStr = new Date(
    Date.now() + 13 * 24 * 60 * 60 * 1000
  ).toLocaleDateString("en-CA");

  // ---------------- handlers ----------------
  function update(e) {
    setForm((prev) => ({ ...prev, [e.target.name]: e.target.value }));
  }

  function setPatientType(kind) {
    setForm((f) => ({
      ...f,
      patient_type: kind,
      service_code: kind === "new" ? "CONSULT" : services[0]?.code || "",
    }));
  }

  // ---------------- effects ----------------
  // Load services once
  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const r = await fetch(`${API_BASE}/services`);
        if (!r.ok) throw new Error(`services ${r.status}`);
        const data = await r.json();
        if (cancelled) return;
        if (!Array.isArray(data)) throw new Error("services payload not array");
        setServices(data);
        setForm((f) => ({
          ...f,
          service_code:
            f.patient_type === "new" ? "CONSULT" : data[0]?.code || "CONSULT",
        }));
      } catch (err) {
        if (cancelled) return;
        console.warn("services fetch failed, using fallback:", err);
        const fallback = [
          { code: "CONSULT", name: "Discuss with Dentist", minutes: 20 },
        ];
        setServices(fallback);
        setForm((f) => ({ ...f, service_code: "CONSULT" }));
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  // Keep a ref of `confirmHTML` so we can skip availability fetch while showing confirmation
  const confirmRef = useRef("");
  useEffect(() => {
    confirmRef.current = confirmHTML;
  }, [confirmHTML]);

  // Load availability when date / patient type / service changes
  useEffect(() => {
    if (confirmRef.current) return; // don’t refetch while showing confirmation
    (async () => {
      setAvail((a) => ({ ...a, loading: true, error: "" }));
      try {
        const svc =
          form.patient_type === "new"
            ? "CONSULT"
            : form.service_code || "CONSULT";
        const url = `${API_BASE}/sessions?date=${encodeURIComponent(
          form.date
        )}&service_code=${encodeURIComponent(svc)}`;
        const r = await fetch(url);
        if (!r.ok) {
          // show FastAPI's real message (e.g., "Cannot book a past date.")
          let msg = `HTTP ${r.status}`;
          try {
            const j = await r.json();
            if (j?.detail) msg = j.detail;
          } catch {
            /* ignore JSON parse errors */
          }
          throw new Error(msg);
        }
        const data = await r.json();
        setAvail({ AM: data.AM, PM: data.PM, loading: false, error: "" });
      } catch (err) {
        console.error("availability fetch failed:", err);
        setAvail({
          AM: null,
          PM: null,
          loading: false,
          error: err?.message || "Failed to load availability",
        });
      }
    })();
  }, [form.date, form.patient_type, form.service_code]);

  // Snapshot the chosen session’s next slot (for ETA if backend doesn’t return one)
  useEffect(() => {
    const s = form.session;
    const next =
      s === "AM"
        ? avail.AM?.next_available_local
        : avail.PM?.next_available_local;
    if (next) setPrebook({ session: s, next_local: next });
  }, [
    avail.AM?.next_available_local,
    avail.PM?.next_available_local,
    form.session,
  ]);

  const amLeft = useMemo(() => {
    const rem = avail.AM?.remaining_minutes ?? 0;
    return Math.max(0, Math.floor(rem / serviceMinutes));
  }, [avail.AM, serviceMinutes]);

  const pmLeft = useMemo(() => {
    const rem = avail.PM?.remaining_minutes ?? 0;
    return Math.max(0, Math.floor(rem / serviceMinutes));
  }, [avail.PM, serviceMinutes]);
  const amDisabled = avail.loading || posting || isSessionPast(form.date, "AM");
  const pmDisabled = avail.loading || posting || isSessionPast(form.date, "PM");

  // Can submit?
  const canSubmit = useMemo(() => {
    const fieldsOK =
      form.full_name.trim().length >= 2 &&
      form.phone.trim().length >= 6 &&
      form.date &&
      (form.patient_type === "new" || !!form.service_code);
    const capacityOK = form.session === "AM" ? amLeft > 0 : pmLeft > 0;
    return fieldsOK && form.consent && !avail.loading && capacityOK && !posting;
  }, [
    form.full_name,
    form.phone,
    form.date,
    form.patient_type,
    form.service_code,
    form.consent,
    form.session,
    amLeft,
    pmLeft,
    avail.loading,
    posting,
  ]);

  // ---------------- visuals helpers ----------------
  const badgeClass = (n) =>
    n <= 0 ? "badge none" : n <= 2 ? "badge low" : "badge";
  const badgeText = (n) =>
    n <= 0 ? "No booking" : n === 1 ? "1 left" : `${n} left`;
  function KPIline(mm1) {
    if (!mm1) return null;
    const wqMin = Math.max(0, Math.round((mm1.Wq_hours_est || 0) * 60));
    const rho = Math.min(
      100,
      Math.round(((mm1.lambda_per_hr_est || 0) / (mm1.mu_per_hr || 1)) * 100)
    );
    return (
      <span className="kpi">
        Utilization ~{rho}% • Wait ~{wqMin} min
      </span>
    );
  }

  // ---------------- submit ----------------
  async function submit(e) {
    e?.preventDefault?.();
    if (!canSubmit) return;

    const payload = {
      date: form.date,
      session: form.session,
      patient_type: form.patient_type,
      service_code: effectiveServiceCode || null,
      full_name: form.full_name,
      phone: form.phone,
      notes: form.notes || "",
    };

    try {
      setPosting(true);
      const r = await fetch(`${API_BASE}/bookings`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });

      if (!r.ok) {
        let msg = "Booking failed.";
        try {
          const j = await r.json();
          msg = j?.detail || msg;
        } catch (err) {
          console.warn("Could not parse error JSON:", err);
        }
        console.error("Booking error:", r.status, msg);
        alert(msg);
        return;
      }

      const data = await r.json();
      console.log("Booking confirmed:", data);

      // Prefer ETA from backend; else use snapshot from prebook
      const svc = selectedService;
      let etaLocalStr = data?.eta_local || prebook?.next_local || null;

      let startDT = etaLocalStr ? new Date(etaLocalStr) : null;
      let endDT = startDT ? addMin(startDT, svc.minutes ?? 20) : null;
      // minutes from session start (07:00/16:00) to estimated start
      let waitFromSessionStartMin = null;
      try {
        if (startDT) {
          const win = SESSION_WINDOWS[form.session]; // { start: "07:00" | "16:00" }
          const sessionStart = new Date(isoFromDateTime(form.date, win.start));
          waitFromSessionStartMin = Math.max(
            0,
            Math.round((startDT - sessionStart) / 60000)
          );
        }
      } catch (err) {
        console.warn("wait-from-session-start calc failed:", err);
      }

      // People ahead approximation (from session start to ETA divided by slot length)
      let peopleAhead = null;
      try {
        const win = SESSION_WINDOWS[form.session];
        if (win && startDT) {
          const sessionStart = new Date(isoFromDateTime(form.date, win.start));
          const diffMin = Math.max(
            0,
            Math.round((startDT - sessionStart) / 60000)
          );
          peopleAhead = Math.floor(diffMin / (svc.minutes ?? 20));
        }
      } catch (err) {
        console.warn("Ahead calc failed:", err);
      }

      const arriveFrom = startDT ? toHM(addMin(startDT, -5)) : null;
      const arriveAt = startDT ? toHM(startDT) : null;

      /*let waitMinFromNow = null;
      try {
        if (startDT)
          waitMinFromNow = Math.max(
            0,
            Math.round((startDT - new Date()) / 60000)
          );
      } catch (err) {
        console.warn("Wait-from-now calc failed:", err);
      }
*/
      const html = `
        <div class="confirmWrap">
          <h3>Thanks, ${escapeHTML(form.full_name)} !</h3>
          <p>Your booking has been confirmed.</p>

          <ul class="confirmList">
            <li><strong>Date</strong>: ${escapeHTML(form.date)}</li>
            <li><strong>Session</strong>: ${escapeHTML(form.session)}</li>
            <li><strong>Service</strong>: ${escapeHTML(svc.name)} (${
        svc.minutes
      } min)</li>
            <li><strong>Phone</strong>: ${escapeHTML(form.phone)}</li>
            ${
              startDT
                ? `<li><strong>Estimated start</strong>: ${toHM(startDT)}</li>
                   <li><strong>Estimated finish</strong>: ${toHM(endDT)}</li>`
                : ""
            }
            ${
              peopleAhead !== null
                ? `<li><strong>People ahead (approx.)</strong>: ${peopleAhead}</li>`
                : ""
            }
          </ul>

          ${
            startDT
              ? `<p><strong>When to come:</strong> Please arrive between <strong>${arriveFrom}</strong> and <strong>${arriveAt}</strong>.</p>`
              : `<p>Please arrive 5 minutes early.</p>`
          }
           ${
             waitFromSessionStartMin !== null
               ? `<p class="muted"><em>Queue insight</em>: Expected wait from session start ~ <strong>${waitFromSessionStartMin}</strong> min.</p>`
               : ""
           }


          ${
            data?.ticket
              ? `<p><strong>Ticket</strong>: ${escapeHTML(
                  String(data.ticket)
                )}</p>`
              : ""
          }
          <p>We’ll see you at ${CLINIC_NAME}.</p>
        </div>
      `;
      setConfirmHTML(html);

      // Reset some fields for next booking
      setForm((f) => ({
        ...f,
        full_name: "",
        phone: "",
        notes: "",
        consent: false,
      }));
    } catch (err) {
      console.error("Network error while booking:", err);
      alert("Network error—please try again.");
    } finally {
      setPosting(false);
    }
  }

  // ---------------- confirmation view ----------------
  if (confirmHTML) {
    return (
      <div className="shell">
        <section className="leftPanel">
          <div className="leftInner">
            <h2 className="leftTitle">Booking confirmed</h2>
            <p className="leftSub">{CLINIC_NAME}</p>
          </div>
          <img className="docImg" src="/images/doctor.png" alt="Dentist" />
        </section>
        <section className="rightPanel">
          <div className="cardLarge">
            <div
              className="confirm"
              dangerouslySetInnerHTML={{ __html: confirmHTML }}
            />
            <button
              className="btn"
              style={{ marginTop: 16 }}
              onClick={() => setConfirmHTML("")}
            >
              Make another booking
            </button>
          </div>
        </section>
      </div>
    );
  }

  // ---------------- form view ----------------
  return (
    <div className="shell">
      <section className="leftPanel">
        <div className="leftInner">
          <h2 className="leftTitle">{CLINIC_NAME}</h2>
          <p className="leftSub">{CLINIC_SLOGAN}</p>
        </div>
        <img className="docImg" src="/images/doctor.png" alt="Dentist" />
      </section>

      <section className="rightPanel">
        <form className="cardLarge" onSubmit={submit}>
          {/* scrollable content */}
          <div className="formContent">
            <div className="segment full" role="tablist" aria-label="Session">
              {/* AM button */}
              <button
                type="button"
                role="tab"
                className={`segBtn ${form.session === "AM" ? "active" : ""}`}
                aria-selected={form.session === "AM"}
                onClick={() => setForm((f) => ({ ...f, session: "AM" }))}
                disabled={amDisabled}
              >
                <span>AM 7:00–11:00</span>
                <span className={badgeClass(amLeft)}>{badgeText(amLeft)}</span>
                {avail.AM?.next_available_local && (
                  <div className="kpiWrap">
                    <small>
                      Next slot: {avail.AM.next_available_local.slice(11, 16)}
                    </small>
                  </div>
                )}
                {avail.AM?.mm1 && (
                  <div className="kpiWrap">{KPIline(avail.AM.mm1)}</div>
                )}
              </button>

              {/* PM button */}
              <button
                type="button"
                role="tab"
                className={`segBtn ${form.session === "PM" ? "active" : ""}`}
                aria-selected={form.session === "PM"}
                onClick={() => setForm((f) => ({ ...f, session: "PM" }))}
                disabled={pmDisabled}
              >
                <span>PM 4:00–8:00</span>
                <span className={badgeClass(pmLeft)}>{badgeText(pmLeft)}</span>
                {avail.PM?.next_available_local && (
                  <div className="kpiWrap">
                    <small>
                      Next slot: {avail.PM.next_available_local.slice(11, 16)}
                    </small>
                  </div>
                )}
                {avail.PM?.mm1 && (
                  <div className="kpiWrap">{KPIline(avail.PM.mm1)}</div>
                )}
              </button>
            </div>

            <div className="helper">
              {avail.loading
                ? "Checking availability…"
                : avail.error || "Pick a session then fill the form."}
            </div>

            <h3 className="formTitle">Patient</h3>
            <div className="grid">
              {/* patient type */}
              <div className="full">
                <div className="label">Patient Type *</div>
                <div className="row">
                  <label className="radio">
                    <input
                      type="radio"
                      name="patient_type"
                      checked={form.patient_type === "new"}
                      onChange={() => setPatientType("new")}
                      disabled={posting}
                    />
                    <span>New — Discuss with dentist</span>
                  </label>
                  <label className="radio">
                    <input
                      type="radio"
                      name="patient_type"
                      checked={form.patient_type === "returning"}
                      onChange={() => setPatientType("returning")}
                      disabled={posting}
                    />
                    <span>Returning — Choose a service</span>
                  </label>
                </div>
              </div>

              {/* service */}
              {form.patient_type === "returning" ? (
                <div className="full">
                  <div className="label">Service *</div>
                  <select
                    className="select"
                    name="service_code"
                    value={form.service_code}
                    onChange={update}
                    required
                    disabled={posting}
                  >
                    {services.map((s) => (
                      <option key={s.code} value={s.code}>
                        {s.name} ({s.minutes} min)
                      </option>
                    ))}
                  </select>
                </div>
              ) : (
                <div className="full">
                  <div className="label">Service</div>
                  <div className="fakeInput">
                    {selectedService.name} ({selectedService.minutes} min)
                  </div>
                </div>
              )}

              {/* name / phone / date / notes */}
              <div>
                <div className="label">Full Name *</div>
                <input
                  className="input"
                  name="full_name"
                  required
                  value={form.full_name}
                  onChange={update}
                  placeholder="e.g., Aye Aye"
                  disabled={posting}
                />
              </div>

              <div>
                <div className="label">Phone Number *</div>
                <input
                  className="input"
                  name="phone"
                  required
                  value={form.phone}
                  onChange={update}
                  placeholder="09…"
                  disabled={posting}
                />
              </div>

              <div>
                <div className="label">Date *</div>
                <input
                  className="input"
                  type="date"
                  name="date"
                  min={minDateStr}
                  max={maxDateStr}
                  required
                  value={form.date}
                  onChange={update}
                  disabled={posting}
                />
              </div>

              <div className="full">
                <div className="label">Symptoms / Notes</div>
                <textarea
                  className="textarea"
                  name="notes"
                  value={form.notes}
                  onChange={update}
                  placeholder="Optional: brief notes"
                  disabled={posting}
                />
              </div>
            </div>
          </div>

          {/* sticky action bar at the bottom */}
          <div className="actionsBar">
            <label className="consent">
              <input
                type="checkbox"
                name="consent"
                checked={form.consent}
                onChange={update}
                disabled={posting}
                style={{ marginTop: 4 }}
              />
              <span className="helper">
                I consent to the clinic using this information to schedule my
                visit.
              </span>
            </label>

            <button className="btn" type="submit" disabled={!canSubmit}>
              {posting
                ? "Booking…"
                : avail.loading
                ? "Checking…"
                : `Book (${serviceMinutes} min)`}
            </button>
          </div>
        </form>
      </section>
    </div>
  );
}
