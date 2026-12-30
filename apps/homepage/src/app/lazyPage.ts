import { lazy, type ComponentType } from 'react';

const RELOADED_KEY = 'homepage:reloaded';

function getReloadedPath(): string | null {
	try {
		return sessionStorage.getItem(RELOADED_KEY);
	} catch {
		return null;
	}
}

function setReloadedPath(pathname: string): boolean {
	try {
		sessionStorage.setItem(RELOADED_KEY, pathname);
		return true;
	} catch {
		return false;
	}
}

function clearReloadedPath(): void {
	try {
		sessionStorage.removeItem(RELOADED_KEY);
	} catch {
		return;
	}
}

export const lazyPage = (load: () => Promise<{ default: ComponentType }>) =>
	lazy(async () => {
		try {
			const page = await load();
			clearReloadedPath();
			return page;
		} catch (error) {
			const pathname = window.location.pathname;
			if (getReloadedPath() === pathname || !setReloadedPath(pathname)) {
				throw error;
			}
			window.location.reload();
			return new Promise<never>(() => undefined);
		}
	});
