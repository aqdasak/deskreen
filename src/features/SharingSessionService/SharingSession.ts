import { BrowserWindow } from 'electron';
import uuid from 'uuid';
import SharingSessionStatusEnum from './SharingSessionStatusEnum';
import SharingTypeEnum from './SharingTypeEnum';
import PeerConnectionHelperRendererService from '../PeerConnectionHelperRendererService';
import { Device } from '../../common/Device';
import { LocalPeerUser } from '../../common/LocalPeerUser';

export type SharingSessionStatusChangeListener = (
	sharingSessionID: string,
) => void;

export default class SharingSession {
	id: string;
	deviceID: string;
	sharingType: SharingTypeEnum;
	sharingStream: MediaStream | null;
	roomID: string;
	connectedDeviceAt: Date | null;
	sharingStartedAt: Date | null;
	status: SharingSessionStatusEnum;
	statusChangeListeners: SharingSessionStatusChangeListener[];
	peerConnectionHelperRenderer: BrowserWindow | undefined;
	onDeviceConnectedCallback: undefined | ((device: Device) => void);
	desktopCapturerSourceID: string;

	constructor(
		_roomID: string,
		user: LocalPeerUser,
		peerConnectionHelperRendererService: PeerConnectionHelperRendererService,
	) {
		this.id = uuid.v4();
		this.deviceID = '';
		this.sharingType = SharingTypeEnum.NOT_SET;
		this.sharingStream = null;
		this.roomID = _roomID;
		this.connectedDeviceAt = null;
		this.sharingStartedAt = null;
		this.status = SharingSessionStatusEnum.NOT_CONNECTED;
		this.statusChangeListeners = [] as SharingSessionStatusChangeListener[];
		this.desktopCapturerSourceID = '';
		this.onDeviceConnectedCallback = undefined;

		if (process.env.RUN_MODE === 'test') return;

		const sendCreatePeerConnection = (): void => {
			// TODO: I need to remove dependency on renderer window, just to facilitate development
			// TODO: OR I can use a Utility or Child process to handle this. https://electron-vite.org/guide/dev#utility-process-and-child-process
			// TODO: probably using worker thread is the best option, but it will use the same resources as the main thread. child process is using more resources, but it is more isolated.
			// TODO: https://github.com/alex8088/electron-vite-worker-example
			console.log('[DEBUG SharingSession] sending create-peer-connection-with-data for roomID:', this.roomID);
			
			// Inject script to ensure we can communicate!
			this.peerConnectionHelperRenderer?.webContents.executeJavaScript(`
				try {
					window.electron.ipcRenderer.send('helper-debug', 'executeJavaScript ran successfully in renderer!');
				} catch (e) {
					// fallback if window.electron is missing
					require('electron').ipcRenderer.send('helper-debug', 'executeJavaScript fallback: ' + e.message);
				}
			`).catch(err => {
				console.log('[DEBUG SharingSession] executeJavaScript failed:', err);
			});

			this.peerConnectionHelperRenderer?.webContents.send(
				'create-peer-connection-with-data',
				{
					roomID: this.roomID,
					sharingSessionID: this.id,
					user,
				},
			);
		};

		// Remove the did-finish-load based logic and rely on explicit 'helper-renderer-ready' IPC
		// to ensure the renderer's JS module has fully executed and registered its listeners.
		this.peerConnectionHelperRenderer =
			peerConnectionHelperRendererService.createPeerConnectionHelperRenderer();

		// Forward helper renderer console messages to main process terminal for debugging
		this.peerConnectionHelperRenderer.webContents.on(
			'console-message',
			(event) => {
				// New API: event is an object with message, level, lineNumber, sourceId
				const msg = (event as unknown as { message?: string })?.message ?? String(event);
				if (msg.includes('[DEBUG')) {
					console.log('[HelperRenderer Console]', msg);
				}
			},
		);

		this.peerConnectionHelperRenderer.webContents.on(
			'ipc-message',
			(_, channel, data) => {
				if (channel === 'helper-renderer-ready') {
					console.log('[DEBUG SharingSession] received helper-renderer-ready, sending create-peer-connection-with-data');
					sendCreatePeerConnection();
					return;
				}
				if (channel === 'helper-debug') {
					console.log('[HelperRenderer IPC]', data);
					return;
				}
				console.log('[DEBUG SharingSession] ipc-message received, channel:', channel);
				if (channel === 'peer-connected') {
					console.log('[DEBUG SharingSession] peer-connected! onDeviceConnectedCallback exists:', !!this.onDeviceConnectedCallback);
					if (this.onDeviceConnectedCallback) {
						this.onDeviceConnectedCallback(data);
					}
				}
			},
		);

		this.statusChangeListeners.push(() => {
			if (this.status === SharingSessionStatusEnum.CONNECTED) {
				this.peerConnectionHelperRenderer?.webContents.send(
					'send-user-allowed-to-connect',
				);
			}
		});
	}

	destroy(): void {
		this.peerConnectionHelperRenderer?.close();
	}

	setOnDeviceConnectedCallback(callback: (device: Device) => void): void {
		console.log('[DEBUG SharingSession] setOnDeviceConnectedCallback registered');
		this.onDeviceConnectedCallback = callback;
	}

	setDesktopCapturerSourceID(id: string): void {
		this.desktopCapturerSourceID = id;
		if (process.env.RUN_MODE === 'test') return;
		this.peerConnectionHelperRenderer?.webContents.send(
			'set-desktop-capturer-source-id',
			id,
		);
	}

	callPeer(): void {
		if (process.env.RUN_MODE === 'test') return;
		this.peerConnectionHelperRenderer?.webContents.send('call-peer');
	}

	disconnectByHostMachineUser(): void {
		this.peerConnectionHelperRenderer?.webContents.send(
			'disconnect-by-host-machine-user',
			this.deviceID,
		);
	}

	denyConnectionForPartner(): void {
		this.peerConnectionHelperRenderer?.webContents.send(
			'deny-connection-for-partner',
		);
	}

	appLanguageChanged(): void {
		this.peerConnectionHelperRenderer?.webContents.send('app-language-changed');
	}

	addStatusChangeListener(callback: SharingSessionStatusChangeListener): void {
		this.statusChangeListeners.push(callback);
	}

	notifyStatusChangeListeners(): Promise<undefined> {
		return new Promise((resolve) => {
			for (let i = 0; i < this.statusChangeListeners.length; i += 1) {
				this.statusChangeListeners[i](this.id);
			}
			resolve(undefined);
		});
	}

	setStatus(newStatus: SharingSessionStatusEnum): void {
		this.status = newStatus;
		this.notifyStatusChangeListeners();
	}

	setDeviceID(deviceID: string): void {
		this.deviceID = deviceID;
	}
}
