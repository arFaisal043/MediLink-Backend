# MediLink - Healthcare Software Solution 
 
An online consultation platform that connects patients with doctors. Patients book a slot on a doctor's published schedule, pay upfront, join a video call, and receive a digital prescription by email. Admins approve doctors and manage accounts.
 
> **Status:** In development. See [REQUIREMENTS.md](./REQUIREMENTS.md) for the full specification. and [System Architecture](https://excalidraw.com/#json=rlVKghoKyIqTs97pGvXgf,fw19LuhXYivcrQtRJ9hWmQ)
 
## Features
 
**Patient**
- Register with email and OTP, or sign in with Google
- Browse doctors and today's available schedules
- Book a slot, pay online, and get a serial number
- Cancel an appointment (refund if more than 1 hour before start)
- Join the video call and receive the prescription by email

**Doctor**
- Apply to join, then log in after admin approval
- Create and publish daily schedules in 20-minute slots
- Manage appointments: booked, ongoing, completed
- Write prescriptions with medicines and doses

**Admin and Super Admin**
- Approve or reject doctor applications
- Block or unblock doctors and patients
- Create admins (Super Admin also creates Super Admins and manages admins)

## Tech stack
 
| Layer | Technology |
|---|---|
| Frontend | Next.js, TypeScript, Tailwind CSS |
| Backend | Node.js, Express, TypeScript |
| Database | PostgreSQL, Prisma |
| Cache and queue | Redis, BullMQ |
| Tooling | pnpm workspaces, Zod, Docker, CI/CD |
| Testing | Vitest or Jest, Supertest, Playwright |

---

## Authentication & Authorization Module (`/api/v1/auth`)

MediLink implements a security-focused, multi-provider authentication and role-based access control (RBAC) system built for patient self-service and staff/doctor workflows.

### Auth Features

- **Two-Step Email Registration (Redis-Staged):** Validates input with Zod, hashes passwords with `bcryptjs`, and stores pending registration data + a 6-digit `crypto.randomInt` OTP in **Redis** (5-minute TTL). Users are written to PostgreSQL **only after OTP verification**, followed by a welcome email and automatic login.
- **Dual-Token JWT Session (`Access` + `Refresh`):** Issues short-lived access tokens and 7-day refresh tokens in `httpOnly` cookies (and response payload), with refresh-token verification and rotation (`POST /refresh-token`).
- **Google OAuth 2.0 Sign-In & Account Linking:** Verifies Google ID tokens server-side using `google-auth-library`. Automatically handles first-time Google sign-up (defaulting to `PATIENT` with `emailVerified: true`) and links `googleId` when an existing verified email/password patient signs in with Google.
- **Forgot & Reset Password Flow:** Sends a time-limited 6-digit OTP stored in Redis, resets the hashed password after verification, invalidates the OTP immediately, and sends a password-changed security notification email.
- **Role-Based Access Control (RBAC) & Account Status Guard:** Protects routes via `auth(...roles)` middleware across `SUPER_ADMIN`, `ADMIN`, `DOCTOR`, and `PATIENT`, enforcing `ACTIVE`, `BLOCKED`, and `DELETED` account states.
- **API Hardening & Startup Seeding:** Global `helmet` headers, IP-based `express-rate-limit` (100 req / 15 min on `/api`), strict Zod password complexity rules, password field omission (`omit: { password: true }`), and automated startup seeding for `SUPER_ADMIN`, `ADMIN`, and `DOCTOR` test accounts.

### Auth Technologies & Libraries

| Capability | Technology / Package |
|---|---|
| Token Auth | `jsonwebtoken` (Access & Refresh JWT), `cookie-parser` |
| Password Hashing | `bcryptjs` |
| OTP Generation & Temp Store | Node `crypto.randomInt`, `redis` (5-min TTL) |
| Google OAuth | `google-auth-library` (`OAuth2Client.verifyIdToken`) |
| Email & Templates | `nodemailer` (Gmail SMTP), `ejs` HTML templates |
| Validation & Security | `zod`, `helmet`, `express-rate-limit`, `cors` |
| Persistence | PostgreSQL + Prisma (`User` & `Patient` models) |

### Auth API Endpoints

Base path: `/api/v1/auth`

| Method | Endpoint | Access | Description |
|---|---|---|---|
| `POST` | `/register` | Public | Validate patient data, store temp payload + OTP in Redis (5m), send verification email |
| `POST` | `/verify-email` | Public | Verify Redis OTP, create `User` & `Patient` in PostgreSQL, send welcome email, set auth cookies |
| `POST` | `/login` | Public | Authenticate email/password, check account status, issue `accessToken` & `refreshToken` |
| `POST` | `/google` | Public | Verify Google `idToken`, sign in / link account / register `PATIENT`, issue auth cookies |
| `POST` | `/refresh-token` | Cookie (`refreshToken`) | Verify refresh token & active user status, issue new `accessToken` & `refreshToken` |
| `POST` | `/forgot-password` | Public | Verify user status, generate 6-digit OTP in Redis (5m), send reset OTP email |
| `POST` | `/reset-password` | Public | Verify Redis OTP & password match, update hashed password, send confirmation email |
| `GET` | `/me` | Authenticated (All Roles) | Return current authenticated user profile (password omitted) |

---

### Auth Architecture & Flow Diagrams

#### 1. High-Level Auth Architecture

```mermaid
flowchart LR
    Client["Client (Next.js / Browser)"] -->|"HTTPS + Cookies / Bearer"| Guard["Helmet + Rate Limiter + CORS"]
    Guard --> Router["/api/v1/auth Router"]
    Router --> Zod["Zod Validation Middleware"]
    Router --> RBAC["auth(...roles) Middleware"]
    Zod --> Controller["AuthController"]
    RBAC --> Controller
    Controller --> Service["AuthService"]
    Service -->|"Users & Patients"| Postgres[("PostgreSQL (Prisma)")]
    Service -->|"OTP & Pending Reg (5m TTL)"| Redis[("Redis")]
    Service -->|"Verify ID Token"| Google["Google OAuth2"]
    Service -->|"EJS Templates"| Mailer["Nodemailer (Gmail)"]
```

#### 2. Email Registration & Verification (Why Redis Before Database?)

**Problem:** Saving user credentials directly to PostgreSQL during `/register` before email verification creates unverified/spam rows in the database, lets unverified signups block real email addresses, and requires extra cleanup logic.

**Solution:** Temporarily store the hashed registration payload and 6-digit OTP in **Redis** with a 5-minute TTL. Only after the user verifies the OTP at `/verify-email` is the account persisted in PostgreSQL, auto-logged in with cookies, and cleared from Redis—otherwise Redis auto-expires it.

```mermaid
sequenceDiagram
    actor U as User
    participant API as Backend (/api/v1/auth)
    participant R as Redis (TTL: 5 min)
    participant Mail as Gmail (Nodemailer)
    participant DB as PostgreSQL (Prisma)

    U->>API: POST /register (name, email, password, patient?)
    API->>DB: Check if email already exists
    DB-->>API: Not found
    API->>API: Hash password (bcrypt) & generate 6-digit OTP
    API->>R: SET otp & hashed registration data (EX 300s)
    API->>Mail: Send verify-email.ejs (OTP)
    API-->>U: 201 Created ("Send Verification OTP Code on Gmail")

    U->>API: POST /verify-email (email, otp)
    API->>R: GET registration data & OTP
    API->>API: Compare OTP
    API->>DB: Create User (emailVerified: true) + Patient
    API->>R: DEL otp & registration data
    API->>Mail: Send welcome.ejs
    API-->>U: Set httpOnly cookies (accessToken, refreshToken) + Auto Login
```

#### 3. Google OAuth 2.0 Login & Credential Linking

Handles both brand-new Google users and the **edge case** where a user previously registered with email/password (`CREDENTIAL`) and later logs in with Google (`googleId` is linked to the existing verified account).

```mermaid
flowchart TD
    A["Client clicks 'Login with Google'"] --> B["Google returns Google ID Token"]
    B --> C["POST /api/v1/auth/google { idToken }"]
    C --> D["OAuth2Client.verifyIdToken()"]
    D --> E{"User exists with email + googleId?"}
    E -- Yes --> F["Check ACTIVE / not deleted"]
    E -- No --> G{"Verified CREDENTIAL user exists with same email?"}
    G -- Yes --> H["Check verified, ACTIVE, not deleted"]
    H --> I["Link googleId to existing User in DB"]
    I --> F
    G -- No --> J["Create User (role: PATIENT, authProvider: GOOGLE, emailVerified: true) + Patient"]
    J --> F
    F --> K["Issue accessToken & refreshToken (httpOnly cookies)"]
    K --> L["Redirect to /dashboard"]
```

#### 4. Forgot Password & Reset Password Flow

Uses **Redis** (in-memory RAM) for fast, auto-expiring temporary OTP storage, pre-fills the user's email in the reset route query string, and sends a security confirmation email once changed.

```mermaid
sequenceDiagram
    actor U as User
    participant UI as Frontend (/login -> /forget-password -> /reset-password)
    participant API as Backend (/api/v1/auth)
    participant R as Redis (TTL: 5 min)
    participant DB as PostgreSQL (Prisma)
    participant Mail as Gmail (Nodemailer)

    U->>UI: Click "Forget Password" & submit email
    UI->>API: POST /forgot-password { email }
    API->>DB: Verify user exists, verified, active, & non-Google
    API->>R: SET forgot-password-otp:{email} (EX 300s)
    API->>Mail: Send forgot-password.ejs (6-digit OTP)
    API-->>UI: 200 OK
    UI->>UI: Navigate to /reset-password?email=user@example.com

    U->>UI: Enter OTP, newPassword, confirmPassword
    UI->>API: POST /reset-password
    API->>R: GET & verify OTP
    API->>API: Validate password match & hash with bcrypt
    API->>DB: Update User.password
    API->>R: DEL forgot-password-otp:{email}
    API->>Mail: Send reset-password.ejs ("Your Password is Changed")
    API-->>UI: 200 OK -> Redirect to /login
```