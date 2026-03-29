import os
import json
import smtplib
from datetime import datetime, timezone, timedelta
from typing import List, Optional, Any
from email.mime.multipart import MIMEMultipart
from email.mime.text import MIMEText

from fastapi import APIRouter, HTTPException, UploadFile, File, Form, Request, BackgroundTasks
from pydantic import BaseModel

from db.connection import get_conn
from agents.verification_agent import get_verification_agent
from db import queries as db_queries
from orchestrator.workflow_engine import run_workflow, get_or_create_queue
import traceback
import asyncio

router = APIRouter()

# --- Models ---
class FormField(BaseModel):
    fieldName: str         # e.g. "Phone Number"
    fieldKey: str          # e.g. "phone_number"
    fieldType: str         # "text" | "textarea" | "email" | "tel" | "number" | "date" | "select"
    isRequired: bool = True
    placeholder: str = ""
    options: List[str] = []  # For select fields
    order: int = 0

class ActionItem(BaseModel):
    actionName: str
    toolToUse: str
    isRequired: bool
    order: int

class OnboardingConfigCreate(BaseModel):
    configName: str
    department: str
    requiredDocuments: List[str]
    requiredActions: List[ActionItem]
    requiredFields: List[FormField] = []
    approvalRequired: bool = False
    escalationContact: Optional[str] = None
    deadlineDays: int = 7
    createdBy: str

class OnboardingConfigUpdate(BaseModel):
    configName: Optional[str] = None
    department: Optional[str] = None
    requiredDocuments: Optional[List[str]] = None
    requiredActions: Optional[List[ActionItem]] = None
    requiredFields: Optional[List[FormField]] = None
    approvalRequired: Optional[bool] = None
    escalationContact: Optional[str] = None
    deadlineDays: Optional[int] = None
    isActive: Optional[bool] = None

class StartOnboardingRequest(BaseModel):
    employeeId: str

# --- Email Helper ---
def _send_email(to_email: str, subject: str, html_body: str):
    smtp_server = os.getenv("SMTP_SERVER", "").strip()
    smtp_port = int(os.getenv("SMTP_PORT", "465"))
    smtp_user = os.getenv("SMTP_USERNAME", "").strip()
    smtp_pass = os.getenv("SMTP_PASSWORD", "").strip()

    if not all([smtp_server, smtp_user, smtp_pass]):
        print("SMTP config missing, skipping email to", to_email)
        return

    msg = MIMEMultipart("mixed")
    msg["Subject"] = subject
    msg["From"] = smtp_user
    msg["To"] = to_email

    msg.attach(MIMEText(html_body, "html"))

    try:
        with smtplib.SMTP_SSL(smtp_server, smtp_port) as server:
            server.login(smtp_user, smtp_pass)
            server.send_message(msg)
    except Exception as e:
        print(f"Failed to send email to {to_email}: {e}")

# --- API Routes ---

@router.post("/api/onboarding-config")
def create_config(req: OnboardingConfigCreate):
    try:
        with get_conn() as conn:
            cur = conn.cursor()
            cur.execute("""
                INSERT INTO onboarding_configs (
                    config_name, department, required_documents, required_actions, required_fields,
                    approval_required, escalation_contact, deadline_days, created_by, is_active, created_at, updated_at
                ) VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s, true, NOW(), NOW())
                RETURNING id
            """, (
                req.configName, req.department, json.dumps(req.requiredDocuments),
                json.dumps([a.model_dump() for a in req.requiredActions]),
                json.dumps([f.model_dump() for f in req.requiredFields]),
                req.approvalRequired, req.escalationContact, req.deadlineDays, req.createdBy
            ))
            config_id = cur.fetchone()[0]
        return {"id": config_id, "message": "Config created successfully"}
    except Exception as e:
        raise HTTPException(500, str(e))

@router.get("/api/onboarding-config")
def get_configs():
    try:
        with get_conn() as conn:
            cur = conn.cursor()
            cur.execute("SELECT * FROM onboarding_configs WHERE is_active = true ORDER BY created_at DESC")
            cols = [desc[0] for desc in cur.description]
            rows = []
            for row in cur.fetchall():
                d = dict(zip(cols, row))
                # Parse JSON fields for frontend
                for jf in ('required_documents', 'required_actions', 'required_fields'):
                    if isinstance(d.get(jf), str):
                        try:
                            d[jf] = json.loads(d[jf])
                        except Exception:
                            pass
                rows.append(d)
            return rows
    except Exception as e:
        raise HTTPException(500, str(e))

