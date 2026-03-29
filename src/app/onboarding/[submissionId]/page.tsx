"use client";

import { useState, useEffect, useCallback, useRef } from "react";
import { useParams } from "next/navigation";

const API = process.env.NEXT_PUBLIC_API_URL || "http://localhost:8000";

// Status flow for the progress tracker
const STATUS_FLOW = [
  { key: "DOCUMENTS_SUBMITTED", label: "Documents Received", icon: "📤" },
  { key: "VALIDATED", label: "AI Verified", icon: "🤖" },
  { key: "IN_PROGRESS", label: "Onboarding In Progress", icon: "⚙️" },
  { key: "COMPLETED", label: "Completed", icon: "✅" },
];

export default function OnboardingSubmissionPage() {
  const { submissionId } = useParams();
  const [data, setData] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  
  const [files, setFiles] = useState<Record<string, File>>({});
  const [fieldValues, setFieldValues] = useState<Record<string, string>>({});
  
  const [submitting, setSubmitting] = useState(false);
  const [submitted, setSubmitted] = useState(false);
  const [validationErrors, setValidationErrors] = useState<string[]>([]);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  
  // Polling state
  const [liveStatus, setLiveStatus] = useState<string | null>(null);
  const [workflowId, setWorkflowId] = useState<string | null>(null);
  const pollRef = useRef<NodeJS.Timeout | null>(null);

  useEffect(() => {
    fetch(`${API}/api/onboarding/${submissionId}`)
      .then(r => r.json())
      .then(d => { setData(d); setLoading(false); })
      .catch(() => setLoading(false));
  }, [submissionId]);

  // ── Status polling after submission ──
  const startPolling = useCallback(() => {
    if (pollRef.current) return;
    pollRef.current = setInterval(async () => {
      try {
        const res = await fetch(`${API}/api/onboarding/${submissionId}/status`);
        if (res.ok) {
          const statusData = await res.json();
          setLiveStatus(statusData.status);
          if (statusData.workflow_id) setWorkflowId(statusData.workflow_id);
          
          // Stop polling on terminal states
          if (["VALIDATED", "IN_PROGRESS", "COMPLETED", "DOCUMENTS_INCOMPLETE"].includes(statusData.status)) {
            if (statusData.status === "DOCUMENTS_INCOMPLETE") {
              // Reload data so user can re-submit
              const fullRes = await fetch(`${API}/api/onboarding/${submissionId}`);
              if (fullRes.ok) {
                const fullData = await fullRes.json();
                setData(fullData);
                setSubmitted(false);
              }
            }
            if (pollRef.current) clearInterval(pollRef.current);
            pollRef.current = null;
          }
        }
      } catch (e) { /* ignore polling errors */ }
    }, 3000);
  }, [submissionId]);

  useEffect(() => {
    return () => {
      if (pollRef.current) clearInterval(pollRef.current);
    };
  }, []);

  const handleFileChange = (docName: string, file: File | null) => {
    if (file) {
      setFiles(prev => ({ ...prev, [docName]: file }));
      // Clear file error
      setFieldErrors(prev => { const n = {...prev}; delete n[`doc_${docName}`]; return n; });
    } else {
      const newFiles = { ...files };
      delete newFiles[docName];
      setFiles(newFiles);
    }
  };

  const handleFieldChange = (fieldKey: string, value: string) => {
    setFieldValues(prev => ({ ...prev, [fieldKey]: value }));
    // Clear field error
    setFieldErrors(prev => { const n = {...prev}; delete n[fieldKey]; return n; });
  };

  // ── Client-side validation ──
  const validate = (): boolean => {
    const errors: Record<string, string> = {};
    const globalErrors: string[] = [];

    // Check required documents
    let reqDocs = data?.required_documents || [];
    if (typeof reqDocs === "string") reqDocs = JSON.parse(reqDocs);
    for (const doc of reqDocs) {
      if (!files[doc]) {
        errors[`doc_${doc}`] = `${doc} is required`;
      }
    }

    // Check required form fields
    const reqFields = data?.required_fields || [];
    for (const field of reqFields) {
      if (field.isRequired) {
        const val = (fieldValues[field.fieldKey] || "").trim();
        if (!val) {
          errors[field.fieldKey] = `${field.fieldName} is required`;
        }
      }
      // Email validation
      if (field.fieldType === "email" && fieldValues[field.fieldKey]?.trim()) {
        const email = fieldValues[field.fieldKey].trim();
        if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
          errors[field.fieldKey] = "Invalid email format";
        }
      }
      // Phone validation
      if (field.fieldType === "tel" && fieldValues[field.fieldKey]?.trim()) {
        const phone = fieldValues[field.fieldKey].trim();
        if (!/^[\d\s\+\-\(\)]{7,15}$/.test(phone)) {
          errors[field.fieldKey] = "Invalid phone number";
        }
      }
    }

    const hasDocErrors = Object.keys(errors).some(k => k.startsWith("doc_"));
    const hasFieldErrors = Object.keys(errors).some(k => !k.startsWith("doc_"));
    if (hasDocErrors) globalErrors.push("Please upload all required documents");
    if (hasFieldErrors) globalErrors.push("Please fill in all required fields");

    setFieldErrors(errors);
    setValidationErrors(globalErrors);
    return Object.keys(errors).length === 0;
  };

  const handleSubmit = async (e: any) => {
    e.preventDefault();
    
    if (!validate()) return;
    
    setSubmitting(true);
    setValidationErrors([]);
    
    const formData = new FormData();
    Object.entries(files).forEach(([k, v]) => formData.append(k, v));
    Object.entries(fieldValues).forEach(([k, v]) => formData.append(k, v));
    
    try {
      const res = await fetch(`${API}/api/onboarding/${submissionId}/submit-documents`, {
        method: "POST",
        body: formData
      });
      if (res.ok) {
        setSubmitted(true);
        setLiveStatus("DOCUMENTS_SUBMITTED");
        startPolling();
      } else {
        // Server-side validation errors
        const errData = await res.json();
        if (errData.detail?.errors) {
          setValidationErrors(errData.detail.errors);
        } else {
          setValidationErrors([errData.detail?.message || "Submission failed. Please try again."]);
        }
      }
    } catch (e) {
      setValidationErrors(["Network error. Please check your connection and try again."]);
    }
    setSubmitting(false);
  };

  if (loading) {
    return (
      <div style={{ padding: 60, textAlign: "center" }}>
        <div className="spinner" />
        <p style={{ color: "var(--text-secondary)", marginTop: 16 }}>Loading your onboarding form...</p>
      </div>
    );
  }
  if (!data || data.detail) {
    return (
      <div style={{ padding: "60px 20px", maxWidth: 600, margin: "0 auto", textAlign: "center" }}>
        <div className="panel" style={{ padding: 40 }}>
          <div style={{ fontSize: "3rem", marginBottom: 20 }}>🔗</div>
          <h2 style={{ marginBottom: 16 }}>Link Expired or Invalid</h2>
          <p style={{ color: "var(--text-secondary)", lineHeight: 1.6 }}>
            This onboarding link is no longer valid. Please contact your manager for a new invite.
          </p>
        </div>
      </div>
    );
  }

  const isCompleted = ["VALIDATED", "IN_PROGRESS", "COMPLETED"].includes(data.status);
  
  // ── POST-SUBMISSION: Live Status Tracker ──
  if (submitted || isCompleted) {
    const currentStatus = liveStatus || data.status;
    const currentIdx = STATUS_FLOW.findIndex(s => s.key === currentStatus);
    const isIncomplete = currentStatus === "DOCUMENTS_INCOMPLETE";

    if (isIncomplete) {
      // Allow re-submission — fall through to the form below
    } else {
      return (
        <div style={{ padding: "60px 20px", maxWidth: 700, margin: "0 auto" }}>
          <div className="panel" style={{ padding: 40, textAlign: "center" }}>
            <div style={{ fontSize: "3.5rem", marginBottom: 20 }}>
              {currentStatus === "DOCUMENTS_SUBMITTED" ? "⏳" : currentStatus === "COMPLETED" ? "🎉" : "✅"}
            </div>
            <h2 style={{ marginBottom: 8, fontSize: "1.6rem" }}>
              {currentStatus === "DOCUMENTS_SUBMITTED" ? "Verifying Your Documents..." 
               : currentStatus === "VALIDATED" ? "Documents Verified!"
               : currentStatus === "IN_PROGRESS" ? "Onboarding In Progress"
               : "Onboarding Complete!"}
            </h2>
            <p style={{ color: "var(--text-secondary)", lineHeight: 1.6, marginBottom: 32, maxWidth: 500, margin: "0 auto 32px" }}>
              {currentStatus === "DOCUMENTS_SUBMITTED" 
                ? "Our AI agents are reviewing your submission. This usually takes less than a minute."
                : currentStatus === "VALIDATED"
                ? "All documents have been verified. Your onboarding workflow is now being processed."
                : currentStatus === "IN_PROGRESS"
                ? "Your workspace, accounts, and team setup are being configured automatically."
                : "Everything is set up! Welcome to the team. 🎉"}
            </p>

            {/* Status Progress Bar */}
            <div style={{ position: "relative", maxWidth: 550, margin: "0 auto", padding: "20px 0" }}>
              {/* Track line */}
              <div style={{
                position: "absolute", top: 34, left: 24, right: 24,
                height: 3, background: "var(--border)", borderRadius: 2
              }} />
              <div style={{
                position: "absolute", top: 34, left: 24,
                width: `${Math.max(0, currentIdx) / (STATUS_FLOW.length - 1) * (100 - 9)}%`,
                height: 3,
                background: "linear-gradient(90deg, var(--accent), var(--success))",
                borderRadius: 2,
                transition: "width 0.6s ease"
              }} />
              <div style={{ display: "flex", justifyContent: "space-between", position: "relative" }}>
                {STATUS_FLOW.map((step, i) => {
                  const isActive = i <= currentIdx;
                  const isCurrent = i === currentIdx;
                  return (
                    <div key={step.key} style={{ display: "flex", flexDirection: "column", alignItems: "center", width: 90 }}>
                      <div style={{
                        width: 32, height: 32, borderRadius: "50%",
                        background: isActive ? (isCurrent ? "var(--accent)" : "var(--success)") : "var(--bg-secondary)",
                        border: `2px solid ${isActive ? (isCurrent ? "var(--accent)" : "var(--success)") : "var(--border)"}`,
                        display: "flex", alignItems: "center", justifyContent: "center",
                        fontSize: "0.9rem", transition: "all 0.4s ease",
                        boxShadow: isCurrent ? "0 0 12px rgba(59, 130, 246, 0.4)" : "none",
                        animation: isCurrent && currentStatus === "DOCUMENTS_SUBMITTED" ? "pulse 2s infinite" : "none"
                      }}>
                        {isActive ? (isCurrent && currentStatus === "DOCUMENTS_SUBMITTED" ? "⏳" : "✓") : ""}
                      </div>
                      <span style={{
                        fontSize: "0.68rem", marginTop: 8, textAlign: "center",
                        color: isActive ? "var(--text-bright)" : "var(--text-muted)",
                        fontWeight: isCurrent ? 700 : 400
                      }}>
                        {step.label}
                      </span>
                    </div>
                  );
                })}
              </div>
            </div>

            {/* Workflow link */}
            {workflowId && currentStatus !== "DOCUMENTS_SUBMITTED" && (
              <div style={{ marginTop: 24 }}>
                <a href={`/workflows/${workflowId}`} style={{
                  display: "inline-flex", alignItems: "center", gap: 8,
                  padding: "10px 20px", background: "var(--accent)", color: "#fff",
                  borderRadius: 8, textDecoration: "none", fontWeight: 600,
                  fontSize: "0.9rem", transition: "opacity 0.2s"
                }}>
                  ⚡ View Live Workflow
                </a>
              </div>
            )}
          </div>

          <style>{`
            @keyframes pulse {
              0%, 100% { box-shadow: 0 0 12px rgba(59, 130, 246, 0.4); }
              50% { box-shadow: 0 0 24px rgba(59, 130, 246, 0.7); }
            }
            .spinner {
              width: 32px; height: 32px; border: 3px solid var(--border);
              border-top-color: var(--accent); border-radius: 50%;
              animation: spin 0.8s linear infinite; margin: 0 auto;
            }
            @keyframes spin { to { transform: rotate(360deg); } }
          `}</style>
        </div>
      );
    }
  }

  let reqDocs = data.required_documents || [];
  if (typeof reqDocs === "string") reqDocs = JSON.parse(reqDocs);

  let reqFields = data.required_fields || [];
  if (typeof reqFields === "string") {
    try { reqFields = JSON.parse(reqFields); } catch { reqFields = []; }
  }
  // Sort by order
  reqFields = [...reqFields].sort((a: any, b: any) => (a.order || 0) - (b.order || 0));

  return (
    <div style={{ padding: "40px 20px", maxWidth: 800, margin: "0 auto" }}>
      <div style={{ marginBottom: 32, textAlign: "center" }}>
        <h1 style={{ fontSize: "2rem", fontWeight: 800, marginBottom: 8 }}>
          Complete Your Onboarding — {data.config_name}
        </h1>
        <p style={{ color: "var(--text-secondary)" }}>
          Department: {data.department} | Employee: {data.employee_name}
        </p>
      </div>

      {data.status === "DOCUMENTS_INCOMPLETE" && (
        <div style={{ background: "rgba(239, 68, 68, 0.1)", border: "1px solid var(--danger)", padding: 16, borderRadius: 8, color: "var(--danger)", marginBottom: 24 }}>
          ⚠️ Your previous submission was incomplete or invalid. Please check the requirements and submit again.
        </div>
      )}

      {data.status === "DOCUMENTS_SUBMITTED" && (
        <div style={{ background: "rgba(59, 130, 246, 0.1)", border: "1px solid var(--info)", padding: 16, borderRadius: 8, color: "var(--info)", marginBottom: 24 }}>
          ℹ️ Your documents are currently being verified by our AI agents.
        </div>
      )}

      {/* Global validation errors */}
      {validationErrors.length > 0 && (
        <div style={{
          background: "rgba(239, 68, 68, 0.08)", border: "1px solid rgba(239, 68, 68, 0.3)",
          padding: 16, borderRadius: 8, marginBottom: 24
        }}>
          <p style={{ color: "var(--danger)", fontWeight: 600, marginBottom: 8 }}>⚠️ Please fix the following:</p>
          <ul style={{ margin: 0, paddingLeft: 20, color: "var(--danger)", fontSize: "0.9rem" }}>
            {validationErrors.map((err, i) => <li key={i}>{err}</li>)}
          </ul>
        </div>
      )}

      <form onSubmit={handleSubmit} className="panel" style={{ padding: 32 }}>
        {/* ── Section 1: Required Documents ── */}
        <h3 style={{ marginBottom: 20, borderBottom: "1px solid var(--border)", paddingBottom: 10 }}>1. Required Documents</h3>
        
        <div style={{ display: "grid", gap: 20, marginBottom: 32 }}>
          {reqDocs.map((doc: string) => {
            const hasError = !!fieldErrors[`doc_${doc}`];
            return (
              <div key={doc}>
                <label style={labelStyle}>
                  {doc} <span style={{ color: "var(--danger)" }}>*</span>
                </label>
                <input 
                  type="file" 
                  onChange={e => handleFileChange(doc, e.target.files?.[0] || null)}
                  style={{
                    display: "block", width: "100%", padding: 10,
                    background: "var(--bg-secondary)",
                    border: `1px dashed ${hasError ? "var(--danger)" : "var(--border)"}`,
                    borderRadius: 6, color: "var(--text-primary)"
                  }}
                />
                {hasError && <span style={{ fontSize: "0.75rem", color: "var(--danger)", marginTop: 4, display: "block" }}>{fieldErrors[`doc_${doc}`]}</span>}
                {files[doc] && <span style={{ fontSize: "0.75rem", color: "var(--success)", marginTop: 4, display: "block" }}>✓ {files[doc].name}</span>}
              </div>
            );
          })}
          {reqDocs.length === 0 && (
            <p style={{ color: "var(--text-muted)", fontStyle: "italic", fontSize: "0.9rem" }}>No documents required for this onboarding.</p>
          )}
        </div>

        {/* ── Section 2: Dynamic Form Fields ── */}
        {reqFields.length > 0 && (
          <>
            <h3 style={{ marginBottom: 20, borderBottom: "1px solid var(--border)", paddingBottom: 10 }}>2. Personal Details</h3>
            
            <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 20, marginBottom: 32 }}>
              {reqFields.map((field: any) => {
                const hasError = !!fieldErrors[field.fieldKey];
                const isFullWidth = field.fieldType === "textarea";
                
                return (
                  <div key={field.fieldKey} style={isFullWidth ? { gridColumn: "1 / -1" } : {}}>
                    <label style={labelStyle}>
                      {field.fieldName} {field.isRequired && <span style={{ color: "var(--danger)" }}>*</span>}
                    </label>
                    
                    {field.fieldType === "textarea" ? (
                      <textarea
                        className="input-field"
                        rows={3}
                        placeholder={field.placeholder || ""}
                        value={fieldValues[field.fieldKey] || ""}
                        onChange={e => handleFieldChange(field.fieldKey, e.target.value)}
                        style={hasError ? { borderColor: "var(--danger)" } : {}}
                      />
                    ) : field.fieldType === "select" ? (
                      <select
                        className="input-field"
                        value={fieldValues[field.fieldKey] || ""}
                        onChange={e => handleFieldChange(field.fieldKey, e.target.value)}
                        style={hasError ? { borderColor: "var(--danger)" } : {}}
                      >
                        <option value="">{field.placeholder || `Select ${field.fieldName}`}</option>
                        {(field.options || []).map((opt: string) => (
                          <option key={opt} value={opt}>{opt}</option>
                        ))}
                      </select>
                    ) : (
                      <input
                        className="input-field"
                        type={field.fieldType || "text"}
                        placeholder={field.placeholder || ""}
                        value={fieldValues[field.fieldKey] || ""}
                        onChange={e => handleFieldChange(field.fieldKey, e.target.value)}
                        style={hasError ? { borderColor: "var(--danger)" } : {}}
                      />
                    )}
                    
                    {hasError && (
                      <span style={{ fontSize: "0.75rem", color: "var(--danger)", marginTop: 4, display: "block" }}>
                        {fieldErrors[field.fieldKey]}
                      </span>
                    )}
                  </div>
                );
              })}
            </div>
          </>
        )}

        <button
          type="submit"
          className="btn-primary"
          style={{ width: "100%", justifyContent: "center", padding: "16px" }}
          disabled={submitting || data.status === "DOCUMENTS_SUBMITTED"}
        >
          {submitting ? (
            <span style={{ display: "flex", alignItems: "center", justifyContent: "center", gap: 8 }}>
              <span className="btn-spinner" /> Uploading & Validating...
            </span>
          ) : "Submit Onboarding Details"}
        </button>
      </form>

      <style>{`
        .btn-spinner {
          width: 16px; height: 16px; border: 2px solid rgba(255,255,255,0.3);
          border-top-color: #fff; border-radius: 50%;
          animation: spin 0.6s linear infinite; display: inline-block;
        }
        @keyframes spin { to { transform: rotate(360deg); } }
      `}</style>
    </div>
  );
}

const labelStyle: React.CSSProperties = {
  display: "block", fontSize: "0.8rem", fontWeight: 600, color: "var(--text-secondary)", marginBottom: 8
};
