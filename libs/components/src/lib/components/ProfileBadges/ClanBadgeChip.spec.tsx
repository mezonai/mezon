import { describe, expect, it, jest } from '@jest/globals';
import type { ReactElement } from 'react';
import { ClanBadgeChip } from './ClanBadgeChip';

type NodeInstance = { type: string; props: Record<string, unknown>; children: unknown[] };
type TestRenderer = {
	root: {
		findAllByType: (type: string) => NodeInstance[];
	};
	toJSON: () => unknown;
	unmount: () => void;
};

const { create } = jest.requireActual<{
	create: (element: ReactElement) => TestRenderer;
}>('react-test-renderer');

jest.mock(
	'@mezon/utils',
	() => {
		const badgeIcons = jest.requireActual<Record<string, unknown>>('../../../../../utils/src/lib/utils/clanBadgeIcons');
		return { ...badgeIcons };
	},
	{ virtual: true }
);

describe('ClanBadgeChip', () => {
	it('renders null when badge or badge name is missing or empty', () => {
		const missing = create(<ClanBadgeChip />);
		expect(missing.toJSON()).toBeNull();
		missing.unmount();

		const nullBadge = create(<ClanBadgeChip badge={null} />);
		expect(nullBadge.toJSON()).toBeNull();
		nullBadge.unmount();

		const empty = create(<ClanBadgeChip badge={{ name: '', icon: 8, color: 1 }} />);
		expect(empty.toJSON()).toBeNull();
		empty.unmount();
	});

	it('renders a grey chip where only the 11px icon has the catalog color, with a 10px bold name, 160px max width and ellipsis', () => {
		const renderer = create(<ClanBadgeChip badge={{ name: 'NCC-rẻ', icon: 8, color: 2 }} className="ml-1" />);
		const spans = renderer.root.findAllByType('span');
		const root = spans[0];
		expect(root.props.title).toBe('NCC-rẻ');
		expect(root.props['aria-label']).toBe('NCC-rẻ');
		expect(String(root.props.className)).toContain('h-[16px]');
		expect(String(root.props.className)).toContain('px-[5px]');
		expect(String(root.props.className)).toContain('gap-[3px]');
		expect(String(root.props.className)).toContain('rounded-[4px]');
		expect(String(root.props.className)).toContain('max-w-[160px]');
		expect(String(root.props.className)).toContain('text-[10px]');
		expect(String(root.props.className)).toContain('font-bold');
		expect(String(root.props.className)).toContain('ml-1');
		expect(root.props.style).toBeUndefined();
		expect(String(root.props.className)).toContain('text-theme-primary-active bg-[color-mix(');
		expect(String(root.props.className)).toContain('shadow-[inset_0_0_0_1px_color-mix(in_srgb,currentColor_50%,transparent)] dark:shadow-none');

		expect(renderer.root.findAllByType('img')).toHaveLength(0);
		const iconSpan = spans[1];
		expect(String(iconSpan.props.className)).toContain('w-[11px]');
		expect(String(iconSpan.props.className)).toContain('h-[11px]');
		expect(String(iconSpan.props.className)).toContain('dark:text-[color:var(--clan-badge-icon-dark)]');
		expect(iconSpan.props.style).toMatchObject({
			'--clan-badge-icon': '#D92D43',
			'--clan-badge-icon-dark': '#FF808D',
			backgroundColor: 'currentColor',
			mask: 'url("/assets/images/clan-badges/lightning.svg") center / contain no-repeat',
			WebkitMask: 'url("/assets/images/clan-badges/lightning.svg") center / contain no-repeat'
		});

		expect(String(spans[2].props.className)).toContain('truncate');
		expect(String(spans[2].props.className)).toContain('leading-[14px]');
		expect(spans[2].children).toEqual(['NCC-rẻ']);
		renderer.unmount();
	});

	it('uses neutral theme classes when color is 0, undefined, or unknown and omits icon span when icon is absent', () => {
		for (const color of [0, undefined, 4, 99, -1]) {
			const renderer = create(<ClanBadgeChip badge={{ name: 'KOMU', icon: 0, color }} />);
			const spans = renderer.root.findAllByType('span');
			expect(spans).toHaveLength(2);
			expect(String(spans[0].props.className)).toContain('bg-[color-mix(');
			expect(String(spans[0].props.className)).toContain('text-theme-primary-active');
			expect(spans[0].props.style).toBeUndefined();
			expect(spans[1].children).toEqual(['KOMU']);
			expect(renderer.root.findAllByType('img')).toHaveLength(0);
			renderer.unmount();
		}
	});

	it.each([
		['KOMU', 11, true],
		['KOMUS', 11, false],
		['MEZONS', 0, true],
		['MEZONER', 0, false]
	])('keeps a readable badge next to a long name: %s with icon %i never shrinks = %s', (name, icon, fixed) => {
		const renderer = create(<ClanBadgeChip badge={{ name, icon, color: 1 }} />);
		const classes = String(renderer.root.findAllByType('span')[0].props.className).split(' ');
		expect(classes.includes('shrink-0')).toBe(fixed);
		expect(classes.includes('min-w-[48px]')).toBe(!fixed);
		expect(classes.includes('shrink-[1000000]')).toBe(!fixed);
		renderer.unmount();
	});

	it('draws the black chips with white text and only their icon in color', () => {
		for (const [color, icon] of [
			[1, '#FF5C6C'],
			[3, '#FFFFFF']
		] as const) {
			const renderer = create(<ClanBadgeChip badge={{ name: 'KOMU', icon: 18, color }} />);
			const spans = renderer.root.findAllByType('span');
			expect(String(spans[0].props.className)).toContain('text-white bg-[#1B1B20]');
			expect(spans[1].props.style).toMatchObject({ '--clan-badge-icon': icon, '--clan-badge-icon-dark': icon });
			renderer.unmount();
		}
	});

	it('renders every chip on a dark plate as the solid black chip with the dark icon color', () => {
		const greyOnDark = create(<ClanBadgeChip badge={{ name: 'NCC-rẻ', icon: 8, color: 2 }} onDark />);
		const greySpans = greyOnDark.root.findAllByType('span');
		const greyClassName = String(greySpans[0].props.className);
		expect(greyClassName).toContain('text-white bg-[#1B1B20] shadow-[inset_0_0_0_1px_rgba(255,255,255,0.14)]');
		expect(greyClassName).not.toContain('text-theme-primary-active');
		expect(greySpans[1].props.style).toMatchObject({ '--clan-badge-icon': '#FF808D', '--clan-badge-icon-dark': '#FF808D' });
		greyOnDark.unmount();

		const blackOnDark = create(<ClanBadgeChip badge={{ name: 'KOMU', icon: 18, color: 1 }} onDark />);
		const blackSpans = blackOnDark.root.findAllByType('span');
		expect(String(blackSpans[0].props.className)).toContain('text-white bg-[#1B1B20] shadow-[inset_0_0_0_1px_rgba(255,255,255,0.14)]');
		expect(blackSpans[1].props.style).toMatchObject({ '--clan-badge-icon': '#FF5C6C', '--clan-badge-icon-dark': '#FF5C6C' });
		blackOnDark.unmount();
	});

	it('renders name as plain text without HTML interpretation', () => {
		const renderer = create(<ClanBadgeChip badge={{ name: '<img src=x>', icon: 0, color: 2 }} />);
		const spans = renderer.root.findAllByType('span');
		expect(spans[1].children).toEqual(['<img src=x>']);
		expect(renderer.root.findAllByType('img')).toHaveLength(0);
		renderer.unmount();
	});
});
