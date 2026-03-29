"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";

const API = process.env.NEXT_PUBLIC_API_URL || "http://localhost:8000";

export default function AddEmployeePage() {
  const router = useRouter();
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [department, setDepartment] = useState("");
  const [designation, setDesignation] = useState("");
  const [phone, setPhone] = useState("");
  const [joiningDate, setJoiningDate] = useState("");

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim() || !email.trim()) return;

    setSaving(true);
    setError("");

    try {
      const res = await fetch(`${API}/api/employees`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: name.trim(),
          email: email.trim(),
          department: department.trim() || "General",
          role: designation.trim() || "Employee",
          phone: phone.trim() || null,
          joiningDate: joiningDate || null,
        }),
      });

      if (res.ok) {
        router.push("/employees");
      } else {
        const data = await res.json();
        setError(data.detail || "Failed to add employee.");
      }
    } catch (err) {
      console.error("Add employee failed:", err);
      setError("Network error. Please try again.");
    } finally {
      setSaving(false);
    }
  };

  return (
    <div style={{ padding: "32px 40px", maxWidth: 700, margin: "0 auto" }}>
      <div style={{ marginBottom: 32 }}>
        <h1 style={{
          fontSize: "1.6rem", fontWeight: 900, letterSpacing: "-0.03em",
          background: "linear-gradient(135deg, var(--text-bright), var(--accent))",
          WebkitBackgroundClip: "text", WebkitTextFillColor: "transparent",
          backgroundClip: "text", marginBottom: 6,
        }}>
          Add New Employee
        </h1>
        <p style={{ color: "var(--text-secondary)", fontSize: "0.88rem" }}>
          Register a new employee in the system. They will appear in the directory with PENDING status.
        </p>
      </div>

      {error && (
        <div className="slide-in" style={{
          background: "rgba(239,68,68,0.08)", border: "1px solid rgba(239,68,68,0.25)",
          borderRadius: "var(--radius-md)", padding: "12px 18px", marginBottom: 20,
          color: "var(--danger)", fontSize: "0.85rem", fontWeight: 600,
        }}>
          ❌ {error}
        </div>
      )}

      <form onSubmit={handleSubmit}>
        <div className="panel" style={{ padding: 28 }}>
          <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 20, marginBottom: 20 }}>
            <div>
              <label style={labelStyle}>Full Name <span style={{ color: "var(--danger)" }}>*</span></label>
              <input className="input-field" value={name} onChange={e => setName(e.target.value)} placeholder="e.g. Priya Sharma" required />
            </div>
            <div>
              <label style={labelStyle}>Email Address <span style={{ color: "var(--danger)" }}>*</span></label>
              <input className="input-field" type="email" value={email} onChange={e => setEmail(e.target.value)} placeholder="priya.sharma@company.com" required />
            </div>
            <div>
              <label style={labelStyle}>Department</label>
              <input className="input-field" value={department} onChange={e => setDepartment(e.target.value)} placeholder="e.g. Engineering" />
            </div>
            <div>
              <label style={labelStyle}>Designation / Role</label>
              <input className="input-field" value={designation} onChange={e => setDesignation(e.target.value)} placeholder="e.g. Software Engineer" />
            </div>
            <div>
              <label style={labelStyle}>Phone Number</label>
              <input className="input-field" type="tel" value={phone} onChange={e => setPhone(e.target.value)} placeholder="+91 98765 43210" />
            </div>
            <div>
              <label style={labelStyle}>Joining Date</label>
              <input className="input-field" type="date" value={joiningDate} onChange={e => setJoiningDate(e.target.value)} style={{ colorScheme: "dark" }} />
            </div>
          </div>

          <div style={{ display: "flex", gap: 12, paddingTop: 8 }}>
            <button type="submit" className="btn-primary" disabled={saving || !name.trim() || !email.trim()} style={{ minWidth: 180, padding: "12px 24px", fontSize: "0.88rem" }}>
              {saving ? <><div className="spinner" /> Saving...</> : "➕ Add Employee"}
            </button>
            <button type="button" className="btn-secondary" onClick={() => router.push("/employees")} style={{ padding: "12px 24px", fontSize: "0.88rem" }}>
              Cancel
            </button>
          </div>
        </div>
      </form>
    </div>
  );
}

const labelStyle: React.CSSProperties = {
  display: "block", fontSize: "0.72rem", fontWeight: 700, textTransform: "uppercase",
  letterSpacing: "0.08em", color: "var(--text-muted)", marginBottom: 6,
};
