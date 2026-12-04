# School Bus Manager

The complete system for a **school transport business**: students and parents, monthly / termly / annual fees, payments by any method, picture receipts on WhatsApp, a **parent portal**, drivers' **daily trips & attendance**, buses with **document and service alerts**, **fuel & maintenance** costs per bus, and an **owner's financial dashboard** that keeps *fees charged*, *money received* and *expenses* separate.

The app installs on phones and laptops, works **offline**, and stores everything in **PostgreSQL** (pgAdmin 4 on your laptop, or Supabase online).

```
 Owner / office / drivers (app)  ─┐
                                   ├─►  Server (Node.js)  ─►  PostgreSQL database "schoolbus"
 Parents (portal: /#/parent)  ────┘     checks every role
```

---

## What the owner gets

| Requirement | Where |
|---|---|
| Registered / active students, per school, route and pickup point | **Dashboard**, Students |
| Fees charged vs money actually received, and what parents still owe | **Dashboard**, Fees & Payments, Reports |
| Income per student, school, route and bus | Reports → *Income per student*, Dashboard |
| Fuel and maintenance totals, per bus, monthly and yearly, with full history | Dashboard, Buses, Fuel & Expenses, Reports |
| Receipts and documents for expenses (photo or PDF) | *Attach* on every fuel, maintenance and expense record |
| Payments by Cash, M-Pesa, EcoCash, Card, Bank transfer or Other | Fees & Payments → **Record payment** |
| Full and partial payments; monthly, termly or annual plans; history per student | Fees & Payments, Students → student → *Fees* |
| Receipts and outstanding balances | Picture receipts and statements (WhatsApp · Print · Save) |
| Received per payment method | Dashboard, Fees & Payments, Reports |
| Filters by date, school, bus and route; export | Dashboard and Reports (**Export report** / CSV) |
| True financial position | **Net position = money received − expenses**, never fees charged |

## Advanced features
- **Children who pay for themselves:** set a student's plan to *Pays per trip (daily fare)*. On the trip screen the driver taps **Pays M15** → Cash, M-Pesa or EcoCash, and a receipt picture is made. In the office, **Record payment → The student paid for themself** works for any student. Owner sees *Paid by students themselves* on the dashboard and **Reports → Fares paid on the bus** (cash each driver must hand in).
- **Call with a choice:** every call button asks **Phone call** or **WhatsApp call**.
- **Slip photos:** **Take photo** (phone camera or laptop webcam) or **Choose from device**, for fuel, maintenance, expenses and proof of M-Pesa / bank payments.
- **Daily trips & attendance:** drivers open *Trips*, start the morning or afternoon trip, and tap **Picked up / Dropped off / Absent** for each child, grouped by pickup point. Medical notes are shown, and there's a one-tap call to the parent. It works offline.
- **Parent portal** (`your-link/#/parent`): parents log in with their phone number and a PIN from the office. They see the amount owed, fees, every **receipt picture**, and **today's pick-up / drop-off times**, plus buttons to WhatsApp or call the office.
- **Vehicle document alerts:** licence disc, insurance, roadworthy, permit, next service (date or km), and driver licences. Warnings appear on the dashboard a set number of days before expiry (Settings).
- **Picture receipts on WhatsApp:** payment receipts and parent statements as pictures with your logo.
  - **Phone:** WhatsApp → choose the parent → Send.
  - **Laptop:** the parent's chat opens; press **Ctrl + V**, then **Enter**.

## Roles (the owner can change them or create new ones in Users & Roles)
| Role | Can do |
|---|---|
| Owner | Everything |
| Transport Manager | Everything except users, settings and owner drawings |
| Driver | Trips & attendance, collect bus fares (cash/M-Pesa/EcoCash), record fuel, see buses |
| Office Clerk | Students, parents, portal PINs, record payments, receipts |
| Accountant | Fees, payments (incl. cancelling), expenses, reports |
| Fleet Officer | Buses, documents, fuel, maintenance |

The server checks every action against the user's role. A driver can't see fees, and a clerk can't cancel payments.

---

## Run it on your laptop (pgAdmin 4)
1. **pgAdmin 4:** right-click **Databases → Create → Database…** → name it **`schoolbus`** → Save.
2. Click **schoolbus** → **Tools → Query Tool** → open `database/schoolbus_database.sql` → press **F5**. You should see "School Bus Manager database is ready".
   The tables are in **Schemas → schoolbus** (right-click Schemas → Refresh).
3. Copy `.env.example` to `.env` and type your PostgreSQL password on the `DB_PASSWORD=` line. Check that it says `DB_NAME=schoolbus`.
4. In the project folder, run:
   ```
   npm install
   npm run dev
   ```
5. Open **http://localhost:5173** → **Set up the business** (owner account). Tick *sample data* if you want to explore first.

Use **http://localhost:5173**, not the 192.168… address, so that sending pictures works.

## Put it online
The steps are the same as for MobiHub and Devstech. Follow **docs/School_Bus_Manager_Hosting_Guide.pdf**:
1. **Supabase:** create a **new project** `schoolbus` → SQL Editor → run `database/schoolbus_database.sql` → Connect → **Session pooler** link.
2. **GitHub:** create a private repository `schoolbus-erp` and upload everything except `node_modules` and `.env`.
3. **Render:** New + → **Blueprint** → choose the repository → paste the DATABASE_URL → Apply.
4. Open your https link → set up the owner → add buses, schools, routes, parents and students.
5. **Phones and laptops:** install from the link (Chrome **⋮ → Install app**, Edge **App available → Install**), or make an APK with PWABuilder (package id `com.schoolbus.erp`).
6. **Parents:** give each parent a PIN (Students & Parents → parent → *Parent portal*) and send the invite on WhatsApp.

**Free plan limits:** Supabase's free plan allows **2 projects**. If MobiHub and Devstech already use both, upgrade Supabase or put School Bus Manager on another Supabase account. Render's free hours are shared by all your free services.

## First week checklist
1. **Settings:** business name, phone, WhatsApp, address, *fees due on day*, *warn before documents expire*, logo.
2. **Buses:** registration, seats, driver, and **all document dates**.
3. **Schools & Routes:** schools; routes with bus, driver, fee and times; **pickup points** in order.
4. **Students & Parents:** each student with school, route, pickup point, plan and agreed fee.
5. **Users & Roles:** an account for each driver (with licence expiry) and office staff.
6. **Fees & Payments → Create monthly / term fees** at the start of each month or term.
7. Record every payment. The parent gets a receipt picture on WhatsApp.
8. Drivers use **Trips** every morning and afternoon, and record fuel with a photo of the slip.

## Commands
| Command | What it does |
|---|---|
| `npm run dev` | Server + app for testing (http://localhost:5173) |
| `npm run build` / `npm start` | Build and run as on Render |
| `npm run reset-password -- <username> <password>` | Emergency password reset |
| `npm run sql` | Rebuild the database script after changing `src/lib/schema.js` |

New versions add new database columns **automatically** when the server starts. Your data is never deleted.
