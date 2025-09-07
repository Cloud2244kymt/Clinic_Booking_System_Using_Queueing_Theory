import React, { useState, useEffect } from "react";
import {
  BrowserRouter as Router,
  Routes,
  Route,
  Link,
  useNavigate,
  /* useLocation ,*/
  Navigate,
} from "react-router-dom";

import PatientForm from "./components/PatientForm.jsx";
import DoctorView from "./components/DoctorView.jsx";
import DashboardGate from "./components/DashboardGate.jsx";

/* ---------------- Nav (top bar → floating sidebar) ---------------- */
function Nav() {
  const [open, setOpen] = useState(false);
  const navigate = useNavigate();

  return (
    <>
      <nav className="nav-sidebar">
        <button
          type="button"
          className={`btn ${
            location.pathname === "/patient" ? "is-active" : ""
          }`}
          onClick={() => navigate("/patient")}
        >
          Patient Booking
        </button>
        <button type="button" className="btn" onClick={() => setOpen(true)}>
          Doctor Dashboard
        </button>
      </nav>

      <DashboardGate
        open={open}
        onClose={() => setOpen(false)}
        onSuccess={() => {
          sessionStorage.setItem("doctor_ok", "1");
          setOpen(false);
          navigate("/doctor");
        }}
      />
    </>
  );
}

/* -------- Allow /doctor only if the session flag was set via the button -------- */
function DoctorRoute() {
  const [allowed, setAllowed] = useState(null); // null = checking
  const navigate = useNavigate();

  useEffect(() => {
    const ok = sessionStorage.getItem("doctor_ok") === "1";
    setAllowed(ok);
    if (!ok) {
      // If they try to hit /doctor directly, just send them to booking—no password popup here.
      navigate("/patient", { replace: true });
    }
  }, [navigate]);

  // prevent any flash while checking
  if (allowed === null) return null;
  return allowed ? <DoctorView /> : null;
}

/* ---------------------------- App ---------------------------- */
export default function App() {
  return (
    <Router>
      <div className="app-shell">
        {/* Left rail (sidebar) */}
        <aside className="rail">
          <nav className="rail-card">
            <button
              type="button"
              className="btn"
              onClick={() =>
                window.location.pathname !== "/patient" &&
                (window.location.href = "/patient")
              }
            >
              Patient Booking
            </button>
            <button
              type="button"
              className="btn"
              onClick={() => {
                // open the gate if not unlocked yet
                if (sessionStorage.getItem("doctor_ok") !== "1") {
                  const evt = new CustomEvent("openDashboardGate");
                  window.dispatchEvent(evt);
                } else {
                  window.location.href = "/doctor";
                }
              }}
            >
              Doctor Dashboard
            </button>
          </nav>
        </aside>

        {/* Right content */}
        <main className="content">
          <NavGateBridge /> {/* gate listener */}
          <Routes>
            <Route path="/patient" element={<PatientForm />} />
            <Route path="/doctor" element={<DoctorRoute />} />
            <Route path="/" element={<Navigate to="/patient" replace />} />
            <Route path="*" element={<Navigate to="/patient" replace />} />
          </Routes>
        </main>
      </div>
    </Router>
  );
}

/* Small helper to open DashboardGate from the rail button */
function NavGateBridge() {
  const [open, setOpen] = React.useState(false);
  const navigate = useNavigate();

  React.useEffect(() => {
    const onOpen = () => setOpen(true);
    window.addEventListener("openDashboardGate", onOpen);
    return () => window.removeEventListener("openDashboardGate", onOpen);
  }, []);

  return (
    <DashboardGate
      open={open}
      onClose={() => setOpen(false)}
      onSuccess={() => {
        sessionStorage.setItem("doctor_ok", "1");
        setOpen(false);
        navigate("/doctor");
      }}
    />
  );
}

/* --- Styles for Nav --- */
/* --- Styles for Nav (sidebar stack) --- 
const navStyles = {
  wrap: {
    position: "fixed",
    left: 16,
    top: 80,
    zIndex: 30,
    display: "flex",
    flexDirection: "column",
    gap: 12,
    padding: 0,
    background: "transparent",
    border: "none",
  },
};*/
