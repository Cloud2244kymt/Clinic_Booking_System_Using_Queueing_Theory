# main.py — Dental clinic booking (variable service times, M/M/1)
import os
import re
from datetime import datetime, timedelta, time, date as Date
from typing import Literal, Optional, Dict, Any, Tuple, List

from fastapi import FastAPI, Depends, Request, HTTPException, Query
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel, Field
from pymongo import MongoClient, ReturnDocument, ASCENDING
from pymongo.errors import DuplicateKeyError
from pymongo.database import Database
from dotenv import load_dotenv
from twilio.rest import Client

load_dotenv()

#TWILIO
TWILIO_SID = os.getenv("TWILIO_SID")
TWILIO_AUTH = os.getenv("TWILIO_AUTH")
TWILIO_FROM = os.getenv("TWILIO_FROM")                # e.g. +18504937903
TWILIO_MESSAGING_SID = os.getenv("TWILIO_MESSAGING_SID")  # optional MG... id

def send_sms(to_number: str, body: str):
    """Send SMS via Twilio. Uses Messaging Service if provided, else TWILIO_FROM."""
    if not (TWILIO_SID and TWILIO_AUTH and (TWILIO_FROM or TWILIO_MESSAGING_SID)):
        print("⚠️ SMS not configured. Would have sent to", to_number, ":", body)
        return
    try:
        client = Client(TWILIO_SID, TWILIO_AUTH)
        kwargs = {"to": to_number, "body": body}
        if TWILIO_MESSAGING_SID:
            kwargs["messaging_service_sid"] = TWILIO_MESSAGING_SID
        else:
            kwargs["from_"] = TWILIO_FROM
        client.messages.create(**kwargs)
        print(f"✅ SMS sent to {to_number}")
    except Exception as e:
        print("⚠️ SMS failed:", e)


def to_e164(phone: str, default_country_code: str = "95") -> str:
    """Convert 09… or local digits to +<cc>… for Twilio."""
    if not phone:
        return phone
    p = re.sub(r"\D", "", phone)  # keep digits only
    if phone.startswith("+"):
        return "+" + p  # already had +
    if p.startswith("0"):
        return f"+{default_country_code}{p[1:]}"
    # If user typed without 0 or +, assume it's local and prepend cc
    return f"+{default_country_code}{p}"

# ---------- CONFIG ----------
MONGODB_URI = os.getenv("MONGODB_URI", "mongodb://127.0.0.1:27017")
DB_NAME = os.getenv("DB_NAME", "clinicBookingDB")

# Session windows (4h each by default)
SESSION_WINDOWS: Dict[str, Tuple[time, time]] = {
    "AM": (time(7, 0), time(11, 0)),
    "PM": (time(16, 0), time(20, 0)),
}

# Booking rules
MAX_DAYS_AHEAD = 14              # today .. today+13
TZ_OFFSET_MIN = 390              # Yangon UTC+06:30

# Default services (minutes)
DEFAULT_SERVICES: List[Dict[str, Any]] = [
    {"code": "CONSULT", "name": "Discuss with Dentist", "minutes": 20},
    {"code": "FILL",    "name": "Tooth Filling",        "minutes": 40},
    {"code": "CLEAN",   "name": "Cleaning & Scaling",   "minutes": 30},
    {"code": "EXTRACT", "name": "Tooth Extraction",     "minutes": 45},
    {"code": "ROOTCAN", "name": "Root Canal (visit)",   "minutes": 60},
]

# ---------- APP ----------
app = FastAPI(title="Dental Clinic Queueing API")

# --- CORS (dev) ---
ALLOWED_ORIGINS = ["http://localhost:5173", "http://127.0.0.1:5173"]

