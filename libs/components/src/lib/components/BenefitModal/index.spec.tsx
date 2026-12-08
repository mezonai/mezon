/** @jest-environment jsdom */
import { describe, expect, it, jest } from '@jest/globals';
import { fireEvent, render, screen, within } from '@testing-library/react';
import type { ReactNode } from 'react';
import BenefitModal from './index';

jest.mock('@mezon/ui', () => ({ MezonIcon: () => null, MzIcons16: {}, MzIcons20: {} }), { virtual: true });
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
