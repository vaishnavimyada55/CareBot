# CareBot

CareBot is a responsive React + TypeScript elderly care demonstration with local
SQLite storage and a separate Python AI backend for Ollama.

## Features

- Premium responsive dashboard with live date and time
- Local Ollama chat using `llama3.2:1b`
- Medication reminders with add, mark-taken and delete actions
- Simulated fall detection with false-alarm cancellation
- Confirmed emergency contact and 112 call actions
- SQLite-backed contacts, medications and alert history

The fall detector is intentionally simulated. No real sensor is connected.

## Run the complete demo

1. Install frontend dependencies:

   ```sh
   npm install
   ```

2. Pull the lightweight local model:

   ```sh
   ollama pull llama3.2:1b
   ```

3. Start Ollama, both Python backends and Vite:

   ```sh
   npm run demo
   ```

4. Open `http://localhost:5173`.

The demo script starts Ollama only if it is not already running, then starts:

- SQLite storage API: `http://127.0.0.1:8000`
- Local AI API: `http://127.0.0.1:8001`
- React app: `http://localhost:5173`

## Run services separately

```sh
ollama serve
npm run backend
npm run ai
npm run dev
```

Set `OLLAMA_MODEL` to use another installed model:

```sh
OLLAMA_MODEL=llama3.2:3b npm run ai
```

## Safety

CareBot offers general wellness support, not diagnosis or prescriptions. The
prototype does not dispatch an ambulance or claim that a real emergency service
is connected. Calls require user confirmation.
