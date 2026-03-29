"use client";

import { useState, useEffect } from "react";
import { useRouter } from "next/navigation";

const API = process.env.NEXT_PUBLIC_API_URL || "http://localhost:8000";

// ── Pre-built field templates ──
const FIELD_TEMPLATES = [
  { fieldName: "Phone Number", fieldKey: "phone_number", fieldType: "tel", isRequired: true, placeholder: "e.g. +91 98765 43210", options: [] },
  { fieldName: "Current Address", fieldKey: "current_address", fieldType: "textarea", isRequired: true, placeholder: "Full residential address", options: [] },
  { fieldName: "Emergency Contact Name", fieldKey: "emergency_contact_name", fieldType: "text", isRequired: true, placeholder: "e.g. John Doe", options: [] },
  { fieldName: "Emergency Contact Phone", fieldKey: "emergency_contact_phone", fieldType: "tel", isRequired: true, placeholder: "e.g. +91 98765 43210", options: [] },
  { fieldName: "Date of Birth", fieldKey: "date_of_birth", fieldType: "date", isRequired: true, placeholder: "", options: [] },
  { fieldName: "Bank Account Number", fieldKey: "bank_account_number", fieldType: "text", isRequired: false, placeholder: "e.g. 1234567890", options: [] },
  { fieldName: "IFSC Code", fieldKey: "ifsc_code", fieldType: "text", isRequired: false, placeholder: "e.g. SBIN0001234", options: [] },
  { fieldName: "Blood Group", fieldKey: "blood_group", fieldType: "select", isRequired: false, placeholder: "", options: ["A+", "A-", "B+", "B-", "O+", "O-", "AB+", "AB-"] },
  { fieldName: "T-Shirt Size", fieldKey: "tshirt_size", fieldType: "select", isRequired: false, placeholder: "", options: ["XS", "S", "M", "L", "XL", "XXL"] },
  { fieldName: "LinkedIn Profile", fieldKey: "linkedin_profile", fieldType: "text", isRequired: false, placeholder: "https://linkedin.com/in/...", options: [] },
  { fieldName: "Personal Email", fieldKey: "personal_email", fieldType: "email", isRequired: false, placeholder: "e.g. john@personal.com", options: [] },
  { fieldName: "Nationality", fieldKey: "nationality", fieldType: "text", isRequired: false, placeholder: "e.g. Indian", options: [] },
];

export default function ManagerDashboard() {
  const [activeTab, setActiveTab] = useState(0);

  return (
    <div style={{ padding: "32px 40px", maxWidth: 1200, margin: "0 auto" }}>
      <div style={{ marginBottom: 32 }}>
        <h1 style={{
          fontSize: "2rem", fontWeight: 900, letterSpacing: "-0.03em",
          background: "linear-gradient(135deg, var(--text-bright), var(--accent))",
          WebkitBackgroundClip: "text", WebkitTextFillColor: "transparent",
          backgroundClip: "text", marginBottom: 6,
        }}>
          Manager Dashboard
        </h1>
        <p style={{ color: "var(--text-secondary)", fontSize: "0.9rem" }}>
          Configure document-driven onboarding workflows and track employee submissions.
        </p>
      </div>

      <div style={{ display: "flex", gap: 16, borderBottom: "1px solid var(--border)", marginBottom: 24 }}>
        {["Create Config", "Saved Configs", "Active Onboardings"].map((tab, i) => (
          <button
            key={tab}
            onClick={() => setActiveTab(i)}
            style={{
              padding: "12px 24px",
              background: "transparent",
              border: "none",
              borderBottom: activeTab === i ? "2px solid var(--accent)" : "2px solid transparent",
              color: activeTab === i ? "var(--text-bright)" : "var(--text-secondary)",
              fontWeight: 600,
              cursor: "pointer",
              transition: "all 0.2s"
            }}
          >
            {tab}
          </button>
        ))}
      </div>

      <div>
        {activeTab === 0 && <CreateConfigTab />}
        {activeTab === 1 && <SavedConfigsTab onStartOnboarding={() => setActiveTab(2)} />}
        {activeTab === 2 && <ActiveOnboardingsTab />}
      </div>
    </div>
  );
}

