/** @jest-environment jsdom */
import { describe, expect, it, jest } from '@jest/globals';
import { fireEvent, render, screen } from '@testing-library/react';
import React from 'react';
import { ContactUs } from './ContactUs';

jest.mock('@mezon/transport', () => ({ WINDOW_EVENTS: { keyDown: 'keydown' } }), { virtual: true });
jest.mock(
	'@mezon/ui',
	() => ({
		Button: ({ children, ...props }: React.ButtonHTMLAttributes<HTMLButtonElement>) => <button {...props}>{children}</button>,
		Input: (props: React.InputHTMLAttributes<HTMLInputElement>) => <input {...props} />,
		TextArea: (props: React.TextareaHTMLAttributes<HTMLTextAreaElement>) => <textarea {...props} />
	}),
	{ virtual: true }
);

describe('ContactUs modal marker', () => {
	it('renders nothing when closed and marks the open overlay with data-testid', () => {
		const onClose = jest.fn();
		const { rerender } = render(<ContactUs isOpen={false} onClose={onClose} />);
		expect(screen.queryByTestId('contact-us-modal')).toBeNull();

		rerender(<ContactUs isOpen={true} onClose={onClose} />);
		expect(screen.getByTestId('contact-us-modal')).toBeTruthy();

		fireEvent.click(screen.getByRole('button', { name: 'Close' }));
		expect(onClose).toHaveBeenCalledTimes(1);

		fireEvent.keyDown(window, { key: 'Escape' });
		expect(onClose).toHaveBeenCalledTimes(2);
	});
});
