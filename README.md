# Flowboard — Collaborative Project Management Tool

A full-stack Trello/Asana-style app: create projects, organize tasks on a Kanban board, assign teammates, comment on tasks, and get **real-time updates** and **notifications** via WebSockets.

## Tech Stack

- **Backend:** Node.js, Express, PostgreSQL (`pg`), Socket.io, JWT auth, bcrypt
- **Frontend:** Plain HTML, CSS, vanilla JavaScript (no framework/build step)
- **Real-time:** Socket.io (task moves, new comments, notifications all sync live across connected clients)

## Project Structure

```
project-management-tool/
├── server/                 # Backend (Express + PostgreSQL + Socket.io)
│   ├── config/
│   │   ├── db.js           # PostgreSQL connection pool
│   │   ├── schema.sql      # Database schema (run this first)
│   │   └── seed.js         # Optional demo data
│   ├── middleware/
│   │   ├── auth.js         # JWT verification
│   │   └── projectAccess.js# Checks user is a project member
│   ├── routes/
│   │   ├── auth.js         # register / login / me
│   │   ├── projects.js     # create/list/get/delete projects, add members
│   │   ├── tasks.js        # create/update/move/delete tasks
│   │   ├── comments.js     # add/list/delete comments
│   │   └── notifications.js
│   ├── utils/
│   │   ├── socket.js       # Socket.io setup + auth
│   │   └── notify.js       # creates + emits notifications
│   ├── server.js           # entry point
│   ├── package.json
│   └── .env.example
└── client/                 # Frontend (static, no build step)
    ├── index.html           # login / register
    ├── dashboard.html        # project list
    ├── board.html             # Kanban board + task detail modal
    ├── css/style.css
    └── js/
        ├── api.js            # fetch wrapper for the REST API
        ├── socket-client.js  # Socket.io client connection
        ├── app-common.js     # shared sidebar/notification logic
        ├── auth.js
        ├── dashboard.js
        └── board.js
```

## Setup

### 1. Database

Install PostgreSQL locally (or use a hosted instance), then create the database and load the schema:

```bash
createdb project_management_tool
psql -d project_management_tool -f server/config/schema.sql
```

### 2. Backend

```bash
cd server
npm install
cp .env.example .env
# edit .env with your PostgreSQL credentials and a JWT secret
npm run dev          # starts on http://localhost:5000 (uses nodemon)
```

Optional — populate with demo data (3 users, 1 project, 3 tasks):

```bash
npm run seed
```
All seeded users share the password `password123` (e.g. `ada@example.com`).

### 3. Frontend

The frontend is static — no build step. Simplest way to serve it locally:

```bash
cd client
npx serve .          # or: python3 -m http.server 5500
```

Then open the printed URL (e.g. `http://localhost:5500`) in your browser.

> **Important:** the frontend's `API_BASE` in `js/api.js` and the CORS `CLIENT_ORIGIN` in the backend `.env` must match your actual frontend URL/port, or requests will fail. Also update `socket-client.js`'s connection URL if your backend isn't on `localhost:5000`.

## How It Works

- **Auth:** JWT issued on register/login, stored in `localStorage`, sent as `Authorization: Bearer <token>` on every API request and used to authenticate the Socket.io connection too.
- **Projects:** Each project has an owner and members (`project_members` join table). Only members can view/act on a project's tasks; only the owner can invite members or delete the project.
- **Tasks:** Belong to a project, have a `status` (`todo` / `in_progress` / `done`) and `position` for ordering within a column. Dragging a card between columns calls `PATCH /api/tasks/:id/move`.
- **Comments:** Belong to a task; posting one notifies the task's assignee and creator.
- **Real-time:** On connecting, each client joins a personal room (`user:<id>`) for notifications and a `project:<id>` room (while viewing a board) for live task/comment updates — so if two people have the same board open, changes appear instantly for both without refreshing.
- **Notifications:** Stored in the database (so they persist and show up on next login) *and* pushed instantly over the socket if the recipient is currently connected.

## API Overview

| Method | Route | Description |
|---|---|---|
| POST | `/api/auth/register` | Create account |
| POST | `/api/auth/login` | Log in |
| GET | `/api/auth/me` | Current user |
| GET | `/api/projects` | List my projects |
| POST | `/api/projects` | Create project |
| GET | `/api/projects/:id` | Project details + members |
| POST | `/api/projects/:id/members` | Add member by email |
| DELETE | `/api/projects/:id` | Delete project (owner only) |
| GET | `/api/tasks/project/:id` | List tasks in a project |
| POST | `/api/tasks` | Create task |
| PUT | `/api/tasks/:id` | Update task fields |
| PATCH | `/api/tasks/:id/move` | Move task to new column/position |
| DELETE | `/api/tasks/:id` | Delete task |
| GET | `/api/comments/task/:id` | List comments on a task |
| POST | `/api/comments/task/:id` | Add comment |
| DELETE | `/api/comments/:id` | Delete own comment |
| GET | `/api/notifications` | My notifications |
| PATCH | `/api/notifications/:id/read` | Mark one as read |
| PATCH | `/api/notifications/read-all` | Mark all as read |

## Possible Extensions

- File attachments on tasks (would need multipart upload handling + storage)
- Task labels/tags, checklists, subtasks
- Activity log per project
- Email notifications alongside in-app ones
- Role-based permissions beyond owner/member (e.g. admin)
