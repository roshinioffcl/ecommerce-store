# Corner Store
Node.js 20+, Express, PostgreSQL, plain JavaScript front end.

## Run
1. `cp .env.example .env` and change the secret and admin password.
2. `docker compose up -d` (or point DATABASE_URL at your own PostgreSQL).
3. `npm install && npm start`, then open http://localhost:3000

Log in with the admin account to add products.

## API
| Method | Route | Access |
|---|---|---|
| POST | /api/register, /api/login | Public |
| GET | /api/products | Public |
| POST, PUT, DELETE | /api/products[/:id] | Admin |
| POST, GET | /api/orders | Logged in (users see only their own) |
| PATCH | /api/orders/:id | Admin |

## Next steps
Payment gateway, product images, search, login rate limiting, tests, HTTPS for deployment.
