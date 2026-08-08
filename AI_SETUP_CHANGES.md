# Fresh Clone Setup & Required Changes

This document provides a detailed, step-by-step guide for recreating the working state of this project from a fresh Git clone. It outlines the specific environment requirements, bugs that existed in the original repository, and the exact changes needed to get the application running properly.

## 1. Environment Requirements

* **OS/Platform:** Linux (Tested on Ubuntu/Debian based distributions)
* **Runtime/Tools:**
  * Node.js (v18+ recommended)
  * npm (v9+ recommended)
* **System Packages:** Standard Linux build tools for native node modules (e.g., `build-essential`, `python3`). If running on Wayland, PipeWire and XWayland dependencies may be necessary for screen sharing capabilities.
* **Environment Configuration:**
  * If testing locally, the UFW (Uncomplicated Firewall) must either be disabled or configured to allow UDP traffic for WebRTC connections, and TCP port 3131 for the Signaling Server. Otherwise, the screen stream will time out during negotiation.

## 2. Fresh Clone Procedure

To begin working from a fresh clone, follow these steps:

```bash
git clone <repository-url> deskreen
cd deskreen
npm install
```

## 3. Changes Made During Initial Setup

The following issues were identified in the original repository and required manual intervention.

### 1. Helper Renderer Initialization Race Condition

**Problem:** 
The main process sent the `create-peer-connection-with-data` IPC message to the hidden helper renderer immediately upon receiving the `did-finish-load` event. Because Vite (and modern ES modules) load asynchronously, the IPC listeners inside `peerConnectionHelperRendererWindowIndex.tsx` were not yet registered. The event was missed, and the WebRTC connection was never initiated.

**Original state:** 
`did-finish-load` was used in `src/features/SharingSessionService/SharingSession.ts` and `src/features/PeerConnectionHelperRendererService/index.ts` to trigger the IPC event.

**Change:** 
Removed the `did-finish-load` trigger for this purpose. Instead, an explicit IPC message (`helper-renderer-ready`) was added to the end of `src/renderer/src/peerConnectionHelperRendererWindowIndex.tsx`. The main process now waits for this message before dispatching `create-peer-connection-with-data`.

**Reason:** 
Ensures the renderer's JS module has fully executed and registered its listeners before the main process attempts to communicate with it.

**Commit recommendation:** Commit this (Critical architectural fix).

### 2. Missing `SimplePeer` Global Variable in Dev Mode

**Problem:** 
`simplepeer.min.js` was being included via a script tag in the HTML (`<script src="./assets/simplepeer.min.js">`). In Vite dev mode, this path returned a 404 because static assets are not copied until build time, causing a `ReferenceError: SimplePeer is not defined` crash.

**Original state:** 
`NullSimplePeer.ts` and `handleCreatePeer.ts` relied on a global variable instantiated via `new SimplePeer()`.

**Change:** 
Switched to importing the pre-bundled file directly in `src/renderer/src/features/PeerConnection/NullSimplePeer.ts` and `handleCreatePeer.ts`:
`import SimplePeer from 'simple-peer/simplepeer.min.js';`

**Reason:** 
Vite correctly resolves and serves dependencies directly from `node_modules` during development, avoiding the need for static asset paths.

**Commit recommendation:** Commit this (Fixes development server crash).

### 3. Missing `process` Polyfill in Electron Renderer

**Problem:** 
`simple-peer`'s `readable-stream` dependency relies on `process.nextTick`. In an Electron renderer with context isolation and no Node.js integration, `process` is undefined, throwing `ReferenceError: process is not defined` when the WebRTC negotiation started.

**Original state:** 
No `process` polyfill existed in the helper renderer.

**Change:** 
Added a minimal polyfill to the top of `src/renderer/src/peerConnectionHelperRendererWindowIndex.tsx`:
```typescript
if (typeof window.process === 'undefined') {
	window.process = {
		env: {},
		nextTick: (cb: (...args: any[]) => void, ...args: any[]) => setTimeout(() => cb(...args), 0),
	};
}
```

**Reason:** 
Prevents the third-party dependency from crashing due to the missing Node.js `process` object.

**Commit recommendation:** Commit this (Required for WebRTC connection).

### 4. Socket.IO Query Parsing for Room ID

