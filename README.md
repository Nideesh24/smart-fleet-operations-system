# 🚌 Smart Transit & Fleet Operations Management System (STFOMS)

A full-stack, role-based web application for managing public and private transit operations—covering fleet inventory, driver compliance, route planning, conflict-checked trip scheduling, seat bookings, maintenance logs, and real-time operational analytics.

**Live Demo:** [https://smart-fleet-operations-system-backe.vercel.app/pages/login.html](https://smart-fleet-operations-system-backe.vercel.app/pages/login.html)

---

## ✨ Key Features

- **Operations Dashboard:** Real-time KPI summary cards tracking active vehicles, scheduled trips, passenger bookings, revenue, and urgent document expiry alerts.
- **Conflict-Checked Trip Scheduler:** Automatically blocks trip creation or updates if:
  - The assigned vehicle or driver has an overlapping trip window.
  - The vehicle's insurance or fitness certificate is expired.
  - The driver's licence is expired or unavailable.
  - The vehicle is currently under maintenance or inactive.
- **Fleet & Driver Compliance Management:** Full CRUD tracking for vehicles (registration number, type, seating capacity, insurance & fitness expiry dates, operational status) and drivers (licence details, expiry dates, availability).
- **Route & Stop Management:** Standardized transit corridors (`RT-101` to `RT-106`) with origin, destination, distance, and ordered stops.
- **Passenger Booking & Seat Allocation:** Real-time seat availability checks, capacity enforcement to prevent overbooking, fare calculation, and booking cancellations.
- **Maintenance Logs:** Preventive and corrective maintenance tracking linked directly to vehicle operational statuses.
- **Analytics & Reporting Engine:** Interactive **Chart.js** visualizations covering route trip volume, trip occupancy rates, revenue vs. maintenance costs, driver workload, and a 30-day document expiry scanner.
- **Role-Based Access Control (RBAC):** JWT-secured authentication supporting five distinct operator roles (**Administrator**, **Operations Manager**, **Booking Executive**, **Maintenance Staff**, and **Viewer**).
- **Fully Responsive UI:** Adaptive layout built for mobile phones, tablets (portrait & landscape), laptops, and desktop displays.

---

## 🛠️ Tech Stack

| Layer | Technologies |
| :--- | :--- |
| **Frontend** | HTML5, CSS3, Vanilla ES6 JavaScript, Chart.js |
| **Backend** | Node.js, Express.js, JSON Web Tokens (JWT), bcryptjs |
| **Database** | TiDB Cloud (MySQL-compatible distributed SQL over TLS/SSL) |
| **Deployment** | Vercel (Serverless `/api/*` functions + Static Frontend) |

---

## 🔐 Demo Login Credentials

Use the quick-role preset buttons on the login page or sign in with:

| Role | Email | Password | Access Level |
| :--- | :--- | :--- | :--- |
| **Administrator** | `admin@stfoms.local` | `Password@123` | Full read/write/delete access across all modules |
| **Operations Manager** | `ops@stfoms.local` | `Password@123` | Manage trips, routes, vehicles, and drivers |
| **Booking Executive** | `booking@stfoms.local` | `Password@123` | Manage passenger bookings and seat allocations |
| **Maintenance Staff** | `maint@stfoms.local` | `Password@123` | Log and update vehicle maintenance records |
| **Viewer** | `viewer@stfoms.local` | `Password@123` | Read-only access to dashboards and reports |

---

## 📁 Project Structure

```text
STFOMS/
├── backend/
│   ├── config/          # Database connection pool (TiDB Cloud / MySQL SSL)
│   ├── middleware/      # JWT authentication & RBAC authorization guards
│   ├── routes/          # Express REST API endpoints (auth, trips, vehicles, drivers, routes, bookings, maintenance, reports)
│   └── server.js        # Express app entry point & health check
├── database/
│   ├── schema.sql       # Normalized relational tables, foreign keys, and constraints
│   └── seed.sql         # Initial users, routes, fleet, drivers, trips, and bookings
├── frontend/
│   ├── css/             # Responsive multi-breakpoint stylesheets
│   ├── js/              # Modular ES6 controllers (api.js, auth.js, trips.js, ui.js, etc.)
│   ├── pages/           # Application views (login, dashboard, trips, vehicles, drivers, routes, bookings, maintenance, reports)
│   └── index.html       # Entry redirect
├── vercel.json          # Vercel routing configuration for frontend & /api/* serverless functions
└── package.json         # Project dependencies and scripts