function CreateConfigTab() {
  const [configName, setConfigName] = useState("");
  const [department, setDepartment] = useState("");
  const [newDoc, setNewDoc] = useState("");
  const [requiredDocuments, setRequiredDocuments] = useState<string[]>([]);
  const [requiredActions, setRequiredActions] = useState<any[]>([]);
  const [requiredFields, setRequiredFields] = useState<any[]>([]);
  const [approvalRequired, setApprovalRequired] = useState(false);
  const [escalationContact, setEscalationContact] = useState("");
  const [deadlineDays, setDeadlineDays] = useState(7);
  const [createdBy, setCreatedBy] = useState("");
  const [loading, setLoading] = useState(false);
  const [message, setMessage] = useState("");
  const [showTemplates, setShowTemplates] = useState(false);

  const addDoc = () => {
    if (newDoc.trim() && !requiredDocuments.includes(newDoc.trim())) {
      setRequiredDocuments([...requiredDocuments, newDoc.trim()]);
      setNewDoc("");
    }
  };

  const removeDoc = (doc: string) => {
    setRequiredDocuments(requiredDocuments.filter(d => d !== doc));
  };

  const addAction = () => {
    setRequiredActions([
      ...requiredActions,
      { actionName: "", toolToUse: "send_email", isRequired: true, order: requiredActions.length + 1 }
    ]);
  };

  const updateAction = (index: number, field: string, value: any) => {
    const updated = [...requiredActions];
    updated[index] = { ...updated[index], [field]: value };
    setRequiredActions(updated);
  };

  const removeAction = (index: number) => {
    setRequiredActions(requiredActions.filter((_, i) => i !== index));
  };

  // ── Required Fields Logic ──
  const addFieldFromTemplate = (template: any) => {
    // Avoid duplicates
    if (requiredFields.some((f: any) => f.fieldKey === template.fieldKey)) return;
    setRequiredFields([...requiredFields, { ...template, order: requiredFields.length + 1 }]);
  };

  const addCustomField = () => {
    setRequiredFields([
      ...requiredFields,
      { fieldName: "", fieldKey: "", fieldType: "text", isRequired: true, placeholder: "", options: [], order: requiredFields.length + 1 }
    ]);
  };

  const updateField = (index: number, key: string, value: any) => {
    const updated = [...requiredFields];
    updated[index] = { ...updated[index], [key]: value };
    // Auto-generate fieldKey from fieldName if user is typing the name
    if (key === "fieldName" && !updated[index]._keyManual) {
      updated[index].fieldKey = value.toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_|_$/g, "");
    }
    setRequiredFields(updated);
  };

  const removeField = (index: number) => {
    setRequiredFields(requiredFields.filter((_, i) => i !== index));
  };

  const handleSubmit = async (e: any) => {
    e.preventDefault();
    setLoading(true);
    try {
      const res = await fetch(`${API}/api/onboarding-config`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          configName, department, requiredDocuments, requiredActions, requiredFields,
          approvalRequired, escalationContact, deadlineDays, createdBy
        })
      });
      if (res.ok) {
        setMessage("✅ Config created successfully");
        setConfigName(""); setDepartment(""); setRequiredDocuments([]); setRequiredActions([]);
        setRequiredFields([]); setEscalationContact(""); setCreatedBy("");
      } else {
        setMessage("❌ Failed to create config");
      }
    } catch {
      setMessage("❌ Network error");
    }
    setLoading(false);
  };

  // Check which templates are already added
  const addedKeys = new Set(requiredFields.map((f: any) => f.fieldKey));

  return (
    <form onSubmit={handleSubmit} className="panel" style={{ padding: 24, maxWidth: 900 }}>
      {message && <div style={{ marginBottom: 16, padding: 12, borderRadius: 8, background: "var(--bg-secondary)", color: message.startsWith("✅") ? "var(--success)" : "var(--danger)" }}>{message}</div>}
      
      <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 16, marginBottom: 16 }}>
        <div>
          <label className="label-style">Config Name</label>
          <input className="input-field" required value={configName} onChange={e => setConfigName(e.target.value)} placeholder="e.g. Sales Onboarding" />
        </div>
        <div>
          <label className="label-style">Department</label>
          <input className="input-field" required value={department} onChange={e => setDepartment(e.target.value)} placeholder="e.g. Sales" />
        </div>
      </div>

      <div style={{ marginBottom: 16 }}>
        <label className="label-style">Required Documents</label>
        <div style={{ display: "flex", gap: 8, marginBottom: 8 }}>
          <input className="input-field" value={newDoc} onChange={e => setNewDoc(e.target.value)} placeholder="e.g. Aadhaar Card" onKeyDown={e => { if (e.key === "Enter") { e.preventDefault(); addDoc(); } }} />
          <button type="button" className="btn-secondary" onClick={addDoc}>Add</button>
        </div>
        <div style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
          {requiredDocuments.map(doc => (
            <span key={doc} style={{ background: "var(--bg-secondary)", padding: "4px 8px", borderRadius: 4, fontSize: "0.8rem", display: "flex", alignItems: "center", gap: 6 }}>
              {doc} <button type="button" onClick={() => removeDoc(doc)} style={{ background: "none", border: "none", color: "var(--danger)", cursor: "pointer" }}>×</button>
            </span>
          ))}
        </div>
      </div>

      {/* ── REQUIRED FIELDS SECTION ── */}
      <div style={{ marginBottom: 16 }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 8 }}>
          <label className="label-style" style={{ margin: 0 }}>Required Form Fields</label>
          <div style={{ display: "flex", gap: 8 }}>
            <button type="button" className="btn-secondary" style={{ padding: "4px 10px", fontSize: "0.78rem" }} onClick={() => setShowTemplates(!showTemplates)}>
              {showTemplates ? "Hide Templates" : "📋 Quick Templates"}
            </button>
            <button type="button" className="btn-secondary" style={{ padding: "4px 10px", fontSize: "0.78rem" }} onClick={addCustomField}>+ Custom Field</button>
          </div>
        </div>

        {/* Template picker */}
        {showTemplates && (
          <div style={{
            background: "var(--bg-secondary)", borderRadius: 10, padding: 14, marginBottom: 12,
            border: "1px solid var(--border)", display: "flex", flexWrap: "wrap", gap: 8
          }}>
            {FIELD_TEMPLATES.map(t => {
              const added = addedKeys.has(t.fieldKey);
              return (
                <button
                  key={t.fieldKey}
                  type="button"
                  onClick={() => addFieldFromTemplate(t)}
                  disabled={added}
                  style={{
                    padding: "6px 12px", borderRadius: 20, fontSize: "0.78rem", fontWeight: 600,
                    border: "1px solid var(--border)", cursor: added ? "default" : "pointer",
                    background: added ? "var(--accent)" : "transparent",
                    color: added ? "#fff" : "var(--text-secondary)",
                    opacity: added ? 0.6 : 1,
                    transition: "all 0.2s"
                  }}
                >
                  {added ? "✓ " : "+"} {t.fieldName}
                </button>
              );
            })}
          </div>
        )}

        {/* Field list */}
        {requiredFields.map((field: any, i: number) => (
          <div key={i} style={{ background: "var(--bg-secondary)", padding: 12, borderRadius: 8, marginBottom: 8, border: "1px solid var(--border)" }}>
            <div style={{ display: "grid", gridTemplateColumns: "2fr 1.5fr 1fr auto auto", gap: 8, alignItems: "center" }}>
              <input
                className="input-field" placeholder="Field Label (e.g. Phone Number)"
                value={field.fieldName}
                onChange={e => updateField(i, "fieldName", e.target.value)} required
              />
              <select className="input-field" value={field.fieldType} onChange={e => updateField(i, "fieldType", e.target.value)}>
                <option value="text">Text</option>
                <option value="textarea">Textarea</option>
                <option value="email">Email</option>
                <option value="tel">Phone</option>
                <option value="number">Number</option>
                <option value="date">Date</option>
                <option value="select">Dropdown</option>
              </select>
              <label style={{ fontSize: "0.78rem", display: "flex", alignItems: "center", gap: 4 }}>
                <input type="checkbox" checked={field.isRequired} onChange={e => updateField(i, "isRequired", e.target.checked)} /> Required
              </label>
              <span style={{ fontSize: "0.68rem", color: "var(--text-muted)", fontFamily: "monospace" }}>
                {field.fieldKey || "—"}
              </span>
              <button type="button" onClick={() => removeField(i)} style={{ background: "none", border: "none", color: "var(--danger)", cursor: "pointer", padding: "0 8px", fontSize: "1.1rem" }}>×</button>
            </div>
            {/* Placeholder and options row */}
            <div style={{ display: "grid", gridTemplateColumns: field.fieldType === "select" ? "1fr 1fr" : "1fr", gap: 8, marginTop: 8 }}>
              <input
                className="input-field" placeholder="Placeholder text"
                value={field.placeholder || ""}
                onChange={e => updateField(i, "placeholder", e.target.value)}
                style={{ fontSize: "0.82rem" }}
              />
              {field.fieldType === "select" && (
                <input
                  className="input-field" placeholder="Options (comma-separated)"
                  value={(field.options || []).join(", ")}
                  onChange={e => updateField(i, "options", e.target.value.split(",").map((o: string) => o.trim()).filter(Boolean))}
                  style={{ fontSize: "0.82rem" }}
                />
              )}
            </div>
          </div>
        ))}
        {requiredFields.length === 0 && (
          <div style={{ color: "var(--text-muted)", fontSize: "0.82rem", fontStyle: "italic", padding: 8 }}>
            No form fields added yet. Use templates above or add custom fields.
          </div>
        )}
      </div>

      {/* ── REQUIRED ACTIONS SECTION ── */}
      <div style={{ marginBottom: 16 }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 8 }}>
          <label className="label-style" style={{ margin: 0 }}>Required Actions</label>
          <button type="button" className="btn-secondary" style={{ padding: "4px 8px", fontSize: "0.8rem" }} onClick={addAction}>+ Add Action</button>
        </div>
        {requiredActions.map((action, i) => (
          <div key={i} style={{ display: "grid", gridTemplateColumns: "2fr 2fr auto auto auto", gap: 8, alignItems: "center", marginBottom: 8, background: "var(--bg-secondary)", padding: 8, borderRadius: 8 }}>
            <input className="input-field" placeholder="Action Name" value={action.actionName} onChange={e => updateAction(i, "actionName", e.target.value)} required />
            <select className="input-field" value={action.toolToUse} onChange={e => updateAction(i, "toolToUse", e.target.value)}>
              <option value="send_email">Send Email</option>
              <option value="create_account">Create Account</option>
              <option value="execute_sql">Execute SQL</option>
              <option value="create_task">Create Task</option>
              <option value="send_notification">Send Notification</option>
            </select>
            <label style={{ fontSize: "0.8rem", display: "flex", alignItems: "center", gap: 4 }}>
              <input type="checkbox" checked={action.isRequired} onChange={e => updateAction(i, "isRequired", e.target.checked)} /> Req
            </label>
            <input className="input-field" type="number" style={{ width: 60 }} value={action.order} onChange={e => updateAction(i, "order", parseInt(e.target.value))} />
            <button type="button" onClick={() => removeAction(i)} style={{ background: "none", border: "none", color: "var(--danger)", cursor: "pointer", padding: "0 8px" }}>×</button>
          </div>
        ))}
      </div>

      <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr 1fr", gap: 16, marginBottom: 24, alignItems: "center" }}>
        <label style={{ fontSize: "0.9rem", display: "flex", alignItems: "center", gap: 8 }}>
          <input type="checkbox" checked={approvalRequired} onChange={e => setApprovalRequired(e.target.checked)} />
          Manager Approval Required
        </label>
        <div>
          <label className="label-style">Escalation Contact</label>
          <input className="input-field" type="email" value={escalationContact} onChange={e => setEscalationContact(e.target.value)} />
        </div>
        <div>
          <label className="label-style">Deadline (Days)</label>
          <input className="input-field" type="number" min="1" value={deadlineDays} onChange={e => setDeadlineDays(parseInt(e.target.value))} />
        </div>
      </div>
      
      <div style={{ marginBottom: 24 }}>
        <label className="label-style">Created By</label>
        <input className="input-field" required value={createdBy} onChange={e => setCreatedBy(e.target.value)} placeholder="Your Name" />
      </div>

      <button type="submit" className="btn-primary" disabled={loading}>
        {loading ? "Saving..." : "Create Configuration"}
      </button>
      
      <style>{`
        .label-style {
          display: block; font-size: 0.72rem; font-weight: 700; text-transform: uppercase;
          letter-spacing: 0.08em; color: var(--text-muted); margin-bottom: 6px;
        }
      `}</style>
    </form>
  );
}

