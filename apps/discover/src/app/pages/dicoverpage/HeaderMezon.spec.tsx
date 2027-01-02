/** @jest-environment jsdom */
import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { fireEvent, render, screen } from '@testing-library/react';
import type { ReactNode } from 'react';
import HeaderMezon from './HeaderMezon';

let mockThrowOnTranslate = false;

jest.mock('@mezon/transport', () => ({ WINDOW_EVENTS: { scroll: 'scroll' } }), { virtual: true });
jest.mock(
	'@mezon/ui',
	() => ({
		MezonIcon: ({ icon }: { icon: string }) => <span data-icon={icon} />,
		MzIcons24: { mzClose: 'close-24', mzMenu: 'menu-24' }
	}),
	{ virtual: true }
);
jest.mock('../../constants/constants', () => ({
	MEZON_LOGO: { ON_LIGHT: 'on-light.svg', ON_DARK: 'on-dark.svg' },
	NAVIGATION_LINKS: {
		HOME: { url: 'https://mezon.ai', label: 'Home' },
		DEVELOPERS: { url: 'https://mezon.ai/developers', label: 'Developers' },
		BOTS_APPS: { url: 'https://top.mezon.ai', label: 'Bots/Apps' },
		DOCUMENTS: { url: 'https://mezon.ai/docs', label: 'Documents' },
		DISCOVER: { url: '/clans', label: 'Discover' }
	},
	Z_INDEX: { HEADER: 100 }
}));
jest.mock('react-i18next', () => ({
	useTranslation: () => ({
		t: (key: string) => {
			if (mockThrowOnTranslate) {
				mockThrowOnTranslate = false;
				throw new Error('boom');
			}
			return key;
		}
	})
}));
jest.mock('react-router-dom', () => ({
	NavLink: ({ to, className, children }: { to: string; className?: string | ((args: { isActive: boolean }) => string); children?: ReactNode }) => (
		<a href={to} className={typeof className === 'function' ? className({ isActive: true }) : className}>
			{children}
		</a>
	)
}));

describe('HeaderMezon responsive menu below 1280px', () => {
	const originalInnerWidth = window.innerWidth;

	beforeEach(() => {
		mockThrowOnTranslate = false;
		process.env.NX_CHAT_APP_REDIRECT_URI = 'https://chat.test';
		localStorage.clear();
		document.body.style.overflow = '';
		Object.defineProperty(window, 'innerWidth', { configurable: true, writable: true, value: 1024 });
	});

	afterEach(() => {
		Object.defineProperty(window, 'innerWidth', { configurable: true, writable: true, value: originalInnerWidth });
		document.body.style.overflow = '';
		jest.restoreAllMocks();
	});

	it('switches desktop nav, CTA, header width, and menu button at xl (1280px)', () => {
		const { container, unmount } = render(<HeaderMezon sideBarIsOpen={false} toggleSideBar={jest.fn()} overlay />);
		const headerEl = container.querySelector('.header');
		expect(headerEl?.className).toContain('max-xl:w-full');
		expect(headerEl?.className).not.toContain('max-lg:w-full');
		const desktopNav = container.querySelector('.header .hidden');
		expect(desktopNav?.className).toContain('xl:flex');
		expect(desktopNav?.className).not.toContain('lg:flex');

		const desktopCta = container.querySelector('a[href="https://chat.test/mezon"]');
		expect(desktopCta?.className).toContain('hidden');
		expect(desktopCta?.className).toContain('xl:inline-flex');
		expect(desktopCta?.className).not.toContain('lg:inline-flex');
		expect(desktopCta?.textContent).toBe('header.login');

		const menuBtn = screen.getByRole('button', { name: 'Menu' });
		expect(menuBtn.className).toContain('max-xl:block');
		expect(menuBtn.className).toContain('xl:hidden');
		expect(menuBtn.className).not.toContain('lg:hidden');
		unmount();
	});

	it('renders drawer and backdrop at top-[80px] max-md:top-[72px], lists all links, and closes on button/backdrop', () => {
		localStorage.setItem('persist:auth', JSON.stringify({ isLogin: true }));
		const toggleSideBar = jest.fn();
		const { container, unmount } = render(<HeaderMezon sideBarIsOpen={true} toggleSideBar={toggleSideBar} overlay />);

		expect(document.body.style.overflow).toBe('hidden');
		const backdrop = container.querySelector('.bg-black\\/50') as HTMLElement | null;
		const nav = container.querySelector('nav') as HTMLElement | null;
		const drawer = nav?.closest('div.fixed') as HTMLElement | null;

		expect(backdrop?.className).toContain('max-xl:block');
		expect(backdrop?.className).toContain('xl:hidden');
		expect(backdrop?.className).toContain('top-[80px]');
		expect(backdrop?.className).toContain('max-md:top-[72px]');

		expect(drawer?.className).toContain('max-xl:block');
		expect(drawer?.className).toContain('xl:hidden');
		expect(drawer?.className).toContain('top-[80px]');
		expect(drawer?.className).toContain('max-md:top-[72px]');

		const navLinks = Array.from(nav?.querySelectorAll('a') || []).map((a) => a.textContent);
		expect(navLinks).toEqual(['Home', 'Developers', 'Bots/Apps', 'Documents', 'Discover', 'header.openMezon']);

		fireEvent.click(screen.getByRole('button', { name: 'Menu' }));
		expect(toggleSideBar).toHaveBeenCalledTimes(1);

		fireEvent.click(backdrop as HTMLElement);
		expect(toggleSideBar).toHaveBeenCalledTimes(2);

		unmount();
		expect(document.body.style.overflow).toBe('');
	});

	it('closes once when resized to >= 1280px and ignores 1279px', () => {
		const toggleSideBar = jest.fn();
		const { unmount } = render(<HeaderMezon sideBarIsOpen={true} toggleSideBar={toggleSideBar} overlay />);

		Object.defineProperty(window, 'innerWidth', { configurable: true, writable: true, value: 1279 });
		window.dispatchEvent(new Event('resize'));
		expect(toggleSideBar).not.toHaveBeenCalled();

		Object.defineProperty(window, 'innerWidth', { configurable: true, writable: true, value: 1280 });
		window.dispatchEvent(new Event('resize'));
		window.dispatchEvent(new Event('resize'));
		expect(toggleSideBar).toHaveBeenCalledTimes(1);

		unmount();
	});

	it('uses xl breakpoint for the fallback header menu button', () => {
		jest.spyOn(console, 'error').mockImplementation(() => undefined);
		mockThrowOnTranslate = true;
		const { unmount } = render(<HeaderMezon sideBarIsOpen={false} toggleSideBar={jest.fn()} />);

		const menuBtn = screen.getByRole('button');
		expect(menuBtn.className).toContain('max-xl:block');
		expect(menuBtn.className).toContain('xl:hidden');
		expect(menuBtn.className).not.toContain('lg:hidden');
		unmount();
	});
});
