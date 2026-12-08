# STFOMS — Agent & Engineering Rules

All code, UI, and architecture contributions to the STFOMS project must strictly adhere to the rules below.

## 1. Technology Stack
- **Markup**: Semantic HTML5 (`<header>`, `<nav>`, `<main>`, `<section>`, `<article>`, `<table>`, etc.).
- **Styling**: Vanilla CSS3 only. **Do not** use CSS frameworks or utility libraries (e.g., no Bootstrap, no Tailwind CSS).
- **Client Scripting**: Vanilla ES6+ JavaScript (modules, `fetch`, `async/await`, standard DOM APIs). **Do not** introduce frontend frameworks (e.g., no React, Vue, Angular, jQuery).
- **Data Visualization**: Chart.js loaded via CDN.
- **Backend**: Node.js with Express.
- **Database**: MySQL accessed exclusively via `mysql2/promise`.

## 2. Visual Aesthetic & Design Tokens
Design an ultra-clean, minimalist enterprise UI inspired by Linear and Stripe:
- **Page Background**: `#F8FAFC` (off-white)
- **Card / Surface Background**: `#FFFFFF` (crisp white)
- **Borders**: `1px solid #E2E8F0`
- **Primary Text**: `#0F172A` (deep slate)
- **Secondary / Muted Labels**: `#64748B` (muted slate)
- **Primary Accent**: `#2563EB` (cobalt blue — single primary accent)

## 3. Strict UI Negative Constraints
- **NO** heavy drop shadows (`box-shadow` must remain absent or flat/minimal; rely on `1px` borders for elevation and separation).
- **NO** gradients (use flat, solid colors only).
- **NO** glassmorphism (no `backdrop-filter`, translucent blurred panels, etc.).
- **NO** neon colors.
- **NO** decorative icons or illustrations.
- **NO** bloated animations or heavy transitions.
- Keep layouts airy with generous whitespace, crisp `1px` borders, and clean, readable data tables.

## 4. Security Requirements
- **SQL Queries**: Use parameterized SQL queries (`?` placeholders via `mysql2/promise`) only. Never interpolate or concatenate user input into SQL strings.
- **Passwords**: Hash and verify all passwords with `bcrypt`. Never store or log plaintext passwords.
- **Authentication & Authorization**: Enforce JWT/session authentication and explicit role checks in backend middleware on all protected routes.
- **Secrets & Configuration**: Store database credentials, JWT/session secrets, and environment-specific configuration strictly in `.env` (never hardcode secrets in source files or commit `.env`).

## 5. Project Folder Structure
- `frontend/pages/` — Semantic HTML5 pages
- `frontend/css/` — Vanilla CSS3 stylesheets
- `frontend/js/` — Vanilla ES6+ client scripts
- `frontend/assets/` — Static assets
- `backend/routes/` — Express route handlers
- `backend/config/` — Database and environment configuration
- `backend/middleware/` — Auth, role-check, and error-handling middleware
- `database/` — SQL schemas, migrations, and seed scripts
- `docs/` — Project documentation