function SavedConfigsTab({ onStartOnboarding }: { onStartOnboarding: () => void }) {
  const [configs, setConfigs] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [startModal, setStartModal] = useState<number | null>(null);

  const fetchConfigs = async () => {
    try {
      const res = await fetch(`${API}/api/onboarding-config`);
      const data = await res.json();
      setConfigs(data);
    } catch (e) { console.error(e); }
    setLoading(false);
  };

  useEffect(() => { fetchConfigs(); }, []);

  const handleDelete = async (id: number) => {
    if (!confirm("Delete this configuration?")) return;
    await fetch(`${API}/api/onboarding-config/${id}`, { method: "DELETE" });
    fetchConfigs();
  };

  if (loading) return <div>Loading...</div>;

  return (
    <div>
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(320px, 1fr))", gap: 16 }}>
        {configs.map(c => {
          const docs = typeof c.required_documents === "string" ? JSON.parse(c.required_documents) : (c.required_documents || []);
          const actions = typeof c.required_actions === "string" ? JSON.parse(c.required_actions) : (c.required_actions || []);
          const fields = typeof c.required_fields === "string" ? JSON.parse(c.required_fields) : (c.required_fields || []);
          return (
            <div key={c.id} className="panel" style={{ padding: 20 }}>
              <div style={{ display: "flex", justifyContent: "space-between", marginBottom: 12 }}>
                <h3 style={{ margin: 0 }}>{c.config_name}</h3>
                {c.approval_required && <span className="badge badge-warning">Approval Required</span>}
              </div>
              <div style={{ fontSize: "0.85rem", color: "var(--text-secondary)", marginBottom: 16 }}>
                <p>📍 {c.department}</p>
                <p>📄 {docs.length} Documents</p>
                <p>📝 {fields.length} Form Fields</p>
                <p>⚡ {actions.length} Actions</p>
                <p>👤 By {c.created_by}</p>
              </div>
              <div style={{ display: "flex", gap: 8 }}>
                <button className="btn-primary" style={{ flex: 1, padding: "8px 16px" }} onClick={() => setStartModal(c.id)}>Start Onboarding</button>
                <button className="btn-secondary" style={{ padding: "8px" }} onClick={() => handleDelete(c.id)}>🗑️</button>
              </div>
            </div>
          );
        })}
      </div>
      
      {startModal !== null && (
        <StartOnboardingModal configId={startModal} onClose={() => setStartModal(null)} onSuccess={() => { setStartModal(null); onStartOnboarding(); }} />
      )}
    </div>
  );
}

