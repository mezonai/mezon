import { afterEach, beforeAll, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { sfuCallRecorder } from './callRecorder';

const mockDispatch = jest.fn<(action: { type: string; payload: Record<string, unknown> }) => void>();

jest.mock(
	'@mezon/store',
	() => ({
		getStore: () => ({ dispatch: mockDispatch }),
		voiceActions: { setRecordingState: (patch: Record<string, unknown>) => ({ type: 'voice/setRecordingState', payload: patch }) }
	}),
	{ virtual: true }
);
jest.mock('@mezon/utils', () => ({}), { virtual: true });
jest.mock('@mezon/transport', () => ({ WINDOW_EVENTS: { beforeUnload: 'beforeunload' } }), { virtual: true });
jest.mock('./CanvasCompositor', () => ({
	CanvasCompositor: class {
		onVisibilityDegraded?: () => void;
	}
}));

interface EngineInternals {
	status: string;
	recorder: FakeRecorder | null;
	startedAt: number;
	pausedAt: number;
	pausedMs: number;
	deadlineAt: number | null;
	deadlineTimer: number | null;
	recordedMs(now: number): number;
}

class FakeRecorder {
	state: 'recording' | 'paused' | 'inactive' = 'recording';
	pause = jest.fn(() => {
		this.state = 'paused';
	});
	resume = jest.fn(() => {
		this.state = 'recording';
	});
}

const engine = sfuCallRecorder as unknown as EngineInternals;

function lastPatch(): Record<string, unknown> {
	const calls = mockDispatch.mock.calls;
	return calls[calls.length - 1][0].payload;
}

function startFakeRecording(deadlineInMs: number | null): FakeRecorder {
	const recorder = new FakeRecorder();
	engine.status = 'recording';
	engine.recorder = recorder;
	engine.startedAt = Date.now();
	engine.pausedAt = 0;
	engine.pausedMs = 0;
	engine.deadlineAt = deadlineInMs === null ? null : Date.now() + deadlineInMs;
	return recorder;
}

describe('sfuCallRecorder pause and resume', () => {
	beforeAll(() => {
		(globalThis as unknown as { window: unknown }).window = {
			setTimeout: (handler: () => void, ms: number) => setTimeout(handler, ms),
			clearTimeout: (id: number) => clearTimeout(id)
		};
	});

	beforeEach(() => {
		jest.useFakeTimers();
		jest.setSystemTime(new Date('2026-12-22T00:00:00Z'));
		mockDispatch.mockClear();
	});

	afterEach(() => {
		if (engine.deadlineTimer) {
			clearTimeout(engine.deadlineTimer);
			engine.deadlineTimer = null;
		}
		engine.status = 'idle';
		engine.recorder = null;
		jest.restoreAllMocks();
		jest.useRealTimers();
	});

	it('pauses a running recording and reports the paused state', () => {
		const recorder = startFakeRecording(null);

		expect(sfuCallRecorder.pause()).toBe(true);
		expect(recorder.pause).toHaveBeenCalledTimes(1);
		expect(sfuCallRecorder.isPaused).toBe(true);
		expect(sfuCallRecorder.isRecording).toBe(true);
		expect(lastPatch()).toEqual({ status: 'paused', pausedAt: Date.now() });

		expect(sfuCallRecorder.pause()).toBe(false);
		expect(recorder.pause).toHaveBeenCalledTimes(1);
	});

	it('resumes into the same recorder and accumulates the paused time', () => {
		const recorder = startFakeRecording(null);
		jest.advanceTimersByTime(3_000);
		sfuCallRecorder.pause();
		jest.advanceTimersByTime(5_000);

		expect(sfuCallRecorder.resume()).toBe(true);
		expect(recorder.resume).toHaveBeenCalledTimes(1);
		expect(sfuCallRecorder.isPaused).toBe(false);
		expect(lastPatch()).toEqual({ status: 'recording', pausedAt: null, pausedMs: 5_000, deadlineAt: null });
		expect(sfuCallRecorder.resume()).toBe(false);
	});

	it('excludes paused intervals from the recorded duration', () => {
		startFakeRecording(null);
		jest.advanceTimersByTime(2_000);
		sfuCallRecorder.pause();
		jest.advanceTimersByTime(10_000);
		expect(engine.recordedMs(Date.now())).toBe(2_000);

		sfuCallRecorder.resume();
		jest.advanceTimersByTime(4_000);
		expect(engine.recordedMs(Date.now())).toBe(6_000);
	});

	it('holds the in-memory recording deadline while paused', () => {
		const stop = jest.spyOn(sfuCallRecorder, 'stop').mockResolvedValue(undefined);
		startFakeRecording(10_000);
		(sfuCallRecorder as unknown as { armDeadline(): void }).armDeadline();

		jest.advanceTimersByTime(4_000);
		sfuCallRecorder.pause();
		jest.advanceTimersByTime(60_000);
		expect(stop).not.toHaveBeenCalled();

		sfuCallRecorder.resume();
		expect(lastPatch().deadlineAt).toBe(Date.now() + 6_000);
		jest.advanceTimersByTime(5_999);
		expect(stop).not.toHaveBeenCalled();
		jest.advanceTimersByTime(1);
		expect(stop).toHaveBeenCalledTimes(1);
	});

	it('does not flag frozen video when the tab is hidden while paused', () => {
		const { compositor } = (
			sfuCallRecorder as unknown as {
				createCompositor(preferred: string): { compositor: { onVisibilityDegraded?: () => void } };
			}
		).createCompositor('canvas');

		engine.status = 'paused';
		compositor.onVisibilityDegraded?.();
		expect(mockDispatch).not.toHaveBeenCalled();

		engine.status = 'recording';
		compositor.onVisibilityDegraded?.();
		expect(lastPatch()).toEqual({ degraded: true });
	});

	it('ignores pause and resume when nothing is recording', () => {
		engine.status = 'idle';
		engine.recorder = null;
		expect(sfuCallRecorder.pause()).toBe(false);
		expect(sfuCallRecorder.resume()).toBe(false);
		expect(mockDispatch).not.toHaveBeenCalled();
	});
});
