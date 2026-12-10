export const SOCKET_NOT_OPEN_ERROR = 'Socket connection has not been established yet.';
export const SOCKET_ACK_TIMEOUT_ERROR = 'The socket timed out while waiting for a response.';
export const REQUEST_TIMEOUT_ERROR = 'Request timed out.';

const getErrorText = (error: unknown): unknown => (error instanceof Error ? error.message : error);

export const isSocketNotOpenError = (error: unknown): boolean => getErrorText(error) === SOCKET_NOT_OPEN_ERROR;

export const isSocketTimeoutError = (error: unknown): boolean => {
	const text = getErrorText(error);
	return text === SOCKET_ACK_TIMEOUT_ERROR || text === REQUEST_TIMEOUT_ERROR;
};
