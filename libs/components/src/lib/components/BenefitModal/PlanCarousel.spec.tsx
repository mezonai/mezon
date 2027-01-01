/** @jest-environment jsdom */
import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { act } from 'react';
import PlanCarousel from './PlanCarousel';

const items = ['standard', 'user', 'clan'].map((id) => ({
	id,
	label: id,
	content: (
		<article>
			<h2>{id}</h2>
			<input aria-label={`${id} coupon`} />
			<button type="button">Buy {id}</button>
		</article>
	)
}));

const originalMatchMedia = window.matchMedia;
let compact = true;
let notifyResize: (() => void) | undefined;

beforeEach(() => {
	compact = true;
	jest.useFakeTimers();
	Object.defineProperty(window, 'matchMedia', {
		configurable: true,
		value: () => ({
			get matches() {
				return compact;
			},
			addEventListener: (_event: string, listener: () => void) => (notifyResize = listener),
			removeEventListener: () => undefined
		})
	});
});

afterEach(() => {
	cleanup();
	jest.useRealTimers();
	Object.defineProperty(window, 'matchMedia', { configurable: true, value: originalMatchMedia });
});

const setup = (disabled = false) => render(<PlanCarousel items={items} initialId="user" label="Plans" disabled={disabled} />);
const viewport = () => screen.getByRole('region', { name: 'Plans' });
const currentPlan = () => within(screen.getByRole('group', { name: 'Plans' })).getByRole('button', { pressed: true }).textContent;

describe('responsive plan carousel', () => {
	it('starts with the requested plan in front and removes the rear controls from focus navigation', () => {
		const { container } = setup();
		expect(currentPlan()).toBe('user');
		expect(screen.getAllByRole('heading').map((heading) => heading.textContent)).toEqual(['user']);
		expect(Array.from(container.querySelectorAll<HTMLElement>('[data-plan-content]')).map((content) => content.inert)).toEqual([
			true,
			false,
			true
		]);
	});

	it('rotates in both directions, wraps around, and ignores momentum while a card is moving', () => {
		setup();
		fireEvent.wheel(viewport(), { deltaY: 100 });
		expect(currentPlan()).toBe('clan');
		fireEvent.wheel(viewport(), { deltaY: 100 });
		expect(currentPlan()).toBe('clan');
		jest.advanceTimersByTime(600);
		fireEvent.wheel(viewport(), { deltaY: 100 });
		expect(currentPlan()).toBe('standard');
		jest.advanceTimersByTime(600);
		fireEvent.wheel(viewport(), { deltaY: -100 });
		expect(currentPlan()).toBe('clan');
	});

	it('lets a long card scroll before rotating at its boundary', () => {
		setup();
		const content = screen.getByRole('heading', { name: 'user' }).closest<HTMLElement>('[data-plan-content]');
		if (!content) throw new Error('Missing active plan content');
		Object.defineProperties(content, {
			clientHeight: { value: 300 },
			scrollHeight: { value: 900 },
			scrollTop: { value: 0, writable: true }
		});
		fireEvent.wheel(content, { deltaY: 100 });
		expect(currentPlan()).toBe('user');
		content.scrollTop = 600;
		fireEvent.wheel(content, { deltaY: 100 });
		expect(currentPlan()).toBe('clan');
		expect(content.scrollTop).toBe(0);
	});

	it('supports horizontal touch swipes and ignores small drags and cancelled gestures', () => {
		setup();
		fireEvent.touchStart(viewport(), { touches: [{ clientX: 200, clientY: 100 }] });
		fireEvent.touchEnd(viewport(), { touches: [], changedTouches: [{ clientX: 120, clientY: 100 }] });
		expect(currentPlan()).toBe('clan');
		fireEvent.touchStart(viewport(), { touches: [{ clientX: 200, clientY: 100 }] });
		fireEvent.touchEnd(viewport(), { touches: [], changedTouches: [{ clientX: 190, clientY: 100 }] });
		expect(currentPlan()).toBe('clan');
		fireEvent.touchStart(viewport(), { touches: [{ clientX: 200, clientY: 100 }] });
		fireEvent.touchCancel(viewport());
		fireEvent.touchEnd(viewport(), { touches: [], changedTouches: [{ clientX: 120, clientY: 100 }] });
		expect(currentPlan()).toBe('clan');
	});

	it('supports plan selection and keyboard navigation without intercepting coupon editing', () => {
		setup();
		fireEvent.click(within(screen.getByRole('group', { name: 'Plans' })).getByRole('button', { name: 'standard' }));
		expect(currentPlan()).toBe('standard');
		fireEvent.keyDown(viewport(), { key: 'ArrowLeft' });
		expect(currentPlan()).toBe('clan');
		fireEvent.keyDown(screen.getByRole('textbox', { name: 'clan coupon' }), { key: 'ArrowRight' });
		fireEvent.wheel(screen.getByRole('textbox', { name: 'clan coupon' }), { deltaY: 100 });
		expect(currentPlan()).toBe('clan');
	});

	it('blocks rotation while a purchase or coupon confirmation is open', () => {
		setup(true);
		fireEvent.wheel(viewport(), { deltaY: 100 });
		fireEvent.keyDown(viewport(), { key: 'ArrowRight' });
		expect(currentPlan()).toBe('user');
		expect(
			within(screen.getByRole('group', { name: 'Plans' }))
				.getAllByRole('button')
				.every((button) => (button as HTMLButtonElement).disabled)
		).toBe(true);
	});

	it('shows every card and restores its controls on desktop', () => {
		compact = false;
		const { container } = setup();
		expect(screen.queryByRole('group', { name: 'Plans' })).toBeNull();
		expect(screen.getAllByRole('heading')).toHaveLength(3);
		fireEvent.wheel(viewport(), { deltaY: 100 });
		expect(Array.from(container.querySelectorAll<HTMLElement>('[data-plan-content]')).every((content) => !content.inert)).toBe(true);
	});

	it('restores all cards when resizing to desktop and keeps the selection when returning to mobile', () => {
		setup();
		fireEvent.keyDown(viewport(), { key: 'ArrowRight' });
		act(() => {
			compact = false;
			notifyResize?.();
		});
		expect(screen.getAllByRole('heading')).toHaveLength(3);
		expect(screen.queryByRole('group', { name: 'Plans' })).toBeNull();
		act(() => {
			compact = true;
			notifyResize?.();
		});
		expect(currentPlan()).toBe('clan');
		expect(screen.getAllByRole('heading').map((heading) => heading.textContent)).toEqual(['clan']);
	});
});
