# School Bus Manager – Database (PostgreSQL)

Created by `database/schoolbus_database.sql` (pgAdmin 4 Query Tool or Supabase SQL Editor). All tables are in the schema **`schoolbus`**.

## How the money works
- **charges** are the fees parents must pay: one row per student per month, term or year.
- **payments** are the money actually received.
- **allocations** record which charges each payment paid. That's how partial payments and paying ahead (credit) work.
- Outstanding = charges − allocated payments. Net position = payments − (fuel + maintenance + expenses).
- Charges keep the student's school, route and bus *at the time*, so income per school, route and bus stays correct even if a student moves later.

## Report views (pgAdmin → Schemas → schoolbus → Views)
| View | Shows |
|---|---|
| `schoolbus.v_student_balances` | Charged, paid and owed per student, with school, route and parent |
| `schoolbus.v_income_by_month` | Money received per month and payment method |
| `schoolbus.v_bus_costs_by_month` | Fuel, maintenance and other costs per bus per month |

For example: `select * from schoolbus.v_student_balances where owed > 0 order by owed desc;`

## Diagram

![ERD](erd.png)

```mermaid
erDiagram
    SCHOOLS ||--o{ STUDENTS : "attend"
    PARENTS ||--o{ STUDENTS : "pay for"
    ROUTES ||--o{ STOPS : "has"
    ROUTES ||--o{ STUDENTS : "carries"
    STOPS ||--o{ STUDENTS : "pickup point"
    BUSES ||--o{ ROUTES : "serves"
    PROFILES ||--o{ ROUTES : "drives"
    STUDENTS ||--o{ CHARGES : "is charged"
    PARENTS ||--o{ PAYMENTS : "pays"
    PAYMENTS ||--o{ ALLOCATIONS : "split over"
    CHARGES ||--o{ ALLOCATIONS : "paid by"
    BUSES ||--o{ FUEL_LOGS : "uses"
    BUSES ||--o{ MAINTENANCE : "needs"
    BUSES ||--o{ EXPENSES : "costs"
    ROUTES ||--o{ TRIPS : "runs"
    TRIPS ||--o{ ATTENDANCE : "records"
    STUDENTS ||--o{ ATTENDANCE : "marked"
    ROLES ||--o{ PROFILES : "granted to"
    DEPARTMENTS ||--o{ ROLES : "groups"
```

## Tables

### schoolbus.settings
| Column | Type |
|---|---|
| id (PK) | text |
| created_at | timestamptz |
| updated_at | timestamptz |
| business_name | text |
| slogan | text |
| phone | text |
| whatsapp | text |
| email | text |
| address | text |
| currency | text |
| receipt_footer | text |
| zar_rate | numeric |
| zar_rate_updated_at | timestamptz |
| logo_url | text |
| slip_paper | text |
| due_day | integer |
| alert_days | integer |
| service_km_interval | integer |

### schoolbus.departments
| Column | Type |
|---|---|
| id (PK) | text |
| created_at | timestamptz |
| updated_at | timestamptz |
| name | text |
| description | text |
| active | boolean |

### schoolbus.roles
| Column | Type |
|---|---|
| id (PK) | text |
| created_at | timestamptz |
| updated_at | timestamptz |
| name | text |
| department_id | text |
| description | text |
| permissions | text |
| is_system | boolean |

### schoolbus.profiles
| Column | Type |
|---|---|
| id (PK) | text |
| created_at | timestamptz |
| updated_at | timestamptz |
| name | text |
| username | text |
| email | text |
| phone | text |
| role | text |
| branch_id | text |
| active | boolean |
| licence_no | text |
| licence_expiry | date |
| last_login_at | timestamptz |
| password_hash | text |

### schoolbus.schools
| Column | Type |
|---|---|
| id (PK) | text |
| created_at | timestamptz |
| updated_at | timestamptz |
| name | text |
| address | text |
| phone | text |
| contact_person | text |
| active | boolean |

### schoolbus.buses
| Column | Type |
|---|---|
| id (PK) | text |
| created_at | timestamptz |
| updated_at | timestamptz |
| reg_no | text |
| name | text |
| make_model | text |
| year | integer |
| seats | integer |
| status | text |
| driver_id | text |
| odometer | numeric |
| licence_expiry | date |
| insurance_expiry | date |
| roadworthy_expiry | date |
| permit_expiry | date |
| next_service_date | date |
| next_service_km | numeric |
| notes | text |
| photo_url | text |

### schoolbus.routes
| Column | Type |
|---|---|
| id (PK) | text |
| created_at | timestamptz |
| updated_at | timestamptz |
| name | text |
| description | text |
| bus_id | text |
| driver_id | text |
| monthly_fee | numeric |
| morning_start | text |
| afternoon_start | text |
| active | boolean |