app.add_middleware(
    CORSMiddleware,
    allow_origins=["http://localhost:5173", "http://127.0.0.1:5173", "*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)



client: MongoClient = None  # type: ignore
db = None  # type: ignore

def get_db() -> Database:
    # use the global db initialized in startup()
    if db is None:
        raise HTTPException(500, "Database not initialized yet.")
    return db

# ---------- UTILS ----------
def now_local() -> datetime:
    return datetime.utcnow() + timedelta(minutes=TZ_OFFSET_MIN)

def today_local() -> Date:
    return now_local().date()

def session_minutes(session_key: Literal["AM", "PM"]) -> int:
    s, e = SESSION_WINDOWS[session_key]
    delta = (datetime.combine(today_local(), e) -
             datetime.combine(today_local(), s))
    return delta.seconds // 60

def session_bounds_local(date_str: str, session_key: Literal["AM","PM"]) -> Tuple[datetime, datetime]:
    s, e = SESSION_WINDOWS[session_key]
    d = datetime.strptime(date_str, "%Y-%m-%d").date()
    start_local = datetime.combine(d, s)
    end_local   = datetime.combine(d, e)
    return start_local, end_local

def validate_date(date_str: str, *, allow_past_view: bool = False) -> Date:
    d = datetime.strptime(date_str, "%Y-%m-%d").date()
    t = today_local()
    # helpful debug to see what's happening
    print(f"[validate_date] input={d} today_local={t} offset_min={TZ_OFFSET_MIN}")

    if not allow_past_view and d < t:
        raise HTTPException(400, "Cannot book a past date.")
    if d > t + timedelta(days=MAX_DAYS_AHEAD - 1):
        raise HTTPException(400, f"Please choose a date within the next {MAX_DAYS_AHEAD} days.")
    return d


def get_service_or_400(code: str) -> Dict[str, Any]:
    svc = db.services.find_one({"code": code}, {"_id": 0})
    if not svc:
        raise HTTPException(400, f"Unknown service code: {code}")
    return svc

def ensure_session_doc(date_str: str, session: Literal["AM","PM"]) -> Dict[str, Any]:
    """
    Per-day/session counter with minutes granularity.
    Repairs legacy docs that may be missing `next_minute`/`booking_count` or have old totals.
    """
    total_min = session_minutes(session)

    # Create if missing
    doc = db.sessions.find_one_and_update(
        {"date": date_str, "session": session},
        {"$setOnInsert": {
            "total_minutes": total_min,
            "next_minute": 0,
            "booking_count": 0,
        }},
        upsert=True,
        return_document=ReturnDocument.AFTER,
    )

    # Fix legacy docs
    fix: Dict[str, Any] = {}
    if "next_minute" not in doc:
        # best effort: start at 0 if we can't infer legacy value
        fix["next_minute"] = 0
    if "booking_count" not in doc:
        fix["booking_count"] = 0
    if int(doc.get("total_minutes", 0)) != total_min:
        fix["total_minutes"] = total_min

    if fix:
        doc = db.sessions.find_one_and_update(
            {"_id": doc["_id"]},
            {"$set": fix},
            return_document=ReturnDocument.AFTER,
        )

    return doc


def mm1_metrics(avg_minutes: int) -> Dict[str, Any]:
    """Display-only queue info (M/M/1 with target utilization)."""
    mu = 60.0 / max(1, avg_minutes)     # service rate per hour
    lam = mu * 0.85                      # target 85% utilization
    if lam >= mu:
        lam = mu * 0.95
    Wq = (lam / mu) / (mu - lam)         # hours
    return {"mu_per_hr": round(mu, 2), "lambda_per_hr_est": round(lam, 2), "Wq_hours_est": round(Wq, 2)}

def dedupe_bookings_date_phone() -> int:
    """
    Keep earliest booking per (date, phone). Remove later duplicates.
    Returns number of deleted docs.
    """
    pipeline = [
        {"$sort": {"created_at": 1, "_id": 1}},
        {"$group": {
            "_id": {"date": "$date", "phone": "$phone"},
            "keep": {"$first": "$_id"},
            "all": {"$push": "$_id"},
            "count": {"$sum": 1},
        }},
        {"$match": {"count": {"$gt": 1}}},
    ]
    dups = list(db.bookings.aggregate(pipeline))
    removed = 0
    for g in dups:
        keep_id = g["keep"]
        to_delete = [x for x in g["all"] if x != keep_id]
        if to_delete:
            db.bookings.delete_many({"_id": {"$in": to_delete}})
            removed += len(to_delete)
    return removed


# ---------- MODELS ----------
class BookingIn(BaseModel):
    date: str
    session: Literal["AM", "PM"]
    patient_type: Literal["new", "returning"] = Field(..., description="new|returning")
    service_code: Optional[str] = Field(None, description="Required if returning; ignored if new.")
    full_name: str
    phone: str
    notes: Optional[str] = ""


# ---------- STARTUP ----------
@app.on_event("startup")
def startup():
    global client, db
    client = MongoClient(MONGODB_URI)
    db = client[DB_NAME]

    # sessions index
    db.sessions.create_index([("date", ASCENDING), ("session", ASCENDING)], unique=True)

    # drop legacy indexes if they exist (ignore errors)
    for idx in [
        "date_1_session_1_start_minute_1",
        "date_1_session_1_slot_index_1",
        "unique_slot_per_session",
        "uniq_booking_per_phone_per_date",
        "ix_date_phone",
        "ix_date_session_start_minute",
    ]:
        try:
            db.bookings.drop_index(idx)
        except Exception:
            pass

    # dedupe and create unique (date, phone) index; fallback to non-unique if needed
    try:
        removed = dedupe_bookings_date_phone()
        if removed:
            print(f"🧹 Deduped {removed} duplicate booking(s) by (date, phone).")
        db.bookings.create_index(
            [("date", ASCENDING), ("phone", ASCENDING)],
            unique=True,
            name="uniq_booking_per_phone_per_date",
        )
    except Exception as e:
        print("⚠️ Could not create unique (date, phone) index:", e)
        db.bookings.create_index([("date", ASCENDING), ("phone", ASCENDING)], name="ix_date_phone")

    # helpful read index (NOT unique)
    db.bookings.create_index(
        [("date", ASCENDING), ("session", ASCENDING), ("start_minute", ASCENDING)],
        name="ix_date_session_start_minute",
    )

    # services index + seed (idempotent)
    db.services.create_index([("code", ASCENDING)], unique=True)
    for svc in DEFAULT_SERVICES:
        db.services.update_one({"code": svc["code"]}, {"$set": svc}, upsert=True)

    print("✅ Connected to MongoDB")


# ---------- ROUTES ----------
@app.get("/")
def root():
    return {
        "service": "Dental Clinic Queueing API",
        "try": ["/health", "/services", "/sessions?date=YYYY-MM-DD&service_code=...", "/bookings", "/docs"],
    }

@app.get("/health")
def health():
    return {"ok": True, "now_local": now_local().isoformat(timespec="minutes")}

@app.get("/services")
def list_services():
    return list(db.services.find({}, {"_id": 0}).sort("name", ASCENDING))

@app.get("/sessions")
def get_sessions(date: str, service_code: Optional[str] = Query(None)):
    validate_date(date)
    # reference service for "how many can fit" math
    ref_svc = (
        db.services.find_one({"code": service_code}, {"_id": 0})
        if service_code else
        db.services.find_one({"code": "CONSULT"}, {"_id": 0})
    )
    if not ref_svc:
        raise HTTPException(500, "Services not configured.")
    ref_min = int(ref_svc["minutes"])

    out: Dict[str, Any] = {}
    for ses in ("AM", "PM"):
        doc = ensure_session_doc(date, ses)
        total = int(doc["total_minutes"])
        used  = int(doc["next_minute"])
        remaining_min = max(total - used, 0)

        start_local, _ = session_bounds_local(date, ses)
        next_time_local = start_local + timedelta(minutes=used) if remaining_min > 0 else None

        out[ses] = {
            "total_minutes": total,
            "used_minutes": used,
            "remaining_minutes": remaining_min,
            "next_available_local": next_time_local.strftime("%Y-%m-%d %H:%M") if next_time_local else None,
            "can_fit_ref_service": remaining_min // ref_min,
            "ref_service_code": ref_svc["code"],
            "mm1": mm1_metrics(ref_min),
        }
    return out

@app.post("/bookings")
def create_booking(b: BookingIn):
    # 1) validate date & service
    validate_date(b.date)

    if b.patient_type == "new":
        svc = get_service_or_400("CONSULT")
    else:
        if not b.service_code:
            raise HTTPException(400, "Returning patients must choose a service.")
        svc = get_service_or_400(b.service_code)

    duration = int(svc["minutes"])
    if duration <= 0:
        raise HTTPException(400, "Invalid service duration.")

    # Optional: quick guard against duplicates before DB unique index
    if db.bookings.find_one({"date": b.date, "phone": b.phone}):
        raise HTTPException(409, "You already have a booking on this date with this phone number.")

    # 2) ensure session doc
    ses_doc = ensure_session_doc(b.date, b.session)
    total = int(ses_doc["total_minutes"])
    used  = int(ses_doc["next_minute"])

    # 3) capacity check
    if used + duration > total:
        raise HTTPException(409, "This session cannot fit the selected service length. Try another session or date.")

    # 4) atomic claim
    claimed = db.sessions.find_one_and_update(
        {"_id": ses_doc["_id"], "next_minute": used},
        {"$inc": {"next_minute": duration, "booking_count": 1}},
        return_document=ReturnDocument.BEFORE,
    )
    if not claimed:
        raise HTTPException(423, "Please try again (another booking just occurred).")

    start_minute = int(claimed["next_minute"])
    start_local_dt, _ = session_bounds_local(b.date, b.session)
    arrival_local = (start_local_dt + timedelta(minutes=start_minute)).strftime("%Y-%m-%d %H:%M")

    # 5) write booking
    payload = {
        "date": b.date,
        "session": b.session,
        "patient_type": b.patient_type,
        "service_code": svc["code"],
        "service_name": svc["name"],
        "duration_min": duration,
        "start_minute": start_minute,
        "arrival_local": arrival_local,
        "full_name": b.full_name,
        "phone": b.phone,
        "notes": b.notes,
        "created_at": datetime.utcnow(),
    }
    try:
        db.bookings.insert_one(payload)
    except DuplicateKeyError:
        # in case the unique (date,phone) index is active and another write slipped in
        raise HTTPException(409, "You already have a booking on this date with this phone number.")
    # ✅ SEND SMS CONFIRMATION (non-blocking; won’t crash your API if Twilio isn’t set)
  # 6) send SMS (best-effort; won't crash your API)
    try:
        msg = (
            f"Hello {payload['full_name']}, your booking is confirmed on "
            f"{payload['date']} {payload['session']} at Sunrise Dental. "
            "Please arrive 5 minutes early."
        )
        # Ensure phone is in E.164 format for Twilio (+959..., +1..., etc.)
        #to_number = to_e164(payload["phone"], "95")  # 95 = Myanmar country code
        #send_sms(to_number, msg)
    except Exception as e:
        print("⚠️ Non-fatal: SMS send error:", e)

    # 7) response
    return {
        "message": "Booking confirmed.",
        "date": b.date,
        "session": b.session,
        "patient_type": b.patient_type,
        "service_code": svc["code"],
        "service_name": svc["name"],
        "duration_min": duration,
        "arrival_time_local": arrival_local,
        "tips": "Please arrive 5 minutes early.",
        "mm1": mm1_metrics(duration),
    }
@app.get("/patients")
def get_patients(
    _db: Database = Depends(get_db),
    date: Optional[str] = None,                  # ?date=YYYY-MM-DD
    session: Optional[Literal["AM", "PM"]] = None,  # ?session=AM|PM
) -> List[dict]:
    query: Dict[str, Any] = {}
    if date:
        query["date"] = date
    if session:
        query["session"] = session

    # NOTE: read from bookings (this is where you insert)
    docs = list(
        _db["bookings"]
        .find(query, {"_id": 0})
        .sort([("date", ASCENDING), ("session", ASCENDING), ("start_minute", ASCENDING)])
    )
    return docs
@app.get("/bookings")
def list_bookings(
    date: Optional[str] = None,                       # ?date=YYYY-MM-DD
    session: Optional[Literal["AM","PM"]] = None,     # ?session=AM|PM
) -> List[dict]:
    if db is None:
        raise HTTPException(500, "DB not initialized")

    query: Dict[str, Any] = {}
    if date:
        query["date"] = date
    if session:
        query["session"] = session

    docs = list(
        db.bookings
          .find(query, {"_id": 0})
          .sort([("date", ASCENDING), ("session", ASCENDING), ("start_minute", ASCENDING)])
    )
    return docs
@app.get("/bookings-by-date")
def bookings_by_date(date: str) -> List[dict]:
    validate_date(date, allow_past_view=True)
    return list(
        db.bookings
          .find({"date": date}, {"_id": 0})
          .sort([("session", ASCENDING), ("start_minute", ASCENDING)])
    )
