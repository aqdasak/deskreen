import socketIO from 'socket.io-client';

export const connectSocket = (port: string, roomId: string) => {
	console.log('[DEBUG connectSocket] connecting to http://127.0.0.1:' + port + ' roomId:', roomId);
	return socketIO(`http://127.0.0.1:${port}`, {
		query: {
			roomId,
		},
		transports: ['websocket'],
		forceNew: true,
	});
};

export default {};