@router.get("/api/onboarding-config/{config_id}")
def get_config(config_id: int):
    try:
        with get_conn() as conn:
            cur = conn.cursor()
            cur.execute("SELECT * FROM onboarding_configs WHERE id = %s", (config_id,))
            row = cur.fetchone()
            if not row:
                raise HTTPException(404, "Config not found")
            cols = [desc[0] for desc in cur.description]
            d = dict(zip(cols, row))
            for jf in ('required_documents', 'required_actions', 'required_fields'):
                if isinstance(d.get(jf), str):
                    try:
                        d[jf] = json.loads(d[jf])
                    except Exception:
                        pass
            return d
    except HTTPException:
        raise
    except Exception as e:
        raise HTTPException(500, str(e))

@router.put("/api/onboarding-config/{config_id}")
def update_config(config_id: int, req: OnboardingConfigUpdate):
    try:
        fields = []
        values = []
        if req.configName is not None:
            fields.append("config_name = %s")
            values.append(req.configName)
        if req.department is not None:
            fields.append("department = %s")
            values.append(req.department)
        if req.requiredDocuments is not None:
            fields.append("required_documents = %s")
            values.append(json.dumps(req.requiredDocuments))
        if req.requiredActions is not None:
            fields.append("required_actions = %s")
            values.append(json.dumps([a.model_dump() for a in req.requiredActions]))
        if req.requiredFields is not None:
            fields.append("required_fields = %s")
            values.append(json.dumps([f.model_dump() for f in req.requiredFields]))
        if req.approvalRequired is not None:
            fields.append("approval_required = %s")
            values.append(req.approvalRequired)
        if req.escalationContact is not None:
            fields.append("escalation_contact = %s")
            values.append(req.escalationContact)
        if req.deadlineDays is not None:
            fields.append("deadline_days = %s")
            values.append(req.deadlineDays)
        if req.isActive is not None:
            fields.append("is_active = %s")
            values.append(req.isActive)
            
        if not fields:
            return {"message": "No updates provided"}
            
        fields.append("updated_at = NOW()")
        values.append(config_id)
        
        with get_conn() as conn:
            cur = conn.cursor()
            cur.execute(f"UPDATE onboarding_configs SET {', '.join(fields)} WHERE id = %s", values)
            if cur.rowcount == 0:
                raise HTTPException(404, "Config not found")
        return {"message": "Config updated"}
    except HTTPException:
        raise
    except Exception as e:
        raise HTTPException(500, str(e))

@router.delete("/api/onboarding-config/{config_id}")
def delete_config(config_id: int):
    try:
        with get_conn() as conn:
            cur = conn.cursor()
            cur.execute("UPDATE onboarding_configs SET is_active = false, updated_at = NOW() WHERE id = %s", (config_id,))
            if cur.rowcount == 0:
                raise HTTPException(404, "Config not found")
        return {"message": "Config deleted"}
    except HTTPException:
        raise
    except Exception as e:
        raise HTTPException(500, str(e))

