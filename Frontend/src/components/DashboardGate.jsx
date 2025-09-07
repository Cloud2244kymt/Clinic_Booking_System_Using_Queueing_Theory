// Frontend/src/components/DashboardGate.jsx
import { useState, useEffect } from "react";

export default function DashboardGate({ open, onClose, onSuccess }) {
  // Hooks must be called unconditionally
  const [pw, setPw] = useState("");
  const expected = import.meta.env.VITE_DASHBOARD_PASS || "dentist123";

  // Reset the input whenever the modal closes
  useEffect(() => {
    if (!open) setPw("");
  }, [open]);

  // Only render the modal UI when open
  if (!open) return null;

  function submit(e) {
    e.preventDefault();
    if (pw === expected) onSuccess();
    else alert("Wrong password");
  }

  return (
    <div style={styles.backdrop} onClick={onClose}>
      <div style={styles.modal} onClick={(e) => e.stopPropagation()}>
        <h3>Enter Doctor Dashboard Password</h3>
        <form onSubmit={submit}>
          <input
            type="password"
            className="input"
            value={pw}
            onChange={(e) => setPw(e.target.value)}
            placeholder="Password"
            autoFocus
          />
          <div
            style={{
              display: "flex",
              gap: 8,
              marginTop: 12,
              justifyContent: "flex-end",
            }}
          >
            <button type="button" className="btn" onClick={onClose}>
              Cancel
            </button>
            <button type="submit" className="btn">
              Enter
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

const styles = {
  backdrop: {
    position: "fixed",
    inset: 0,
    background: "rgba(0,0,0,.35)",
    display: "flex",
    alignItems: "center",
    justifyContent: "center",
    zIndex: 50,
  },
  modal: {
    background: "#fff",
    borderRadius: 14,
    padding: 16,
    width: 340,
    boxShadow: "0 12px 40px rgba(0,0,0,.2)",
  },
};