function StartOnboardingModal({ configId, onClose, onSuccess }: { configId: number, onClose: () => void, onSuccess: () => void }) {
  const [employees, setEmployees] = useState<any[]>([]);
  const [selectedEmp, setSelectedEmp] = useState("");
  const [loading, setLoading] = useState(false);
  const [msg, setMsg] = useState("");

  useEffect(() => {
    fetch(`${API}/api/employees`).then(r => r.json()).then(data => setEmployees(data.filter((e:any) => e.status === "PENDING")));
  }, []);

  const handleStart = async () => {
    if (!selectedEmp) return;
    setLoading(true);
    try {
      const res = await fetch(`${API}/api/onboarding-config/${configId}/start`, {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ employeeId: selectedEmp })
      });
      const data = await res.json();
      if (res.ok) {
        setMsg(`✅ Invite sent! Submission ID: ${data.submissionId}`);
        setTimeout(onSuccess, 1500);
      } else {
        setMsg(`❌ Error: ${data.detail || 'Request failed'}`);
      }
    } catch { setMsg("❌ Network error"); }
    setLoading(false);
  };

  return (
    <div className="modal-overlay">
      <div className="modal-content">
        <h2>Start Onboarding</h2>
        <p style={{ color: "var(--text-secondary)", fontSize: "0.9rem", marginBottom: 16 }}>Select a PENDING employee to send them an onboarding invite.</p>
        
        {msg ? (
          <div style={{ padding: 16, background: "var(--bg-secondary)", borderRadius: 8, marginBottom: 16 }}>{msg}</div>
        ) : (
          <>
            <select className="input-field" style={{ marginBottom: 16 }} value={selectedEmp} onChange={e => setSelectedEmp(e.target.value)}>
              <option value="">-- Select Employee --</option>
              {employees.map(e => (
                 <option key={e.id} value={e.id}>{e.name} ({e.email})</option>
              ))}
            </select>
            
            <div style={{ display: "flex", gap: 12, justifyContent: "flex-end" }}>
              <button className="btn-secondary" onClick={onClose}>Cancel</button>
              <button className="btn-primary" disabled={!selectedEmp || loading} onClick={handleStart}>
                {loading ? "Sending..." : "Send Invite Email"}
              </button>
            </div>
          </>
        )}
      </div>
    </div>
  );
}

