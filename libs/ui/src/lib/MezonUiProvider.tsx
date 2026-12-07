import React from 'react';
import { ModalProvider } from 'react-modal-hook';

type Props = {
	readonly children: React.ReactNode;
	readonly themeName?: string;
};

type MezonUiContextValue = {
	selectedTheme: string;
};

export const MezonUiContext = React.createContext<MezonUiContextValue>({
	selectedTheme: 'light'
});

export function MezonUiProvider({ children, themeName }: Props) {
	const [selectedTheme] = React.useState(themeName ?? 'light');

	const value = React.useMemo(() => ({ selectedTheme }), [selectedTheme]);

	return (
		<MezonUiContext.Provider value={value}>
			<ModalProvider>{children}</ModalProvider>
		</MezonUiContext.Provider>
	);
}
