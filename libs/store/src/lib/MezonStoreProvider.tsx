import { Provider } from 'react-redux';
import type { Store } from 'redux';
import type { Persistor } from 'redux-persist';
import { PersistGate } from 'redux-persist/integration/react';
import { BootstrapGate } from './BootstrapGate';
import type { RootState, RootState as RootStateMobile } from './store';

type Props = {
	readonly children: React.ReactNode;
	readonly store: Store<RootState | RootStateMobile>;
	readonly loading: React.ReactNode;
	readonly persistor: Persistor;
	readonly bootstrapFallback?: React.ReactNode;
};

export function MezonStoreProvider({ children, store, loading, persistor, bootstrapFallback }: Props) {
	return (
		<Provider store={store}>
			<BootstrapGate persistor={persistor} fallback={bootstrapFallback}>
				<PersistGate loading={loading} persistor={persistor}>
					{children}
				</PersistGate>
			</BootstrapGate>
		</Provider>
	);
}
