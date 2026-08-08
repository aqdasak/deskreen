import { IpcEvents } from '../common/IpcEvents.enum';
import { getDeskreenGlobal } from '../main/helpers/getDeskreenGlobal';
import { deskreenApp } from '../main';
import { Device } from '../common/Device';
import SharingSessionStatusEnum from '../features/SharingSessionService/SharingSessionStatusEnum';

export function onDeviceConnectedCallback(device: Device): void {
	console.log('[DEBUG] onDeviceConnectedCallback called with device:', JSON.stringify(device));
	const deskreenGlobal = getDeskreenGlobal();
	const { connectedDevicesService, sharingSessionService } = deskreenGlobal;
	console.log('[DEBUG] isSlotAvailable:', connectedDevicesService.isSlotAvailable());
	if (!connectedDevicesService.isSlotAvailable()) {
		console.log('[DEBUG] slot not available, denying connection');
		const waitingSession =
			sharingSessionService.waitingForConnectionSharingSession;
		waitingSession?.denyConnectionForPartner();
		waitingSession?.setStatus(SharingSessionStatusEnum.NOT_CONNECTED);
		sharingSessionService.waitingForConnectionSharingSession = null;
		connectedDevicesService.resetPendingConnectionDevice();
		return;
	}
	console.log('[DEBUG] setting pending connection device and sending IPC event');
	console.log('[DEBUG] mainWindow exists:', !!deskreenApp.mainWindow, 'isDestroyed:', deskreenApp.mainWindow?.isDestroyed());
	connectedDevicesService.setPendingConnectionDevice(device);
	deskreenApp.mainWindow?.webContents.send(
		IpcEvents.SetPendingConnectionDevice,
		device,
	);
	console.log('[DEBUG] IPC event SetPendingConnectionDevice sent');
}
