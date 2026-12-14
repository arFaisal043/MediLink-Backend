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

#### 1. Email Registration & Verification (Why Redis Before Database?)

**Problem:** Saving user credentials directly to PostgreSQL during `/register` before email verification creates unverified/spam rows in the database, lets unverified signups block real email addresses, and requires extra cleanup logic.

**Solution:** Temporarily store the hashed registration payload and 6-digit OTP in **Redis** with a 5-minute TTL. Only after the user verifies the OTP at `/verify-email` is the account persisted in PostgreSQL, auto-logged in with cookies, and cleared from Redis—otherwise Redis auto-expires it.

![Email Verification Flow](./docs/auth-diagrams/email-verification-flow.png)

#### 2. Google OAuth 2.0 Login & Credential Linking

Handles both brand-new Google users and the **edge case** where a user previously registered with email/password (`CREDENTIAL`) and later logs in with Google (`googleId` is linked to the existing verified account).

![Google Auth Flow](./docs/auth-diagrams/google-auth-flow.png)

#### 3. Forgot Password & Reset Password Flow

Uses **Redis** (in-memory RAM) for fast, auto-expiring temporary OTP storage, pre-fills the user's email in the reset route query string, and sends a security confirmation email once changed.

![Forgot and Reset Password Flow](./docs/auth-diagrams/forgot-reset-password-flow.jpg)