@router.post("/api/onboarding-config/{config_id}/start")
def start_onboarding(config_id: int, req: StartOnboardingRequest, request: Request):
    try:
        # Fetch config
        with get_conn() as conn:
            cur = conn.cursor()
            cur.execute("SELECT * FROM onboarding_configs WHERE id = %s", (config_id,))
            config_row = cur.fetchone()
            if not config_row:
                raise HTTPException(404, "Config not found")
            cols = [desc[0] for desc in cur.description]
            config = dict(zip(cols, config_row))
            
            # Fetch employee
            cur.execute("SELECT * FROM employees WHERE id = %s", (req.employeeId,))
            emp_row = cur.fetchone()
            if not emp_row:
                raise HTTPException(404, "Employee not found")
            emp_cols = [desc[0] for desc in cur.description]
            employee = dict(zip(emp_cols, emp_row))
            
            # Create submission
            cur.execute("""
                INSERT INTO onboarding_submissions (config_id, employee_id, status, created_at)
                VALUES (%s, %s, 'PENDING', NOW())
                RETURNING id
            """, (config_id, req.employeeId))
            submission_id = cur.fetchone()[0]
            
        # Send Email
        deadline = (datetime.now() + timedelta(days=config.get("deadline_days", 7))).strftime("%B %d, %Y")
        frontend_url = os.getenv("NEXT_PUBLIC_API_URL", str(request.base_url).strip("/"))
        frontend_url = frontend_url.replace(":8000", ":3000") # typical nextjs port
        submission_link = f"{frontend_url}/onboarding/{submission_id}"
        
        req_docs = config.get("required_documents", [])
        if isinstance(req_docs, str):
            req_docs = json.loads(req_docs)
            
        docs_html = "".join([f"<li>{doc}</li>" for doc in req_docs])
        
        html_body = f"""
        <html><body>
        <h2>Welcome to Enterprise Autopilot Onboarding</h2>
        <p>Hello {employee.get('name')},</p>
        <p>Please complete your onboarding for the <b>{config.get('department')}</b> department 
        ({config.get('config_name')}).</p>
        <p><b>Required Documents:</b></p>
        <ul>{docs_html}</ul>
        <p><b>Deadline:</b> {deadline}</p>
        <p>Please submit your details here: <a href="{submission_link}">{submission_link}</a></p>
        </body></html>
        """
        
        _send_email(employee.get("email"), f"Onboarding Required: {config.get('config_name')}", html_body)
        
        return {"submissionId": submission_id, "message": "Invite sent"}
    except HTTPException:
        raise
    except Exception as e:
        traceback.print_exc()
        raise HTTPException(500, str(e))


@router.post("/api/onboarding/{submission_id}/submit-documents")
async def submit_documents(submission_id: int, request: Request, bg_tasks: BackgroundTasks):
    try:
        form = await request.form()
        with get_conn() as conn:
            cur = conn.cursor()
            
            # Fetch submission + config for validation
            cur.execute("""
                SELECT s.*, c.required_documents, c.required_fields, c.config_name
                FROM onboarding_submissions s
                JOIN onboarding_configs c ON s.config_id = c.id
                WHERE s.id = %s
            """, (submission_id,))
            sub_row = cur.fetchone()
            if not sub_row:
                raise HTTPException(404, "Submission not found")
            sub_cols = [desc[0] for desc in cur.description]
            sub_data = dict(zip(sub_cols, sub_row))
            
            upload_dir = f"e:/PROJECTS/enterpise-automation/public/uploads/{submission_id}"
            os.makedirs(upload_dir, exist_ok=True)
            
            submitted_docs = []
            submitted_details = {}
            for field_name, val in form.items():
                if isinstance(val, UploadFile):
                    file_path = os.path.join(upload_dir, val.filename)
                    contents = await val.read()
                    with open(file_path, "wb") as f:
                        f.write(contents)
                    submitted_docs.append({
                        "docName": field_name,
                        "fileName": val.filename,
                        "uploadedAt": datetime.now(timezone.utc).isoformat()
                    })
                else:
                    submitted_details[field_name] = val

            # ── SERVER-SIDE VALIDATION ──
            validation_errors = []
            
            # 1. Check required documents
            req_docs = sub_data.get("required_documents", [])
            if isinstance(req_docs, str):
                req_docs = json.loads(req_docs)
            
            submitted_doc_names = {d["docName"] for d in submitted_docs}
            for doc in req_docs:
                if doc not in submitted_doc_names:
                    validation_errors.append(f"Missing required document: {doc}")
            
            # 2. Check required form fields
            req_fields = sub_data.get("required_fields", [])
            if isinstance(req_fields, str):
                try:
                    req_fields = json.loads(req_fields)
                except Exception:
                    req_fields = []
            if req_fields is None:
                req_fields = []
            
            for field in req_fields:
                if field.get("isRequired", False):
                    field_key = field.get("fieldKey", "")
                    field_name_display = field.get("fieldName", field_key)
                    val = submitted_details.get(field_key, "").strip() if submitted_details.get(field_key) else ""
                    if not val:
                        validation_errors.append(f"Missing required field: {field_name_display}")
            
            if validation_errors:
                # Don't proceed — return 400 with the list of errors
                raise HTTPException(400, detail={
                    "message": "Validation failed",
                    "errors": validation_errors
                })

            # ── VALIDATION PASSED — SAVE ──
            cur.execute("""
                UPDATE onboarding_submissions 
                SET submitted_documents = %s, submitted_details = %s, documents_submitted_at = NOW(), status = 'DOCUMENTS_SUBMITTED'
                WHERE id = %s
            """, (json.dumps(submitted_docs), json.dumps(submitted_details), submission_id))
            
        # Trigger AI validation asynchronously
        bg_tasks.add_task(validate_submission, submission_id)
            
        return {"message": "Documents received, validation in progress"}
    except HTTPException:
        raise
    except Exception as e:
        traceback.print_exc()
        raise HTTPException(500, str(e))