**Problem:** 
The signaling server checks if a Room ID is taken before allowing connections. `socket.handshake.query.roomId` can sometimes be parsed by socket.io-client as an array (if duplicate parameters exist or due to internal query parsing differences). This caused `Set.has(roomId)` to fail, returning `false` incorrectly, leading to a `NOT_ALLOWED` disconnect.

**Original state:** 
`const { roomId } = socket.handshake.query;` in `src/server/index.ts`.

**Change:** 
Coerced to string explicitly:
```typescript
const roomIdRaw = socket.handshake.query.roomId;
const roomId = Array.isArray(roomIdRaw) ? roomIdRaw[0] : roomIdRaw;
```

**Reason:** 
Ensures the `roomId` is always a strict string primitive for `Set.has()` validation.

**Commit recommendation:** Commit this (Safety guard for reliable signaling).

### 5. Localhost IP Detection IPv6 Support

**Problem:** 
The IP parsing for `isLocalhostSocket` in `src/server/darkwireSocket.ts` only checked the specific IPv4 `127.0.0.1` variable.

**Original state:** 
`return remoteAddress.includes(LOCALHOST_SOCKET_IP);`

**Change:** 
Added checks for `::1` and `localhost` to properly identify local connections over IPv6/loopback.

**Reason:** 
Prevents the server from misidentifying localhost connections if the OS networking stack prefers IPv6.

**Commit recommendation:** Commit this.

## 4. Dependency Changes

No dependencies were added, removed, or upgraded. The core issue with `simple-peer` was resolved via a code-level import workaround (`import SimplePeer from 'simple-peer/simplepeer.min.js';`) rather than modifying `package.json`.

## 5. Configuration & Environment Changes

* **Firewall (UFW):** The WebRTC screen sharing relies on random high UDP ports (ephemeral ports) to establish a direct Peer-to-Peer connection. If testing locally, you must temporarily disable the firewall (`sudo ufw disable`) or explicitly whitelist local UDP traffic. Otherwise, the signaling phase (TCP 3131) will succeed, but the media stream will hang on the loading screen.

## 6. Commands That Must Be Run

### System Setup
If on Linux, ensure your firewall allows the traffic:
```bash
sudo ufw disable
# OR
sudo ufw allow from 192.168.1.0/24 to any proto udp
```

### Build / Run Commands
Start the development server for the main process, renderer, and client viewer concurrently:
```bash
npm run dev
```

## 7. Common Problems Encountered

| Problem/Error | Cause | Fix |
| ------------- | ----- | --- |
| `ReferenceError: SimplePeer is not defined` | Vite dev server does not serve static HTML assets in the same way Webpack did. | Change `new SimplePeer()` to `import SimplePeer from 'simple-peer/simplepeer.min.js'`. |
| Main process sends IPC, but renderer never responds / WebRTC fails to start | IPC listeners in the helper renderer are registered asynchronously, leading to a race condition with the main process `did-finish-load` event. | Trigger the IPC send from the main process *only* after receiving a custom `helper-renderer-ready` IPC message from the renderer. |
| `ReferenceError: process is not defined` when connection confirms | `simple-peer` relies on Node's `process.nextTick`. | Polyfill `window.process = { nextTick: ... }` in the renderer entry point. |
| Client is stuck on the loading screen after the Host clicks "Confirm" | The Signaling server successfully connected (TCP), but the WebRTC UDP stream is blocked. | Disable or configure the OS firewall (UFW) to allow UDP media stream ports. |

## 8. Final Verification

1. Start the application: `npm run dev`
2. Open the displayed URL in a browser on another device (or the same device).
3. The host window should instantly show a connection confirmation modal.
4. Click **Confirm**.
5. The screen sharing options should appear, and upon selection, the client browser should display the stream without hanging on the loading screen.

## 9. Important Notes for the Next AI Agent

* **IPC Debugging:** Because the `PeerConnectionHelperRendererWindow` is hidden, `console.log` statements inside it will not appear in the main terminal by default. To debug, rely on the `helper-debug` IPC channel implemented in the renderer, which forwards messages to the main process terminal.
* **Firewall Awareness:** Always ask the user about their firewall if a WebRTC connection is timing out after the TCP signaling phase has succeeded.
* **Architecture:** The project splits responsibilities. The main process orchestrates, `server/index.ts` handles signaling (Socket.io), and a hidden Electron renderer (`PeerConnectionHelperRendererWindow`) manages the actual WebRTC `simple-peer` connection.
