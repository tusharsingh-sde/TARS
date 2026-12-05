<div align="center">

# TARS — Targeted AI Retail System

**Voice-native AI order-taking, deterministic ERP rules engine, and live manager-approval workspace for retail distribution.**

[![Live App](https://img.shields.io/badge/Live_Demo-Vercel-000000?style=for-the-badge&logo=vercel&logoColor=white)](https://tars-chi-nine.vercel.app)
[![Backend API](https://img.shields.io/badge/API-Azure_Container_Apps-0078D4?style=for-the-badge&logo=microsoftazure&logoColor=white)](https://tars-backend.calmpond-156b7e37.centralindia.azurecontainerapps.io/docs)
[![Container](https://img.shields.io/badge/GHCR-tars--backend:v1-181717?style=for-the-badge&logo=github&logoColor=white)](https://github.com/tusharsingh-sde/TARS)
![Python 3.12](https://img.shields.io/badge/Python-3.12-3776AB?style=flat-square&logo=python&logoColor=white)
![FastAPI](https://img.shields.io/badge/FastAPI-Async-009688?style=flat-square&logo=fastapi&logoColor=white)
![React + Vite](https://img.shields.io/badge/React_PWA-TypeScript-61DAFB?style=flat-square&logo=react&logoColor=black)
![Neon PostgreSQL](https://img.shields.io/badge/Neon-PostgreSQL-00E599?style=flat-square&logo=postgresql&logoColor=black)
![Tests](https://img.shields.io/badge/pytest-202%20passed-22C55E?style=flat-square)
![MyPy Strict](https://img.shields.io/badge/mypy-strict%20clean-3B82F6?style=flat-square)

</div>

---

## Overview

Field sales reps and shopkeepers place multi-SKU replenishment orders in fast, mixed-language conversations where manual billing and ERP validation slow down every visit. **TARS** bridges **Gemini Live bidirectional voice** with a **strict, deterministic ERP backend** — turning spoken or typed retail orders into rule-checked drafts, scheme-applied invoices, or manager-routed credit approval requests in real time.

No LLM hallucinations on pricing, stock, or credit limits: the voice model orchestrates tool calls, while all financial math, scheme rules, and state transitions are enforced server-side in Python and persisted to **Neon PostgreSQL**.

| Component | Stack | Production Deployment |
| :--- | :--- | :--- |
| **Client PWA** | React, TypeScript, Vite | [tars-chi-nine.vercel.app](https://tars-chi-nine.vercel.app) (Vercel) |
| **Backend & Orchestrator** | FastAPI, SQLAlchemy 2.0, `google-genai` | Azure Container Apps (`centralindia`, scale-to-zero) |
| **Voice Runtime** | Gemini Live (`gemini-3.8-live`) over WebSockets | Full-duplex audio + Hold-to-Talk & Barge-In |
| **Database** | Neon Serverless PostgreSQL (`psycopg` v3) | Pooled SSL connection, 10 normalized ERP tables |
| **Container Registry** | Docker (`python:3.12-slim`, non-root) | `ghcr.io/tusharsingh-sde/tars-backend:v1` |

---

## Interface Showcase

<div align="center">
<table>
  <tr>
    <td align="center" valign="top" width="33%">
      <img src="docs/screenshots/tars-1.webp" alt="Voice-First Capture (Idle)" width="260" />
      <p>
        <strong>Voice-First Capture (Idle)</strong><br />
        Mobile PWA entry screen featuring the 3D reactive orb, outlet selector, and Hold-to-Talk mic with keyboard fallback for natural Hinglish, Tanglish, and Marathi ordering.
      </p>
    </td>
    <td align="center" valign="top" width="33%">
      <img src="docs/screenshots/tars-2.webp" alt="Live Hold-to-Talk Streaming" width="260" />
      <p>
        <strong>Live Hold-to-Talk Streaming</strong><br />
        Real-time audio capture over WebSockets to Gemini Live with reactive orb feedback; releasing the mic triggers <code>audio_end</code> to lock the parsed items for review.
      </p>
    </td>
    <td align="center" valign="top" width="33%">
      <img src="docs/screenshots/tars-3.webp" alt="Editable Draft &amp; ERP Rules Gate" width="260" />
      <p>
        <strong>Editable Draft &amp; ERP Rules Gate</strong><br />
        Structured order draft (<code>Tiwari Provision Store</code>) supporting inline SKU quantity edits, shift-owner attribution (<code>Order given by</code>), live totals, and one-tap <strong>Save &amp; Verify Rules</strong> validation.
      </p>
    </td>
  </tr>
</table>
</div>

---

## System Architecture

```mermaid
flowchart LR
    subgraph Client["React + Vite PWA (Vercel)"]
        UI[Order / Approvals / History Views]
        MIC[Hold-to-Talk Audio & Barge-In]
        TRACE[Live SSE Trace Console]
    end

    subgraph Backend["FastAPI Backend (Azure Container Apps · Single Replica)"]
        REST[REST ERP & Order APIs]
        WS["/ws/voice/{session_id}"]
        SSE["/api/trace/stream (SSE Hub)"]
        ORCH[OrderOrchestrator & State Machine]
        RULES[Deterministic ERP Rules Engine]
        BRIDGE[GeminiLiveBridge]
    end

    subgraph External["Cloud Services"]
        GEMINI[(Gemini Live API)]
        NEON[(Neon Serverless PostgreSQL)]
    end

    UI <-->|HTTPS JSON| REST
    MIC <-->|WSS Audio + Control Signals| WS
    TRACE <---|Server-Sent Events| SSE
    REST --> ORCH
    WS --> BRIDGE
    BRIDGE <-->|Bidirectional Stream| GEMINI
    BRIDGE <--> ORCH
    ORCH --> RULES
    ORCH -.->|Live Events| SSE
    RULES <-->|SQLAlchemy 2.0 + psycopg| NEON
```

---

## Key Engineering Highlights

### 1. Barge-In Safe Voice State Machine
- **Session Continuity:** `/ws/voice/{session_id}` reuses existing `OrderOrchestrator` instances across REST and WebSocket interactions without overwriting active draft state.
- **Transactional Barge-In:** When Gemini emits a `BargeInEvent` or the client sends `{"type": "barge_in"}`, `handle_barge_in()` resets `read_back_spoken`, rolls `CONFIRMING` orders back to `DRAFT` in the database, and pushes the synchronized order payload to the client.
- **Explicit Turn Control:** Hold-to-Talk release events (`audio_end` / `turn_complete`) are forwarded directly to the Gemini Live session via `bridge.signal_audio_end()`.

### 2. Deterministic ERP & Approval Engine
- **Normalized 10-Table Schema:** Models `outlets`, `outlet_aliases`, `skus`, `sku_aliases`, `schemes`, `orders`, `order_lines`, `invoices`, `approval_requests`, and `audit_events`.
- **Policy Enforcement:** Validates SKU availability, computes trade schemes (e.g., `SCH-001` 5% / 500 bps), enforces outlet credit ceilings, and automatically diverts credit-breach orders into an interactive Manager Approvals workflow.
- **Shift-Owner Attribution & Persistence:** Tracks `ordered_by` per order via `PATCH /api/orders/{order_id}` and hydrates cross-session order history directly from PostgreSQL (`GET /api/orders`).

### 3. Real-Time Observability
- Every orchestrator step, tool invocation, and rule evaluation streams over Server-Sent Events (`/api/trace/stream`) into the frontend Trace inspector for live debugging and demo transparency.

### 4. Dialect-Aware Serverless Persistence
- Automatically adapts between SQLite (zero-config local dev and CI test runs) and Neon Serverless PostgreSQL (`postgresql+psycopg://` with `pool_pre_ping=True`, `pool_recycle=300`, and connection-pool disposal before demo resets).
- Auto-provisions schema and seeds 30 realistic retail outlets, SKU catalog, and active trade schemes on first boot against an empty database.

---

## API & Realtime Surface

| Protocol | Endpoint | Purpose |
| :--- | :--- | :--- |
| **GET** | `/health` | Container liveness probe & service version |
| **GET** | `/api/outlets` | Fetch seeded retail outlets and credit profiles |
| **GET** | `/api/orders` | List persisted orders with eager-loaded lines (newest first) |
| **PATCH** | `/api/orders/{order_id}` | Update order metadata (e.g., `ordered_by` contact attribution) |
| **POST** | `/api/admin/reset-demo` | Safely dispose pool, rebuild schema, and re-seed demo dataset |
| **GET** | `/api/trace/stream` | Real-time SSE stream of agent tool calls and ERP rule traces |
| **WS** | `/ws/voice/{session_id}` | Full-duplex voice bridge (`audio_end`, `barge_in`, live state push) |

---

## Repository Structure

```plaintext
TARS/
├── backend/
│   ├── app/
│   │   ├── agent/         # OrderOrchestrator, tool dispatch, barge-in lifecycle
│   │   ├── erp/           # SQLAlchemy models, Pydantic schemas, repository & rules
│   │   ├── voice/         # GeminiLiveBridge & WebSocket protocol handlers
│   │   ├── config.py      # Pydantic settings (DB, Gemini, dynamic CORS)
│   │   └── main.py        # FastAPI app, lifespan seeding, REST/SSE/WS routes
│   ├── scripts/           # rehearse_demo.py (automated 4-scene demo runner)
│   ├── tests/             # 202 unit, ERP rules, API, and voice bridge tests
│   ├── Dockerfile         # Non-root Python 3.12 container build
│   └── pyproject.toml
├── frontend/
│   └── src/
│       ├── hooks/         # useTarsSession (REST + SSE + WS + History sync)
│       ├── types/         # Strongly typed DTO contracts
│       └── views/         # Order, Approvals, History, and Trace views
├── data/                  # Seed CSVs (outlets, catalog SKUs, trade schemes)
├── deploy/                # Cloud Run & container build manifests
├── demo/                  # Rehearsal script & walkthrough scenarios
└── docs/                  # System architecture & entity diagrams
```

---

## Environment Variables

### Backend (`backend/.env`)

| Variable | Required | Description |
| :--- | :--- | :--- |
| `TARS_DATABASE_URL` | Yes | Neon pooled Postgres URL (`postgresql://...?sslmode=require`) or local SQLite URL |
| `TARS_GEMINI_API_KEY` | Yes | Google AI Studio / Gemini API key |
| `TARS_GEMINI_MODEL` | No | Voice model identifier (default: `gemini-3.8-live`) |
| `TARS_ALLOWED_ORIGINS` | Yes | Comma-separated CORS origins (no trailing slashes) or `*` |

### Frontend (`frontend/.env.local`)

| Variable | Required | Description |
| :--- | :--- | :--- |
| `VITE_API_URL` | Yes | Base URL of the FastAPI backend (e.g., `http://localhost:8000`) |

---

## Local Development

### Prerequisites
- Python 3.12+
- Node.js 20+
- Neon PostgreSQL connection string (or leave default SQLite for local testing)

### 1. Run the Backend

```bash
cd backend
python -m venv .venv

# Windows (PowerShell)
.venv\Scripts\Activate.ps1

# Linux / macOS / WSL
source .venv/bin/activate

pip install -e ".[dev]"
cp .env.example .env    # Configure TARS_GEMINI_API_KEY & TARS_DATABASE_URL
uvicorn app.main:app --reload --port 8000
```

On an empty database, the FastAPI lifespan hook automatically creates all 10 tables and seeds the retail dataset. Swagger UI is available at `http://localhost:8000/docs`.

### 2. Run the Frontend

```bash
cd frontend
npm install
cp .env.example .env.local    # Set VITE_API_URL=http://localhost:8000
npm run dev
```

Open `http://localhost:5173`. Confirm the emerald connection indicator next to **TARS** and **SSE Live** inside the Trace tab.

---

## Verification & Quality Gates

All backend and frontend quality checks are strictly enforced before container builds:

```bash
# 1. Backend test suite (202 passed)
cd backend && pytest tests -v

# 2. Strict static typing across all backend modules
mypy --strict app

# 3. Linting & style compliance
ruff check app tests scripts

# 4. Automated 4-scene end-to-end demo rehearsal (double run, 0 regressions)
python scripts/rehearse_demo.py

# 5. Frontend TypeScript & production bundle check
cd ../frontend && npm run build
```

---

## Production Deployment Notes

- **Docker Build Context:** Always build the backend image from the repository root so `data/` seed files are bundled while `.dockerignore` strips `.env`, local `.db` files, and caches:
  ```bash
  docker build -f backend/Dockerfile -t ghcr.io/tusharsingh-sde/tars-backend:v1 .
  ```
- **Single-Replica Constraint (`--max-replicas 1`):** Active voice sessions (`_sessions`) and the live SSE hub (`_trace_hub`) are maintained in-process for low-latency event fanout. Deploying with `min-replicas: 0` and `max-replicas: 1` guarantees session affinity between REST calls, SSE streams, and WebSocket upgrades while preserving scale-to-zero cost efficiency.
- **CORS Exact Matching:** Configure `TARS_ALLOWED_ORIGINS` without trailing slashes (e.g., `https://tars-chi-nine.vercel.app`) to match browser `Origin` headers strictly.

---

<div align="center">
Built by <a href="https://github.com/tusharsingh-sde">Tushar Singh</a>
</div>
