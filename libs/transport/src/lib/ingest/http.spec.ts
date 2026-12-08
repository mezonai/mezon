import { once } from 'node:events';
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';
import { uploadToFileIngest } from './index';

let server: Server;
let origin: string;
let respond: (request: IncomingMessage, response: ServerResponse) => void;

beforeEach(async () => {
	server = createServer((request, response) => respond(request, response));
	server.listen(0, '127.0.0.1');
	await once(server, 'listening');
	origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});

afterEach(async () => {
	server.closeAllConnections();
	await new Promise<void>((resolve) => server.close(() => resolve()));
	jest.restoreAllMocks();
});

function presigned(expires = 3) {
	const date = new Date()
		.toISOString()
		.replace(/[-:]/g, '')
		.replace(/\.\d{3}Z$/, 'Z');
	return `${origin}/direct?X-Amz-Date=${date}&X-Amz-Expires=${expires}`;
}

it('uploads the actual bytes and finishes without leaving an abort timer', async () => {
	const timer = jest.spyOn(globalThis, 'setTimeout');
	const clear = jest.spyOn(globalThis, 'clearTimeout');
	const file = new Blob(['video bytes']);
	const bytes: Buffer[] = [];
	respond = (request, response) => {
		expect(request.method).toBe('PUT');
		expect(request.headers['content-range']).toBe(`bytes 0-${file.size - 1}/${file.size}`);
		request.on('data', (chunk) => bytes.push(chunk));
		request.on('end', () => response.end(JSON.stringify({ size: file.size, received: [[0, file.size - 1]], stored: true })));
	};
	await uploadToFileIngest(file, presigned(), `${origin}/ingest`);
	expect(Buffer.concat(bytes).toString()).toBe('video bytes');
	// Node's fetch has its own timers; every ingest deadline timer must be cleared.
	timer.mock.calls.forEach(([, delay], index) => {
		if (typeof delay === 'number' && delay > 1000 && delay <= 3000) expect(clear).toHaveBeenCalledWith(timer.mock.results[index].value);
	});
});

it.each(['request', 'response-body', 'direct-fallback'])(
	'aborts a real stalled %s when the URL expires',
	async (phase) => {
		jest.spyOn(console, 'error').mockImplementation(() => undefined);
		let closed!: Promise<unknown>;
		respond = (request, response) => {
			request.resume();
			if (phase === 'direct-fallback' && request.url === '/ingest') {
				response.writeHead(503);
				response.end();
				return;
			}
			closed = once(response, 'close');
			if (phase === 'response-body') {
				response.writeHead(200, { 'Content-Type': 'application/json' });
				response.write('{"size":11,');
			}
		};
		const started = Date.now();
		await expect(uploadToFileIngest(new Blob(['video bytes']), presigned(), `${origin}/ingest`)).rejects.toThrow('expired');
		expect(Date.now() - started).toBeLessThan(4000);
		expect(closed).toBeDefined();
		await closed;
	},
	10_000
);

it('uploads through the real direct fallback when ingest refuses the file', async () => {
	const methods: string[] = [];
	let uploaded = '';
	respond = (request, response) => {
		methods.push(`${request.method} ${request.url?.split('?')[0]}`);
		if (request.url === '/ingest') {
			request.resume();
			response.writeHead(503);
			response.end();
			return;
		}
		request.setEncoding('utf8');
		request.on('data', (chunk) => (uploaded += chunk));
		request.on('end', () => response.end());
	};
	await uploadToFileIngest(new Blob(['video bytes']), presigned(), `${origin}/ingest`);
	expect(methods).toEqual(['PUT /ingest', 'PUT /direct']);
	expect(uploaded).toBe('video bytes');
});