def validate_submission(submission_id: int):
    try:
        with get_conn() as conn:
            cur = conn.cursor()
            cur.execute("""
                SELECT s.*, c.required_documents, c.required_fields, c.config_name, c.escalation_contact, c.created_by,
                       e.name as employee_name, e.email as employee_email, e.role as employee_role, e.department as employee_department
                FROM onboarding_submissions s
                JOIN onboarding_configs c ON s.config_id = c.id
                JOIN employees e ON s.employee_id = e.id
                WHERE s.id = %s
            """, (submission_id,))
            row = cur.fetchone()
            if not row:
                return
            cols = [desc[0] for desc in cur.description]
            data = dict(zip(cols, row))
            
        req_docs = data.get("required_documents", [])
        if isinstance(req_docs, str):
            req_docs = json.loads(req_docs)
            
        req_fields = data.get("required_fields", [])
        if isinstance(req_fields, str):
            try:
                req_fields = json.loads(req_fields)
            except Exception:
                req_fields = []
        if req_fields is None:
            req_fields = []
            
        sub_docs = data.get("submitted_documents", [])
        if isinstance(sub_docs, str):
            sub_docs = json.loads(sub_docs)
            
        sub_details = data.get("submitted_details", {})
        if isinstance(sub_details, str):
            sub_details = json.loads(sub_details)
            
        context_data = {
            "required_documents": req_docs,
            "required_fields": req_fields,
            "submitted_documents": sub_docs,
            "submitted_details": sub_details
        }
        
        agent = get_verification_agent()
        output_gen = agent.execute(
            f"Verify if the submitted documents and details fulfill the required documents and fields list. Context: {json.dumps(context_data)}"
        )
        
        verdict_str = ""
        for chunk in output_gen:
            if chunk.type == "message":
                verdict_str += chunk.content
                
        # Parse JSON from verdict
        try:
            if "```json" in verdict_str:
                verdict_str = verdict_str.split("```json")[-1].split("```")[0].strip()
            elif "```" in verdict_str:
                verdict_str = verdict_str.split("```")[-1].split("```")[0].strip()
                
            result = json.loads(verdict_str.strip())
            passed = result.get("verdict") == "VERIFIED"
        except Exception as e:
            print("Failed to parse verification result:", e, verdict_str)
            passed = False
            result = {"reason": "Validation parsing failed"}
            
        with get_conn() as conn:
            cur = conn.cursor()
            if passed:
                cur.execute("UPDATE onboarding_submissions SET status = 'VALIDATED' WHERE id = %s", (submission_id,))
                
                # Emails
                emp_email = data.get("employee_email")
                _send_email(emp_email, "Onboarding Documents Verified", 
                            "Your documents have been successfully verified. Your onboarding is now in progress.")
                
                manager_email = data.get("escalation_contact") or data.get("created_by")
                if manager_email and '@' in manager_email:
                    _send_email(manager_email, f"Onboarding Verified: {data.get('employee_name')}", 
                                f"Documents for {data.get('employee_name')} have been verified and workflow has started.")
                
                # Start workflow
                wf = db_queries.create_workflow(
                    workflow_type="employee_onboarding",
                    trigger_event="employee_onboarding",
                    entity_id=data.get("employee_id"),
                    input_data={
                        "request": f"Onboard {data.get('employee_name')} as {data.get('employee_role')} in {data.get('employee_department')}.",
                        "name": data.get("employee_name"),
                        "email": emp_email,
                        "role": data.get("employee_role"),
                        "department": data.get("employee_department"),
                        "submission_id": submission_id,
                        "config_id": data.get("config_id")
                    }
                )
                
                cur.execute("UPDATE onboarding_submissions SET workflow_id = %s WHERE id = %s", (wf["id"], submission_id))
                
                # Start async workflow in background
                get_or_create_queue(wf["id"])
                
                def run_bg(w_id, req_str):
                    asyncio.run(_run_workflow_bg_sync(w_id, req_str))
                import threading
                threading.Thread(target=run_bg, args=(wf["id"], wf["input_data"]["request"])).start()
                
                # Also update DB row for the workflow
                db_queries.update_workflow_status(wf["id"], "RUNNING")
                
            else:
                cur.execute("UPDATE onboarding_submissions SET status = 'DOCUMENTS_INCOMPLETE' WHERE id = %s", (submission_id,))
                emp_email = data.get("employee_email")
                _send_email(emp_email, "Onboarding Documents Incomplete", 
                            f"Your submission is incomplete or invalid. Reason: {result.get('reason', 'Missing required documents')}. Please submit again.")
                            
    except Exception as e:
        traceback.print_exc()

