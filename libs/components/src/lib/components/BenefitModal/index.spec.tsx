/** @jest-environment jsdom */
import { describe, expect, it, jest } from '@jest/globals';
import { fireEvent, render, screen, within } from '@testing-library/react';
import fs from 'fs';
import path from 'path';
import type { ReactNode } from 'react';
import BenefitModal from './index';

jest.mock('@mezon/ui', () => ({ MezonIcon: () => null, MzIcons20: {} }), { virtual: true });
jest.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string) => key }) }));
jest.mock(
	'../Modal',
	() =>
		({ children }: { children: ReactNode }) =>
			children
);
jest.mock('../ModalConfirm', () => () => <div role="alertdialog" />);

describe.each(['user', 'clan'] as const)('%s Pro activation in the open benefit modal', (plan) => {
	it.each(['purchase', 'coupon'])('dismisses the pending %s and locks only the active plan', (action) => {
		const props = {
			open: true,
			onClose: jest.fn(),
			onConfirmPlan: jest.fn(() => true),
			onApplyCoupon: jest.fn(() => ({ success: true }))
		};
		const { rerender } = render(<BenefitModal {...props} />);
		const card = (id: string) => {
			const article = screen.getByRole('heading', { name: `plans.${id}.name` }).closest('article');
			if (!article) throw new Error(`Missing ${id} plan card`);
			return within(article);
		};
		if (action === 'coupon') {
			fireEvent.change(card(plan).getByRole('textbox'), { target: { value: 'TEST' } });
			fireEvent.click(card(plan).getByRole('button', { name: 'coupon.apply' }));
		} else {
			fireEvent.click(card(plan).getByRole('button', { name: `plans.${plan}.buttonText` }));
		}
		expect(screen.queryByRole('alertdialog')).not.toBeNull();

		rerender(<BenefitModal {...props} activePlans={{ [plan]: true }} />);
		const name = plan === 'user' ? 'userProfile:statusProfile.userProPlan.active' : 'clanMenu:modalPanel.clanIsPro';
		const button = card(plan).getByRole('button', { name });
		expect(button).toHaveProperty('disabled', true);
		expect(card(plan).queryByRole('textbox')).toBeNull();
		fireEvent.click(button);
		expect(screen.queryByRole('alertdialog')).toBeNull();
		expect(props.onConfirmPlan).not.toHaveBeenCalled();
		expect(props.onApplyCoupon).not.toHaveBeenCalled();

		const other = plan === 'user' ? 'clan' : 'user';
		expect(card(other).queryByRole('textbox')).not.toBeNull();
		fireEvent.click(card(other).getByRole('button', { name: `plans.${other}.buttonText` }));
		expect(screen.queryByRole('alertdialog')).not.toBeNull();
	});
});

it('has translations for every rendered feature row in all 16 languages and drops stale limits', () => {
	render(<BenefitModal open onClose={jest.fn()} />);
	const keys = screen.getAllByRole('listitem').flatMap((li) => (li.querySelector('p')?.textContent ?? '').trim().split(/\s+/));
	expect(keys.length).toBe(40);
	const dir = path.resolve(__dirname, '../../../../../translations/src/languages');
	const langs = fs.readdirSync(dir).filter((name) => fs.existsSync(path.join(dir, name, 'benefitModal.json')));
	expect(langs).toHaveLength(16);
	for (const lang of langs) {
		const data = JSON.parse(fs.readFileSync(path.join(dir, lang, 'benefitModal.json'), 'utf8'));
		for (const key of keys) {
			const text = key.split('.').reduce<unknown>((obj, part) => (obj as Record<string, unknown>)?.[part], data);
			expect(typeof text === 'string' && text.trim().length > 0).toBe(true);
			if (/\.features\.(meetings|events|storage)\./.test(key)) {
				expect(text).not.toMatch(/(?<!\d)10\s*(?:GB|Go|ГБ)/i);
				expect(text).not.toMatch(/(?<!\d)500(?!\d)/);
			}
		}
	}
});
