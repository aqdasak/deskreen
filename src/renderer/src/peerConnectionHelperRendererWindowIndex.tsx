window.electron?.ipcRenderer?.send('helper-debug', 'Module started executing!');

// override console early to catch all logs in helper renderer
import {
	overrideGlobalConsole,
	startConsoleRateLimiting,
} from '../../common/rateLimitedConsole';
overrideGlobalConsole();
startConsoleRateLimiting();

import { IpcEvents } from '../../common/IpcEvents.enum';
import PeerConnection from './features/PeerConnection';

// Polyfill process for simple-peer
if (typeof window.process === 'undefined') {
	// eslint-disable-next-line @typescript-eslint/ban-ts-comment
	// @ts-ignore
	window.process = {
		env: {},
		nextTick: (cb: (...args: any[]) => void, ...args: any[]) => setTimeout(() => cb(...args), 0),
	};
}

const loadDevelopmentText = (): void => {
	// Add global error handlers
	window.addEventListener('error', (e) => {
		try {
			window.electron.ipcRenderer.send('helper-debug', `Global Error: ${e.message} at ${e.filename}:${e.lineno}`);
		} catch (err) {}
	});
	window.addEventListener('unhandledrejection', (event) => {
		try {
			const stack = event.reason && event.reason.stack ? event.reason.stack : event.reason;
			window.electron.ipcRenderer.send('helper-debug', 'Unhandled Rejection: ' + stack);
		} catch (e) {
			const stack = event.reason && event.reason.stack ? event.reason.stack : event.reason;
			require('electron').ipcRenderer.send('helper-debug', 'Unhandled Rejection: ' + stack);
		}
	});

	const root = document.getElementById('root');
	if (root) {
		const h1 = document.createElement('h1');
		h1.textContent =
			'This is a client connection WebRTC electron renderer helper window.';
		root.appendChild(h1);

		const h2Mode = document.createElement('h2');
		h2Mode.textContent = 'It is shown only in Dev mode';
		root.appendChild(h2Mode);

		const h2F12 = document.createElement('h2');
		h2F12.textContent =
			'Press F12 to open Development Tools for this renderer window to debug webrtc with one connected client.';
		root.appendChild(h2F12);
	} else {
		console.error('Root element not found.');
	}
};

export function handleIpcRenderer(): void {
	let peerConnection: PeerConnection | undefined;

	window.electron.ipcRenderer.on(
		'create-peer-connection-with-data',
		async (_, data) => {
			window.electron.ipcRenderer.send('helper-debug', `create-peer-connection-with-data received, roomID: ${data?.roomID}`);
			
			// cleanup existing peer connection before creating new one
			if (peerConnection) {
				peerConnection.selfDestroy();
				peerConnection = undefined;
			}

			try {
				const port = await window.electron.ipcRenderer.invoke(
					IpcEvents.GetPort,
				);
				window.electron.ipcRenderer.send('helper-debug', `Got port: ${port}, creating PeerConnection for roomID: ${data?.roomID}`);
				
				peerConnection = new PeerConnection(
					data.roomID,
					data.sharingSessionID,
					data.user,
					port,
				);

				peerConnection.setOnDeviceConnectedCallback((deviceData) => {
					window.electron.ipcRenderer.send('helper-debug', `peer-connected callback fired, sending IPC to main: ${JSON.stringify(deviceData)}`);
					window.electron.ipcRenderer.send('peer-connected', deviceData);
				});
			} catch (err) {
				window.electron.ipcRenderer.send('helper-debug', `ERROR creating peer connection: ${err instanceof Error ? err.message : String(err)}`);
			}
		},
	);

	window.electron.ipcRenderer.on(
		'set-desktop-capturer-source-id',
		(_, id) => {
			if (peerConnection) {
				peerConnection.setDesktopCapturerSourceID(id);
			}
		},
	);

	window.electron.ipcRenderer.on('call-peer', () => {
		if (peerConnection) {
			peerConnection.callPeer();
		}
	});

	window.electron.ipcRenderer.on(
		'disconnect-by-host-machine-user',
		(_, deviceId: string) => {
			if (peerConnection) {
				peerConnection.disconnectByHostMachineUser(deviceId);
			}
		},
	);

	window.electron.ipcRenderer.on('deny-connection-for-partner', () => {
		if (peerConnection) {
			peerConnection.denyConnectionForPartner();
		}
	});

	window.electron.ipcRenderer.on('send-user-allowed-to-connect', () => {
		if (peerConnection) {
			peerConnection.sendUserAllowedToConnect();
		}
	});

	window.electron.ipcRenderer.on('app-language-changed', () => {
		if (peerConnection) {
			peerConnection.notifyClientWithNewLanguage();
		}
	});
}

handleIpcRenderer();

loadDevelopmentText();

// Notify main process that the renderer is fully loaded and listeners are registered
window.electron.ipcRenderer.send('helper-renderer-ready');