function ActiveOnboardingsTab() {
  const [submissions, setSubmissions] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const router = useRouter();

  useEffect(() => {
    fetch(`${API}/api/onboarding/submissions`).then(r => r.json()).then(data => {
      setSubmissions(Array.isArray(data) ? data : []); 
      setLoading(false);
    }).catch(() => setLoading(false));
  }, []);

  if (loading) return <div>Loading...</div>;

  return (
    <div className="panel" style={{ overflow: "hidden" }}>
      <table style={{ width: "100%", borderCollapse: "collapse", textAlign: "left" }}>
        <thead>
          <tr style={{ background: "var(--bg-secondary)", borderBottom: "1px solid var(--border)" }}>
            <th style={{ padding: 16, fontSize: "0.8rem", color: "var(--text-muted)", textTransform: "uppercase" }}>Employee</th>
            <th style={{ padding: 16, fontSize: "0.8rem", color: "var(--text-muted)", textTransform: "uppercase" }}>Config Name</th>
            <th style={{ padding: 16, fontSize: "0.8rem", color: "var(--text-muted)", textTransform: "uppercase" }}>Status</th>
            <th style={{ padding: 16, fontSize: "0.8rem", color: "var(--text-muted)", textTransform: "uppercase" }}>Created</th>
          </tr>
        </thead>
        <tbody>
          {submissions.map(s => (
            <tr key={s.id} 
                style={{ borderBottom: "1px solid var(--border)", cursor: s.workflow_id ? "pointer" : "default" }}
                onClick={() => { if (s.workflow_id) router.push(`/workflows/${s.workflow_id}`); }}
                onMouseOver={e => { if (s.workflow_id) e.currentTarget.style.background = "var(--bg-hover)"; }}
                onMouseOut={e => e.currentTarget.style.background = "transparent"}
            >
              <td style={{ padding: 16 }}>{s.employee_name}</td>
              <td style={{ padding: 16 }}>{s.config_name}</td>
              <td style={{ padding: 16 }}>
                <span className={`badge badge-${s.status.toLowerCase()}`}>{s.status}</span>
              </td>
              <td style={{ padding: 16, color: "var(--text-secondary)", fontSize: "0.9rem" }}>
                {new Date(s.created_at).toLocaleDateString()}
              </td>
            </tr>
          ))}
          {submissions.length === 0 && (
            <tr><td colSpan={4} style={{ padding: 32, textAlign: "center", color: "var(--text-muted)" }}>No active onboardings</td></tr>
          )}
        </tbody>
      </table>
    </div>
  );
}
