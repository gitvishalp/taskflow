# TaskFlow

A task management system with two roles: **admin** and **doer** (`ADMIN` and `USER` in the database).
React and Vite in front, Express 5 and Socket.IO behind, MySQL 8 for storage.

## Run it

You need Node 20.19 or newer and MySQL 8.

1. Install packages: `npm install`
2. Run `npm run setup`. The first run creates `server/.env` with a random JWT secret and admin password.
   If MySQL refuses the login, put your `DB_USER` and `DB_PASSWORD` in `server/.env` and run it again.
   It creates the database, the tables and the admin account. It is safe to run again at any time.
3. Start it with `npm run dev` and open http://localhost:5173

Sign in with `ADMIN_EMAIL` and `ADMIN_PASSWORD` from `server/.env`. Then add doers on the **Doers** page.
After your first sign-in, change the password with the key icon and delete `ADMIN_PASSWORD` from the file.

## Put it in production

1. In `server/.env` set `NODE_ENV=production`, and use a MySQL user that can only reach this database.
2. `npm ci && npm run build && npm run setup && npm start`
3. Put an HTTPS reverse proxy (nginx, Caddy) in front of port 4000, let it pass WebSocket upgrades,
   and set `TRUST_PROXY=1`. The session cookie is sent over HTTPS only.

One Node process serves the API, the live connection and the built React app. `GET /api/health` checks the database.
Use a process manager (systemd, PM2) to restart it, and back up MySQL.

**More than one server process:** live events and sign-in rate limits are kept in memory, per process.
Before running several, add the Socket.IO Redis adapter and a Redis store for `express-rate-limit`.

## Who can do what

| | Admin | Doer |
|---|---|---|
| See tasks | All | Assigned to them, or created by them |
| Create and assign tasks | To any doer | To any doer, including themselves |
| Move a task between statuses | Any | Any task they can see |
| Edit, reassign, delete | Any | Only tasks they created |
| Comment | Any | Any task they can see |
| Team dashboard, performance, managing doers | Yes | No |

Assigning one task to several people creates a separate copy for each, so progress is tracked per person.

**Notifications** go to the task's creator and its doer, never to the person who made the change.
An admin who has commented on a task also hears about later comments.

## Security

- Passwords are hashed with bcrypt. Doers must replace the first password an admin gives them.
- Access tokens are JWTs that last 15 minutes and are held only in memory. The refresh token is an
  httpOnly, SameSite=Strict cookie, stored hashed, replaced on each use, and cancelled if an old one is replayed.
- Deactivating someone, or resetting their password, signs them out at once.
- Sign-in attempts are rate limited per account and per address.

## Database

`server/migrations` holds numbered SQL files. `npm run setup` applies the new ones in order. To change the schema, add a file.

| Table | Holds |
|---|---|
| `users` | Admins and doers |
| `tasks` | One row per task, with one doer. Indexed for the board, the dashboards and performance |
| `task_comments`, `task_activity` | Conversation and history of each task |
| `notifications` | One row per person notified |
| `refresh_tokens` | Signed-in sessions |

Times are stored in UTC and shown in each person's own time zone.

## Tests

`npm test` runs the API tests on the MySQL server in `server/.env`. They use their own database,
`<DB_NAME>_test`, which is **dropped and rebuilt on every run**. Your real database is not touched.
