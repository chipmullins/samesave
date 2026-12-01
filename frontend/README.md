# SameSave web dashboard

React + Vite + React Router. Run the server first, then `npm install` and `npm run dev`,
and open http://localhost:5173. Vite forwards `/api` and `/storage` to the server on port 4000.

Pages: sign in / create account, Library (games, status, version history, download a version,
add or remove a game), Devices (rename or remove computers).

Detecting games, restoring saves and the conflict screen belong to the desktop app,
because only it can see the save folders on your computer.