### schoolbus.stops
| Column | Type |
|---|---|
| id (PK) | text |
| created_at | timestamptz |
| updated_at | timestamptz |
| route_id | text |
| name | text |
| seq | integer |
| pickup_time | text |
| dropoff_time | text |
| landmark | text |
| fee | numeric |

### schoolbus.parents
| Column | Type |
|---|---|
| id (PK) | text |
| created_at | timestamptz |
| updated_at | timestamptz |
| name | text |
| phone | text |
| phone2 | text |
| email | text |
| address | text |
| notes | text |
| portal_enabled | boolean |
| active | boolean |
| pin_hash | text |

### schoolbus.students
| Column | Type |
|---|---|
| id (PK) | text |
| created_at | timestamptz |
| updated_at | timestamptz |
| name | text |
| grade | text |
| school_id | text |
| parent_id | text |
| route_id | text |
| stop_id | text |
| trip_type | text |
| plan | text |
| fee | numeric |
| start_date | date |
| end_date | date |
| status | text |
| medical_notes | text |
| notes | text |

### schoolbus.charges
| Column | Type |
|---|---|
| id (PK) | text |
| created_at | timestamptz |
| updated_at | timestamptz |
| student_id | text |
| parent_id | text |
| school_id | text |
| route_id | text |
| bus_id | text |
| plan | text |
| period_key | text |
| period_label | text |
| period_start | date |
| period_end | date |
| due_date | date |
| amount | numeric |
| description | text |
| status | text |
| created_by | text |

### schoolbus.payments
| Column | Type |
|---|---|
| id (PK) | text |
| created_at | timestamptz |
| updated_at | timestamptz |
| receipt_no | text |
| parent_id | text |
| student_id | text |
| date | date |
| amount | numeric |
| method | text |
| method_other | text |
| provider | text |
| reference | text |
| currency | text |
| original_amount | numeric |
| exchange_rate | numeric |
| notes | text |
| status | text |
| void_reason | text |
| created_by | text |

### schoolbus.allocations
| Column | Type |
|---|---|
| id (PK) | text |
| created_at | timestamptz |
| updated_at | timestamptz |
| payment_id | text |
| charge_id | text |
| student_id | text |
| parent_id | text |
| amount | numeric |

### schoolbus.fuel_logs
| Column | Type |
|---|---|
| id (PK) | text |
| created_at | timestamptz |
| updated_at | timestamptz |
| bus_id | text |
| driver_id | text |
| date | date |
| litres | numeric |
| price_per_litre | numeric |
| amount | numeric |
| odometer | numeric |
| station | text |
| full_tank | boolean |
| method | text |
| reference | text |
| receipt_url | text |
| notes | text |
| created_by | text |

### schoolbus.maintenance
| Column | Type |
|---|---|
| id (PK) | text |
| created_at | timestamptz |
| updated_at | timestamptz |
| bus_id | text |
| date | date |
| type | text |
| description | text |
| odometer | numeric |
| amount | numeric |
| garage | text |
| method | text |
| reference | text |
| receipt_url | text |
| next_service_date | date |
| next_service_km | numeric |
| created_by | text |

### schoolbus.expenses
| Column | Type |
|---|---|
| id (PK) | text |
| created_at | timestamptz |
| updated_at | timestamptz |
| bus_id | text |
| route_id | text |
| category | text |
| amount | numeric |
| method | text |
| reference | text |
| description | text |
| date | date |
| receipt_url | text |
| created_by | text |

### schoolbus.owner_transactions
| Column | Type |
|---|---|
| id (PK) | text |
| created_at | timestamptz |
| updated_at | timestamptz |
| type | text |
| amount | numeric |
| method | text |
| note | text |
| date | date |
| created_by | text |

### schoolbus.trips
| Column | Type |
|---|---|
| id (PK) | text |
| created_at | timestamptz |
| updated_at | timestamptz |
| date | date |
| session | text |
| route_id | text |
| bus_id | text |
| driver_id | text |
| status | text |
| started_at | timestamptz |
| ended_at | timestamptz |
| start_odometer | numeric |
| end_odometer | numeric |
| notes | text |
| created_by | text |

### schoolbus.attendance
| Column | Type |
|---|---|
| id (PK) | text |
| created_at | timestamptz |
| updated_at | timestamptz |
| trip_id | text |
| student_id | text |
| date | date |
| session | text |
| route_id | text |
| status | text |
| at | timestamptz |
| by | text |
| note | text |

### schoolbus.audit_logs
| Column | Type |
|---|---|
| id (PK) | text |
| created_at | timestamptz |
| updated_at | timestamptz |
| user_id | text |
| user_name | text |
| action | text |
| entity | text |
| entity_id | text |
| details | text |

### Server tables
- **image_files**: logos, receipt photos and PDFs (bytea)
- **deleted_rows**: deleted record IDs, so phones remove them too
- **app_secrets**: login-signing key, created automatically