async def _run_workflow_bg_sync(workflow_id: str, user_request: str):
    """Background task wrapper."""
    try:
        await run_workflow(workflow_id, user_request)
    except Exception as e:
        traceback.print_exc()
        try:
            db_queries.update_workflow_status(workflow_id, "FAILED")
            queue = get_or_create_queue(workflow_id)
            await queue.put({
                "event_type": "workflow_complete",
                "agent": "system",
                "data": {"status": "FAILED", "error": str(e)[:500]},
            })
        except Exception:
            pass


@router.get("/api/onboarding/submissions")
def get_all_submissions():
    try:
        with get_conn() as conn:
            cur = conn.cursor()
            cur.execute("""
                SELECT s.id, s.status, s.created_at, s.workflow_id,
                       c.config_name,
                       e.name as employee_name
                FROM onboarding_submissions s
                JOIN onboarding_configs c ON s.config_id = c.id
                JOIN employees e ON s.employee_id = e.id
                ORDER BY s.created_at DESC
            """)
            cols = [desc[0] for desc in cur.description]
            return [dict(zip(cols, row)) for row in cur.fetchall()]
    except Exception as e:
        raise HTTPException(500, str(e))


@router.get("/api/onboarding/{submission_id}/status")
def get_submission_status(submission_id: int):
    """Lightweight polling endpoint — returns just the status and workflow_id."""
    try:
        with get_conn() as conn:
            cur = conn.cursor()
            cur.execute("""
                SELECT s.status, s.workflow_id
                FROM onboarding_submissions s
                WHERE s.id = %s
            """, (submission_id,))
            row = cur.fetchone()
            if not row:
                raise HTTPException(404, "Submission not found")
            cols = [desc[0] for desc in cur.description]
            return dict(zip(cols, row))
    except HTTPException:
        raise
    except Exception as e:
        raise HTTPException(500, str(e))


@router.get("/api/onboarding/{submission_id}")
def get_submission(submission_id: int):
    try:
        with get_conn() as conn:
            cur = conn.cursor()
            cur.execute("""
                SELECT s.*, 
                       c.config_name, c.department, c.deadline_days,
                       c.required_fields,
                       e.name as employee_name, e.email as employee_email
                FROM onboarding_submissions s
                JOIN onboarding_configs c ON s.config_id = c.id
                JOIN employees e ON s.employee_id = e.id
                WHERE s.id = %s
            """, (submission_id,))
            row = cur.fetchone()
            if not row:
                raise HTTPException(404, "Submission not found")
            cols = [desc[0] for desc in cur.description]
            
            # Unpack JSON strings if any so the frontend gets an object
            ret = dict(zip(cols, row))
            for jf in ('submitted_documents', 'submitted_details', 'required_documents', 'required_fields'):
                if isinstance(ret.get(jf), str):
                    try:
                        ret[jf] = json.loads(ret[jf])
                    except Exception:
                        pass
            # Ensure required_fields is always a list
            if ret.get('required_fields') is None:
                ret['required_fields'] = []
            return ret
            
    except HTTPException:
        raise
    except Exception as e:
        raise HTTPException(500, str(e))
